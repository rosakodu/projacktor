import { useState, useRef, useEffect, useCallback, RefObject, MutableRefObject } from "react";
import { API_BASE } from "../../api";
import { SubtitleCue, parseWebVTT, mergeCues } from "./vttParser";
import { SubtitleTrack } from "./types";

interface UsePlayerSubtitlesProps {
  filePath: string;
  actualFilePath: string | null;
  subtitleTracks: SubtitleTrack[];
  isOnline: boolean;
  duration: number;
  currentPlayhead: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  subtitleBtnRef: RefObject<HTMLDivElement | null>;
  focusControl: (el: HTMLElement) => void;
  resetControlsTimer: () => void;
  setShowSubtitleMenu: (b: boolean) => void;
  selectedSubtitleRef?: MutableRefObject<number | string | null>;
}

export function usePlayerSubtitles({
  filePath, actualFilePath, subtitleTracks, isOnline, duration, currentPlayhead,
  videoRef, subtitleBtnRef, focusControl, resetControlsTimer, setShowSubtitleMenu,
  selectedSubtitleRef,
}: UsePlayerSubtitlesProps) {
  const [selectedSubtitle, setSelectedSubtitle] = useState<number | string | null>(null);
  const [parsedCues, setParsedCues] = useState<SubtitleCue[]>([]);
  const parsedCuesRef = useRef<SubtitleCue[]>([]);
  parsedCuesRef.current = parsedCues;
  const [currentSubtitleText, setCurrentSubtitleText] = useState<string>("");
  const currentSubtitleTextRef = useRef<string>("");
  const isFetchingMoreSubsRef = useRef(false);
  const isSubsCompleteRef = useRef(false);
  const activeReqIdRef = useRef(0);
  const loadedTrackKeyRef = useRef<string>("");
  const moreSubsAbortRef = useRef<AbortController | null>(null);
  const moreSubsUnlockTimerRef = useRef<any>(null);
  const currentPlayheadRef = useRef(currentPlayhead);
  currentPlayheadRef.current = currentPlayhead;

  const activeTrack = selectedSubtitle === null
    ? undefined
    : subtitleTracks.find((s) => String(s.index) === String(selectedSubtitle));
  const trackKey = selectedSubtitle === null
    ? ""
    : `${filePath}::${actualFilePath || ""}::${String(selectedSubtitle)}::${activeTrack?.url || ""}`;

  const resetSubtitleState = useCallback(() => {
    if (moreSubsUnlockTimerRef.current) {
      clearTimeout(moreSubsUnlockTimerRef.current);
      moreSubsUnlockTimerRef.current = null;
    }
    try { moreSubsAbortRef.current?.abort(); } catch {}
    moreSubsAbortRef.current = null;
    setParsedCues([]);
    parsedCuesRef.current = [];
    setCurrentSubtitleText("");
    currentSubtitleTextRef.current = "";
    isFetchingMoreSubsRef.current = false;
    isSubsCompleteRef.current = false;
  }, []);

  useEffect(() => {
    activeReqIdRef.current += 1;
    loadedTrackKeyRef.current = "";
    setSelectedSubtitle(null);
    if (selectedSubtitleRef) selectedSubtitleRef.current = null;
    resetSubtitleState();
  }, [filePath, selectedSubtitleRef, resetSubtitleState]);

  const selectSubtitleTrack = useCallback((trackIndex: number | string | null) => {
    activeReqIdRef.current += 1;
    loadedTrackKeyRef.current = "";
    resetSubtitleState();
    setSelectedSubtitle(trackIndex);
    if (selectedSubtitleRef) selectedSubtitleRef.current = trackIndex;
    if (subtitleBtnRef.current) focusControl(subtitleBtnRef.current);
    setShowSubtitleMenu(false);
    resetControlsTimer();
    setTimeout(() => { if (subtitleBtnRef.current) focusControl(subtitleBtnRef.current); }, 50);
  }, [focusControl, resetControlsTimer, resetSubtitleState, selectedSubtitleRef, setShowSubtitleMenu, subtitleBtnRef]);

  useEffect(() => {
    if (selectedSubtitle === null) {
      activeReqIdRef.current += 1;
      loadedTrackKeyRef.current = "";
      resetSubtitleState();
      return;
    }
    if (activeTrack && activeTrack.supported === false) {
      activeReqIdRef.current += 1;
      loadedTrackKeyRef.current = "";
      resetSubtitleState();
      return;
    }
    if (String(selectedSubtitle).startsWith("ext_") && !activeTrack) return;
    if (loadedTrackKeyRef.current === trackKey) return;

    loadedTrackKeyRef.current = trackKey;
    const reqId = ++activeReqIdRef.current;
    resetSubtitleState();

    const subTarget = activeTrack?.url || actualFilePath || filePath;
    const isHttpSub = subTarget.startsWith("http://") || subTarget.startsWith("https://");
    const trackParam = activeTrack?.url ? "" : `&track=${selectedSubtitle}`;
    const playhead = currentPlayheadRef.current;
    const startParam = (playhead > 15 && isOnline) ? `&start=${Math.max(0, Math.floor(playhead - 10))}` : "";
    const subUrl = `${API_BASE}/stream/subtitles?${isHttpSub ? "url" : "file"}=${encodeURIComponent(subTarget)}${trackParam}${startParam}`;

    let cancelled = false;
    let retryTimer: any = null;
    let pollCount = 0;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    const loadSubtitles = () => {
      if (cancelled || activeReqIdRef.current !== reqId) return;
      fetch(subUrl, controller ? { signal: controller.signal } : undefined)
        .then((res) => {
          if (!res.ok) throw new Error(`${res.status}`);
          const completeHeader = res.headers?.get?.("X-Projacktor-Subs-Complete");
          const isComplete = completeHeader === "1" || (!isOnline && Boolean(activeTrack?.url));
          return res.text().then((vtt) => ({ vtt, isComplete }));
        })
        .then(({ vtt, isComplete }) => {
          if (cancelled || activeReqIdRef.current !== reqId) return;
          const cues = parseWebVTT(vtt);
          if (isComplete) isSubsCompleteRef.current = true;
          if (cues.length > 0) setParsedCues(cues);
          if (cues.length === 0 && pollCount < 4) { pollCount++; retryTimer = setTimeout(loadSubtitles, 4000); }
        })
        .catch(() => {
          if (!cancelled && activeReqIdRef.current === reqId && pollCount < 3) {
            pollCount++;
            retryTimer = setTimeout(loadSubtitles, 4000);
          }
        });
    };
    loadSubtitles();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      try { controller?.abort(); } catch {}
    };
  }, [selectedSubtitle, activeTrack, trackKey, actualFilePath, filePath, isOnline, resetSubtitleState]);

  useEffect(() => {
    if (selectedSubtitle === null || isSubsCompleteRef.current || parsedCues.length === 0 || !duration || duration <= 180) return;
    const lastCue = parsedCues[parsedCues.length - 1];
    if (!lastCue || lastCue.end >= duration - 60) return;

    if (currentPlayhead >= lastCue.end - 60 && !isFetchingMoreSubsRef.current) {
      isFetchingMoreSubsRef.current = true;
      const reqId = activeReqIdRef.current;
      const subTarget = activeTrack?.url || actualFilePath || filePath;
      const isHttpSub = subTarget.startsWith("http://") || subTarget.startsWith("https://");
      const trackParam = activeTrack?.url ? "" : `&track=${selectedSubtitle}`;
      const fetchStart = lastCue.end > currentPlayhead
        ? Math.max(0, Math.floor(lastCue.end - 5))
        : Math.max(0, Math.floor(currentPlayhead - 10));
      const subUrl = `${API_BASE}/stream/subtitles?${isHttpSub ? "url" : "file"}=${encodeURIComponent(subTarget)}${trackParam}&start=${fetchStart}`;

      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      moreSubsAbortRef.current = controller;

      fetch(subUrl, controller ? { signal: controller.signal } : undefined)
        .then((res) => {
          if (!res.ok) return { vtt: "", isComplete: false };
          const completeHeader = res.headers?.get?.("X-Projacktor-Subs-Complete");
          return res.text().then((vtt) => ({ vtt, isComplete: completeHeader === "1" }));
        })
        .then(({ vtt, isComplete }) => {
          if (activeReqIdRef.current !== reqId) return;
          if (isComplete) isSubsCompleteRef.current = true;
          if (vtt) {
            const nextCues = parseWebVTT(vtt);
            if (nextCues.length > 0) setParsedCues((prev) => mergeCues(prev, nextCues));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (moreSubsAbortRef.current === controller) moreSubsAbortRef.current = null;
          if (activeReqIdRef.current === reqId) {
            if (moreSubsUnlockTimerRef.current) clearTimeout(moreSubsUnlockTimerRef.current);
            const remaining = lastCue.end - currentPlayheadRef.current;
            const cooldownMs = remaining < 30 ? 1500 : 4000;
            moreSubsUnlockTimerRef.current = setTimeout(() => {
              moreSubsUnlockTimerRef.current = null;
              if (activeReqIdRef.current === reqId) isFetchingMoreSubsRef.current = false;
            }, cooldownMs);
          }
        });
    }
  }, [currentPlayhead, parsedCues, duration, selectedSubtitle, activeTrack, actualFilePath, filePath]);

  useEffect(() => {
    if (parsedCues.length === 0 || selectedSubtitle === null) {
      if (currentSubtitleTextRef.current) {
        currentSubtitleTextRef.current = "";
        setCurrentSubtitleText("");
      }
      return;
    }
    const active = parsedCues.find((c) => currentPlayhead >= c.start && currentPlayhead <= c.end);
    const newText = active ? active.text : "";
    if (newText !== currentSubtitleTextRef.current) {
      currentSubtitleTextRef.current = newText;
      setCurrentSubtitleText(newText);
    }
  }, [currentPlayhead, parsedCues, selectedSubtitle]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const disableNative = () => {
      for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = "disabled";
    };
    disableNative();
    const t = setTimeout(disableNative, 200);
    return () => clearTimeout(t);
  }, [selectedSubtitle, videoRef]);

  return {
    selectedSubtitle, setSelectedSubtitle, selectSubtitleTrack,
    currentSubtitleText, parsedCuesRef, currentSubtitleTextRef,
  };
}
