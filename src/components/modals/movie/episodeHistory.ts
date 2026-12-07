import { EpisodeItem, MediaItem, TorrentItem, WatchHistoryItem, getEpisodeSortKey, isTvRelease } from "../../../api";

/** Extract lowercase info-hash from a magnet URI when present. */
export function extractTorrentHash(magnet?: string): string {
  if (!magnet) return "";
  const match = magnet.match(/btih:([a-zA-Z0-9]+)/i);
  return match ? match[1].toLowerCase() : "";
}

function isSameMediaTitle(item: WatchHistoryItem, movie: MediaItem): boolean {
  const itemTitle = (item.title || "").trim().toLowerCase();
  if (!itemTitle) return false;
  const candidates = [movie.title, movie.name, movie.original_title, movie.original_name]
    .map((value) => (value || "").trim().toLowerCase())
    .filter(Boolean);
  return candidates.includes(itemTitle);
}

function belongsToShow(item: WatchHistoryItem, movie: MediaItem, torrent: TorrentItem): boolean {
  const isTv = movie.media_type === "tv" || isTvRelease(torrent.title);
  if (movie.id && item.tmdb_id === movie.id) {
    return !item.media_type || !movie.media_type || item.media_type === movie.media_type || (isTv && item.media_type === "tv");
  }
  if (!isSameMediaTitle(item, movie)) return false;
  return !item.media_type || !movie.media_type || item.media_type === movie.media_type || (isTv && item.media_type === "tv");
}

function matchEpisodeIndex(episodes: EpisodeItem[], item: WatchHistoryItem, sameTorrent: boolean): number {
  const epName = (item.episode_name || "").trim().toLowerCase();
  const targetKey = epName ? getEpisodeSortKey(item.episode_name || "") : null;
  if (epName) {
    const exactIdx = episodes.findIndex((ep) => (ep.name || "").trim().toLowerCase() === epName);
    if (exactIdx !== -1) return exactIdx;

    if (targetKey && targetKey.episode < 999999) {
      const parsedIdx = episodes.findIndex((ep) => {
        const epKey = getEpisodeSortKey(ep.name || ep.path || "");
        return epKey.episode < 999999 && epKey.season === targetKey.season && epKey.episode === targetKey.episode;
      });
      if (parsedIdx !== -1) return parsedIdx;
    }
  }

  const hasParsedEpisodeName = Boolean(targetKey && targetKey.episode < 999999);
  if (sameTorrent && !hasParsedEpisodeName && item.episode_number != null) {
    const indexMatch = episodes.findIndex((ep) => ep.index === item.episode_number);
    if (indexMatch !== -1) return indexMatch;
  }

  if (!epName && item.season_number != null && item.episode_number != null) {
    const fieldIdx = episodes.findIndex((ep) => {
      const epKey = getEpisodeSortKey(ep.name || ep.path || "");
      return epKey.episode < 999999 && epKey.season === item.season_number && epKey.episode === item.episode_number;
    });
    if (fieldIdx !== -1) return fieldIdx;
  }

  return -1;
}

/** Find the index of the most recently started episode matching watch history, or 0. */
export function findLastStartedEpisodeIndex(
  episodes: EpisodeItem[],
  history: WatchHistoryItem[],
  movie: MediaItem,
  torrent?: TorrentItem
): number {
  if (!Array.isArray(episodes) || episodes.length === 0 || !Array.isArray(history) || history.length === 0 || !torrent) {
    return 0;
  }

  const ordered = [...history]
    .filter((item) => Boolean((item.episode_name || "").trim()) || item.episode_number != null)
    .sort((a, b) => (b.watched_at || "").localeCompare(a.watched_at || ""));

  const targetHash = extractTorrentHash(torrent.magnet);
  if (targetHash) {
    for (const item of ordered) {
      if ((item.torrent_hash || "").toLowerCase() !== targetHash) continue;
      const idx = matchEpisodeIndex(episodes, item, true);
      if (idx !== -1) return idx;
    }
  }

  for (const item of ordered) {
    if (!belongsToShow(item, movie, torrent)) continue;
    const idx = matchEpisodeIndex(episodes, item, false);
    if (idx !== -1) return idx;
  }

  return 0;
}
