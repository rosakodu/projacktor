import { useState, useRef, useEffect, useCallback, RefObject } from "react";
import { getActiveDocument } from "../../runtime/activeDoc";
import { triggerHaptic } from "../../runtime/haptics";
import { MediaPrefKeys, loadMediaPlayerPrefs, saveMediaPlayerPrefs } from "./playerPrefs";

interface FocusVolumeProps {
  containerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  playBtnRef: RefObject<HTMLDivElement | null>;
  mediaPrefKeys?: MediaPrefKeys;
}

export function usePlayerFocusVolume({
  containerRef, videoRef, playBtnRef, mediaPrefKeys,
}: FocusVolumeProps) {
  const initialVolume = loadMediaPlayerPrefs(mediaPrefKeys).volume ?? 1;
  const [volume, setVolume] = useState<number>(initialVolume);
  const mediaPrefKeysRef = useRef<MediaPrefKeys | undefined>(mediaPrefKeys);
  mediaPrefKeysRef.current = mediaPrefKeys;
  const prefKeySig = mediaPrefKeys ? `${mediaPrefKeys.fileKey}::${mediaPrefKeys.titleKey}` : "";
  const [volumeHudVisible, setVolumeHudVisible] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [speedHudVisible, setSpeedHudVisible] = useState<boolean>(false);
  const volumeHudTimerRef = useRef<number | null>(null);
  const speedHudTimerRef = useRef<number | null>(null);
  const lastNonZeroVolumeRef = useRef<number>(initialVolume > 0 ? initialVolume : 1);

  useEffect(() => {
    const saved = loadMediaPlayerPrefs(mediaPrefKeysRef.current).volume ?? 1;
    setVolume(saved);
    if (saved > 0) lastNonZeroVolumeRef.current = saved;
    if (videoRef.current) videoRef.current.volume = saved;
  }, [prefKeySig, videoRef]);
  const lastFocusedBtnRef = useRef<HTMLElement | null>(null);
  const focusHistoryRef = useRef<{ prev: HTMLElement | null; cur: HTMLElement | null; at: number }>({
    prev: null, cur: null, at: 0,
  });

  const showVolumeHud = useCallback(() => {
    setVolumeHudVisible(true);
    if (volumeHudTimerRef.current !== null) window.clearTimeout(volumeHudTimerRef.current);
    volumeHudTimerRef.current = window.setTimeout(() => setVolumeHudVisible(false), 1200);
  }, []);

  const showSpeedHud = useCallback(() => {
    setSpeedHudVisible(true);
    if (speedHudTimerRef.current !== null) window.clearTimeout(speedHudTimerRef.current);
    speedHudTimerRef.current = window.setTimeout(() => setSpeedHudVisible(false), 1200);
  }, []);

  const changeVolume = useCallback((delta: number) => {
    setVolume((prev) => {
      const next = Math.max(0, Math.min(1, Math.round((prev + delta) * 20) / 20));
      if (next > 0) lastNonZeroVolumeRef.current = next;
      saveMediaPlayerPrefs(mediaPrefKeysRef.current, { volume: next });
      if (videoRef.current) videoRef.current.volume = next;
      triggerHaptic(next === 0 || next === 1 ? "medium" : "light", "both");
      return next;
    });
    showVolumeHud();
  }, [videoRef, showVolumeHud]);

  const toggleMute = useCallback(() => {
    setVolume((prev) => {
      const next = prev > 0 ? 0 : (lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 1);
      if (prev > 0) lastNonZeroVolumeRef.current = prev;
      saveMediaPlayerPrefs(mediaPrefKeysRef.current, { volume: next });
      if (videoRef.current) videoRef.current.volume = next;
      triggerHaptic("click", "both");
      return next;
    });
    showVolumeHud();
  }, [videoRef, showVolumeHud]);

  const changePlaybackRate = useCallback((delta: number) => {
    setPlaybackRate((prev) => {
      const next = Math.max(0.5, Math.min(2.0, Math.round((prev + delta) * 100) / 100));
      if (videoRef.current) videoRef.current.playbackRate = next;
      return next;
    });
    showSpeedHud();
  }, [videoRef, showSpeedHud]);

  const resetPlaybackRate = useCallback(() => {
    setPlaybackRate(1);
    if (videoRef.current) videoRef.current.playbackRate = 1;
    showSpeedHud();
  }, [videoRef, showSpeedHud]);

  useEffect(() => {
    return () => {
      if (volumeHudTimerRef.current !== null) window.clearTimeout(volumeHudTimerRef.current);
      if (speedHudTimerRef.current !== null) window.clearTimeout(speedHudTimerRef.current);
    };
  }, []);

  const recordFocusTarget = useCallback((el: HTMLElement) => {
    const hist = focusHistoryRef.current;
    if (hist.cur !== el) {
      focusHistoryRef.current = { prev: hist.cur, cur: el, at: Date.now() };
    }
    lastFocusedBtnRef.current = el;
  }, []);

  const focusControl = useCallback((el: HTMLElement) => {
    try {
      const doc = getActiveDocument(el) || document;
      doc.querySelectorAll(".projacktor-player-fullscreen .gpfocus").forEach((item) => {
        if (item !== el) item.classList.remove("gpfocus");
      });
      el.focus();
      el.classList.add("gpfocus", "gpfocuswithin");
      try { (el as any).TakeFocus?.(0); } catch {}
      recordFocusTarget(el);
    } catch {}
  }, [recordFocusTarget]);

  const getLastFocusShiftAt = useCallback(() => focusHistoryRef.current.at, []);

  const revertRecentFocusShift = useCallback((windowMs = 45) => {
    const { prev, at } = focusHistoryRef.current;
    if (prev && prev.isConnected && Date.now() - at <= windowMs) {
      focusControl(prev);
    }
  }, [focusControl]);

  const restoreControlsFocus = useCallback(() => {
    const targetEl = (lastFocusedBtnRef.current && containerRef.current?.contains(lastFocusedBtnRef.current) && lastFocusedBtnRef.current.isConnected)
      ? lastFocusedBtnRef.current : playBtnRef.current;
    if (targetEl) focusControl(targetEl);
  }, [focusControl, containerRef, playBtnRef]);

  useEffect(() => {
    const focusPlayBtn = () => {
      if (playBtnRef.current) { focusControl(playBtnRef.current); return true; }
      return false;
    };
    if (!focusPlayBtn()) {
      const t1 = setTimeout(focusPlayBtn, 50);
      const t2 = setTimeout(focusPlayBtn, 150);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
    return undefined;
  }, [focusControl, playBtnRef]);

  return {
    volume, volumeHudVisible, playbackRate, speedHudVisible, lastFocusedBtnRef,
    changeVolume, toggleMute, changePlaybackRate, resetPlaybackRate,
    focusControl, recordFocusTarget, getLastFocusShiftAt, revertRecentFocusShift, restoreControlsFocus,
  };
}
