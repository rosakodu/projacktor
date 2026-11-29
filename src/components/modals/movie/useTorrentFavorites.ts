import { useCallback, useEffect, useRef, useState } from "react";
import { toaster } from "@decky/api";
import { MediaItem, TorrentItem } from "../../../types";
import { useI18n } from "../../../i18n";
import { playNavSound } from "../../../runtime/navSound";
import { getTorrentFavorites, setTorrentFavorite } from "../../../services/torrentFavorites";

export function useTorrentFavorites(movie: MediaItem) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<Set<string> | null>(null);
  const pending = useRef(new Set<string>());
  const mediaType = movie.media_type || "movie";

  useEffect(() => {
    if (!movie.id) return;
    let active = true;
    getTorrentFavorites(movie.id, mediaType).then((items) => {
      if (active) setSaved(new Set(items.map((item) => item.torrent.magnet)));
    }).catch((error) => console.error("Failed to load torrent favorites:", error));
    return () => { active = false; };
  }, [movie.id, mediaType]);

  const toggle = useCallback(async (torrent: TorrentItem) => {
    const { magnet } = torrent;
    if (!saved || !magnet || pending.current.has(magnet)) return;
    const next = !saved.has(magnet);
    pending.current.add(magnet);
    playNavSound();
    try {
      const success = await setTorrentFavorite({
        tmdb_id: movie.id,
        media_type: mediaType,
        title: movie.title || movie.name || t("noTitle"),
        original_title: movie.original_title || movie.original_name,
        year: (movie.release_date || movie.first_air_date || "").slice(0, 4),
        overview: movie.overview,
        poster_path: movie.poster_path,
        backdrop_path: movie.backdrop_path,
        vote_average: movie.vote_average,
        torrent,
      }, next);
      if (!success) throw new Error("Torrent favorite update failed");
      setSaved((current) => {
        const updated = new Set(current);
        if (next) updated.add(magnet);
        else updated.delete(magnet);
        return updated;
      });
    } catch (error) {
      console.error("Failed to update torrent favorite:", error);
      toaster.toast({ title: t("watchlist"), body: t("torrentFavoriteError") });
    } finally {
      pending.current.delete(magnet);
    }
  }, [movie, mediaType, saved, t]);

  return { saved, toggle };
}
