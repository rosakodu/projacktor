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

function makeFakeElement(tagName = "DIV", classes = []) {
  const classSet = new Set(classes);
  const attrs = new Map();
  let focused = null;
  let ownerDoc = null;
  const children = [];
  const el = {
    tagName,
    style: {},
    children,
    isConnected: true,
    isContentEditable: false,
    classList: {
      add: (...list) => list.forEach((c) => classSet.add(c)),
      remove: (...list) => list.forEach((c) => classSet.delete(c)),
      contains: (c) => classSet.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    appendChild: (child) => {
      child._parent = el;
      child.ownerDocument = ownerDoc;
      children.push(child);
      return child;
    },
    contains: (node) => {
      if (!node) return false;
      if (node === el) return true;
      return children.some((c) => c.contains(node));
    },
    querySelectorAll: (selector) => {
      const selectors = selector.split(",").map((s) => s.trim());
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          const matches = selectors.some((sel) => {
            if (sel === "[data-error-overlay]") return child.getAttribute("data-error-overlay") !== null;
            if (sel === "[tabindex]" || sel === "[tabindex='0']" || sel === '[tabindex="0"]') return child.getAttribute("tabindex") !== null;
            if (sel.includes(" ")) {
              const [parentSel, childSel] = sel.split(/\s+/);
              const parentCls = parentSel.replace(/^\./, "");
              const childCls = childSel.replace(/^\./, "");
              let p = child._parent;
              let hasParent = false;
              while (p) { if (p.classList.contains(parentCls)) { hasParent = true; break; } p = p._parent; }
              return hasParent && child.classList.contains(childCls);
            }
            if (sel.startsWith(".")) return child.classList.contains(sel.slice(1));
            return child.tagName.toLowerCase() === sel.toLowerCase();
          });
          if (matches) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    querySelector: (selector) => el.querySelectorAll(selector)[0] || null,
    focus: () => { if (ownerDoc) ownerDoc.activeElement = el; },
    click: () => { el.clicked = (el.clicked || 0) + 1; },
    get ownerDocument() { return ownerDoc; },
    set ownerDocument(d) {
      ownerDoc = d;
      children.forEach((c) => { c.ownerDocument = d; });
    },
  };
  return el;
}

function makeFakeDocument(root) {
  const doc = {
    body: makeFakeElement("BODY"),
    activeElement: null,
    querySelectorAll: (s) => root.querySelectorAll(s),
    querySelector: (s) => root.querySelector(s),
  };
  doc.activeElement = doc.body;
  root.ownerDocument = doc;
  return doc;
}

function makeEvent(init) {
  let stopped = false;
  return {
    key: init.key || "",
    code: init.code || "",
    shiftKey: !!init.shiftKey,
    ctrlKey: !!init.ctrlKey,
    altKey: !!init.altKey,
    metaKey: !!init.metaKey,
    repeat: !!init.repeat,
    target: init.target || null,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { stopped = true; },
    stopImmediatePropagation() { stopped = true; },
    get stopped() { return stopped; },
  };
}

function buildContext() {
  const container = makeFakeElement("DIV", ["projacktor-player-fullscreen"]);
  const bar = makeFakeElement("DIV", ["projacktor-player-controls-bar"]);
  const rewindBtn = makeFakeElement("DIV", ["ds-btn"]);
  const playBtn = makeFakeElement("DIV", ["ds-btn", "ds-btn--primary"]);
  const subBtn = makeFakeElement("DIV", ["ds-btn"]);
  const audioBtn = makeFakeElement("DIV", ["ds-btn"]);
  bar.appendChild(rewindBtn);
  bar.appendChild(playBtn);
  bar.appendChild(subBtn);
  bar.appendChild(audioBtn);
  container.appendChild(bar);
  const doc = makeFakeDocument(container);
  doc.activeElement = playBtn;
  playBtn.classList.add("gpfocus");

  const calls = [];
  const actions = loadModule("src/hooks/playerInputActions.ts", {
    "../runtime/activeDoc": {
      getActiveDocument: () => doc,
      isOverlayActiveOrRecent: () => false,
    },
    "../runtime/haptics": { triggerHaptic: (...a) => calls.push(["haptic", ...a]) },
  }, { document: doc, setTimeout: (fn) => fn() });

  const {
    createPlayerKeyboardHandler,
    isRecentKeyboardArrow,
    markVgpOkButtonAt,
    isRecentVgpOkButton,
  } = loadModule("src/hooks/playerKeyboard.ts", {
    "../runtime/activeDoc": { getActiveDocument: () => doc },
    "../runtime/haptics": { triggerHaptic: (...a) => calls.push(["haptic", ...a]) },
    "./playerInputActions": actions,
  }, { document: doc, setTimeout: (fn) => fn() });

  const ctx = {
    containerRef: { current: container },
    playBtnRef: { current: playBtn },
    subtitleBtnRef: { current: subBtn },
    audioBtnRef: { current: audioBtn },
    showControlsRef: { current: true },
    showAudioMenuRef: { current: false },
    showSubtitleMenuRef: { current: false },
    setShowAudioMenu: (v) => { ctx.showAudioMenuRef.current = v; calls.push(["setAudioMenu", v]); },
    setShowSubtitleMenu: (v) => { ctx.showSubtitleMenuRef.current = v; calls.push(["setSubMenu", v]); },
    setShowControls: (v) => { ctx.showControlsRef.current = v; calls.push(["setControls", v]); },
    closeModalRef: { current: () => calls.push(["closeModal"]) },
    audioTracksRef: { current: [{ index: 1, title: "RU" }, { index: 2, title: "EN" }] },
    subtitleTracksRef: { current: [{ index: 0, title: "RU", supported: true }] },
    activeAudioMenuIdxRef: { current: 1 },
    activeSubMenuIdxRef: { current: 0 },
    toggleAudioMenu: () => { ctx.showAudioMenuRef.current = !ctx.showAudioMenuRef.current; calls.push(["toggleAudio"]); },
    toggleSubtitleMenu: () => { ctx.showSubtitleMenuRef.current = !ctx.showSubtitleMenuRef.current; calls.push(["toggleSub"]); },
    selectAudioTrack: (idx) => calls.push(["selectAudio", idx]),
    selectSubtitleTrack: (idx) => calls.push(["selectSub", idx]),
    resetControlsTimer: () => calls.push(["resetTimer"]),
    toggleControls: () => { ctx.showControlsRef.current = !ctx.showControlsRef.current; calls.push(["toggleControls"]); },
    endScreenActionRef: { current: null },
    seekRelative: (delta, step) => calls.push(["seek", delta, step]),
    seekTo: (sec) => calls.push(["seekTo", sec]),
    changeVolume: (delta) => calls.push(["vol", delta]),
    toggleMute: () => calls.push(["mute"]),
    changePlaybackRate: (delta) => calls.push(["speed", delta]),
    resetPlaybackRate: () => calls.push(["speedReset"]),
    togglePlay: () => calls.push(["togglePlay"]),
    toggleFullscreen: () => calls.push(["fullscreen"]),
    restoreControlsFocus: () => calls.push(["restoreFocus"]),
    handleMenuDirection: (dir, key) => calls.push(["menuDir", dir, key]),
    applyZoomStep: (step) => calls.push(["zoom", step]),
    resetZoom: () => calls.push(["zoomReset"]),
    onPlayNext: () => calls.push(["nextEp"]),
    onPlayPrevious: () => calls.push(["prevEp"]),
  };

  return {
    handler: createPlayerKeyboardHandler(ctx),
    actions,
    isRecentKeyboardArrow,
    markVgpOkButtonAt,
    isRecentVgpOkButton,
    ctx,
    doc,
    container,
    rewindBtn,
    playBtn,
    subBtn,
    audioBtn,
    calls,
  };
}

test("MPV/VLC keyboard shortcuts work across EN/RU layouts and modifiers", () => {
  const { handler, calls } = buildContext();

  // Seek ±5s, ±1s (Shift), ±30s (Ctrl), ±10s (J/L)
  handler(makeEvent({ code: "ArrowLeft", key: "ArrowLeft" }));
  handler(makeEvent({ code: "ArrowRight", key: "ArrowRight" }));
  handler(makeEvent({ code: "ArrowLeft", key: "ArrowLeft", shiftKey: true }));
  handler(makeEvent({ code: "ArrowRight", key: "ArrowRight", ctrlKey: true }));
  handler(makeEvent({ code: "KeyJ", key: "о" }));
  handler(makeEvent({ code: "KeyL", key: "д" }));
  handler(makeEvent({ code: "Home", key: "Home" }));

  // Volume, Mute, Speed, Fullscreen, Subtitles/Audio on RU layout
  handler(makeEvent({ code: "ArrowUp", key: "ArrowUp" }));
  handler(makeEvent({ code: "ArrowDown", key: "ArrowDown" }));
  handler(makeEvent({ code: "KeyM", key: "ь" }));
  handler(makeEvent({ code: "KeyF", key: "а" }));
  handler(makeEvent({ code: "BracketLeft", key: "х" }));
  handler(makeEvent({ code: "BracketRight", key: "ъ" }));
  handler(makeEvent({ code: "Backslash", key: "\\" }));
  handler(makeEvent({ code: "KeyV", key: "м" }));
  handler(makeEvent({ code: "KeyB", key: "и" }));
  handler(makeEvent({ code: "KeyP", key: "з" }));
  handler(makeEvent({ code: "KeyN", key: "Т", shiftKey: true }));
  handler(makeEvent({ code: "Comma", key: "Б", shiftKey: true }));

  assert.deepEqual(calls.filter(([name]) => name !== "haptic" && name !== "setControls" && name !== "resetTimer"), [
    ["seek", -5, 5],
    ["seek", 5, 5],
    ["seek", -1, 1],
    ["seek", 30, 30],
    ["seek", -10, 10],
    ["seek", 10, 10],
    ["seekTo", 0],
    ["vol", 0.05],
    ["vol", -0.05],
    ["mute"],
    ["fullscreen"],
    ["speed", -0.25],
    ["speed", 0.25],
    ["speedReset"],
    ["toggleSub"],
    ["toggleAudio"],
    ["togglePlay"],
    ["nextEp"],
    ["prevEp"],
  ]);
});

test("Space always toggles play, Tab cycles buttons, Enter activates focused button", () => {
  const { handler, doc, rewindBtn, playBtn, subBtn, calls } = buildContext();

  // Tab moves focus from playBtn -> subBtn -> audioBtn -> rewindBtn
  handler(makeEvent({ code: "Tab", key: "Tab" }));
  assert.equal(doc.activeElement, subBtn);
  handler(makeEvent({ code: "Tab", key: "Tab", shiftKey: true }));
  assert.equal(doc.activeElement, playBtn);
  handler(makeEvent({ code: "Tab", key: "Tab", shiftKey: true }));
  assert.equal(doc.activeElement, rewindBtn);

  // Space still toggles playback even when rewindBtn is focused
  handler(makeEvent({ code: "Space", key: " " }));
  assert.ok(calls.some(([c]) => c === "togglePlay"));

  // Enter clicks the focused rewindBtn instead of toggling play
  const beforeClicks = rewindBtn.clicked || 0;
  handler(makeEvent({ code: "Enter", key: "Enter" }));
  assert.equal(rewindBtn.clicked, beforeClicks + 1);
});

test("Repeat toggle events, Alt/Meta shortcuts, inputs, and duplicate event dispatches are ignored", () => {
  const { handler, calls } = buildContext();

  const evSpace = makeEvent({ code: "Space", key: " " });
  handler(evSpace);
  handler(evSpace); // same Event object dispatched twice
  handler(makeEvent({ code: "Space", key: " ", repeat: true }));
  handler(makeEvent({ code: "KeyF", key: "f", altKey: true }));
  handler(makeEvent({ code: "KeyM", key: "m", metaKey: true }));
  handler(makeEvent({ code: "KeyK", key: "k", target: { tagName: "INPUT" } }));

  const toggles = calls.filter(([c]) => c === "togglePlay");
  assert.equal(toggles.length, 1);
  assert.equal(calls.some(([c]) => c === "fullscreen" || c === "mute"), false);
});

test("Track menu blocks left/right seek and navigates with arrows and Escape", () => {
  const { handler, ctx, calls } = buildContext();
  ctx.showAudioMenuRef.current = true;

  handler(makeEvent({ code: "ArrowLeft", key: "ArrowLeft" }));
  handler(makeEvent({ code: "ArrowDown", key: "ArrowDown" }));
  handler(makeEvent({ code: "Enter", key: "Enter" }));
  handler(makeEvent({ code: "Escape", key: "Escape" }));

  assert.equal(calls.some(([c]) => c === "seek"), false);
  assert.ok(calls.some(([c, d, k]) => c === "menuDir" && d === "down" && k === "audio"));
  assert.ok(calls.some(([c, idx]) => c === "selectAudio" && idx === 2));
  assert.ok(calls.some(([c, v]) => c === "setAudioMenu" && v === false));
});

test("usePlayerFocusVolume toggles mute preserving previous volume and clamps playback rate", () => {
  const slots = [];
  let index = 0;
  const react = {
    useRef: (init) => (slots[index++] ??= { current: init }),
    useState: (init) => {
      const slot = index++;
      slots[slot] ??= { value: typeof init === "function" ? init() : init };
      return [slots[slot].value, (v) => { slots[slot].value = typeof v === "function" ? v(slots[slot].value) : v; }];
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const fakeVideo = { volume: 1, playbackRate: 1 };
  const playBtn = makeFakeElement("DIV");
  const { usePlayerFocusVolume } = loadModule("src/components/player/usePlayerFocusVolume.ts", {
    react,
    "../../runtime/activeDoc": { getActiveDocument: () => null },
    "../../runtime/haptics": { triggerHaptic: () => {} },
    "./playerPrefs": { loadMediaPlayerPrefs: () => ({}), saveMediaPlayerPrefs: () => {} },
  }, { window: { setTimeout: () => 1, clearTimeout: () => {} }, setTimeout: () => 1, clearTimeout: () => {} });

  const render = () => {
    index = 0;
    return usePlayerFocusVolume({
      containerRef: { current: makeFakeElement("DIV") },
      videoRef: { current: fakeVideo },
      playBtnRef: { current: playBtn },
    });
  };

  render().changeVolume(-0.35);
  assert.equal(render().volume, 0.65);
  assert.equal(fakeVideo.volume, 0.65);

  render().toggleMute();
  assert.equal(render().volume, 0);
  assert.equal(fakeVideo.volume, 0);

  render().toggleMute();
  assert.equal(render().volume, 0.65);
  assert.equal(fakeVideo.volume, 0.65);

  render().changePlaybackRate(0.25);
  assert.equal(render().playbackRate, 1.25);
  assert.equal(fakeVideo.playbackRate, 1.25);

  for (let i = 0; i < 6; i++) render().changePlaybackRate(0.25);
  assert.equal(render().playbackRate, 2.0);
  render().resetPlaybackRate();
  assert.equal(render().playbackRate, 1);
  assert.equal(fakeVideo.playbackRate, 1);
});

test("Arrow keys mark recent keyboard arrow window to prevent Steam vgp_direction duplication", () => {
  const { handler, isRecentKeyboardArrow } = buildContext();
  assert.equal(isRecentKeyboardArrow(150, Date.now() + 500), false);
  handler(makeEvent({ code: "ArrowDown", key: "ArrowDown" }));
  assert.equal(isRecentKeyboardArrow(150), true);
  assert.equal(isRecentKeyboardArrow(150, Date.now() + 200), false);
});

test("Enter ignores trailing keydown when Steam vgp_onbuttondown already activated a control", () => {
  const { handler, markVgpOkButtonAt, isRecentVgpOkButton, doc, rewindBtn } = buildContext();
  let clicks = 0;
  rewindBtn.click = () => { clicks += 1; };
  doc.activeElement = rewindBtn;

  markVgpOkButtonAt();
  assert.equal(isRecentVgpOkButton(80), true);
  assert.equal(isRecentVgpOkButton(80, Date.now() + 200), false);
  handler(makeEvent({ code: "Enter", key: "Enter" }));
  assert.equal(clicks, 0);

  const fresh = buildContext();
  let freshClicks = 0;
  fresh.rewindBtn.click = () => { freshClicks += 1; };
  fresh.doc.activeElement = fresh.rewindBtn;
  fresh.handler(makeEvent({ code: "Enter", key: "Enter" }));
  assert.equal(freshClicks, 1);
});

test("PlayerErrorOverlay navigates between Retry and Close with arrows/Enter and isolates gamepad A", () => {
  const { handler, actions, ctx, doc, container, playBtn, calls } = buildContext();
  const overlay = makeFakeElement("DIV");
  overlay.setAttribute("data-error-overlay", "true");
  const retryBtn = makeFakeElement("DIV", ["ds-btn", "ds-btn--primary"]);
  retryBtn.setAttribute("tabindex", "0");
  const closeBtn = makeFakeElement("DIV", ["ds-btn"]);
  closeBtn.setAttribute("tabindex", "0");
  overlay.appendChild(retryBtn);
  overlay.appendChild(closeBtn);
  container.appendChild(overlay);
  overlay.ownerDocument = doc;

  // Simulate initial focus on Retry + reverted focus shift from Steam vgp_direction before ArrowRight
  doc.activeElement = closeBtn;
  ctx.revertRecentFocusShift = () => { doc.activeElement = retryBtn; };
  handler(makeEvent({ code: "ArrowRight", key: "ArrowRight" }));
  assert.equal(doc.activeElement, closeBtn);
  assert.equal(calls.some(([c]) => c === "seek"), false);

  // ArrowUp/ArrowDown do not leak to volume changes on error overlay
  ctx.revertRecentFocusShift = undefined;
  handler(makeEvent({ code: "ArrowDown", key: "ArrowDown" }));
  assert.equal(calls.some(([c]) => c === "vol"), false);

  // ArrowLeft moves back to Retry and Enter clicks Retry
  handler(makeEvent({ code: "ArrowLeft", key: "ArrowLeft" }));
  assert.equal(doc.activeElement, retryBtn);
  handler(makeEvent({ code: "Enter", key: "Enter" }));
  assert.equal(retryBtn.clicked, 1);

  // Gamepad A while controls are hidden must not togglePlay; clicks Retry if focus is outside overlay
  ctx.showControlsRef.current = false;
  doc.activeElement = playBtn;
  actions.handlePlayerActivate(ctx, () => calls.push(["togglePlay"]));
  assert.equal(calls.some(([c]) => c === "togglePlay"), false);
  assert.equal(retryBtn.clicked, 2);

  // Gamepad A when Close is already focused delegates to Focusable.onActivate without double-click or togglePlay
  doc.activeElement = closeBtn;
  actions.handlePlayerActivate(ctx, () => calls.push(["togglePlay"]));
  assert.equal(calls.some(([c]) => c === "togglePlay"), false);
  assert.equal(closeBtn.clicked || 0, 0);

  // Escape closes player
  handler(makeEvent({ code: "Escape", key: "Escape" }));
  assert.ok(calls.some(([c]) => c === "closeModal"));
});

test("Player components suppress Steam native focus rings to avoid ghost outlines", () => {
  const playerStyles = readFileSync("src/styles/player.ts", "utf8");
  assert.ok(playerStyles.includes("body:has(.projacktor-player-fullscreen) [class*=\"_1wPplsegQqCoe06wXPhzKT\"]"));
  for (const file of [
    "src/components/PlayerModal.tsx",
    "src/components/player/PlayerControls.tsx",
    "src/components/player/PlayerButtonBar.tsx",
    "src/components/player/TrackSelectionMenu.tsx",
    "src/components/player/NextEpisodeOverlay.tsx",
    "src/components/player/PlayerErrorOverlay.tsx",
  ]) {
    const src = readFileSync(file, "utf8");
    assert.equal(src.includes("noFocusRing={isFocusDisabled}"), false, `${file} must not enable native focus rings`);
    assert.ok(src.includes("noFocusRing"), `${file} must pass noFocusRing`);
  }
});
