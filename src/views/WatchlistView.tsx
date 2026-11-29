import { FC, memo, useEffect, useRef, useState, useCallback } from "react";
import { Focusable } from "@decky/ui";
import { FaPlay, FaTrash, FaBookmark, FaStar } from "react-icons/fa";
import { MediaItem, TorrentFavorite, TorrentItem, WatchlistItem } from "../types";
import { rpcGetWatchlist, rpcRemoveFromWatchlist, getImageUrl } from "../api";
import { getActiveDocument } from "../runtime/activeDoc";
import { playNavSound } from "../runtime/navSound";
import { setBackdropMovie } from "../runtime/backdropBus";
import { isModalOpen, isUserInTabs, isPlayerActive } from "../runtime/homeInputBus";
import { useGridNavigation, scrollCardHorizontal } from "../hooks/useGridNavigation";
import { useEnsureFocus } from "../hooks/useEnsureFocus";
import { useI18n } from "../i18n";
import { getTorrentFavorites, setTorrentFavorite, subscribeTorrentFavorites } from "../services/torrentFavorites";

type FavoriteItem = WatchlistItem | TorrentFavorite;

function favoriteKey(item: FavoriteItem) {
  return `${"torrent" in item ? "torrent" : "media"}-${item.id}`;
}

interface WatchlistViewProps {
  onSelectMovie: (movie: MediaItem, selectedTorrent?: TorrentItem) => void;
  onNavigateToCatalog?: () => void;
  onNavigateUp?: () => void;
}

export const WatchlistView: FC<WatchlistViewProps> = memo(({ onSelectMovie, onNavigateToCatalog, onNavigateUp }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<FavoriteItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const mountedRef = useRef<boolean>(true);
  const refreshId = useRef(0);
  const { t } = useI18n();

  const refreshList = useCallback(async () => {
    const request = ++refreshId.current;
    const [media, torrents] = await Promise.allSettled([rpcGetWatchlist(), getTorrentFavorites()]);
    if (!mountedRef.current || request !== refreshId.current) return;

    setItems((previous) => {
      const mediaItems = media.status === "fulfilled" && Array.isArray(media.value)
        ? media.value : previous.filter((item) => !("torrent" in item));
      const torrentItems = torrents.status === "fulfilled" && Array.isArray(torrents.value)
        ? torrents.value : previous.filter((item) => "torrent" in item);
      return [...mediaItems, ...torrentItems].sort((a, b) =>
        (b.created_at || "").localeCompare(a.created_at || "") || (b.id || 0) - (a.id || 0)
      );
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refreshList();
    const unsubscribe = subscribeTorrentFavorites(refreshList);
    const interval = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        refreshList();
      }
    }, 5000);
    return () => {
      mountedRef.current = false;
      unsubscribe();
      clearInterval(interval);
    };
  }, [refreshList]);

  // Синхронизация бэкдропа с элементами избранного
  useEffect(() => {
    if (items.length === 0) {
      setBackdropMovie(null, true);
    } else {
      const first = items[0];
      setBackdropMovie({
        id: first.tmdb_id,
        title: first.title,
        original_title: first.original_title,
        release_date: first.year,
        poster_path: first.poster_path,
        backdrop_path: first.backdrop_path,
        vote_average: first.vote_average,
        overview: first.overview,
        media_type: first.media_type,
      });
    }
  }, [items]);

  useEffect(() => {
    if (isModalOpen() || isUserInTabs() || isPlayerActive()) return;
    const doc = getActiveDocument(rootRef.current);
    const active = doc?.activeElement;
    const root = rootRef.current;
    if (!root) return;
    if (!active || active === doc?.body || !root.contains(active)) {
      const target = root.querySelector<HTMLElement>(".projacktor-empty-cta-btn, .projacktor-dl-poster-btn, .projacktor-dl-btn-play");
      if (target) {
        try {
          doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          try {
            (target as any).TakeFocus?.(0);
          } catch {}
          target.focus();
          target.classList.add("gpfocus");
          target.classList.add("gpfocuswithin");
        } catch {}
      }
    }
  }, [items, loading]);

  const handleRemove = useCallback(
    async (item: FavoriteItem, e?: any) => {
      if (e) {
        try {
          e.stopPropagation();
          e.preventDefault();
        } catch {}
      }
      playNavSound();
      try {
        if ("torrent" in item) {
          if (!await setTorrentFavorite(item, false)) throw new Error("Torrent favorite removal failed");
        } else if (await rpcRemoveFromWatchlist(item.tmdb_id, item.media_type)) {
          refreshList();
          setItems((prev) => prev.filter((entry) => favoriteKey(entry) !== favoriteKey(item)));
        }
      } catch (err) {
        console.error("Failed to remove from watchlist:", err);
      }
    },
    [refreshList]
  );

  const handleCardClick = useCallback(
    (item: FavoriteItem, e?: any) => {
      if (e) {
        try {
          e.stopPropagation();
          e.preventDefault();
        } catch {}
      }
      playNavSound();
      const mediaItem: MediaItem = {
        id: item.tmdb_id,
        title: item.title,
        original_title: item.original_title,
        release_date: item.year,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path,
        vote_average: item.vote_average,
        overview: item.overview,
        media_type: item.media_type,
      };
      onSelectMovie(mediaItem, "torrent" in item ? item.torrent : undefined);
    },
    [onSelectMovie]
  );

  const handleCardFocus = useCallback((item: WatchlistItem, cardEl: HTMLElement | null) => {
    const mediaItem: MediaItem = {
      id: item.tmdb_id,
      title: item.title,
      original_title: item.original_title,
      release_date: item.year,
      poster_path: item.poster_path,
      backdrop_path: item.backdrop_path,
      vote_average: item.vote_average,
      overview: item.overview,
      media_type: item.media_type,
    };
    setBackdropMovie(mediaItem);
    scrollCardHorizontal(rowRef.current, cardEl);
  }, []);

  // Авто-фокус на первой карточке
  useEnsureFocus(() => {
    if (isModalOpen() || isUserInTabs()) return true;
    const root = rootRef.current;
    if (!root) return false;
    const doc = getActiveDocument(root);
    const active = doc?.activeElement;
    if (active && active !== doc?.body && root.contains(active)) {
      return true;
    }
    const target = root.querySelector<HTMLElement>(
      ".projacktor-dl-poster-btn, .projacktor-empty-cta-btn"
    );
    if (target) {
      try {
        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
        try {
          (target as any).TakeFocus?.(0);
        } catch {}
        target.focus();
        target.classList.add("gpfocus");
        target.classList.add("gpfocuswithin");
        if (items.length > 0) {
          handleCardFocus(items[0], target.closest(".projacktor-dl-grid-card"));
        }
      } catch {}
      return true;
    }
    return false;
  }, [items.length, handleCardFocus]);

  const { handleGamepadDirection } = useGridNavigation({
    rootRef,
    rowRef,
    items,
    onCardFocus: handleCardFocus,
    supportsPosterFocus: true,
    onNavigateUp,
  });

  return (
    <Focusable
      ref={rootRef}
      noFocusRing
      className="projacktor-library-content"
      onGamepadDirection={handleGamepadDirection}
    >
      {/* Шапка избранного */}
      <div className="projacktor-section-header-row">
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span className="projacktor-section-title">{t("watchlist")}</span>
        </div>
      </div>

      {items.length === 0 ? (
        <div
          className="projacktor-empty-lib"
          style={{ textAlign: "center", padding: "60px 20px", color: "rgba(255,255,255,0.4)" }}
        >
            <>
              <FaBookmark size={36} style={{ marginBottom: 16, opacity: 0.3 }} />
              <div style={{ fontSize: 16, fontWeight: 600, color: "#fff", marginBottom: 6 }}>
                {t("watchlistEmptyTitle")}
              </div>
              <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", marginBottom: 20 }}>
                {t("watchlistEmptyDesc")}
              </div>
              {onNavigateToCatalog && (
                <Focusable
                  role="button"
                  autoFocus
                  tabIndex={0}
                  className="ds-btn ds-btn--primary projacktor-empty-cta-btn"
                  onClick={onNavigateToCatalog}
                  onActivate={onNavigateToCatalog}
                  onGamepadDirection={(evt: any) => {
                    if (evt?.detail?.button === 9) {
                      try { evt?.preventDefault?.(); evt?.stopPropagation?.(); } catch {}
                      onNavigateUp?.();
                      return false;
                    }
                    return undefined;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      e.stopPropagation();
                      onNavigateUp?.();
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "10px 24px",
                    fontSize: 13,
                    fontWeight: 700,
                    borderRadius: 4,
                    cursor: "pointer",
                  }}
                >
                  {t("goToCatalog")}
                </Focusable>
              )}
            </>
        </div>
      ) : (
        <div ref={rowRef} className="projacktor-downloads-grid">
          {items.map((item, index) => {
            const posterUrl = item.poster_path ? getImageUrl(item.poster_path) : null;
            const isTv = item.media_type === "tv";
            const torrent = "torrent" in item ? item.torrent : undefined;
            const cardTitle = torrent?.title || item.title;

            return (
              <div
                key={favoriteKey(item)}
                className="projacktor-dl-grid-card"
                data-item-id={torrent ? favoriteKey(item) : item.id}
                data-card-index={index}
              >
                {/* Постер / Карточка */}
                <Focusable
                  className="projacktor-dl-poster-btn"
                  noFocusRing
                  tabIndex={0}
                  onClick={() => handleCardClick(item)}
                  onActivate={() => handleCardClick(item)}
                  onFocus={(e: any) => handleCardFocus(item, e.currentTarget?.closest(".projacktor-dl-grid-card"))}
                  title={cardTitle}
                >
                  {posterUrl ? (
                    <img
                      src={posterUrl}
                      alt={item.title}
                      className="projacktor-dl-poster-img"
                      loading="lazy"
                      draggable={false}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="projacktor-dl-poster-placeholder">
                      <span>{item.title}</span>
                    </div>
                  )}

                  {/* Бейдж типа медиа */}
                  <div className="projacktor-dl-badge-status queued">
                    {torrent ? <><FaStar aria-hidden /> {t("torrentFavoriteBadge")}</> : isTv ? t("seriesBadge") : t("movieBadge")}
                  </div>

                  {/* Рейтинг */}
                  {item.vote_average && item.vote_average > 0 ? (
                    <div className="projacktor-card-rating">
                      ★ {item.vote_average.toFixed(1)}
                    </div>
                  ) : null}
                </Focusable>

                {/* Название и год */}
                <div className="projacktor-dl-info">
                  <div className="projacktor-dl-title" title={cardTitle}>
                    {cardTitle}
                  </div>
                  {torrent ? (
                    <div className="projacktor-dl-year">{[torrent.quality, torrent.size, torrent.tracker].filter(Boolean).join(" · ")}</div>
                  ) : item.year ? (
                    <div className="projacktor-dl-year">{item.year}</div>
                  ) : null}
                </div>

                {/* Нижняя панель действий */}
                <div className="projacktor-dl-card-btns">
                  {/* Кнопка Открыть/Смотреть */}
                  <Focusable
                    className="projacktor-dl-btn-play success"
                    noFocusRing
                    tabIndex={0}
                    onClick={(e: any) => handleCardClick(item, e)}
                    onActivate={(e: any) => handleCardClick(item, e)}
                    title={t("openProject")}
                  >
                    <FaPlay style={{ fontSize: 10, marginLeft: 1 }} />
                  </Focusable>

                  {/* Кнопка Удалить из избранного */}
                  <Focusable
                    className="projacktor-dl-btn-icon danger"
                    noFocusRing
                    tabIndex={0}
                    onClick={(e: any) => handleRemove(item, e)}
                    onActivate={(e: any) => handleRemove(item, e)}
                    title={t(torrent ? "removeTorrentFavorite" : "removeFromWatchlist")}
                  >
                    <FaTrash style={{ fontSize: 9.5 }} />
                  </Focusable>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Focusable>
  );
});
