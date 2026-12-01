const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function loadModule(path, dependencies, globals = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  vm.runInNewContext(outputText, { exports, require: (name) => dependencies[name], ...globals });
  return exports;
}

function hookHarness() {
  const slots = [];
  const effects = [];
  let index = 0;
  return {
    react: {
      useRef(initial) {
        const slot = index++;
        return slots[slot] ??= { current: initial };
      },
      useState(initial) {
        const slot = index++;
        slots[slot] ??= { value: typeof initial === "function" ? initial() : initial };
        return [slots[slot].value, (value) => { slots[slot].value = value; }];
      },
      useCallback(callback) {
        return callback;
      },
      useEffect(effect) {
        const slot = index++;
        if (slots[slot]) return;
        slots[slot] = true;
        effects.push(effect());
      },
    },
    render(hook) {
      index = 0;
      return hook();
    },
    dispose() {
      effects.forEach((cleanup) => cleanup?.());
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise(setImmediate);

test("search retains results on failure, retries the same request and ignores stale completions", async () => {
  const harness = hookHarness();
  const requests = [];
  const queue = (input) => {
    const request = deferred();
    requests.push({ ...request, input });
    return request.promise;
  };
  const { useSearchResults } = loadModule("src/hooks/useSearchResults.ts", {
    react: harness.react,
    "../api": { searchCatalog: queue },
    "../services/discoverService": { discoverMedia: queue },
  });
  const render = () => harness.render(useSearchResults);
  const items = [{ id: 1 }];
  const first = render().run({ query: "first" });
  requests[0].resolve(items);
  await first;
  assert.equal(render().status, "success");

  const filters = { mediaType: "all", yearFrom: 2020 };
  const failed = render().run({ filters });
  requests[1].reject(new Error("offline"));
  await failed;
  assert.equal(render().status, "error");
  assert.equal(render().results, items);

  render().retry();
  assert.equal(requests[2].input, filters);
  requests[2].resolve([]);
  await flush();
  assert.equal(render().status, "success");
  assert.equal(render().results.length, 0);

  const staleSuccess = render().run({ query: "stale success" });
  const staleFailure = render().run({ query: "stale failure" });
  const latest = render().run({ query: "latest" });
  requests[5].resolve([]);
  await latest;
  requests[3].resolve(items);
  requests[4].reject(new Error("stale"));
  await Promise.all([staleSuccess, staleFailure]);
  assert.equal(render().status, "success");
  assert.equal(render().results.length, 0);
  harness.dispose();
});

test("TMDB search and mixed discovery surface failed or malformed responses", async () => {
  const dependencies = {
    "../api/utils": { API_BASE: "http://example.invalid" },
    "../i18n/state": { getLocale: () => "en" },
    "../runtime/userSettings": { getUserSettings: () => ({ kidsMode: false }) },
  };
  const valid = { ok: true, json: async () => ({ results: [] }) };
  let response = valid;
  const fetch = async (url) => url.includes("/discover/tv") ? response : valid;
  const { discoverMedia } = loadModule("src/services/discoverService.ts", dependencies, {
    fetch, URLSearchParams,
  });
  const { searchCatalog } = loadModule("src/services/mediaService.ts", dependencies, {
    fetch: async () => response,
  });

  assert.equal((await searchCatalog("fixture")).length, 0);
  response = { ok: false, status: 503 };
  await assert.rejects(searchCatalog("fixture"), /503/);
  await assert.rejects(discoverMedia({ mediaType: "all" }), /503/);
  response = { ok: true, json: async () => ({}) };
  await assert.rejects(searchCatalog("fixture"), /Invalid TMDB results/);
  await assert.rejects(discoverMedia({ mediaType: "all" }), /Invalid TMDB results/);
});

test("library refresh serializes RPCs, preserves data on failure and polls visible active downloads", async () => {
  const harness = hookHarness();
  const requests = [];
  const progressRequests = [];
  const timers = new Map();
  let nextTimer = 0;
  const doc = new EventTarget();
  doc.hidden = false;
  const { useLibraryRefresh } = loadModule("src/hooks/useLibraryRefresh.ts", {
    react: harness.react,
    "../runtime/activeDoc": { getActiveDocument: () => doc },
    "../api": {
      rpcGetLibrary: () => {
        const request = deferred();
        requests.push(request);
        return request.promise;
      },
      rpcGetLibraryProgress: (ids) => {
        const request = deferred();
        progressRequests.push({ ...request, ids });
        return request.promise;
      },
    },
  }, {
    setTimeout(callback, delay) {
      assert.equal(delay, 1500);
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
    clearTimeout(id) { timers.delete(id); },
  });
  const root = { current: null };
  const render = () => harness.render(() => useLibraryRefresh(root));
  assert.equal(render().isInitialLoading, true);
  requests[0].reject(new Error("offline"));
  await flush();
  assert.equal(render().isInitialLoading, false);
  assert.equal(render().libraryError, true);
  assert.equal(timers.size, 0);

  render().refreshLibrary();
  render().refreshLibrary();
  render().refreshLibrary();
  assert.equal(requests.length, 2);
  const active = [{ id: 1, title: "Series", download_id: 7, download_status: "downloading", file_count: 0 }];
  requests[1].resolve(active);
  await flush();
  assert.equal(render().libraryError, false);
  assert.equal(requests.length, 3);

  requests[2].reject(new Error("offline"));
  await flush();
  assert.equal(render().libraryError, true);
  assert.equal(render().library, active);
  assert.equal(timers.size, 1);

  const [[timerId, poll]] = timers;
  timers.delete(timerId);
  poll();
  assert.equal(requests.length, 3);
  assert.equal(progressRequests.length, 1);
  assert.equal(progressRequests[0].ids.join(), "7");
  progressRequests[0].resolve([{ ...active[0], download_progress: 42, download_speed: 120 }]);
  await flush();
  assert.equal(render().libraryError, false);
  assert.equal(render().library[0].download_progress, 42);
  assert.equal(render().library[0].title, "Series");
  assert.equal(timers.size, 1);

  const [[secondTimer, secondPoll]] = timers;
  timers.delete(secondTimer);
  secondPoll();
  progressRequests[1].resolve([{ ...active[0], file_count: 1 }]);
  await flush();
  assert.equal(requests.length, 4);
  requests[3].resolve([{ ...active[0], file_count: 1, downloaded_episodes_count: 1 }]);
  await flush();
  assert.equal(render().library[0].downloaded_episodes_count, 1);
  assert.equal(timers.size, 1);

  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(timers.size, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests.length, 5);
  const partiallyDownloaded = { ...active[0], file_count: 1, downloaded_episodes_count: 1 };
  requests[4].resolve([partiallyDownloaded]);
  await flush();
  const [[completionTimer, pollCompletion]] = timers;
  timers.delete(completionTimer);
  pollCompletion();
  progressRequests[2].resolve([{ ...partiallyDownloaded, download_status: "completed" }]);
  await flush();
  assert.equal(requests.length, 6);
  requests[5].resolve([{ ...partiallyDownloaded, download_status: "completed" }]);
  await flush();
  assert.equal(render().libraryError, false);
  assert.equal(render().library[0].download_status, "completed");
  assert.equal(timers.size, 0);
  harness.dispose();
});

test("settings show drives independently and report failed checks and saves", async () => {
  const harness = hookHarness();
  const status = deferred();
  const saved = [];
  const noopSubscription = () => () => {};
  const jsx = (type, props) => ({ type, props });
  const { SettingsView } = loadModule("src/views/SettingsView.tsx", {
    react: { ...harness.react, memo: (component) => component },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "@decky/ui": {}, "react-icons/fa": {}, "../components": {},
    "../api": {
      rpcGetSettings: async () => ({ download_path: "/movies" }),
      rpcGetStorageDrives: async () => [{ id: "internal", path: "/movies", free: 123 }],
      rpcGetTorrServerStatus: () => status.promise,
      rpcSaveSettings: async () => false,
      rpcCheckJacred: async () => false,
      formatBytes: String,
    },
    "../i18n": { useI18n: () => ({ t: String }) },
    "../runtime/userSettings": { subscribeUserSettings: noopSubscription, getUserSettings: () => ({}) },
    "../runtime/controllerInput": { subscribeControllerInput: noopSubscription },
    "../runtime/activeDoc": { getActiveDocument: () => null, getActiveWindow: () => null },
  }, { setTimeout: () => 1, clearTimeout() {}, URL, console: { error() {} } });
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node?.props) return [node];
    return [node, ...nodes(node.props.children)];
  }
  const render = () => nodes(harness.render(() => SettingsView({
    parserUrl: "https://parser.example", parserConnected: false, onParserSaved: (url) => saved.push(url),
  })));
  render();
  await flush();
  const tree = render();
  assert.ok(tree.includes("internalStorage"));
  assert.ok(tree.includes("checking"));
  await tree.find((node) => node?.props?.onSubmit).props.onSubmit();
  assert.ok(render().includes("parserConnectionError"));
  assert.deepEqual(saved, []);
  await tree.find((node) => node?.props?.children === "save").props.onClick();
  status.reject(new Error("offline"));
  await flush();
  const failed = render();
  assert.ok(failed.includes("statusUnavailable"));
  assert.ok(failed.includes("pathSaveError"));
  assert.ok(!failed.includes("saved"));
  harness.dispose();
});
