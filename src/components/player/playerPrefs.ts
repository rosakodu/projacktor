export interface MediaPrefKeys {
  fileKey: string;
  titleKey: string;
}

export interface MediaPlayerPrefs {
  zoom?: number;
  volume?: number;
}

const clampZoom = (v: number): number => Math.max(0.5, Math.min(3.0, Math.round(v * 100) / 100));
const clampVolume = (v: number): number => Math.max(0, Math.min(1.0, Math.round(v * 20) / 20));

export function getMediaPrefKeys(
  filePath: string,
  actualFilePath: string | null,
  title: string
): MediaPrefKeys {
  const fileTarget = actualFilePath || filePath || "";
  const rawFileName = fileTarget.split(/[\/\\]/).pop() || fileTarget;
  const fileKey = rawFileName.split("?")[0];
  const titleKey = (title || "").replace(/\s*\((?:Онлайн|Online)\)\s*/i, "").trim();
  return { fileKey, titleKey };
}

function parsePrefs(raw: string | null): MediaPlayerPrefs | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") return null;
    const out: MediaPlayerPrefs = {};
    if (typeof obj.zoom === "number" && isFinite(obj.zoom)) out.zoom = clampZoom(obj.zoom);
    if (typeof obj.volume === "number" && isFinite(obj.volume)) out.volume = clampVolume(obj.volume);
    return out;
  } catch {
    return null;
  }
}

export function loadMediaPlayerPrefs(keys?: MediaPrefKeys): MediaPlayerPrefs {
  if (!keys) return {};
  try {
    const byFile = keys.fileKey ? parsePrefs(localStorage.getItem(`projacktor_prefs_${keys.fileKey}`)) : null;
    const byTitle = keys.titleKey ? parsePrefs(localStorage.getItem(`projacktor_prefs_t_${keys.titleKey}`)) : null;
    return {
      zoom: byFile?.zoom ?? byTitle?.zoom,
      volume: byFile?.volume ?? byTitle?.volume,
    };
  } catch {
    return {};
  }
}

export function saveMediaPlayerPrefs(keys: MediaPrefKeys | undefined, patch: MediaPlayerPrefs): void {
  if (!keys) return;
  try {
    const current = loadMediaPlayerPrefs(keys);
    const next: MediaPlayerPrefs = { ...current };
    if (typeof patch.zoom === "number" && isFinite(patch.zoom)) next.zoom = clampZoom(patch.zoom);
    if (typeof patch.volume === "number" && isFinite(patch.volume)) next.volume = clampVolume(patch.volume);
    const serialized = JSON.stringify(next);
    if (keys.fileKey) localStorage.setItem(`projacktor_prefs_${keys.fileKey}`, serialized);
    if (keys.titleKey) localStorage.setItem(`projacktor_prefs_t_${keys.titleKey}`, serialized);
  } catch {}
}
