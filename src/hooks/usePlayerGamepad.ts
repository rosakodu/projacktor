import { useEffect, RefObject } from "react";
import { RawButton, subscribeControllerInput } from "../runtime/controllerInput";
import { getActiveDocument, getActiveWindow } from "../runtime/activeDoc";
import { AudioTrack, SubtitleTrack } from "../components/player/types";
import { triggerHaptic } from "../runtime/haptics";
import type { UsePlayerZoomReturn } from "../components/player/usePlayerZoom";
import {
  handlePlayerActivate,
  handlePlayerBack,
  handlePlayerToggleControls,
  isRecentErrorOverlayAction,
  type PlayerInputActionContext,
} from "./playerInputActions";
import {
  createPlayerKeyboardHandler,
  isRecentKeyboardArrow,
  isRecentVgpOkButton,
  markVgpOkButtonAt,
} from "./playerKeyboard";

interface UsePlayerGamepadParams {
  containerRef: RefObject<HTMLDivElement | null>;
  playBtnRef: RefObject<HTMLDivElement | null>;
  subtitleBtnRef: RefObject<HTMLDivElement | null>;
  audioBtnRef: RefObject<HTMLDivElement | null>;
  showControlsRef: RefObject<boolean | null | undefined> | { current: boolean };
  showAudioMenuRef: RefObject<boolean | null | undefined> | { current: boolean };
  showSubtitleMenuRef: RefObject<boolean | null | undefined> | { current: boolean };
  setShowAudioMenu: (show: boolean) => void;
  setShowSubtitleMenu: (show: boolean) => void;
  setShowControls: (show: boolean) => void;
  closeModalRef: RefObject<(() => void) | undefined>;
  endScreenActionRef?: RefObject<(() => void) | null>;
  audioTracksRef: RefObject<AudioTrack[] | null | undefined> | { current: AudioTrack[] };
  subtitleTracksRef: RefObject<SubtitleTrack[] | null | undefined> | { current: SubtitleTrack[] };
  activeAudioMenuIdxRef: RefObject<number | null | undefined> | { current: number };
  activeSubMenuIdxRef: RefObject<number | null | undefined> | { current: number };
  togglePlay: () => void;
  toggleAudioMenu: () => void;
  toggleSubtitleMenu: () => void;
  selectAudioTrack: (trackIndex: number) => void;
  selectSubtitleTrack: (trackIndex: number | string | null) => void;
  seekRelative: (delta: number, step?: number) => void;
  seekTo?: (sec: number) => void;
  commitPendingSeek?: () => void;
  changeVolume: (delta: number) => void;
  toggleMute?: () => void;
  changePlaybackRate?: (delta: number) => void;
  resetPlaybackRate?: () => void;
  resetControlsTimer: () => void;
  toggleControls?: () => void;
  toggleFullscreen?: () => void;
  restoreControlsFocus?: () => void;
  revertRecentFocusShift?: (windowMs?: number) => void;
  getLastFocusShiftAt?: () => number;
  focusControl?: (el: HTMLElement) => void;
  handleMenuDirection: (dir: "up" | "down", menuKey: "sub" | "audio") => void;
  onPlayNext?: () => void;
  onPlayPrevious?: () => void;

  // Zoom controls can be passed as a single hook object
  zoom?: UsePlayerZoomReturn;

  // Or as legacy separate fields
  applyZoomStep?: (step: number) => void;
  resetZoom?: () => void;
  startZoomLoop?: () => void;
  stopZoomLoop?: () => void;
  l2HeldRef?: RefObject<boolean | null | undefined> | { current: boolean };
  r2HeldRef?: RefObject<boolean | null | undefined> | { current: boolean };
  l2PressStartRef?: RefObject<number | null | undefined> | { current: number };
  r2PressStartRef?: RefObject<number | null | undefined> | { current: number };
  zoomAnimFrameRef?: RefObject<number | null>;
  zoomHudTimerRef?: RefObject<number | null>;
  overlayReturnCooldownRef?: any;
}

export function usePlayerGamepad(props: UsePlayerGamepadParams) {
  const {
    containerRef,
    playBtnRef,
    subtitleBtnRef,
    audioBtnRef,
    showControlsRef,
    showAudioMenuRef,
    showSubtitleMenuRef,
    setShowAudioMenu,
    setShowSubtitleMenu,
    setShowControls,
    closeModalRef,
    endScreenActionRef,
    audioTracksRef,
    subtitleTracksRef,
    activeAudioMenuIdxRef,
    activeSubMenuIdxRef,
    togglePlay,
    toggleAudioMenu,
    toggleSubtitleMenu,
    selectAudioTrack,
    selectSubtitleTrack,
    seekRelative,
    seekTo,
    commitPendingSeek,
    changeVolume,
    toggleMute,
    changePlaybackRate,
    resetPlaybackRate,
    resetControlsTimer,
    toggleControls,
    toggleFullscreen,
    restoreControlsFocus,
    revertRecentFocusShift,
    getLastFocusShiftAt,
    focusControl,
    handleMenuDirection,
    onPlayNext,
    onPlayPrevious,
    zoom,
  } = props;

  const applyZoomStep = zoom?.applyZoomStep ?? props.applyZoomStep ?? (() => {});
  const resetZoom = zoom?.resetZoom ?? props.resetZoom ?? (() => {});
  const startZoomLoop = zoom?.startZoomLoop ?? props.startZoomLoop ?? (() => {});
  const stopZoomLoop = zoom?.stopZoomLoop ?? props.stopZoomLoop ?? (() => {});
  const l2HeldRef = zoom?.l2HeldRef ?? props.l2HeldRef ?? { current: false };
  const r2HeldRef = zoom?.r2HeldRef ?? props.r2HeldRef ?? { current: false };
  const l2PressStartRef = zoom?.l2PressStartRef ?? props.l2PressStartRef ?? { current: 0 };
  const r2PressStartRef = zoom?.r2PressStartRef ?? props.r2PressStartRef ?? { current: 0 };
  const zoomAnimFrameRef = zoom?.zoomAnimFrameRef ?? props.zoomAnimFrameRef;
  const zoomHudTimerRef = zoom?.zoomHudTimerRef ?? props.zoomHudTimerRef;
  useEffect(() => {
    let lastPointerX = -1;
    let lastPointerY = -1;
    const handleActivity = (e?: Event) => {
      if (e && (e.type === "mousemove" || e.type === "pointermove")) {
        const me = e as MouseEvent;
        if (typeof me.movementX === "number" && typeof me.movementY === "number" && me.movementX === 0 && me.movementY === 0) return;
        const curX = typeof me.clientX === "number" ? me.clientX : me.screenX;
        const curY = typeof me.clientY === "number" ? me.clientY : me.screenY;
        if (curX === lastPointerX && curY === lastPointerY) return;
        lastPointerX = curX;
        lastPointerY = curY;
      }
      resetControlsTimer();
    };

    let lastSeekAt = 0;
    let lastVolumeAt = 0;
    let lastToggleAt = 0;
    const errorFallbackTimers = new Set<number>();

    const scheduleErrorFallback = (fn: () => void, delayMs: number) => {
      const id = window.setTimeout(() => {
        errorFallbackTimers.delete(id);
        fn();
      }, delayMs);
      errorFallbackTimers.add(id);
    };

    const inputCtx: PlayerInputActionContext = {
      containerRef,
      playBtnRef,
      subtitleBtnRef,
      audioBtnRef,
      showControlsRef,
      showAudioMenuRef,
      showSubtitleMenuRef,
      setShowAudioMenu,
      setShowSubtitleMenu,
      setShowControls,
      closeModalRef,
      audioTracksRef,
      subtitleTracksRef,
      activeAudioMenuIdxRef,
      activeSubMenuIdxRef,
      toggleAudioMenu,
      toggleSubtitleMenu,
      selectAudioTrack,
      selectSubtitleTrack,
      resetControlsTimer,
      toggleControls,
    };

    // Прямая подписка на события геймпада Steam Deck
    const unController = subscribeControllerInput((e) => {
      if (endScreenActionRef?.current) {
        if (e.pressed && (e.button === RawButton.A || e.button === 0)) {
          endScreenActionRef.current();
        } else if (e.pressed && (e.button === RawButton.B || e.button === 1)) {
          handlePlayerBack(inputCtx);
        }
        return;
      }

      const errorOverlay = containerRef.current?.querySelector("[data-error-overlay]") as HTMLElement | null;
      if (errorOverlay) {
        if (!e.pressed) return;
        if (e.button === RawButton.B || e.button === 1) {
          handlePlayerBack(inputCtx);
          return;
        }
        if (e.button === RawButton.A || e.button === 0) {
          if (isRecentVgpOkButton(100) || isRecentErrorOverlayAction(100)) return;
          scheduleErrorFallback(() => {
            if (!errorOverlay.isConnected || isRecentErrorOverlayAction(100) || isRecentVgpOkButton(100)) return;
            const doc = getActiveDocument(errorOverlay) || document;
            const active = doc?.activeElement as HTMLElement | null;
            const buttons = Array.from(errorOverlay.querySelectorAll<HTMLElement>(".ds-btn, button, [tabindex]"))
              .filter((el) => el.getAttribute("tabindex") !== "-1");
            const target = buttons.find((b) => b === active || (active ? b.contains(active) : false)) || buttons[0];
            target?.click();
          }, 30);
          return;
        }
        const isLeft =
          e.button === RawButton.DPAD_LEFT ||
          e.button === RawButton.LEFTSTICK_LEFT ||
          e.button === RawButton.LEFTPAD_LEFT ||
          e.button === 7 ||
          e.button === 12 ||
          e.button === 22;
        const isRight =
          e.button === RawButton.DPAD_RIGHT ||
          e.button === RawButton.LEFTSTICK_RIGHT ||
          e.button === RawButton.LEFTPAD_RIGHT ||
          e.button === 5 ||
          e.button === 13 ||
          e.button === 23;
        if ((isLeft || isRight) && !isRecentKeyboardArrow(150)) {
          const doc = getActiveDocument(errorOverlay) || document;
          const beforeActive = doc?.activeElement as HTMLElement | null;
          const beforeShiftAt = getLastFocusShiftAt?.() ?? 0;
          const delta = isLeft ? -1 : 1;
          scheduleErrorFallback(() => {
            if (!errorOverlay.isConnected || isRecentKeyboardArrow(150)) return;
            const currentShiftAt = getLastFocusShiftAt?.() ?? 0;
            const currentActive = doc?.activeElement as HTMLElement | null;
            const nativeShifted = currentShiftAt > beforeShiftAt
              || (currentActive && currentActive !== beforeActive && errorOverlay.contains(currentActive));
            if (nativeShifted) return;
            const buttons = Array.from(errorOverlay.querySelectorAll<HTMLElement>(".ds-btn, button, [tabindex]"))
              .filter((el) => el.getAttribute("tabindex") !== "-1");
            if (buttons.length === 0) return;
            let cur = buttons.findIndex((b) => b === currentActive || (currentActive ? b.contains(currentActive) : false));
            if (cur === -1) cur = buttons.findIndex((b) => b.classList.contains("gpfocus"));
            const next = cur === -1 ? 0 : (cur + delta + buttons.length) % buttons.length;
            const targetBtn = buttons[next];
            if (!targetBtn) return;
            if (focusControl) focusControl(targetBtn);
            else targetBtn.focus();
          }, 25);
        }
        return;
      }
      // Плавный зум: одиночный клик L2/R2 = ровно 1%, зажатие = быстрый зум
      if (e.button === RawButton.L2 || e.button === 28) {
        if (e.pressed && !l2HeldRef.current) {
          (l2HeldRef as any).current = true;
          (l2PressStartRef as any).current = performance.now();
          applyZoomStep(-0.01);
          startZoomLoop();
        } else if (!e.pressed) {
          stopZoomLoop();
        }
        return;
      }

      if (e.button === RawButton.R2 || e.button === 29) {
        if (e.pressed && !r2HeldRef.current) {
          (r2HeldRef as any).current = true;
          (r2PressStartRef as any).current = performance.now();
          applyZoomStep(+0.01);
          startZoomLoop();
        } else if (!e.pressed) {
          stopZoomLoop();
        }
        return;
      }

      const now = Date.now();

      // Быстрые прыжки на бамперы (L1 / R1): мгновенный скачок на ±10 секунд
      if (e.button === RawButton.L1 || e.button === 30) {
        if (e.pressed) {
          if (now - lastSeekAt < 120) return;
          lastSeekAt = now;
          seekRelative(-10, 10);
          triggerHaptic("medium", "left");
          setShowControls(true);
          resetControlsTimer();
        } else {
          commitPendingSeek?.();
        }
        return;
      }

      if (e.button === RawButton.R1 || e.button === 31) {
        if (e.pressed) {
          if (now - lastSeekAt < 120) return;
          lastSeekAt = now;
          seekRelative(10, 10);
          triggerHaptic("medium", "right");
          setShowControls(true);
          resetControlsTimer();
        } else {
          commitPendingSeek?.();
        }
        return;
      }

      if (!e.pressed) return;

      // Кнопка R3 (41): сброс зума до 100%
      if (e.button === RawButton.R3 || e.button === 41) {
        resetZoom();
        return;
      }

      // Кнопка L3 (25): нажатие левого стика — мгновенное скрытие / переключение интерфейса плеера
      if (e.button === RawButton.L3 || e.button === 25) {
        handlePlayerToggleControls(inputCtx);
        return;
      }

      // Кнопка A (0): Воспроизведение / Пауза или выбор в меню / активация элемента
      if (e.button === RawButton.A || e.button === 0) {
        handlePlayerActivate(inputCtx, () => {
          if (now - lastToggleAt < 250) return;
          lastToggleAt = now;
          togglePlay();
          setShowControls(true);
          resetControlsTimer();
        });
        return;
      }

      // Кнопка B (1): Закрыть меню аудио/субтитров или выйти из плеера
      if (e.button === RawButton.B || e.button === 1) {
        // Игнорируем B, если оверлей Steam (шторка "..." или меню STEAM) был открыт или закрылся менее 1200ms назад
        handlePlayerBack(inputCtx);
        return;
      }

      // Кнопка Y (3): Переключение меню аудиодорожек
      if (e.button === RawButton.Y || e.button === 3) {
        toggleAudioMenu();
        return;
      }

      // Кнопка X (2): Переключение меню субтитров
      if (e.button === RawButton.X || e.button === 2) {
        toggleSubtitleMenu();
        return;
      }

      // D-pad Вверх (4), Стик Вверх (20): Навигация по меню или Громкость +5%
      if (
        e.button === RawButton.DPAD_UP ||
        e.button === RawButton.LEFTSTICK_UP ||
        e.button === 4 ||
        e.button === 20
      ) {
        if (showAudioMenuRef.current) {
          handleMenuDirection("up", "audio");
          setShowControls(true);
          resetControlsTimer();
          return;
        }
        if (showSubtitleMenuRef.current) {
          handleMenuDirection("up", "sub");
          setShowControls(true);
          resetControlsTimer();
          return;
        }
        if (now - lastVolumeAt < 120) return;
        lastVolumeAt = now;
        changeVolume(0.05);
        if (showControlsRef.current) {
          resetControlsTimer();
        }
        return;
      }

      // D-pad Вниз (6), Стик Вниз (21): Навигация по меню или Громкость -5%
      if (
        e.button === RawButton.DPAD_DOWN ||
        e.button === RawButton.LEFTSTICK_DOWN ||
        e.button === 6 ||
        e.button === 21
      ) {
        if (showAudioMenuRef.current) {
          handleMenuDirection("down", "audio");
          setShowControls(true);
          resetControlsTimer();
          return;
        }
        if (showSubtitleMenuRef.current) {
          handleMenuDirection("down", "sub");
          setShowControls(true);
          resetControlsTimer();
          return;
        }
        if (now - lastVolumeAt < 120) return;
        lastVolumeAt = now;
        changeVolume(-0.05);
        if (showControlsRef.current) {
          resetControlsTimer();
        }
        return;
      }

      // D-pad Влево / Вправо / Стики Влево / Вправо:
      if (
        e.button === RawButton.DPAD_LEFT ||
        e.button === RawButton.DPAD_RIGHT ||
        e.button === RawButton.LEFTSTICK_LEFT ||
        e.button === RawButton.LEFTSTICK_RIGHT ||
        e.button === RawButton.LEFTPAD_LEFT ||
        e.button === RawButton.LEFTPAD_RIGHT ||
        e.button === 7 ||
        e.button === 5 ||
        e.button === 22 ||
        e.button === 23 ||
        e.button === 12 ||
        e.button === 13
      ) {
        // Блокируем горизонтальную навигацию когда меню открыто
        if (showAudioMenuRef.current || showSubtitleMenuRef.current) {
          return;
        }
        if (!showControlsRef.current) {
          setShowControls(true);
          resetControlsTimer();
          if (restoreControlsFocus) {
            setTimeout(restoreControlsFocus, 30);
          }
          return;
        }
        resetControlsTimer();
        return;
      }

      setShowControls(true);
      resetControlsTimer();
    });

    const handleKeyDown = createPlayerKeyboardHandler({
      ...inputCtx,
      endScreenActionRef,
      seekRelative,
      seekTo,
      changeVolume,
      toggleMute,
      changePlaybackRate,
      resetPlaybackRate,
      togglePlay,
      toggleFullscreen,
      restoreControlsFocus,
      revertRecentFocusShift,
      focusControl,
      handleMenuDirection,
      applyZoomStep,
      resetZoom,
      onPlayNext,
      onPlayPrevious,
    });

    const handledVgpOkEvents = new WeakSet<Event>();
    const handleVgpButtonDown = (evt: any) => {
      if (handledVgpOkEvents.has(evt) || evt?.detail?.button !== 1) return;
      handledVgpOkEvents.add(evt);
      const container = containerRef.current;
      const target = evt?.target as HTMLElement | null;
      if (!container || !target || !container.contains(target) || target === container) return;
      if (showAudioMenuRef.current || showSubtitleMenuRef.current) {
        // Prevent Steam Big Picture OK event on background control buttons from toggling menu closed.
        if (target.closest(".projacktor-player-controls-bar") && !target.closest(".projacktor-player-dropdown-menu")) {
          try {
            evt.preventDefault?.();
            evt.stopPropagation?.();
            evt.stopImmediatePropagation?.();
          } catch {}
          return;
        }
      }
      if (target.closest(".ds-btn, button, .projacktor-player-dropdown-menu [tabindex='0']")) {
        markVgpOkButtonAt();
      }
    };

    const targets: Array<Window | Document> = [window];
    try {
      const doc = getActiveDocument(containerRef.current);
      if (doc && !targets.includes(doc)) targets.push(doc);
      if (doc?.defaultView && !targets.includes(doc.defaultView)) {
        targets.push(doc.defaultView);
      }
      const activeWin = getActiveWindow();
      if (activeWin && !targets.includes(activeWin)) targets.push(activeWin);
      if (activeWin?.document && !targets.includes(activeWin.document)) targets.push(activeWin.document);
    } catch {}

    targets.forEach((t) => {
      try {
        t.addEventListener("mousemove", handleActivity);
        t.addEventListener("pointermove", handleActivity);
        t.addEventListener("keydown", handleKeyDown as any, true);
        t.addEventListener("vgp_onbuttondown", handleVgpButtonDown as any, true);
        t.addEventListener("click", handleActivity);
        t.addEventListener("touchstart", handleActivity);
      } catch {}
    });

    return () => {
      unController();
      errorFallbackTimers.forEach((id) => window.clearTimeout(id));
      errorFallbackTimers.clear();
      if (zoomAnimFrameRef && zoomAnimFrameRef.current !== null) {
        cancelAnimationFrame(zoomAnimFrameRef.current);
        (zoomAnimFrameRef as any).current = null;
      }
      if (zoomHudTimerRef && zoomHudTimerRef.current !== null) {
        clearTimeout(zoomHudTimerRef.current);
        (zoomHudTimerRef as any).current = null;
      }
      targets.forEach((t) => {
        try {
          t.removeEventListener("mousemove", handleActivity);
          t.removeEventListener("pointermove", handleActivity);
          t.removeEventListener("keydown", handleKeyDown as any, true);
          t.removeEventListener("vgp_onbuttondown", handleVgpButtonDown as any, true);
          t.removeEventListener("click", handleActivity);
          t.removeEventListener("touchstart", handleActivity);
        } catch {}
      });
    };
  }, [
    applyZoomStep,
    changePlaybackRate,
    changeVolume,
    commitPendingSeek,
    endScreenActionRef,
    focusControl,
    handleMenuDirection,
    onPlayNext,
    onPlayPrevious,
    resetControlsTimer,
    resetPlaybackRate,
    resetZoom,
    restoreControlsFocus,
    revertRecentFocusShift,
    getLastFocusShiftAt,
    seekRelative,
    seekTo,
    toggleAudioMenu,
    toggleControls,
    toggleFullscreen,
    toggleMute,
    togglePlay,
    toggleSubtitleMenu,
    startZoomLoop,
    stopZoomLoop,
  ]);
}
