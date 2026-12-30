"""FFmpeg embedded subtitle track extraction for WebVTT."""

import os
import time
import subprocess
import threading

from ..core.env import get_bin_path, logger
from ..core.process import _clean_env
from ..media.subtitles import finalize_vtt

_BG_LOCK = threading.Lock()
_BG_IN_FLIGHT: set[str] = set()


def start_background_embedded_vtt_cache(source: str, track_idx: str, is_http: bool, cache_path: str, timeout: float = 180.0) -> bool:
    """Starts a single background FFmpeg extraction to cache the full WebVTT track on disk."""
    if not is_http or not cache_path or os.path.isfile(cache_path):
        return False
    with _BG_LOCK:
        if cache_path in _BG_IN_FLIGHT:
            return False
        _BG_IN_FLIGHT.add(cache_path)

    def _worker():
        proc = None
        tmp_path = f"{cache_path}.{os.getpid()}.tmp"
        try:
            sub_source = source + '&play' if ('&play' not in source and ('link=' in source or 'torrent' in source)) else source
            cmd = [
                get_bin_path("ffmpeg"), "-hide_banner", "-loglevel", "error",
                "-vn", "-an",
                "-reconnect", "1", "-reconnect_at_eof", "1", "-reconnect_delay_max", "2",
                "-i", sub_source,
                "-map", f"0:{track_idx}" if track_idx else "0:s:0?",
                "-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt", "pipe:1",
            ]
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=_clean_env())
            chunks = []

            def _reader():
                try:
                    while True:
                        c = proc.stdout.read1(8192) if hasattr(proc.stdout, 'read1') else proc.stdout.read(2048)
                        if not c:
                            break
                        chunks.append(c)
                except Exception:
                    pass

            th = threading.Thread(target=_reader, daemon=True)
            th.start()
            th.join(timeout=timeout)
            finished = not th.is_alive()
            if not finished and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=0.5)
                except Exception:
                    pass
                th.join(timeout=0.5)

            raw_vtt = b"".join(chunks)
            if finished and raw_vtt and b"-->" in raw_vtt:
                final_vtt = finalize_vtt(raw_vtt)
                if final_vtt and len(final_vtt) > 10 and b"WEBVTT" in final_vtt[:64] and b"-->" in final_vtt:
                    with open(tmp_path, 'wb') as cf:
                        cf.write(final_vtt)
                    os.replace(tmp_path, cache_path)
                    logger.info(f"[subtitles_extract] Cached full online track={track_idx} ({len(final_vtt)}B)")
        except Exception as e:
            logger.debug(f"[subtitles_extract] Background cache failed: {e}")
        finally:
            if proc and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=0.5)
                except Exception:
                    pass
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except Exception:
                pass
            with _BG_LOCK:
                _BG_IN_FLIGHT.discard(cache_path)

    threading.Thread(target=_worker, daemon=True).start()
    return True


def extract_embedded_vtt(source: str, track_idx: str, start_sec: float, is_http: bool) -> tuple[bytes | None, bool]:
    """Extracts embedded subtitle track from media file into WebVTT via FFmpeg pipe."""
    sub_source = source + '&play' if (is_http and '&play' not in source and ('link=' in source or 'torrent' in source)) else source
    cmd = [get_bin_path("ffmpeg"), "-hide_banner", "-loglevel", "error"]
    if start_sec > 0:
        cmd += ["-ss", str(start_sec), "-copyts"]
    cmd += ["-vn", "-an"]
    if is_http:
        cmd += ["-reconnect", "1", "-reconnect_at_eof", "1", "-reconnect_delay_max", "2"]
    cmd += ["-i", sub_source, "-map", f"0:{track_idx}" if track_idx else "0:s:0?"]
    cmd += ["-c:s", "webvtt", "-flush_packets", "1", "-f", "webvtt", "pipe:1"]

    chunks, completed_full = [], False
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=_clean_env())

    def _reader():
        try:
            while True:
                c = proc.stdout.read1(4096) if hasattr(proc.stdout, 'read1') else proc.stdout.read(512)
                if not c:
                    break
                chunks.append(c)
        except Exception:
            pass

    th = threading.Thread(target=_reader, daemon=True)
    th.start()
    t0 = time.time()
    max_wait = 22.0 if is_http else 30.0
    while time.time() - t0 < max_wait:
        th.join(timeout=0.25)
        if not th.is_alive():
            completed_full = True
            break
        if is_http:
            elapsed = time.time() - t0
            joined = b"".join(chunks)
            cues = joined.count(b"-->")
            if cues >= 60 or (elapsed >= 12.0 and cues >= 15) or len(joined) >= 65536:
                break

    if proc.poll() is None:
        try:
            proc.kill()
            proc.wait(timeout=0.5)
        except Exception:
            pass
    th.join(timeout=0.5)

    raw_vtt = b"".join(chunks)
    if raw_vtt and b"-->" in raw_vtt:
        return finalize_vtt(raw_vtt), completed_full
    return (raw_vtt if (raw_vtt and b"WEBVTT" in raw_vtt[:30]) else None), completed_full
