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

function createHarness() {
  const slots = [];
  const cleanups = new Map();
  let pendingEffects = [];
  let index = 0;
  let lastHook = null;
  let lastResult = null;

  const react = {
    useRef(initial) {
      const slot = index++;
      if (!slots[slot]) slots[slot] = { current: initial };
      return slots[slot];
    },
    useState(initial) {
      const slot = index++;
      if (!slots[slot]) {
        slots[slot] = { value: typeof initial === "function" ? initial() : initial };
      }
      const record = slots[slot];
      const setState = (next) => {
        record.value = typeof next === "function" ? next(record.value) : next;
      };
      return [record.value, setState];
    },
    useCallback(callback) {
      return callback;
    },
    useEffect(effect, deps) {
      const slot = index++;
      const prev = slots[slot];
      const changed = !prev || !deps || deps.length !== prev.deps.length || deps.some((d, i) => d !== prev.deps[i]);
      if (changed) {
        slots[slot] = { deps: deps ? [...deps] : [] };
        pendingEffects.push({ slot, effect });
      }
    },
  };

  function render(hook) {
    lastHook = hook;
    index = 0;
    pendingEffects = [];
    lastResult = hook();
    const toRun = pendingEffects;
    pendingEffects = [];
    for (const item of toRun) {
      cleanups.get(item.slot)?.();
      const cleanup = item.effect();
      if (typeof cleanup === "function") cleanups.set(item.slot, cleanup);
    }
    return lastResult;
  }

  return {
    react,
    render,
    rerender: () => render(lastHook),
    dispose: () => {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
    },
  };
}

function createDependencies(rpcGetTorrentEpisodes) {
  return {
    "../../../api": {
      rpcGetEpisodes: async () => [],
      rpcGetTorrentEpisodes,
      rpcDownloadEpisode: async () => ({}),
      sortEpisodes: (eps) => [...eps].sort((a, b) => a.index - b.index),
      isTvRelease: (title) => /\bсезон\b|\bs\d+/i.test(title),
    },
    "../../../services/episodePlaylist": {
      buildEpisodePlaylist: () => [],
      preparePlaylistEpisode: async () => null,
    },
  };
}

const flush = () => new Promise(setImmediate);

test("useEpisodeState auto-expands and fetches sorted episodes for favorite TV torrent", async () => {
  const calls = [];
  let resolveEps;
  const harness = createHarness();
  const { useEpisodeState } = loadModule("src/components/modals/movie/useEpisodeState.ts", {
    react: harness.react,
    ...createDependencies((magnet, title, poster) => {
      calls.push({ magnet, title, poster });
      return new Promise((resolve) => { resolveEps = resolve; });
    }),
  });

  const selectedTorrent = {
    id: "tor-1",
    title: "Ayda! (1 сезон: 1-6 серии из 8)",
    tracker: "bitru",
    size: "10.2 GB",
    seeds: 514,
    peers: 1402,
    quality: "1080p",
    voice: "RU",
    magnet: "magnet:?xt=urn:btih:abc123",
  };
  const props = {
    movie: { id: 10, title: "Ayda!", media_type: "tv", poster_path: "/poster.jpg" },
    selectedTorrent,
    title: "Ayda!",
    currentMediaInfo: { title: "Ayda!" },
    getOrCreateMediaId: async () => 1,
  };

  const initial = harness.render(() => useEpisodeState(props));
  assert.equal(initial.expandedTorrentId, "tor-1");
  assert.equal(initial.loadingEpisodesMap["tor-1"], true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].magnet, selectedTorrent.magnet);

  resolveEps([
    { index: 2, name: "Episode 2.mkv", path: "E02.mkv", size: 1000, completed: 0, selected: false, downloaded: false },
    { index: 1, name: "Episode 1.mkv", path: "E01.mkv", size: 1000, completed: 0, selected: false, downloaded: false },
  ]);
  await flush();

  const updated = harness.rerender();
  assert.equal(updated.loadingEpisodesMap["tor-1"], false);
  assert.deepEqual(updated.episodesMap["tor-1"].map((ep) => ep.index), [1, 2]);
  harness.dispose();
});

test("useEpisodeState auto-expands by release title even if movie media_type is omitted", async () => {
  const calls = [];
  const harness = createHarness();
  const { useEpisodeState } = loadModule("src/components/modals/movie/useEpisodeState.ts", {
    react: harness.react,
    ...createDependencies(async (magnet) => {
      calls.push(magnet);
      return [{ index: 0, name: "S01E01.mkv", path: "S01E01.mkv", size: 500, completed: 0, selected: false, downloaded: false }];
    }),
  });

  const selectedTorrent = {
    title: "Show S01",
    tracker: "rutracker",
    size: "4 GB",
    seeds: 10,
    peers: 2,
    quality: "1080p",
    voice: "RU",
    magnet: "magnet:?xt=urn:btih:seriesmagnet",
  };
  const state = harness.render(() => useEpisodeState({
    movie: { id: 20, title: "Show" },
    selectedTorrent,
    title: "Show",
    currentMediaInfo: { title: "Show" },
    getOrCreateMediaId: async () => 2,
  }));

  assert.equal(state.expandedTorrentId, "magnet:?xt=urn:btih:seriesmagnet");
  assert.deepEqual(calls, ["magnet:?xt=urn:btih:seriesmagnet"]);
  await flush();
  harness.dispose();
});

test("useEpisodeState does not auto-expand movies or non-selected TV modals", () => {
  const calls = [];
  const movieHarness = createHarness();
  const movieModule = loadModule("src/components/modals/movie/useEpisodeState.ts", {
    react: movieHarness.react,
    ...createDependencies(async (magnet) => {
      calls.push(magnet);
      return [];
    }),
  });

  const movieState = movieHarness.render(() => movieModule.useEpisodeState({
    movie: { id: 30, title: "Movie", media_type: "movie" },
    selectedTorrent: {
      id: "mov-1",
      title: "Movie (2026) WEB-DL 1080p",
      tracker: "bitru",
      size: "5 GB",
      seeds: 50,
      peers: 5,
      quality: "1080p",
      voice: "RU",
      magnet: "magnet:?xt=urn:btih:moviemagnet",
    },
    title: "Movie",
    currentMediaInfo: { title: "Movie" },
    getOrCreateMediaId: async () => 3,
  }));
  assert.equal(movieState.expandedTorrentId, null);

  const searchHarness = createHarness();
  const searchModule = loadModule("src/components/modals/movie/useEpisodeState.ts", {
    react: searchHarness.react,
    ...createDependencies(async (magnet) => {
      calls.push(magnet);
      return [];
    }),
  });
  const searchState = searchHarness.render(() => searchModule.useEpisodeState({
    movie: { id: 40, title: "Series", media_type: "tv" },
    title: "Series",
    currentMediaInfo: { title: "Series" },
    getOrCreateMediaId: async () => 4,
  }));
  assert.equal(searchState.expandedTorrentId, null);
  assert.equal(calls.length, 0);

  movieHarness.dispose();
  searchHarness.dispose();
});

test("findLastStartedEpisodeIndex matches exact episode, prioritizes torrent hash, and falls back across torrents", () => {
  const utils = loadModule("src/api/utils.ts", {
    "../i18n/state": { getLocale: () => "ru" },
  });
  const { findLastStartedEpisodeIndex } = loadModule("src/components/modals/movie/episodeHistory.ts", {
    "../../../api": {
      getEpisodeSortKey: utils.getEpisodeSortKey,
      isTvRelease: (title) => /\bсезон\b|\bs\d+/i.test(title),
    },
  });

  const episodes = [
    { index: 1, name: "Ayda!.S01E01.1080.WEB-DL.x264.mkv", path: "E01.mkv", size: 100, completed: 0, selected: false, downloaded: false },
    { index: 2, name: "Ayda!.S01E02.1080.WEB-DL.x264.mkv", path: "E02.mkv", size: 100, completed: 0, selected: false, downloaded: false },
    { index: 3, name: "Айда!.S01E03.1080.WEB-DL.x264.mkv", path: "E03.mkv", size: 100, completed: 0, selected: false, downloaded: false },
    { index: 4, name: "Айда!.S01E04.1080p.WEB-DL.x264.mkv", path: "E04.mkv", size: 100, completed: 0, selected: false, downloaded: false },
    { index: 5, name: "Айда!.S01E05.1080p.WEB-DL.x264.mkv", path: "E05.mkv", size: 100, completed: 0, selected: false, downloaded: false },
    { index: 6, name: "Айда!.S01E06.1080.WEB-DL.x264.mkv", path: "E06.mkv", size: 100, completed: 0, selected: false, downloaded: false },
  ];
  const movie = { id: 318560, title: "Айда!", original_title: "Ayda!", media_type: "tv" };
  const torrent = {
    title: "Айда! (1 сезон: 1-6 серии из 8)",
    tracker: "bitru",
    size: "10.2 GB",
    seeds: 385,
    peers: 580,
    quality: "1080p",
    voice: "RU",
    magnet: "magnet:?xt=urn:btih:09533D429F5BAC1039DF12C45B871FFACC49EB84",
  };

  // 1. No matching history -> defaults to first episode (0)
  assert.equal(findLastStartedEpisodeIndex(episodes, [
    { id: 1, tmdb_id: 999, title: "Other", media_type: "tv", episode_name: "Other.S01E05.mkv", is_online: 1, current_time: 10, duration: 100, progress: 10, watched_at: "2026-12-07 09:00:00" },
  ], movie, torrent), 0);

  // 2. Cross-torrent match by parsed SxxExx (real-world Ayda! release filename mismatch)
  assert.equal(findLastStartedEpisodeIndex(episodes, [
    { id: 42, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Ayda!.S01E05.AVC.mkv", episode_number: 5, torrent_hash: "b11b7830700366f2fcac07e3b8333b47114fba4e", is_online: 1, current_time: 120, duration: 2400, progress: 5, watched_at: "2026-11-29 07:00:58" },
  ], movie, torrent), 4);

  // 3. Same torrent_hash takes precedence and selects the latest watched_at row inside this torrent
  assert.equal(findLastStartedEpisodeIndex(episodes, [
    { id: 10, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Ayda!.S01E01.1080.WEB-DL.x264.mkv", episode_number: 1, torrent_hash: "09533d429f5bac1039df12c45b871ffacc49eb84", is_online: 1, current_time: 500, duration: 2400, progress: 20, watched_at: "2026-12-01 07:00:00" },
    { id: 11, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Айда!.S01E03.1080.WEB-DL.x264.mkv", episode_number: 3, torrent_hash: "09533d429f5bac1039df12c45b871ffacc49eb84", is_online: 1, current_time: 15, duration: 2400, progress: 0.6, watched_at: "2026-12-02 07:00:00" },
    { id: 12, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Айда!.S01E06.AVC.mkv", episode_number: 6, torrent_hash: "otherhash", is_online: 1, current_time: 15, duration: 2400, progress: 0.6, watched_at: "2026-12-03 07:00:00" },
  ], movie, torrent), 2);

  // 4. Skips nonexistent episode (e.g. S02E01) and picks the next matching recent episode
  assert.equal(findLastStartedEpisodeIndex(episodes, [
    { id: 13, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Айда!.S02E01.1080p.mkv", episode_number: 1, torrent_hash: "09533d429f5bac1039df12c45b871ffacc49eb84", is_online: 1, current_time: 10, duration: 2400, progress: 0.4, watched_at: "2026-12-04 07:00:00" },
    { id: 14, tmdb_id: 318560, title: "Айда!", media_type: "tv", episode_name: "Айда!.S01E04.1080p.WEB-DL.x264.mkv", episode_number: 4, torrent_hash: "09533d429f5bac1039df12c45b871ffacc49eb84", is_online: 1, current_time: 100, duration: 2400, progress: 4.1, watched_at: "2026-12-03 07:00:00" },
  ], movie, torrent), 3);
});

test("TorrentCard hides episode toggle button when hideEpisodeToggle is true for TV", () => {
  const jsx = (type, props) => ({ type, props });
  const icon = (name) => () => ({ type: name, props: {} });
  const collectButtonTitles = (node, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { node.forEach((n) => collectButtonTitles(n, out)); return out; }
    if (node.type === "Focusable" && node.props?.title) out.push(node.props.title);
    collectButtonTitles(node.props?.children, out);
    return out;
  };
  const hasType = (node, target) => {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some((n) => hasType(n, target));
    return node.type === target || hasType(node.props?.children, target);
  };
  const { TorrentCard } = loadModule("src/components/modals/movie/TorrentCard.tsx", {
    react: { memo: (fn) => fn },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "@decky/ui": { Focusable: "Focusable" },
    "react-icons/fa": {
      FaPlay: icon("FaPlay"), FaDownload: icon("FaDownload"), FaList: icon("FaList"),
      FaSpinner: icon("FaSpinner"), FaMoon: icon("FaMoon"), FaStar: icon("FaStar"), FaRegStar: icon("FaRegStar"),
    },
    "../../../api": {},
    "../../MarqueeTitle": { MarqueeTitle: "MarqueeTitle" },
    "../../../i18n": { useI18n: () => ({ t: (k) => k }) },
    "./EpisodePicker": { EpisodePicker: "EpisodePicker" },
  });

  const baseProps = {
    torrent: { id: "t1", title: "Show S01", tracker: "bitru", size: "5 GB", seeds: 10, peers: 2, quality: "1080p", voice: "RU", magnet: "magnet:?xt=urn:btih:123" },
    idx: 0, isFocused: false, isTorTv: true, isExpanded: true, isCurrentStream: false, isCurrentDl: false,
    episodes: [], isEpLoading: false, streamingEpIdx: null, downloadingEpIdx: null, sortedTorrentsCount: 1,
    onFocus: () => {}, onToggleEpisodes: () => {}, onWatchOnlineMovie: () => {}, onDownloadTorrent: () => {},
    onDownloadMagicBlack: () => {}, onWatchEpisode: () => {}, onDownloadEpisode: () => {},
    onDownloadEpisodeMagicBlack: () => {}, onRetryEpisodes: () => {}, handleCardGamepad: () => {},
    handleEpisodeGamepad: () => {}, navigateToCard: () => false,
    isFavorite: true, canToggleFavorite: true, onToggleFavorite: () => {},
  };

  const compactTree = TorrentCard({ ...baseProps, hideEpisodeToggle: true });
  const compactTitles = collectButtonTitles(compactTree);
  assert.equal(compactTitles.includes("hideEpisodes"), false);
  assert.equal(compactTitles.includes("selectEpisode"), false);
  assert.deepEqual(compactTitles, ["download", "downloadSleepMagicBlack", "removeTorrentFavorite"]);
  assert.equal(hasType(compactTree, "EpisodePicker"), true);

  const normalTree = TorrentCard({ ...baseProps, hideEpisodeToggle: false });
  const normalTitles = collectButtonTitles(normalTree);
  assert.equal(normalTitles.includes("hideEpisodes"), true);
});
