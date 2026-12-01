import { FC, memo, useEffect, useRef, useCallback } from "react";
import { Focusable, showModal } from "@decky/ui";
import { FaPlay, FaPause, FaDownload, FaTrash, FaMoon, FaSync, FaFilm } from "react-icons/fa";
import { EpisodeItem, LibraryItem, PlayerMediaInfo, PlaylistItem } from "../types";
import { formatSpeed, getImageUrl } from "../api";
import { buildEpisodePlaylist, preparePlaylistEpisode } from "../services/episodePlaylist";
import { useLibrary } from "../hooks/useLibrary";
import { useEnsureFocus } from "../hooks/useEnsureFocus";
import { getActiveDocument } from "../runtime/activeDoc";
import { isModalOpen, isUserInTabs, isPlayerActive } from "../runtime/homeInputBus";
import { EpisodesModal } from "../components/EpisodesModal";
import { setBackdropMovie } from "../runtime/backdropBus";
import { useGridNavigation, scrollCardHorizontal } from "../hooks/useGridNavigation";
import { useI18n } from "../i18n";

function parseEpisodeInfo(fileName: string, season?: number, ep?: number) {
  if (season !== undefined && ep !== undefined && ep !== null && ep !== 999999) {
    return { season: season || 1, episode: ep };
  }
  const sEpMatch = fileName.match(/(?:s|season\s*)(\d{1,3})(?:e|x|episode\s*|\b[.\s_-]+)(\d{1,4})/i);
  if (sEpMatch) {
    return { season: parseInt(sEpMatch[1], 10), episode: parseInt(sEpMatch[2], 10) };
  }
  const epMatch = fileName.match(/(?:e|ep|серия\s*)(\d{1,4})/i);
  if (epMatch) {
    return { season: season || 1, episode: parseInt(epMatch[1], 10) };
  }
  const numMatch = fileName.match(/(\d+)/);
  if (numMatch) {
    return { season: season || 1, episode: parseInt(numMatch[1], 10) };
  }
  return { season: season || 1, episode: 999999 };
}

function getSortedDownloadedEpisodes(item: LibraryItem) {
  if (!item.files || item.files.length === 0) return [];

  return [...item.files]
    .filter((f) => f.file_size > 100 * 1024)
    .sort((a, b) => {
      const infoA = parseEpisodeInfo(a.file_name, a.season_number, a.episode_number);
      const infoB = parseEpisodeInfo(b.file_name, b.season_number, b.episode_number);
      if (infoA.season !== infoB.season) return infoA.season - infoB.season;
      if (infoA.episode !== infoB.episode) return infoA.episode - infoB.episode;
      return a.file_name.localeCompare(b.file_name, undefined, { numeric: true });
    });
}

interface LibraryViewProps {
  onPlayVideo: (
    filePath: string,
    title: string,
    isOnline: boolean,
    torrentHash?: string,
    mediaInfo?: PlayerMediaInfo,
    initialTime?: number,
    playlist?: PlaylistItem[]
  ) => void;
  onActivateMagicBlack?: () => void;
  onNavigateToCatalog?: () => void;
  onNavigateToSettings?: () => void;
  onNavigateUp?: () => void;
}

export const LibraryView: FC<LibraryViewProps> = memo(
  ({ onPlayVideo, onActivateMagicBlack, onNavigateToCatalog, onNavigateToSettings, onNavigateUp }) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    const lastInteractedItemIdRef = useRef<number | string | null>(null);
    const lastFocusedCardIdRef = useRef<string | null>(null);
    const lastFocusedBtnSelectorRef = useRef<string | null>(null);
    const isOpeningEpisodesModalRef = useRef<boolean>(false);
    const { t, locale } = useI18n();

    const {
      library,
      isInitialLoading,
      libraryError,
      refreshLibrary,
      pauseDownload,
      resumeDownload,
      startDownload,
      deleteItem,
      downloadEpisode,
      pauseEpisodeDownload,
      cancelEpisodeDownload,
      deleteEpisode,
    } = useLibrary(rootRef, onPlayVideo);

    const getParentWindow = (): EventTarget => {
      try {
        const win =
          (window as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance?.BrowserWindow ||
          (window as any).SteamUIStore?.GetFocusedWindowInstance?.()?.BrowserWindow ||
          document.defaultView ||
          window;
        return win as EventTarget;
      } catch {
        return window as EventTarget;
      }
    };

    const episodeLaunchPending = useRef(false);
    const handleWatchEpisode = useCallback(async (
      item: LibraryItem, epIndex: number, localFilePath: string | undefined, episodes: EpisodeItem[],
    ) => {
      if (episodeLaunchPending.current) return;
      episodeLaunchPending.current = true;
      try {
        const playlist = buildEpisodePlaylist(episodes, {
          mediaId: item.id,
          tmdbId: item.tmdb_id,
          title: item.title,
          mediaType: "tv",
          year: item.year,
          posterPath: item.poster_path,
          backdropPath: item.backdrop_path,
          overview: item.overview,
        });
        const episode = playlist.find((entry) => entry.episodeIndex === epIndex);
        if (!episode) return;
        if (localFilePath && episode.downloaded) episode.filePath = localFilePath;
        const source = await preparePlaylistEpisode(episode);
        if (!source) return;
        episode.filePath = source.filePath;
        onPlayVideo(source.filePath, episode.title, source.isOnline, source.torrentHash, source.mediaInfo, 0, playlist);
      } catch (error) {
        console.error("Ошибка запуска серии:", error);
      } finally {
        episodeLaunchPending.current = false;
      }
    }, [onPlayVideo]);

    const handlePlaySeries = useCallback((item: LibraryItem) => {
      const first = getSortedDownloadedEpisodes(item)[0];
      if (!first) {
        handleOpenEpisodes(item);
        return;
      }
      const info = parseEpisodeInfo(first.file_name, first.season_number, first.episode_number);
      onPlayVideo(first.file_path, `${item.title} - ${first.file_name}`, false, undefined, {
        mediaId: item.id,
        tmdbId: item.tmdb_id,
        title: item.title,
        mediaType: "tv",
        year: item.year,
        posterPath: item.poster_path,
        backdropPath: item.backdrop_path,
        overview: item.overview,
        episodeName: first.file_name,
        seasonNumber: info.season,
        episodeNumber: info.episode !== 999999 ? info.episode : undefined,
      }, 0);
    }, [onPlayVideo]);

    // Открытие модалки серий через нативный Decky showModal — B кнопка работает автоматически
    const handleOpenEpisodes = useCallback((item: LibraryItem) => {
      if (isOpeningEpisodesModalRef.current) return;
      const root = rootRef.current;
      const doc = getActiveDocument(root);
      if (doc?.querySelector(".projacktor-modal-root")) return;

      isOpeningEpisodesModalRef.current = true;
      setTimeout(() => {
        isOpeningEpisodesModalRef.current = false;
      }, 600);

      lastInteractedItemIdRef.current = item.id;
      let modalInstance: any = null;
      const close = (refocus = true) => {
        isOpeningEpisodesModalRef.current = false;
        if (modalInstance && typeof modalInstance.Close === "function") {
          modalInstance.Close();
        }
        refreshLibrary();
        if (!refocus) return;
        // Возвращаем фокус на карточку после закрытия
        setTimeout(() => {
          if (isModalOpen()) return;
          const currentRoot = rootRef.current;
          if (!currentRoot) return;
          const currentDoc = getActiveDocument(currentRoot);
          const card = currentRoot.querySelector<HTMLElement>(
            `[data-item-id="${item.id}"]`
          );
          const target = card?.querySelector<HTMLElement>(
            ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-dl-card-btns [tabindex='0']"
          );
          if (target) {
            currentDoc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
            target.focus();
            target.classList.add("gpfocus");
            scrollCardHorizontal(rowRef.current, card);
          }
        }, 80);
      };
      modalInstance = showModal(
        <EpisodesModal
          item={item}
          closeModal={() => close(true)}
          onWatchOnline={(i, epIdx, localFilePath, episodes) => { close(false); void handleWatchEpisode(i, epIdx, localFilePath, episodes); }}
          onDownloadEpisode={(i, ep) => downloadEpisode(i, ep)}
          onPauseEpisodeDownload={(i, ep) => pauseEpisodeDownload(i, ep)}
          onCancelEpisodeDownload={(i, ep) => cancelEpisodeDownload(i, ep)}
          onDeleteEpisode={(i, ep) => deleteEpisode(i, ep)}
        />,
        getParentWindow(),
        { bHideActionIcons: true }
      );
    }, [handleWatchEpisode, downloadEpisode, pauseEpisodeDownload, cancelEpisodeDownload, deleteEpisode, refreshLibrary]);

    const handleDelete = useCallback(
      (item: LibraryItem, e?: any) => {
        if (e) {
          try {
            e.stopPropagation();
            e.preventDefault();
          } catch {}
        }

        // Предварительный перенос фокуса на соседнюю карточку при удалении
        const root = rootRef.current;
        const doc = getActiveDocument(root);
        const card = (e?.target as HTMLElement)?.closest(".projacktor-dl-grid-card") ||
          root?.querySelector(`[data-item-id="${item.id}"]`);
        const nextCard = (card?.nextElementSibling || card?.previousElementSibling) as HTMLElement;
        const targetToFocus = nextCard?.querySelector<HTMLElement>(
          ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-dl-card-btns [tabindex='0']"
        );
        if (targetToFocus && doc) {
          doc.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          try { (targetToFocus as any).TakeFocus?.(0); } catch {}
          targetToFocus.focus();
          targetToFocus.classList.add("gpfocus");
        }

        deleteItem(item.id);
      },
      [deleteItem]
    );

    const magicBlackCooldownRef = useRef<number>(0);

    const handleActivateMagicBlack = useCallback(
      (item: LibraryItem, e?: any) => {
        if (e) {
          try {
            e.stopPropagation();
            e.preventDefault();
          } catch {}
        }
        const now = Date.now();
        if (now - magicBlackCooldownRef.current < 600) return;
        magicBlackCooldownRef.current = now;

        if (item.download_status === "paused") {
          resumeDownload(item.id);
        } else if (item.download_status !== "downloading") {
          startDownload(item);
        }

        onActivateMagicBlack?.();
      },
      [resumeDownload, startDownload, onActivateMagicBlack]
    );

    // Синхронизация бэкдропа с элементами библиотеки
    useEffect(() => {
      if (!isInitialLoading) {
        if (library.length === 0) {
          setBackdropMovie(null, true);
        } else {
          // Если фокус уже на карточке — берем ее фильм, иначе берем первый фильм списка
          const root = rootRef.current;
          const doc = getActiveDocument(root);
          const active = doc?.activeElement;
          if (active && root?.contains(active)) {
            const card = active.closest(".projacktor-dl-grid-card") as HTMLElement;
            if (card) {
              const id = card.getAttribute("data-item-id");
              const found = library.find((i) => String(i.id) === id);
              if (found) {
                setBackdropMovie(found as any);
                return;
              }
            }
          }
          setBackdropMovie(library[0] as any);
        }
      }
    }, [library, isInitialLoading]);

    // Авто-фокус на элементе библиотеки при переходе во вкладку
    useEnsureFocus(() => {
      if (isModalOpen() || isUserInTabs() || isPlayerActive()) return true;
      const root = rootRef.current;
      if (!root) return false;
      const doc = getActiveDocument(root);
      const active = doc?.activeElement;
      if (active && active !== doc?.body && root.contains(active)) {
        return true;
      }

      const target = root.querySelector<HTMLElement>(
        ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-dl-card-btns [tabindex='0'], .projacktor-empty-cta-btn"
      );
      if (target) {
        try {
          doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          target.focus();
          target.classList.add("gpfocus");
          // Синхронизируем бэкдроп карточки, получившей фокус
          const card = target.closest(".projacktor-dl-grid-card") as HTMLElement;
          if (card) {
            const id = card.getAttribute("data-item-id");
            const found = library.find((i) => String(i.id) === id);
            if (found) {
              setBackdropMovie(found as any);
            }
          }
        } catch {}
        return true;
      }
      return false;
    }, [library.length]);

    // Строгая блокировка горизонтального скролла в контейнере библиотеки
    useEffect(() => {
      const root = rootRef.current;
      if (!root) return;

      const lockHorizontal = () => {
        if (root.scrollLeft !== 0) {
          root.scrollLeft = 0;
        }
      };

      root.addEventListener("scroll", lockHorizontal, { passive: true });
      root.addEventListener("focusin", lockHorizontal, { passive: true });
      window.addEventListener("scroll", lockHorizontal, { passive: true });
      return () => {
        root.removeEventListener("scroll", lockHorizontal);
        root.removeEventListener("focusin", lockHorizontal);
        window.removeEventListener("scroll", lockHorizontal);
      };
    }, []);

    // Отслеживаем активную карточку и кнопку для сохранения фокуса при обновлении прогресса
    useEffect(() => {
      const root = rootRef.current;
      if (!root) return;

      const onFocusIn = (e: FocusEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target || !root.contains(target)) return;
        const card = target.closest(".projacktor-dl-grid-card") as HTMLElement | null;
        if (card) {
          const id = card.getAttribute("data-item-id");
          if (id) lastFocusedCardIdRef.current = id;
          if (target.classList.contains("projacktor-dl-poster-btn")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-poster-btn";
          } else if (target.classList.contains("projacktor-dl-btn-play")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-btn-play";
          } else if (target.classList.contains("projacktor-dl-btn-pause")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-btn-pause, .projacktor-dl-btn-resume";
          } else if (target.classList.contains("projacktor-dl-btn-resume")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-btn-resume, .projacktor-dl-btn-pause";
          } else if (target.classList.contains("projacktor-dl-btn-cancel")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-btn-cancel";
          } else if (target.classList.contains("projacktor-dl-btn-magic-black")) {
            lastFocusedBtnSelectorRef.current = ".projacktor-dl-btn-magic-black";
          } else {
            lastFocusedBtnSelectorRef.current = null;
          }
          scrollCardHorizontal(rowRef.current, card);
        }
      };

      root.addEventListener("focusin", onFocusIn);
      return () => root.removeEventListener("focusin", onFocusIn);
    }, []);

    const { handleGamepadDirection: handleGamepadDir } = useGridNavigation({
      rootRef,
      rowRef,
      items: library,
      supportsPosterFocus: true,
      onCardFocus: (item) => setBackdropMovie(item as any),
      onNavigateUp,
    });

    useEffect(() => {
      if (isModalOpen() || isPlayerActive() || isUserInTabs()) return;
      const doc = getActiveDocument(rootRef.current);
      const active = doc?.activeElement;
      const root = rootRef.current;
      if (!root) return;

      // Если фокус УЖЕ находится внутри активного элемента библиотеки, не сбрасываем его!
      if (active && active !== doc?.body && root.contains(active)) {
        return;
      }

      // Если фокус потерян (например, при перерисовке списка загрузок React'ом):
      let target: HTMLElement | null = null;
      if (lastFocusedCardIdRef.current) {
        const lastCard = root.querySelector<HTMLElement>(`[data-item-id="${lastFocusedCardIdRef.current}"]`);
        if (lastCard) {
          if (lastFocusedBtnSelectorRef.current) {
            target = lastCard.querySelector<HTMLElement>(lastFocusedBtnSelectorRef.current);
          }
          if (!target) {
            target = lastCard.querySelector<HTMLElement>(
              ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-dl-card-btns [tabindex='0']"
            );
          }
        }
      }

      if (!target) {
        target = root.querySelector<HTMLElement>(
          ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-dl-card-btns [tabindex='0'], .projacktor-empty-cta-btn"
        );
      }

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
    }, [library, libraryError]);

    return (

      <Focusable
        ref={rootRef}
        noFocusRing
        className="projacktor-library-content"
        onGamepadDirection={handleGamepadDir}
      >
      {/* Шапка загрузок */}
      <div className="projacktor-section-header-row">
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span className="projacktor-section-title">{t("library")}</span>
        </div>
      </div>

      {isInitialLoading && <p role="status">{t("loading")}</p>}
      {libraryError && (
        <div>
          <p role="status">{t("libraryLoadError")}</p>
          <Focusable
            role="button"
            tabIndex={0}
            noFocusRing
            className="ds-btn ds-btn--primary projacktor-empty-cta-btn"
            onClick={refreshLibrary}
            onActivate={refreshLibrary}
          >
            {t("retry")}
          </Focusable>
        </div>
      )}
      {!isInitialLoading && !libraryError && library.length === 0 && (
        <div
          className="projacktor-empty-lib"
          style={{ textAlign: "center", padding: "60px 20px", color: "rgba(255,255,255,0.4)" }}
        >
          <div style={{ fontSize: 16, fontWeight: 600, color: "#fff", marginBottom: 6 }}>
            {t("libraryEmptyTitle")}
          </div>
          <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", marginBottom: 20 }}>
            {t("libraryEmptyDesc")}
          </div>
          {(onNavigateToSettings || onNavigateToCatalog) && (
            <Focusable
              role="button"
              autoFocus
              tabIndex={0}
              noFocusRing
              className="ds-btn ds-btn--primary projacktor-empty-cta-btn"
              onClick={onNavigateToSettings ?? onNavigateToCatalog}
              onActivate={onNavigateToSettings ?? onNavigateToCatalog}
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
                gap: 8,
                padding: "10px 24px",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
                backgroundColor: "#0078d4",
                color: "#fff",
              }}
            >
              {!onNavigateToSettings && <FaFilm style={{ fontSize: 13 }} />}
              {t(onNavigateToSettings ? "settings" : "goToCatalog")}
            </Focusable>
          )}
        </div>
      )}

      {library.length > 0 && (
        <div ref={rowRef} className="projacktor-downloads-grid">
            {library.map((item, index) => {
              const isTv = item.media_type === "tv" || (item.files && item.files.length > 1) || (item.total_episodes_count !== undefined && item.total_episodes_count > 1);
              const isError = item.download_status === "error";
              const progress = Math.min(100, Math.max(0, item.download_progress || 0));
              const isDownloadFinished = item.download_status === "completed" || progress >= 99.9;
              const isActualDownloading = item.download_status === "downloading" && !isDownloadFinished && ((item.download_speed || 0) > 0 || progress < 100);
              const isDownloading = isActualDownloading;
              const isPaused = item.download_status === "paused";
              const hasLocalFiles = !!(item.files && item.files.length > 0);
              const localFilePath = hasLocalFiles && item.files ? item.files[0].file_path : null;

              const downloadedEps = item.downloaded_episodes_count !== undefined
                ? item.downloaded_episodes_count
                : (item.files ? item.files.filter((f) => f.file_size > 100 * 1024).length : 0);
              const totalEps = item.total_episodes_count || 0;

              // Фильм считается полностью скачанным ТОЛЬКО если:
              // 1) Для сериалов: все серии есть на диске
              // 2) Для фильмов: есть реальный физический файл на диске (hasLocalFiles) И статус не error!
              const isCompleted = isTv
                ? (totalEps > 0 && downloadedEps >= totalEps)
                : (!isError && hasLocalFiles && (isDownloadFinished || hasLocalFiles));

              // Если физический файл есть на диске, фильм или серия ВСЕГДА может быть проигран напрямую!
              const canPlayDirect = hasLocalFiles && !!localFilePath && (!isTv || totalEps <= 1 || downloadedEps >= totalEps);

              const handlePrimaryAction = (e?: any) => {
                if (e) {
                  try {
                    e.stopPropagation();
                    e.preventDefault();
                  } catch {}
                }
                if (isOpeningEpisodesModalRef.current) return;
                lastInteractedItemIdRef.current = item.id;
                if (isTv) {
                  // Для сериалов ВСЕГДА открываем список серий, чтобы не включать случайно первую попавшуюся серию
                  handleOpenEpisodes(item);
                } else if (localFilePath) {
                  const mediaInfo: PlayerMediaInfo = {
                    tmdbId: item.tmdb_id,
                    title: item.title,
                    mediaType: (item.media_type as any) || "movie",
                    year: item.year,
                    posterPath: item.poster_path,
                    backdropPath: item.backdrop_path,
                    overview: item.overview,
                  };
                  onPlayVideo(localFilePath, item.title, false, undefined, mediaInfo);
                }
              };

              let badgeText: string | null = null;
              let badgeClass = "";
              if (isError) {
                badgeText = locale === "en" ? "Error" : "Ошибка";
                badgeClass = "danger";
              } else if (isCompleted) {
                // "✓ Скачано" пишем ТОЛЬКО когда загружены абсолютно все серии (или фильм целиком)
                badgeText = t("downloadedBadge");
                badgeClass = "completed";
              } else if (isTv && (downloadedEps > 0 || hasLocalFiles) && !isActualDownloading) {
                // Скачана часть серий (например, одна или две) и активной загрузки нет - пишем точное количество серий
                const count = downloadedEps > 0 ? downloadedEps : (item.files ? item.files.length : 1);
                const epWord = locale === "en"
                  ? (count === 1 ? "episode" : "episodes")
                  : (count % 10 === 1 && count % 100 !== 11 ? "серия" : (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20) ? "серии" : "серий"));
                badgeText = totalEps > 0
                  ? `${count} ${t("episodesOf")} ${totalEps} ${t("episodesPlural")}`
                  : `${count} ${epWord}`;
                badgeClass = "queued";
              } else if (isDownloading) {
                const spd = formatSpeed(item.download_speed || 0);
                badgeText = `${progress.toFixed(0)}% • ${spd}`;
                badgeClass = "downloading";
              } else if (isPaused) {
                badgeText = progress > 0 ? `${t("pausedBadge")} (${progress.toFixed(0)}%)` : t("pausedBadge");
                badgeClass = "paused";
              } else if (isTv && (downloadedEps > 0 || hasLocalFiles)) {
                const count = downloadedEps > 0 ? downloadedEps : (item.files ? item.files.length : 1);
                const epWord = locale === "en"
                  ? (count === 1 ? "episode" : "episodes")
                  : (count % 10 === 1 && count % 100 !== 11 ? "серия" : (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20) ? "серии" : "серий"));
                badgeText = totalEps > 0
                  ? `${count} ${t("episodesOf")} ${totalEps} ${t("episodesPlural")}`
                  : `${count} ${epWord}`;
                badgeClass = "queued";
              }

              return (
                <div
                  key={item.id}
                  className="projacktor-dl-grid-card"
                  data-item-id={item.id}
                  data-card-index={index}
                  onClick={(e: any) => {
                    if (e?.target?.closest?.('.projacktor-dl-poster-btn') || e?.target?.closest?.('.projacktor-dl-card-btns')) return;
                    handlePrimaryAction(e);
                  }}
                  onFocusCapture={() => setBackdropMovie(item as any)}
                  onMouseEnter={() => setBackdropMovie(item as any)}
                >
                  {/* Постер с поддержкой фокуса и переходов D-Pad */}
                  <Focusable
                    className="projacktor-dl-poster-btn"
                    noFocusRing
                    tabIndex={0}
                    onClick={(e: any) => handlePrimaryAction(e)}
                    onActivate={(e: any) => handlePrimaryAction(e)}
                    onFocus={() => setBackdropMovie(item as any)}
                    onMouseEnter={() => setBackdropMovie(item as any)}
                    title={item.title}
                  >
                    {item.poster_path ? (
                      <img
                        src={getImageUrl(item.poster_path)}
                        alt={item.title}
                        className="projacktor-dl-poster-img"
                        loading="lazy"
                        draggable={false}
                        onError={(e) => {
                          const img = e.currentTarget as HTMLImageElement;
                          img.style.display = "none";
                          const ph = img.parentElement?.querySelector(".projacktor-dl-poster-placeholder") as HTMLElement;
                          if (ph) ph.style.display = "flex";
                        }}
                      />
                    ) : null}

                    {/* Стилизованная заглушка для видео без обложки TMDB или при ошибке сети */}
                    <div
                      className="projacktor-dl-poster-placeholder"
                      style={{ display: item.poster_path ? "none" : "flex" }}
                    >
                      <FaFilm className="projacktor-dl-placeholder-icon" />
                      <div className="projacktor-dl-placeholder-title" title={item.title}>
                        {item.title}
                      </div>
                    </div>

                    {/* Бейдж статуса (только реальные статусы: Скачано, Загрузка, Пауза) */}
                    {badgeText && (
                      <div className={`projacktor-dl-badge-status ${badgeClass}`}>
                        {badgeText}
                      </div>
                    )}

                    {/* Бейдж качества или типа (показываем когда не скачивается, чтобы не перегружать постер) */}
                    {!isDownloading && (item.effective_quality || isTv) && (
                      <div className="projacktor-dl-badge-quality">
                        {item.effective_quality || t("seriesBadge")}
                      </div>
                    )}

                    {/* Встроенный прогресс-бар внизу постера */}
                    {(isDownloading || isPaused || isCompleted || (isTv && downloadedEps > 0)) && (
                      <div className="projacktor-dl-bar-bg">
                        <div
                          className={`projacktor-dl-bar-fill ${
                            isCompleted
                              ? "completed"
                              : isDownloading
                              ? "downloading"
                              : isPaused
                              ? "paused"
                              : "queued"
                          }`}
                          style={{
                            width: `${
                              isCompleted
                                ? 100
                                : isDownloading || isPaused
                                ? progress
                                : totalEps > 0
                                ? Math.min(100, Math.round(((downloadedEps || (hasLocalFiles ? 1 : 0)) / totalEps) * 100))
                                : hasLocalFiles
                                ? 100
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    )}
                  </Focusable>

                  {/* Название */}
                  <div className="projacktor-dl-info">
                    <div className="projacktor-dl-title" title={item.title}>
                      {item.title}
                    </div>
                    {item.year ? (
                      <div className="projacktor-dl-year">{item.year}</div>
                    ) : null}
                  </div>

                  {/* Кнопки действий */}
                  <div className="projacktor-dl-card-btns" onClick={(e) => e.stopPropagation()}>
                    {/* Кнопка Смотреть: для фильмов — если скачан; для сериалов — если скачана хоть одна серия */}
                    {isTv ? (
                      (downloadedEps > 0 || hasLocalFiles) && (
                        <Focusable
                          className="projacktor-dl-btn-play success"
                          noFocusRing
                          tabIndex={0}
                          onActivate={(e: any) => {
                            if (e) {
                              try { e.stopPropagation(); e.preventDefault(); } catch {}
                            }
                            handlePlaySeries(item);
                          }}
                          onClick={(e: any) => {
                            if (e) {
                              try { e.stopPropagation(); e.preventDefault(); } catch {}
                            }
                            handlePlaySeries(item);
                          }}
                          onFocus={() => setBackdropMovie(item as any)}
                          onMouseEnter={() => setBackdropMovie(item as any)}
                          title={t("watch")}
                        >
                          <FaPlay style={{ fontSize: 10, marginLeft: 1 }} />
                        </Focusable>
                      )
                    ) : (
                      (canPlayDirect || (hasLocalFiles && !isError)) && (
                        <Focusable
                          className="projacktor-dl-btn-play success"
                          noFocusRing
                          tabIndex={0}
                          onActivate={(e: any) => handlePrimaryAction(e)}
                          onClick={(e: any) => handlePrimaryAction(e)}
                          onFocus={() => setBackdropMovie(item as any)}
                          onMouseEnter={() => setBackdropMovie(item as any)}
                          title={t("watchFile")}
                        >
                          <FaPlay style={{ fontSize: 10, marginLeft: 1 }} />
                        </Focusable>
                      )
                    )}

                    {/* Кнопка Повторить при ошибке */}
                    {isError && (
                      <Focusable
                        className="projacktor-dl-btn-icon"
                        noFocusRing
                        tabIndex={0}
                        onActivate={(e: any) => {
                          if (e) {
                            try { e.stopPropagation(); e.preventDefault(); } catch {}
                          }
                          startDownload(item);
                        }}
                        onClick={(e: any) => {
                          if (e) {
                            try { e.stopPropagation(); e.preventDefault(); } catch {}
                          }
                          startDownload(item);
                        }}
                        onFocus={() => setBackdropMovie(item as any)}
                        onMouseEnter={() => setBackdropMovie(item as any)}
                        title={t("checkAgain") || "Повторить"}
                      >
                        <FaSync style={{ fontSize: 9.5 }} />
                      </Focusable>
                    )}

                    {/* Кнопка Пауза / Загрузить (для сериалов — загрузка всех нескачанных серий) */}
                    {!isCompleted && !isError && (
                      <Focusable
                        className="projacktor-dl-btn-icon"
                        noFocusRing
                        tabIndex={0}
                        onActivate={(e: any) => {
                          if (e) {
                            try { e.stopPropagation(); e.preventDefault(); } catch {}
                          }
                          isActualDownloading
                            ? pauseDownload(item.id)
                            : isPaused
                            ? resumeDownload(item.id)
                            : startDownload(item);
                        }}
                        onClick={(e: any) => {
                          if (e) {
                            try { e.stopPropagation(); e.preventDefault(); } catch {}
                          }
                          isActualDownloading
                            ? pauseDownload(item.id)
                            : isPaused
                            ? resumeDownload(item.id)
                            : startDownload(item);
                        }}
                        onFocus={() => setBackdropMovie(item as any)}
                        onMouseEnter={() => setBackdropMovie(item as any)}
                        title={isActualDownloading ? t("pause") : isPaused ? t("resume") : (isTv ? t("downloadAllEpisodes") : t("download"))}
                      >
                        {isActualDownloading ? <FaPause style={{ fontSize: 9.5 }} /> : <FaDownload style={{ fontSize: 9.5 }} />}
                      </Focusable>
                    )}

                    {/* Кнопка Загрузка в спящем режиме (Magic Black) */}
                    {!isCompleted && (
                      <Focusable
                        className="projacktor-dl-btn-icon projacktor-magicblack-btn"
                        noFocusRing
                        tabIndex={0}
                        onActivate={(e: any) => handleActivateMagicBlack(item, e)}
                        onClick={(e: any) => handleActivateMagicBlack(item, e)}
                        onFocus={() => setBackdropMovie(item as any)}
                        onMouseEnter={() => setBackdropMovie(item as any)}
                        title={t("downloadSleepMagicBlack")}
                      >
                        <FaMoon style={{ fontSize: 9.5 }} />
                      </Focusable>
                    )}

                    {/* Кнопка Удалить / Отмена */}
                    <Focusable
                      className="projacktor-dl-btn-icon danger"
                      noFocusRing
                      tabIndex={0}
                      onActivate={(e: any) => handleDelete(item, e)}
                      onClick={(e: any) => handleDelete(item, e)}
                      onFocus={() => setBackdropMovie(item as any)}
                      onMouseEnter={() => setBackdropMovie(item as any)}
                      title={!isCompleted ? t("cancel") : t("delete")}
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

  }
);
