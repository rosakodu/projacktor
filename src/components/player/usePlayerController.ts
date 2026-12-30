import { useCallback, useMemo, useRef, useState } from "react";
import { API_BASE } from "../../api";
import { PlayerModalProps } from "../PlayerModal";
import { getMediaPrefKeys } from "./playerPrefs";
import { usePlayerZoom } from "./usePlayerZoom";
import { usePlayerProgress } from "./usePlayerProgress";
import { usePlayerNavigation } from "./usePlayerNavigation";
import { usePlayerMedia } from "./usePlayerMedia";
import { usePlayerPlayback } from "./usePlayerPlayback";
import { usePlayerSeek } from "./usePlayerSeek";
import { usePlayerSubtitles } from "./usePlayerSubtitles";
import { useTorrentStatus } from "./useTorrentStatus";
import { usePlayerTouchGestures } from "./usePlayerTouchGestures";
import { isOverlayActiveOrRecent } from "../../runtime/activeDoc";
import { usePlayerGamepad } from "../../hooks/usePlayerGamepad";

export function usePlayerController({
  filePath, title, isOnline = false, torrentHash, mediaInfo,
  initialTime, closeModal, nextEpisode, onPlayNext, onPlayPrevious,
}: PlayerModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameHoldCanvasRef = useRef<HTMLCanvasElement>(null);
  const [frameHoldVisible, setFrameHoldVisible] = useState(false);
  const frameHoldActiveRef = useRef(false);
  const frameReqIdRef = useRef(0);
  const previewInFlightRef = useRef(false);
  const pendingPreviewTimeRef = useRef<number | null>(null);
  const playBtnRef = useRef<HTMLDivElement>(null);
  const subtitleBtnRef = useRef<HTMLDivElement>(null);
  const audioBtnRef = useRef<HTMLDivElement>(null);
  const subtitleMenuRef = useRef<HTMLDivElement>(null);
  const audioMenuRef = useRef<HTMLDivElement>(null);
  const closeModalRef = useRef(closeModal);
  closeModalRef.current = closeModal;
  const durationRef = useRef<number>(mediaInfo?.duration || 0);
  const currentPlayheadRef = useRef<number>(0);
  const playbackRef = useRef<any>(null);

  const actualFilePath = (() => {
    const match = filePath.match(/[?&]file=([^&]+)/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch { return match[1]; }
    }
    return filePath.startsWith("http://") || filePath.startsWith("https://") ? null : filePath;
  })();

  const fetchPreviewFrame = useCallback((targetTime: number) => {
    if (isOnline || !actualFilePath || targetTime < 0) return;
    if (previewInFlightRef.current) {
      pendingPreviewTimeRef.current = targetTime;
      return;
    }
    previewInFlightRef.current = true;
    const reqId = frameReqIdRef.current;
    const img = new Image();
    img.crossOrigin = "anonymous";
    const finish = () => {
      previewInFlightRef.current = false;
      const nextTime = pendingPreviewTimeRef.current;
      pendingPreviewTimeRef.current = null;
      if (nextTime !== null && frameHoldActiveRef.current && reqId === frameReqIdRef.current) {
        fetchPreviewFrame(nextTime);
      }
    };
    img.onload = () => {
      if (frameHoldActiveRef.current && reqId === frameReqIdRef.current) {
        const c = frameHoldCanvasRef.current;
        if (c) {
          if (!c.width || !c.height) {
            c.width = img.naturalWidth || 640;
            c.height = img.naturalHeight || 360;
          }
          const ctx = c.getContext("2d");
          if (ctx) {
            try { ctx.drawImage(img, 0, 0, c.width, c.height); } catch {}
          }
        }
      }
      finish();
    };
    img.onerror = finish;
    img.src = `${API_BASE}/stream/frame?file=${encodeURIComponent(actualFilePath)}&time=${Math.floor(targetTime)}`;
  }, [actualFilePath, isOnline]);

  const holdFrame = useCallback((targetTime?: number) => {
    const video = videoRef.current;
    const canvas = frameHoldCanvasRef.current;
    if (!canvas) return;
    if (!frameHoldActiveRef.current) {
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          try { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); } catch {}
        }
        try { video.pause(); } catch {}
        frameHoldActiveRef.current = true;
        setFrameHoldVisible(true);
      }
    }
    if (targetTime !== undefined && targetTime >= 0) {
      fetchPreviewFrame(targetTime);
    }
  }, [fetchPreviewFrame]);

  const clearFrameHold = useCallback(() => {
    frameReqIdRef.current += 1;
    pendingPreviewTimeRef.current = null;
    if (frameHoldActiveRef.current) {
      frameHoldActiveRef.current = false;
      setFrameHoldVisible(false);
    }
  }, []);

  const [showNextEpisode, setShowNextEpisode] = useState(false);
  const [loadingNextEpisode, setLoadingNextEpisode] = useState(false);
  const [nextEpisodeFailed, setNextEpisodeFailed] = useState(false);
  const pendingNextRef = useRef(false);
  const playNextEpisode = useCallback(async () => {
    if (!onPlayNext || pendingNextRef.current) return;
    pendingNextRef.current = true;
    setLoadingNextEpisode(true);
    setNextEpisodeFailed(false);
    try {
      if (!await onPlayNext()) setNextEpisodeFailed(true);
    } catch {
      setNextEpisodeFailed(true);
    } finally {
      pendingNextRef.current = false;
      setLoadingNextEpisode(false);
    }
  }, [onPlayNext]);

  const endScreenActionRef = useRef<(() => void) | null>(null);
  const activateEndScreen = () => {
    const container = containerRef.current;
    const active = container?.ownerDocument.activeElement;
    if (isOverlayActiveOrRecent(1200)) return;
    if (active?.closest("[data-next-episode-close]") && container?.contains(active)) closeModal?.();
    else void playNextEpisode();
  };
  endScreenActionRef.current = showNextEpisode ? activateEndScreen : null;

  const { savedStartTimeRef, saveProgressRef } = usePlayerProgress({
    filePath, actualFilePath, title, initialTime, mediaInfo, torrentHash, isOnline, duration: durationRef.current,
  });

  const mediaPrefKeys = useMemo(
    () => getMediaPrefKeys(filePath, actualFilePath, title),
    [filePath, actualFilePath, title]
  );

  const zoomControls = usePlayerZoom(videoRef, mediaPrefKeys);
  const hasStartedPlaybackRef = useRef<boolean>(false);
  const retryCountRef = useRef<number>(0);
  const selectedSubtitleRef = useRef<number | string | null>(null);

  const media = usePlayerMedia({
    filePath, isOnline, mediaInfo, videoRef, audioBtnRef,
    savedStartTime: savedStartTimeRef.current, currentPlayheadRef, durationRef,
    hasStartedPlaybackRef, retryCountRef,
    setBaseTime: (t) => playbackRef.current?.setBaseTime(t),
    setVideoTime: (t) => playbackRef.current?.setVideoTime(t),
    setErrorMsg: (m) => playbackRef.current?.setErrorMsg(m),
    focusControl: (el) => nav.focusControl(el),
    resetControlsTimer: () => nav.resetControlsTimer(),
    retryPlayback: () => playbackRef.current?.retryPlayback(),
    setShowAudioMenu: (b) => nav.setShowAudioMenu(b),
  });

  const nav = usePlayerNavigation({
    containerRef, videoRef, playBtnRef, subtitleMenuRef, audioMenuRef,
    selectedSubtitle: selectedSubtitleRef,
    selectedAudio: media.selectedAudio,
    subtitleTracks: media.subtitleTracks, audioTracks: media.audioTracks,
    mediaPrefKeys,
  });

  const torrent = useTorrentStatus({
    isOnline, hasStartedPlaybackRef, filePath, torrentHash,
    onError: (m) => playbackRef.current?.setErrorMsg(m),
    setIsBuffering: (b) => playbackRef.current?.setIsBuffering(b),
  });

  const playback = usePlayerPlayback({
    filePath, actualFilePath, title, isOnline, isDirectStream: media.isDirectStream,
    savedStartTime: savedStartTimeRef.current, durationRef, setDuration: media.setDuration,
    hasStartedPlaybackRef, retryCountRef,
    saveProgress: saveProgressRef.current, videoRef, streamUrl: media.streamUrl,
    setStreamUrl: media.setStreamUrl, volume: nav.volume, playbackRate: nav.playbackRate, torrentStatus: torrent.torrentStatus,
    zeroSeedersCountRef: torrent.zeroSeedersCountRef,
    onPlaybackEnded: () => {
      clearFrameHold();
      if (!nextEpisode || !onPlayNext) {
        closeModal?.();
        return;
      }
      nav.showAudioMenuRef.current = false;
      nav.showSubtitleMenuRef.current = false;
      nav.setShowAudioMenu(false);
      nav.setShowSubtitleMenu(false);
      setNextEpisodeFailed(false);
      setShowNextEpisode(true);
      endScreenActionRef.current = activateEndScreen;
    },
    onFrameReady: clearFrameHold,
    resetControlsTimer: nav.resetControlsTimer,
  });
  playbackRef.current = playback;

  const seek = usePlayerSeek({
    isDirectStream: media.isDirectStream, videoRef, duration: media.duration,
    baseTime: playback.baseTime, videoTime: playback.videoTime, selectedAudio: media.selectedAudio,
    getStreamUrl: media.getStreamUrl, setBaseTime: playback.setBaseTime, setVideoTime: playback.setVideoTime,
    setBufferedPercent: playback.setBufferedPercent, setStreamUrl: media.setStreamUrl,
    setErrorMsg: playback.setErrorMsg, resetControlsTimer: nav.resetControlsTimer,
    hasStartedPlaybackRef, retryCountRef, onHoldFrame: holdFrame,
  });
  currentPlayheadRef.current = seek.currentPlayhead;

  const subs = usePlayerSubtitles({
    filePath, actualFilePath, subtitleTracks: media.subtitleTracks, isOnline,
    duration: media.duration, currentPlayhead: seek.currentPlayhead, videoRef,
    subtitleBtnRef, focusControl: nav.focusControl, resetControlsTimer: nav.resetControlsTimer,
    setShowSubtitleMenu: nav.setShowSubtitleMenu,
    selectedSubtitleRef,
  });

  const gestures = usePlayerTouchGestures({
    togglePlay: playback.togglePlay, seekRelative: seek.seekRelative,
    changeVolume: nav.changeVolume, resetControlsTimer: nav.resetControlsTimer,
  });

  const audioTracksRef = useRef(media.audioTracks);
  audioTracksRef.current = media.audioTracks;
  const subtitleTracksRef = useRef(media.subtitleTracks);
  subtitleTracksRef.current = media.subtitleTracks;

  usePlayerGamepad({
    containerRef, playBtnRef, subtitleBtnRef, audioBtnRef,
    showControlsRef: nav.showControlsRef, showAudioMenuRef: nav.showAudioMenuRef,
    showSubtitleMenuRef: nav.showSubtitleMenuRef, setShowAudioMenu: nav.setShowAudioMenu,
    setShowSubtitleMenu: nav.setShowSubtitleMenu, setShowControls: nav.setShowControls,
    closeModalRef, endScreenActionRef, audioTracksRef, subtitleTracksRef,
    activeAudioMenuIdxRef: nav.activeAudioMenuIdxRef, activeSubMenuIdxRef: nav.activeSubMenuIdxRef,
    togglePlay: playback.togglePlay, toggleAudioMenu: nav.toggleAudioMenu,
    toggleSubtitleMenu: nav.toggleSubtitleMenu, selectAudioTrack: media.selectAudioTrack,
    selectSubtitleTrack: subs.selectSubtitleTrack, seekRelative: seek.seekRelative,
    seekTo: seek.seekTo, commitPendingSeek: seek.commitPendingSeek, changeVolume: nav.changeVolume,
    toggleMute: nav.toggleMute, changePlaybackRate: nav.changePlaybackRate, resetPlaybackRate: nav.resetPlaybackRate,
    resetControlsTimer: nav.resetControlsTimer, toggleControls: nav.toggleControls,
    toggleFullscreen: nav.toggleFullscreen, restoreControlsFocus: nav.restoreControlsFocus,
    revertRecentFocusShift: nav.revertRecentFocusShift, getLastFocusShiftAt: nav.getLastFocusShiftAt, focusControl: nav.focusControl,
    handleMenuDirection: nav.handleMenuDirection,
    onPlayNext: nextEpisode ? playNextEpisode : undefined, onPlayPrevious,
    zoom: zoomControls,
  });

  return {
    containerRef, videoRef, frameHoldCanvasRef, frameHoldVisible,
    playBtnRef, subtitleBtnRef, audioBtnRef, subtitleMenuRef, audioMenuRef,
    zoomControls, media, nav, torrent, playback, seek, subs, gestures,
    showNextEpisode, loadingNextEpisode, nextEpisodeFailed, playNextEpisode,
  };
}
