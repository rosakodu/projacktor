import { RefObject, MutableRefObject, useRef, useCallback } from "react";

interface UsePlayerSeekProps {
  isDirectStream: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  duration: number;
  baseTime: number;
  videoTime: number;
  selectedAudio?: number;
  getStreamUrl: (startTime?: number, track?: number, cacheBust?: boolean) => string;
  setBaseTime: (t: number) => void;
  setVideoTime: (t: number) => void;
  setBufferedPercent: (p: number) => void;
  setStreamUrl: (url: string) => void;
  setErrorMsg: (msg: string | null) => void;
  resetControlsTimer: () => void;
  hasStartedPlaybackRef: MutableRefObject<boolean>;
  retryCountRef: MutableRefObject<number>;
  onHoldFrame?: (targetTime?: number) => void;
}

function canSeekInBuffer(
  video: HTMLVideoElement | null,
  baseTime: number,
  targetTime: number,
  isDirectStream: boolean,
): boolean {
  if (!video || video.readyState < 2 || !video.buffered || video.buffered.length === 0) return false;
  if (!video.seekable || video.seekable.length === 0) return false;
  const localTarget = isDirectStream ? targetTime : (targetTime - baseTime);
  if (localTarget < 0) return false;

  let inBuffered = false;
  for (let i = 0; i < video.buffered.length; i++) {
    const start = video.buffered.start(i);
    const end = video.buffered.end(i);
    if (localTarget >= start && localTarget <= Math.max(start, end - 0.15)) {
      inBuffered = true;
      break;
    }
  }
  if (!inBuffered) return false;

  for (let i = 0; i < video.seekable.length; i++) {
    if (localTarget >= video.seekable.start(i) && localTarget <= video.seekable.end(i)) {
      return true;
    }
  }
  return false;
}

export function usePlayerSeek({
  isDirectStream, videoRef, duration, baseTime, videoTime, selectedAudio,
  getStreamUrl, setBaseTime, setVideoTime, setBufferedPercent, setStreamUrl,
  setErrorMsg, resetControlsTimer, hasStartedPlaybackRef, retryCountRef, onHoldFrame,
}: UsePlayerSeekProps) {
  const seekCommitTimerRef = useRef<number | null>(null);
  const targetSeekTimeRef = useRef<number | null>(null);
  const lastPreviewAtRef = useRef<number>(0);

  const commitPendingSeek = useCallback(() => {
    if (seekCommitTimerRef.current !== null) {
      window.clearTimeout(seekCommitTimerRef.current);
      seekCommitTimerRef.current = null;
    }
    if (targetSeekTimeRef.current !== null) {
      const target = targetSeekTimeRef.current;
      targetSeekTimeRef.current = null;
      if (isDirectStream && videoRef.current) {
        onHoldFrame?.(target);
        videoRef.current.currentTime = target;
        setVideoTime(target);
      } else if (canSeekInBuffer(videoRef.current, baseTime, target, false) && videoRef.current) {
        const localTarget = Math.max(0, target - baseTime);
        videoRef.current.currentTime = localTarget;
        setVideoTime(localTarget);
      } else {
        onHoldFrame?.(target);
        try { videoRef.current?.pause(); } catch {}
        hasStartedPlaybackRef.current = false;
        retryCountRef.current = 0;
        setBaseTime(target);
        setVideoTime(0);
        setBufferedPercent(0);
        setStreamUrl(getStreamUrl(target, selectedAudio, true));
      }
    }
  }, [baseTime, getStreamUrl, isDirectStream, onHoldFrame, selectedAudio, setBaseTime, setBufferedPercent, setStreamUrl, setVideoTime, videoRef, hasStartedPlaybackRef, retryCountRef]);

  const seekRelative = useCallback((delta: number) => {
    const currentBase = targetSeekTimeRef.current !== null
      ? targetSeekTimeRef.current
      : isDirectStream && videoRef.current
      ? videoRef.current.currentTime
      : baseTime + (videoRef.current ? videoRef.current.currentTime : 0);

    const newTime = Math.max(0, Math.min(duration || 999999, currentBase + delta));
    targetSeekTimeRef.current = newTime;

    if (isDirectStream && videoRef.current) {
      onHoldFrame?.(newTime);
      videoRef.current.currentTime = newTime;
      setVideoTime(newTime);
      targetSeekTimeRef.current = null;
    } else if (canSeekInBuffer(videoRef.current, baseTime, newTime, false) && videoRef.current) {
      if (seekCommitTimerRef.current !== null) {
        window.clearTimeout(seekCommitTimerRef.current);
        seekCommitTimerRef.current = null;
      }
      const localTarget = Math.max(0, newTime - baseTime);
      videoRef.current.currentTime = localTarget;
      setVideoTime(localTarget);
      targetSeekTimeRef.current = null;
    } else {
      setVideoTime(Math.max(0, newTime - baseTime));
      const now = Date.now();
      if (now - lastPreviewAtRef.current >= 120) {
        lastPreviewAtRef.current = now;
        onHoldFrame?.(newTime);
      }
      if (seekCommitTimerRef.current !== null) {
        window.clearTimeout(seekCommitTimerRef.current);
      }
      seekCommitTimerRef.current = window.setTimeout(() => {
        commitPendingSeek();
      }, 260);
    }
    resetControlsTimer();
  }, [baseTime, commitPendingSeek, duration, isDirectStream, onHoldFrame, resetControlsTimer, setVideoTime, videoRef]);

  const seekTo = useCallback((targetSec: number) => {
    setErrorMsg(null);
    const newTime = Math.max(0, Math.min(duration || 999999, targetSec));
    if (isDirectStream && videoRef.current) {
      onHoldFrame?.(newTime);
      videoRef.current.currentTime = newTime;
      setVideoTime(newTime);
    } else if (canSeekInBuffer(videoRef.current, baseTime, newTime, false) && videoRef.current) {
      const localTarget = Math.max(0, newTime - baseTime);
      videoRef.current.currentTime = localTarget;
      setVideoTime(localTarget);
    } else {
      onHoldFrame?.(newTime);
      try { videoRef.current?.pause(); } catch {}
      hasStartedPlaybackRef.current = false;
      retryCountRef.current = 0;
      setBaseTime(newTime);
      setVideoTime(0);
      setBufferedPercent(0);
      setStreamUrl(getStreamUrl(newTime, selectedAudio, true));
    }
    resetControlsTimer();
  }, [baseTime, duration, getStreamUrl, isDirectStream, onHoldFrame, resetControlsTimer, selectedAudio, setBaseTime, setBufferedPercent, setErrorMsg, setStreamUrl, setVideoTime, videoRef, hasStartedPlaybackRef, retryCountRef]);

  const handleProgressBarTouch = useCallback((e: React.TouchEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    const effectiveDur = duration > 0 ? duration : (videoRef.current?.duration && isFinite(videoRef.current.duration) && videoRef.current.duration > 0 ? videoRef.current.duration : 0);
    if (!effectiveDur || effectiveDur <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = 'touches' in e && e.touches.length > 0 ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clickX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const targetPercent = clickX / rect.width;
    seekTo(targetPercent * effectiveDur);
  }, [duration, seekTo, videoRef]);

  const displayTime = targetSeekTimeRef.current !== null
    ? targetSeekTimeRef.current
    : (isDirectStream ? videoTime : (baseTime + videoTime));
  const currentPlayhead = displayTime;
  const effectiveDuration = duration > 0 ? duration : (videoRef.current?.duration && isFinite(videoRef.current.duration) && videoRef.current.duration > 0 ? videoRef.current.duration : 0);
  const progressPercent = effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentPlayhead / effectiveDuration) * 100)) : 0;

  return {
    commitPendingSeek,
    seekRelative,
    seekTo,
    handleProgressBarTouch,
    currentPlayhead,
    progressPercent,
  };
}
