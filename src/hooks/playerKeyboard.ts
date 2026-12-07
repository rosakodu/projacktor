import type { RefObject } from "react";
import { getActiveDocument } from "../runtime/activeDoc";
import { triggerHaptic } from "../runtime/haptics";
import {
  handlePlayerActivate,
  handlePlayerBack,
  handlePlayerToggleControls,
  type PlayerInputActionContext,
} from "./playerInputActions";

export interface PlayerKeyboardContext extends PlayerInputActionContext {
  endScreenActionRef?: RefObject<(() => void) | null>;
  seekRelative: (delta: number, step?: number) => void;
  seekTo?: (sec: number) => void;
  changeVolume: (delta: number) => void;
  toggleMute?: () => void;
  changePlaybackRate?: (delta: number) => void;
  resetPlaybackRate?: () => void;
  togglePlay: () => void;
  toggleFullscreen?: () => void;
  restoreControlsFocus?: () => void;
  revertRecentFocusShift?: (windowMs?: number) => void;
  focusControl?: (el: HTMLElement) => void;
  handleMenuDirection: (dir: "up" | "down", menuKey: "sub" | "audio") => void;
  applyZoomStep: (step: number) => void;
  resetZoom: () => void;
  onPlayNext?: () => void;
  onPlayPrevious?: () => void;
}

const handledKeyboardEvents = new WeakSet<Event>();
let lastKeyboardArrowAt = 0;
let lastVgpOkButtonAt = 0;

/** Marks a keyboard arrow keydown so Steam's translated vgp_direction does not duplicate it. */
export function markKeyboardArrowAt(now = Date.now()): void {
  lastKeyboardArrowAt = now;
}

/** Returns true when a keyboard arrow was pressed within the given window in milliseconds. */
export function isRecentKeyboardArrow(windowMs = 150, now = Date.now()): boolean {
  return now - lastKeyboardArrowAt < windowMs;
}

/** Marks an interactive control vgp_onbuttondown (OK/A) so trailing Enter keydown does not double-activate. */
export function markVgpOkButtonAt(now = Date.now()): void {
  lastVgpOkButtonAt = now;
}

/** Returns true when an interactive control handled vgp_onbuttondown within the given window in milliseconds. */
export function isRecentVgpOkButton(windowMs = 80, now = Date.now()): boolean {
  return now - lastVgpOkButtonAt < windowMs;
}

function resolveKeyCode(e: KeyboardEvent): string {
  if (e.code) return e.code;
  const raw = e.key || "";
  const k = raw.length === 1 ? raw.toLowerCase() : raw;
  const map: Record<string, string> = {
    " ": "Space",
    Enter: "Enter",
    Escape: "Escape",
    Backspace: "Backspace",
    Tab: "Tab",
    ArrowLeft: "ArrowLeft",
    ArrowRight: "ArrowRight",
    ArrowUp: "ArrowUp",
    ArrowDown: "ArrowDown",
    PageUp: "PageUp",
    PageDown: "PageDown",
    Home: "Home",
    "-": "Minus",
    _: "Minus",
    "=": "Equal",
    "+": "Equal",
    "0": "Digit0",
    "[": "BracketLeft",
    "{": "BracketLeft",
    "]": "BracketRight",
    "}": "BracketRight",
    "\\": "Backslash",
    "|": "Backslash",
    ",": "Comma",
    "<": "Comma",
    ".": "Period",
    ">": "Period",
  };
  if (map[k]) return map[k];
  if (/^[a-z]$/.test(k)) return `Key${k.toUpperCase()}`;
  return raw;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = (el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable);
}

function stopEvent(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopPropagation();
  (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
}

function focusElement(el: HTMLElement, focusControl?: (target: HTMLElement) => void): void {
  if (focusControl) {
    focusControl(el);
    return;
  }
  const doc = getActiveDocument(el) || document;
  doc.querySelectorAll(".projacktor-player-fullscreen .gpfocus").forEach((item) => {
    if (item !== el) item.classList.remove("gpfocus");
  });
  el.focus();
  el.classList.add("gpfocus", "gpfocuswithin");
}

function getFocusableButtons(root: ParentNode | null | undefined): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(".ds-btn, button, [tabindex]")).filter((el) => {
    if (el.getAttribute("aria-disabled") === "true") return false;
    return el.getAttribute("tabindex") !== "-1" || el.classList.contains("ds-btn");
  });
}

function moveOverlayFocus(root: ParentNode | null | undefined, delta: -1 | 1, focusControl?: (el: HTMLElement) => void): boolean {
  const buttons = getFocusableButtons(root);
  if (buttons.length === 0) return false;
  const doc = getActiveDocument(buttons[0]) || document;
  const active = doc.activeElement as HTMLElement | null;
  let cur = buttons.findIndex((b) => b === active || (active ? b.contains(active) : false));
  if (cur === -1) cur = buttons.findIndex((b) => b.classList.contains("gpfocus"));
  const next = cur === -1 ? (delta === 1 ? 0 : buttons.length - 1) : (cur + delta + buttons.length) % buttons.length;
  focusElement(buttons[next], focusControl);
  return true;
}

function getFocusedInteractiveElement(ctx: PlayerKeyboardContext): HTMLElement | null {
  const doc = getActiveDocument(ctx.containerRef.current) || document;
  const active = doc?.activeElement as HTMLElement | null;
  if (active && active !== doc.body && ctx.containerRef.current?.contains(active) && active !== ctx.containerRef.current) {
    return active;
  }
  return (doc?.querySelector?.(".projacktor-player-fullscreen .gpfocus") as HTMLElement | null) || null;
}

function activateFocusedControl(ctx: PlayerKeyboardContext): void {
  const focused = getFocusedInteractiveElement(ctx);
  if (ctx.subtitleBtnRef.current && (ctx.subtitleBtnRef.current === focused || ctx.subtitleBtnRef.current.contains(focused as Node))) {
    ctx.toggleSubtitleMenu();
    return;
  }
  if (ctx.audioBtnRef.current && (ctx.audioBtnRef.current === focused || ctx.audioBtnRef.current.contains(focused as Node))) {
    ctx.toggleAudioMenu();
    return;
  }
  if (
    focused &&
    focused !== ctx.playBtnRef.current &&
    !ctx.playBtnRef.current?.contains(focused) &&
    focused !== ctx.containerRef.current &&
    !focused.classList.contains("projacktor-player-fullscreen")
  ) {
    focused.click();
    return;
  }
  ctx.togglePlay();
}

/** Creates a keydown listener modeled on MPV/VLC desktop player shortcuts. */
export function createPlayerKeyboardHandler(ctx: PlayerKeyboardContext) {
  let arrowHoldStartAt = 0;
  let arrowHoldDir: -1 | 0 | 1 = 0;
  let arrowLastAt = 0;

  return function handlePlayerKeyDown(e: KeyboardEvent): void {
    if (handledKeyboardEvents.has(e)) return;
    if (e.altKey || e.metaKey || isEditableTarget(e.target)) return;
    handledKeyboardEvents.add(e);

    const code = resolveKeyCode(e);
    const container = ctx.containerRef.current;

    if (ctx.endScreenActionRef?.current) {
      if (code === "Escape" || code === "Backspace") {
        stopEvent(e);
        if (!e.repeat) handlePlayerBack(ctx);
        return;
      }
      if (code === "Enter" || code === "Space") {
        stopEvent(e);
        if (!e.repeat && !(code === "Enter" && isRecentVgpOkButton(80))) {
          ctx.endScreenActionRef.current();
        }
        return;
      }
      if (code === "Tab" || code === "ArrowLeft" || code === "ArrowRight") {
        if (code !== "Tab") {
          markKeyboardArrowAt();
          ctx.revertRecentFocusShift?.(45);
        }
        stopEvent(e);
        const delta: -1 | 1 = code === "ArrowLeft" || (code === "Tab" && e.shiftKey) ? -1 : 1;
        moveOverlayFocus(container, delta, ctx.focusControl);
        return;
      }
      return;
    }

    const errorOverlay = container?.querySelector("[data-error-overlay]") || null;
    if (errorOverlay) {
      if (code === "Escape" || code === "Backspace") {
        stopEvent(e);
        if (!e.repeat) handlePlayerBack(ctx);
        return;
      }
      if (code === "Tab" || code === "ArrowLeft" || code === "ArrowRight") {
        if (code !== "Tab") {
          markKeyboardArrowAt();
          ctx.revertRecentFocusShift?.(45);
        }
        stopEvent(e);
        const delta: -1 | 1 = code === "ArrowLeft" || (code === "Tab" && e.shiftKey) ? -1 : 1;
        moveOverlayFocus(errorOverlay, delta, ctx.focusControl);
        return;
      }
      if (code === "ArrowUp" || code === "ArrowDown") {
        markKeyboardArrowAt();
        stopEvent(e);
        return;
      }
      if (code === "Enter" || code === "Space") {
        stopEvent(e);
        if (!e.repeat && !(code === "Enter" && isRecentVgpOkButton(80))) {
          const buttons = getFocusableButtons(errorOverlay);
          const active = getFocusedInteractiveElement(ctx);
          const target = buttons.find((b) => b === active || (active ? b.contains(active) : false)) || buttons[0];
          target?.click();
        }
        return;
      }
      return;
    }

    const isQuietKey =
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "KeyM" ||
      code === "KeyF" ||
      code === "KeyH" ||
      code === "KeyI" ||
      code === "BracketLeft" ||
      code === "BracketRight" ||
      code === "Backslash" ||
      code === "Minus" ||
      code === "NumpadSubtract" ||
      code === "Equal" ||
      code === "NumpadAdd" ||
      code === "Digit0" ||
      code === "Numpad0";

    if (!isQuietKey) {
      ctx.setShowControls(true);
      ctx.resetControlsTimer();
    } else if (ctx.showControlsRef.current) {
      ctx.resetControlsTimer();
    }

    const menuOpen = Boolean(ctx.showAudioMenuRef.current || ctx.showSubtitleMenuRef.current);

    if (code === "Escape" || code === "Backspace") {
      stopEvent(e);
      if (!e.repeat) handlePlayerBack(ctx);
      return;
    }

    if (code === "Tab") {
      stopEvent(e);
      const delta: -1 | 1 = e.shiftKey ? -1 : 1;
      if (ctx.showAudioMenuRef.current) {
        ctx.handleMenuDirection(delta === 1 ? "down" : "up", "audio");
        return;
      }
      if (ctx.showSubtitleMenuRef.current) {
        ctx.handleMenuDirection(delta === 1 ? "down" : "up", "sub");
        return;
      }
      const bar = container?.querySelector(".projacktor-player-controls-bar");
      if (!ctx.showControlsRef.current) {
        ctx.setShowControls(true);
        ctx.resetControlsTimer();
        setTimeout(() => moveOverlayFocus(container?.querySelector(".projacktor-player-controls-bar"), delta, ctx.focusControl), 30);
        return;
      }
      moveOverlayFocus(bar, delta, ctx.focusControl);
      return;
    }

    if (code === "ArrowUp" || code === "ArrowDown") {
      markKeyboardArrowAt();
      stopEvent(e);
      const dir = code === "ArrowUp" ? "up" : "down";
      if (ctx.showAudioMenuRef.current) {
        ctx.handleMenuDirection(dir, "audio");
        ctx.setShowControls(true);
        ctx.resetControlsTimer();
        return;
      }
      if (ctx.showSubtitleMenuRef.current) {
        ctx.handleMenuDirection(dir, "sub");
        ctx.setShowControls(true);
        ctx.resetControlsTimer();
        return;
      }
      ctx.changeVolume(dir === "up" ? 0.05 : -0.05);
      return;
    }

    if (code === "ArrowLeft" || code === "ArrowRight") {
      markKeyboardArrowAt();
      stopEvent(e);
      if (menuOpen) return;
      ctx.revertRecentFocusShift?.(45);
      const sign: -1 | 1 = code === "ArrowLeft" ? -1 : 1;
      const now = Date.now();
      if (!e.repeat || arrowHoldDir !== sign || now - arrowLastAt > 450) {
        arrowHoldStartAt = now;
        arrowHoldDir = sign;
      }
      arrowLastAt = now;
      const heldMs = now - arrowHoldStartAt;
      const baseStep = e.ctrlKey ? 30 : e.shiftKey ? 1 : 5;
      const step = e.repeat && !e.ctrlKey && !e.shiftKey
        ? (heldMs >= 2000 ? 30 : heldMs >= 600 ? 15 : 5)
        : baseStep;
      ctx.seekRelative(sign * step, step);
      triggerHaptic("light", sign < 0 ? "left" : "right");
      return;
    }

    if (code === "KeyJ" || code === "KeyL") {
      stopEvent(e);
      if (menuOpen) return;
      const sign = code === "KeyJ" ? -1 : 1;
      ctx.seekRelative(sign * 10, 10);
      triggerHaptic("medium", sign < 0 ? "left" : "right");
      return;
    }

    if (code === "PageUp" || code === "PageDown") {
      stopEvent(e);
      if (e.shiftKey) {
        if (!e.repeat) {
          if (code === "PageUp") ctx.onPlayPrevious?.();
          else ctx.onPlayNext?.();
        }
        return;
      }
      if (menuOpen) return;
      const sign = code === "PageUp" ? -1 : 1;
      ctx.seekRelative(sign * 10, 10);
      triggerHaptic("medium", sign < 0 ? "left" : "right");
      return;
    }

    if (code === "Home") {
      stopEvent(e);
      if (!e.repeat && !menuOpen) ctx.seekTo?.(0);
      return;
    }

    if (code === "Space") {
      stopEvent(e);
      if (e.repeat) return;
      if (menuOpen) handlePlayerActivate(ctx, ctx.togglePlay);
      else ctx.togglePlay();
      return;
    }

    if (code === "Enter") {
      stopEvent(e);
      if (e.repeat || isRecentVgpOkButton(80)) return;
      if (menuOpen) handlePlayerActivate(ctx, ctx.togglePlay);
      else activateFocusedControl(ctx);
      return;
    }

    if (code === "KeyK" || (code === "KeyP" && !e.shiftKey)) {
      stopEvent(e);
      if (!e.repeat) ctx.togglePlay();
      return;
    }

    if ((code === "Comma" && e.shiftKey) || (code === "KeyP" && e.shiftKey)) {
      stopEvent(e);
      if (!e.repeat) ctx.onPlayPrevious?.();
      return;
    }

    if ((code === "Period" && e.shiftKey) || (code === "KeyN" && e.shiftKey)) {
      stopEvent(e);
      if (!e.repeat) ctx.onPlayNext?.();
      return;
    }

    if (code === "KeyM") {
      stopEvent(e);
      if (!e.repeat) ctx.toggleMute?.();
      return;
    }

    if (code === "KeyF") {
      stopEvent(e);
      if (!e.repeat) ctx.toggleFullscreen?.();
      return;
    }

    if (code === "KeyH" || code === "KeyI") {
      stopEvent(e);
      if (!e.repeat) handlePlayerToggleControls(ctx);
      return;
    }

    if (code === "KeyC" || code === "KeyX" || code === "KeyV") {
      stopEvent(e);
      if (!e.repeat) ctx.toggleSubtitleMenu();
      return;
    }

    if (code === "KeyY" || code === "KeyA" || code === "KeyB") {
      stopEvent(e);
      if (!e.repeat) ctx.toggleAudioMenu();
      return;
    }

    if (code === "BracketLeft" || code === "BracketRight") {
      stopEvent(e);
      ctx.changePlaybackRate?.(code === "BracketLeft" ? -0.25 : 0.25);
      return;
    }

    if (code === "Backslash") {
      stopEvent(e);
      if (!e.repeat) ctx.resetPlaybackRate?.();
      return;
    }

    if (code === "Minus" || code === "NumpadSubtract" || e.key === "-" || e.key === "_") {
      stopEvent(e);
      ctx.applyZoomStep(-0.01);
      return;
    }

    if (code === "Equal" || code === "NumpadAdd" || e.key === "+" || e.key === "=") {
      stopEvent(e);
      ctx.applyZoomStep(+0.01);
      return;
    }

    if (code === "Digit0" || code === "Numpad0" || e.key === "0") {
      stopEvent(e);
      if (!e.repeat) ctx.resetZoom();
    }
  };
}
