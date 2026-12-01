import { FC, useState, useCallback, useEffect, useLayoutEffect, useRef, useMemo, useSyncExternalStore } from "react";
import { toaster } from "@decky/api";
import { Navigation, Focusable, showModal, GamepadButton } from "@decky/ui";
import { PROJACKTOR_STYLES } from "../styles";
import { MediaItem, PlayerMediaInfo, PlaylistItem, TorrentItem } from "../types";
import { Header, TabBar, MovieModal, PlayerModal, HeroBackdrop } from "../components";
import { setBackdropMovie } from "../runtime/backdropBus";
import { CatalogView } from "./CatalogView";
import { SearchView } from "./SearchView";
import { WatchlistView } from "./WatchlistView";
import { HistoryView } from "./HistoryView";
import { LibraryView } from "./LibraryView";
import { SettingsView } from "./SettingsView";
import { RawButton, subscribeControllerInput } from "../runtime/controllerInput";
import { isModalOpen, subscribeHomeKey, isPlayerActive, setPlayerActive } from "../runtime/homeInputBus";
import { setMagicBlack } from "../runtime/magicBlackBus";
import { playNavSound } from "../runtime/navSound";
import { triggerHaptic } from "../runtime/haptics";
import { getActiveDocument } from "../runtime/activeDoc";
import { useI18n, initI18n } from "../i18n";
import { API_BASE, rpcDropStream, rpcGetEpisodes, rpcResumeAllDownloads, rpcGetSettings, rpcSaveSettings, rpcCheckJacred } from "../api";
import { buildEpisodePlaylist, preparePlaylistEpisode } from "../services/episodePlaylist";
import { getCatalogCacheScope } from "../api/cache";
import { subscribeLocale } from "../i18n/state";
import { initUserSettings, subscribeUserSettings } from "../runtime/userSettings";
import { useIdlePause, useInputMode } from "../hooks";
import { beginFocusGuard } from "../runtime/focusGuard";

const PARSER_URL_STORAGE_KEY = "projacktor_jacred_url";

const OFFLINE_TABS = ["library", "settings"];

const TAB_IDS = [
  "home",
  "movies",
  "tv",
  "cartoons",
  "anime",
  "search",
  "watchlist",
  "history",
  "library",
  "settings",
];

interface PlayerConfig {
  filePath: string;
  title: string;
  isOnline: boolean;
  torrentHash?: string;
  mediaInfo?: PlayerMediaInfo;
  initialTime?: number;
  playlist?: PlaylistItem[];
}

function subscribeCatalogPreferences(onChange: () => void): () => void {
  const unsubscribeSettings = subscribeUserSettings(onChange);
  const unsubscribeLocale = subscribeLocale(onChange);
  return () => {
    unsubscribeSettings();
    unsubscribeLocale();
  };
}

export const ProjacktorApp: FC = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);
  const lastTabSwitchAtRef = useRef<number>(0);
  const lastPlayerCloseTimeRef = useRef<number>(0);
  const [selectedTab, setActiveTab] = useState<string>("home");
  const [searchHasResults, setSearchHasResults] = useState<boolean>(false);
  const [uiReady, setUiReady] = useState(false);
  const [parser, setParser] = useState<{ url: string; connected: boolean } | null>(null);
  const sectionsLocked = !parser?.connected;
  const activeTab = sectionsLocked && !OFFLINE_TABS.includes(selectedTab) ? "settings" : selectedTab;
  const ready = uiReady && parser !== null;
  const [isPlayerOpen, setIsPlayerOpen] = useState<boolean>(false);
  const [playerConfig, setPlayerConfig] = useState<PlayerConfig | null>(null);
  const { t } = useI18n();
  const catalogScope = useSyncExternalStore(subscribeCatalogPreferences, getCatalogCacheScope);

  useEffect(() => {
    initI18n();
    initUserSettings();
  }, []);

  const handleParserSaved = useCallback((url: string) => {
    setParser({ url, connected: true });
    try {
      localStorage.setItem(PARSER_URL_STORAGE_KEY, url);
    } catch {}
  }, []);

  const handleSettingsParserSaved = useCallback((url: string) => {
    if (sectionsLocked) setActiveTab("settings");
    handleParserSaved(url);
  }, [handleParserSaved, sectionsLocked]);

  useEffect(() => {
    let cancelled = false;
    let url = "";
    const timeout = setTimeout(() => {
      cancelled = true;
      setParser({ url, connected: false });
    }, 10000);

    const loadParserUrl = async () => {
      try {
        const settings = await rpcGetSettings();
        if (cancelled) return;
        const savedUrl = typeof settings?.jacred_url === "string" ? settings.jacred_url.trim() : "";
        // Older versions also kept a copy in the frontend.
        url = savedUrl || localStorage.getItem(PARSER_URL_STORAGE_KEY)?.trim() || "";
        if (!url || !await rpcCheckJacred(url) || cancelled) return;
        if (!savedUrl && !await rpcSaveSettings(JSON.stringify({ jacred_url: url }))) return;
        if (!cancelled) handleParserSaved(url);
      } catch {
        // Settings remain available when the backend cannot be reached.
      } finally {
        clearTimeout(timeout);
        if (!cancelled) setParser((current) => current ?? { url, connected: false });
      }
    };
    void loadParserUrl();
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [handleParserSaved]);

  const inputMode = useInputMode();

  // Энергосбережение: режим простоя (заморозка анимаций и разгрузка CPU при бездействии 60 сек)
  useIdlePause(rootRef.current, {
    enabled: ready && !isPlayerOpen,
  });

  const tabsConfig = useMemo(
    () => [
      { id: "home", title: t("home") },
      { id: "movies", title: t("movies") },
      { id: "tv", title: t("tv") },
      { id: "cartoons", title: t("cartoons") },
      { id: "anime", title: t("anime") },
      { id: "search", title: t("search") },
      { id: "watchlist", title: t("watchlist") },
      { id: "history", title: t("history") },
      { id: "library", title: t("library") },
      { id: "settings", title: t("settings") },
    ],
    [t]
  );

  // Задержка перед показом UI — даём время на применение <style> и первый рендер
  useEffect(() => {
    const timer = setTimeout(() => setUiReady(true), 200);
    return () => clearTimeout(timer);
  }, []);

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

  const playerConfigRef = useRef(playerConfig);
  playerConfigRef.current = playerConfig;
  const episodeSwitchPendingRef = useRef(false);

  useEffect(() => {
    if (!isPlayerOpen) return;
    return () => {
      rpcResumeAllDownloads().catch(() => {});
      fetch(`${API_BASE}/stream/stop`).catch(() => {});
      const hash = playerConfigRef.current?.torrentHash;
      if (hash) rpcDropStream(hash).catch(() => {});
    };
  }, [isPlayerOpen]);

  const lastPlayedMediaIdRef = useRef<number | string | null>(null);

  const closePlayer = useCallback(() => {
    lastPlayerCloseTimeRef.current = Date.now();
    setIsPlayerOpen(false);
    setPlayerActive(false);
    const hash = playerConfigRef.current?.torrentHash;
    if (hash) rpcDropStream(hash).catch(() => {});
    playerConfigRef.current = null;
    setPlayerConfig(null);
    setTimeout(() => {
      const root = rootRef.current;
      const doc = getActiveDocument(root);
      if (lastPlayedMediaIdRef.current && root && doc) {
        const targetCard = root.querySelector<HTMLElement>(`[data-item-id="${lastPlayedMediaIdRef.current}"]`);
        const targetBtn = targetCard?.querySelector<HTMLElement>(
          ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, [tabindex='0'], .projacktor-card"
        );
        if (targetBtn) {
          doc.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          targetBtn.focus();
          try {
            (targetBtn as any).TakeFocus?.(0);
          } catch {}
          targetBtn.classList.add("gpfocus", "gpfocuswithin");
          return;
        }
      }
      ensureContentFocusRef.current?.(false);
    }, 80);
  }, []);

  const handlePlayVideo = useCallback(
    (
      filePath: string,
      title: string,
      isOnline: boolean,
      torrentHash?: string,
      mediaInfo?: PlayerMediaInfo,
      initialTime?: number,
      playlist?: PlaylistItem[]
    ) => {
      if (mediaInfo?.mediaId) {
        lastPlayedMediaIdRef.current = mediaInfo.mediaId;
      }
      setPlayerConfig({
        filePath,
        title,
        isOnline,
        torrentHash,
        mediaInfo,
        initialTime,
        playlist,
      });
      setIsPlayerOpen(true);
      setPlayerActive(true);
    },
    []
  );

  useEffect(() => {
    const info = playerConfig?.mediaInfo;
    if (!playerConfig || playerConfig.playlist || info?.mediaType !== "tv" || !info.mediaId) return;
    let active = true;
    const config = playerConfig;
    rpcGetEpisodes(info.mediaId).then((episodes) => {
      if (!active || playerConfigRef.current !== config) return;
      const playlist = buildEpisodePlaylist(episodes, info);
      const path = new URLSearchParams(config.filePath.split("?")[1]).get("file") || config.filePath;
      const current = playlist.find((episode) => episode.filePath === path)
        || playlist.find((episode) => episode.mediaInfo?.episodeName === info.episodeName && info.episodeName);
      if (!current) return;
      current.filePath = config.filePath;
      setPlayerConfig({ ...config, playlist });
    }).catch(() => {});
    return () => { active = false; };
  }, [playerConfig]);

  const currentEpisodeIndex = playerConfig?.playlist?.findIndex((episode) => episode.filePath === playerConfig.filePath) ?? -1;
  const nextEpisode = currentEpisodeIndex >= 0 ? playerConfig?.playlist?.[currentEpisodeIndex + 1] : undefined;

  const previousEpisode = currentEpisodeIndex > 0 ? playerConfig?.playlist?.[currentEpisodeIndex - 1] : undefined;

  const playPlaylistEpisode = useCallback(async (episode: PlaylistItem | undefined) => {
    if (!playerConfig?.playlist || !episode || episodeSwitchPendingRef.current) return false;
    episodeSwitchPendingRef.current = true;
    try {
      const source = await preparePlaylistEpisode(episode);
      if (!source) return false;
      if (playerConfigRef.current !== playerConfig) {
        if (source.torrentHash && source.torrentHash !== playerConfigRef.current?.torrentHash) {
          rpcDropStream(source.torrentHash).catch(() => {});
        }
        return false;
      }
      const playlist = playerConfig.playlist.map((entry, index) => {
        if (entry === episode) return { ...entry, filePath: source.filePath };
        if (index === currentEpisodeIndex && playerConfig.isOnline) return { ...entry, filePath: undefined };
        return entry;
      });
      if (source.mediaInfo?.mediaId) lastPlayedMediaIdRef.current = source.mediaInfo.mediaId;
      if (playerConfig.torrentHash && playerConfig.torrentHash !== source.torrentHash) {
        rpcDropStream(playerConfig.torrentHash).catch(() => {});
      }
      const config = { ...source, title: episode.title, initialTime: 0, playlist };
      playerConfigRef.current = config;
      setPlayerConfig(config);
      return true;
    } finally {
      episodeSwitchPendingRef.current = false;
    }
  }, [playerConfig, currentEpisodeIndex]);

  const handlePlayNext = useCallback(() => playPlaylistEpisode(nextEpisode), [playPlaylistEpisode, nextEpisode]);

  const handlePlayPrevious = useCallback(async () => {
    if (episodeSwitchPendingRef.current) return;
    try {
      if (await playPlaylistEpisode(previousEpisode)) return;
    } catch (error) {
      console.error("Failed to play previous episode:", error);
    }
    toaster.toast({ title: t("previousEpisode"), body: t("previousEpisodeFailed") });
  }, [playPlaylistEpisode, previousEpisode, t]);

  const ensureContentFocusRef = useRef<(force?: boolean) => boolean>(() => false);

  const handleOpenMovie = useCallback(
    (movie: MediaItem, selectedTorrent?: TorrentItem) => {
      let modalInstance: any = null;
      const prevDoc = getActiveDocument(rootRef.current);
      const prevActiveEl = prevDoc?.activeElement as HTMLElement | null;

      const close = (refocus = true) => {
        if (modalInstance && typeof modalInstance.Close === "function") {
          modalInstance.Close();
        }
        if (!refocus) return;
        setTimeout(() => {
          if (isModalOpen()) return;
          if (prevActiveEl && prevDoc?.contains(prevActiveEl)) {
            prevDoc.querySelectorAll(".gpfocus").forEach((el) => {
              if (el !== prevActiveEl) el.classList.remove("gpfocus");
            });
            prevActiveEl.focus();
            prevActiveEl.classList.add("gpfocus");
            prevActiveEl.classList.add("gpfocuswithin");
            try {
              (prevActiveEl as any).TakeFocus?.(0);
            } catch {}
          } else {
            ensureContentFocusRef.current(false);
          }
        }, 80);
      };
      const onWatchOnline = (
        filePath: string,
        streamTitle: string,
        torrentHash?: string,
        isOnline: boolean = true,
        mediaInfo?: PlayerMediaInfo,
        playlist?: PlaylistItem[]
      ) => {
        close(false);
        handlePlayVideo(filePath, streamTitle, isOnline, torrentHash, mediaInfo, undefined, playlist);
      };
      const onStartMagicBlack = () => {
        close(false);
        setMagicBlack(true);
      };
      modalInstance = showModal(
        <MovieModal
          movie={movie}
          selectedTorrent={selectedTorrent}
          closeModal={() => close(true)}
          onWatchOnline={onWatchOnline}
          onStartMagicBlack={onStartMagicBlack}
        />,
        getParentWindow(),
        { bHideActionIcons: true }
      );
    },
    [handlePlayVideo]
  );

  const handleBack = useCallback((e?: any) => {
    if (Date.now() - lastPlayerCloseTimeRef.current < 500) {
      try {
        e?.preventDefault?.();
        e?.stopPropagation?.();
      } catch {}
      return false;
    }
    try {
      Navigation.NavigateBack();
    } catch {}
    return true;
  }, []);

  const holdFocusOnFallback = useCallback(() => {
    try {
      const fallback = fallbackRef.current || rootRef.current?.querySelector<HTMLElement>(".projacktor-focus-fallback");
      if (fallback) {
        fallback.focus();
        fallback.classList.add("gpfocus");
        fallback.classList.add("gpfocuswithin");
        try {
          (fallback as any).TakeFocus?.(0);
        } catch {}
      }
    } catch {}
  }, []);

  const prevTab = useCallback(() => {
    const tabs = sectionsLocked ? OFFLINE_TABS : TAB_IDS;
    const now = Date.now();
    if (now - lastTabSwitchAtRef.current < 180) return;
    lastTabSwitchAtRef.current = now;
    triggerHaptic("medium", "left", true);
    playNavSound();
    holdFocusOnFallback();
    setActiveTab((cur) => {
      const idx = tabs.indexOf(tabs.includes(cur) ? cur : "settings");
      const prevIdx = idx > 0 ? idx - 1 : tabs.length - 1;
      return tabs[prevIdx];
    });
  }, [holdFocusOnFallback, sectionsLocked]);

  const nextTab = useCallback(() => {
    const tabs = sectionsLocked ? OFFLINE_TABS : TAB_IDS;
    const now = Date.now();
    if (now - lastTabSwitchAtRef.current < 180) return;
    lastTabSwitchAtRef.current = now;
    triggerHaptic("medium", "right", true);
    playNavSound();
    holdFocusOnFallback();
    setActiveTab((cur) => {
      const idx = tabs.indexOf(tabs.includes(cur) ? cur : "settings");
      const nextIdx = idx < tabs.length - 1 ? idx + 1 : 0;
      return tabs[nextIdx];
    });
  }, [holdFocusOnFallback, sectionsLocked]);

  const handleSelectTab = useCallback((tabId: string) => {
    if (sectionsLocked && !OFFLINE_TABS.includes(tabId)) return;
    holdFocusOnFallback();
    setActiveTab(tabId);
  }, [holdFocusOnFallback, sectionsLocked]);

  const focusActiveTab = useCallback(() => {
    // Вкладки переключаются глобально через L1/R1.
    // При навигации вверх фокус удерживается на верхнем элементе контента.
  }, []);

  // Гарантированная фокусировка на контенте активного раздела при переключении вкладок или потере фокуса
  const ensureContentFocus = useCallback((_forceContent = false) => {
    if (!ready) return false;
    if (isPlayerOpen || isPlayerActive() || isModalOpen()) return true;

    const root = rootRef.current;
    if (!root) return false;

    const doc = getActiveDocument(root);
    const active = doc?.activeElement;

    // Проверяем, находится ли фокус внутри РЕАЛЬНОГО контента вкладки
    const container = root.querySelector(".projacktor-view-container");
    const isInsideRealContent = !!(
      active &&
      container &&
      container.contains(active)
    );
    if (isInsideRealContent) {
      return true;
    }

    let target: HTMLElement | null = null;
    if (
      activeTab === "home" ||
      activeTab === "movies" ||
      activeTab === "tv" ||
      activeTab === "cartoons" ||
      activeTab === "anime"
    ) {
      target = root.querySelector<HTMLElement>(
        ".projacktor-shelf-row .projacktor-card, .projacktor-card"
      );
    } else if (activeTab === "search") {
      target = root.querySelector<HTMLElement>(
        ".projacktor-content input, .projacktor-content button, .projacktor-content .ds-btn"
      );
    } else if (activeTab === "watchlist") {
      target = root.querySelector<HTMLElement>(
        ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-empty-cta-btn"
      );
    } else if (activeTab === "history") {
      target = root.querySelector<HTMLElement>(
        ".projacktor-dl-poster-btn, .projacktor-dl-btn-play, .projacktor-empty-cta-btn"
      );
    } else if (activeTab === "library") {
      target = root.querySelector<HTMLElement>(
        ".projacktor-dl-poster-btn, .projacktor-library-content .projacktor-dl-btn-play, .projacktor-library-content .projacktor-dl-card-btns [tabindex='0'], .projacktor-empty-cta-btn"
      );
    } else if (activeTab === "settings") {
      target = root.querySelector<HTMLElement>(
        ".projacktor-content input, .projacktor-content button, .projacktor-content .DialogButton, .projacktor-content [tabindex='0']"
      );
    }

    // Fallback to any focusable element inside the view container
    if (!target) {
      target = root.querySelector<HTMLElement>(
        ".projacktor-view-container [tabindex='0'], .projacktor-view-container button"
      );
    }

    if (target) {
      try {
        doc?.querySelectorAll(".gpfocus").forEach((el) => {
          if (el !== target) el.classList.remove("gpfocus");
        });
        target.focus();
        target.classList.add("gpfocus");
        target.classList.add("gpfocuswithin");
        (target as any).TakeFocus?.(0);
      } catch {}
      return true;
    }
    return false;
  }, [activeTab, ready]);

  ensureContentFocusRef.current = ensureContentFocus;

  useEffect(() => {
    let cancelled = false;
    let timerId: any = null;
    let cancelGuard: (() => void) | null = null;
    const delays = [20, 60, 120, 250];
    let idx = 0;

    const doc = getActiveDocument(rootRef.current);
    const onDirection = () => {
      cancelled = true;
      if (cancelGuard) cancelGuard();
    };
    if (doc) {
      doc.addEventListener("vgp_ondirection", onDirection, { capture: true, once: true });
    }

    const scheduleNext = () => {
      if (cancelled || idx >= delays.length) return;
      const delay = delays[idx++];
      timerId = setTimeout(() => {
        if (cancelled) return;
        const focused = ensureContentFocus(true);
        if (!focused) {
          scheduleNext();
        } else {
          // Запускаем мягкий Focus Guard для предотвращения сброса фокуса нативным SteamUI
          cancelGuard = beginFocusGuard(() => {
            const root = rootRef.current;
            if (!root) return null;
            return (
              root.querySelector<HTMLElement>(".projacktor-view-container .gpfocus, .projacktor-shelf-row .projacktor-card.gpfocus") ||
              root.querySelector<HTMLElement>(".projacktor-shelf-row .projacktor-card, .projacktor-view-container [tabindex='0']")
            );
          }, { timeoutMs: 1500, intervalMs: 250, maxRetakes: 2 });
        }
      }, delay);
    };

    const initialFocus = ensureContentFocus(true);
    if (!initialFocus) {
      scheduleNext();
    } else {
      cancelGuard = beginFocusGuard(() => {
        const root = rootRef.current;
        if (!root) return null;
        return (
          root.querySelector<HTMLElement>(".projacktor-view-container .gpfocus, .projacktor-shelf-row .projacktor-card.gpfocus") ||
          root.querySelector<HTMLElement>(".projacktor-shelf-row .projacktor-card, .projacktor-view-container [tabindex='0']")
        );
      }, { timeoutMs: 1500, intervalMs: 250, maxRetakes: 2 });
    }

    return () => {
      cancelled = true;
      if (doc) {
        doc.removeEventListener("vgp_ondirection", onDirection, true);
      }
      if (cancelGuard) cancelGuard();
      if (timerId) clearTimeout(timerId as any);
    };
  }, [activeTab, ready, ensureContentFocus]);

  // Clear the previous tab's backdrop before the new tab's autofocus effects run.
  useLayoutEffect(() => {
    setBackdropMovie(null, true);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "search") {
      setSearchHasResults(false);
    }
  }, [activeTab]);



  // Зацикленное переключение вкладок через L1/R1 в любой момент
  useEffect(() => {
    let lastBumperAt = 0;
    const un = subscribeControllerInput((e) => {
      if (isModalOpen() || isPlayerActive()) return;
      if (!e.pressed) return;

      const now = Date.now();
      if (e.button === RawButton.L1 || e.button === RawButton.R1) {
        if (now - lastBumperAt < 250) return;
        lastBumperAt = now;
        if (e.button === RawButton.L1) {
          prevTab();
        } else {
          nextTab();
        }
        return;
      }

      // Если фокус упал на body, восстанавливаем его на активном контенте
      const doc = getActiveDocument(rootRef.current);
      const active = doc?.activeElement;
      if (!active || active === doc?.body || (typeof document !== "undefined" && active === document.body)) {
        ensureContentFocus(false);
      }
    });
    return un;
  }, [prevTab, nextTab, ensureContentFocus]);

  // Переключение вкладок через клавиатурные события бамперов Steam Deck
  // SteamOS при нажатии L1 шлёт PageUp, при R1 — PageDown.
  // Перехватываем их с preventDefault(), чтобы не терять фокус и не отдавать оверлею.
  useEffect(() => {
    let lastKeyBumperAt = 0;
    const handleKeyBumper = (e: KeyboardEvent | { key: string; code?: string }) => {
      if (isModalOpen() || isPlayerActive()) return;
      if (e.key === "PageUp" || e.code === "PageUp") {
        if ("preventDefault" in e && typeof e.preventDefault === "function") {
          e.preventDefault();
          e.stopPropagation();
          (e as any).stopImmediatePropagation?.();
        }
        const now = Date.now();
        if (now - lastKeyBumperAt > 200) {
          lastKeyBumperAt = now;
          prevTab();
        }
      } else if (e.key === "PageDown" || e.code === "PageDown") {
        if ("preventDefault" in e && typeof e.preventDefault === "function") {
          e.preventDefault();
          e.stopPropagation();
          (e as any).stopImmediatePropagation?.();
        }
        const now = Date.now();
        if (now - lastKeyBumperAt > 200) {
          lastKeyBumperAt = now;
          nextTab();
        }
      }
    };

    // 1. Прямая шина перехвата Big Picture keydown из SteamClient.Input / BP window
    const unHomeKey = subscribeHomeKey(handleKeyBumper);

    // 2. Слушатели событий на всех доступных окнах Steam Deck
    const targets: Array<Window | Document> = [window];
    try {
      const doc = getActiveDocument(rootRef.current);
      if (doc) targets.push(doc);
      if (doc?.defaultView && !targets.includes(doc.defaultView)) {
        targets.push(doc.defaultView);
      }
      const g = globalThis as any;
      const bpWin =
        g.SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance?.BrowserWindow ||
        g.SteamUIStore?.GetFocusedWindowInstance?.()?.BrowserWindow;
      if (bpWin && !targets.includes(bpWin)) targets.push(bpWin);
      if (bpWin?.document && !targets.includes(bpWin.document)) targets.push(bpWin.document);

      const wins = g.SteamUIStore?.WindowStore?.SteamUIWindows;
      if (Array.isArray(wins)) {
        wins.forEach((w: any) => {
          if (w?.BrowserWindow && !targets.includes(w.BrowserWindow)) {
            targets.push(w.BrowserWindow);
          }
          if (w?.BrowserWindow?.document && !targets.includes(w.BrowserWindow.document)) {
            targets.push(w.BrowserWindow.document);
          }
        });
      }
    } catch {}

    const listener = (e: any) => handleKeyBumper(e);
    targets.forEach((t) => {
      try {
        t.addEventListener("keydown", listener as any, true);
      } catch {}
    });

    return () => {
      unHomeKey();
      targets.forEach((t) => {
        try {
          t.removeEventListener("keydown", listener as any, true);
        } catch {}
      });
    };
  }, [prevTab, nextTab]);

  // Пока не ready — показываем только фон + стили, без контента (нет фокусируемых элементов = нет обводки)
  if (!ready) {
    return (
      <div className="projacktor-app-root">
        <style>{PROJACKTOR_STYLES}</style>
      </div>
    );
  }

  return (
    <Focusable
      ref={rootRef}
      className={`projacktor-app-root pj-mode-${inputMode} ${isPlayerOpen ? "projacktor-app-playing" : ""}`}
      flow-children="column"
      onCancelButton={(e: any) => {
        if (isPlayerOpen || isPlayerActive() || Date.now() - lastPlayerCloseTimeRef.current < 500) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          return false;
        }
        return handleBack(e);
      }}
      onCancel={(e: any) => {
        if (isPlayerOpen || isPlayerActive() || Date.now() - lastPlayerCloseTimeRef.current < 500) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          return;
        }
        handleBack(e);
      }}
      onButtonDown={(e: any) => {
        if (isPlayerOpen || isPlayerActive() || Date.now() - lastPlayerCloseTimeRef.current < 500) return false;
        if (isModalOpen()) return false;
        const btn = e?.detail?.button;
        if (btn === GamepadButton.BUMPER_LEFT || btn === 5) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          prevTab();
          return false;
        }
        if (btn === GamepadButton.BUMPER_RIGHT || btn === 6) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          nextTab();
          return false;
        }
        return undefined;
      }}
      onGamepadDirection={(e: any) => {
        if (isPlayerOpen || isPlayerActive()) return false;
        if (isModalOpen()) return undefined;
        const btn = e?.detail?.button;
        if (btn === GamepadButton.BUMPER_LEFT || btn === 5) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          prevTab();
          return false;
        }
        if (btn === GamepadButton.BUMPER_RIGHT || btn === 6) {
          try {
            e?.preventDefault?.();
            e?.stopPropagation?.();
          } catch {}
          nextTab();
          return false;
        }
        // Block DPAD_UP / LEFTSTICK_UP from leaving Projacktor root into Steam's top bar (Wifi/Search)
        if (btn === 9 || btn === 20 || btn === 4 || btn === GamepadButton.DIR_UP) {
          const doc = getActiveDocument(rootRef.current);
          const active = doc?.activeElement;
          const root = rootRef.current;
          if (!root || !active || active === root || !root.contains(active)) {
            try {
              e?.preventDefault?.();
              e?.stopPropagation?.();
            } catch {}
            ensureContentFocus(false);
            return false;
          }
        }
        return undefined;
      }}
      style={{
        position: "relative",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        color: "var(--ds-text, #fff)",
        ...(isPlayerOpen ? { zIndex: 99999, contain: "none" } : {}),
      }}
    >
      <style>{PROJACKTOR_STYLES}</style>

      {/* Скрытый якорный элемент для удержания фокуса внутри Projacktor при смене вкладок */}
      <Focusable
        ref={fallbackRef}
        className="projacktor-focus-fallback"
        tabIndex={-1}
        noFocusRing
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: "none",
          zIndex: -9999,
        }}
      >
        <span />
      </Focusable>

      {/* Динамический кинематографичный бэкдроп выбранного фильма в стиле Steam Deck (кроме настроек, пустого поиска и режима плеера) */}
      {activeTab !== "settings" && (activeTab !== "search" || searchHasResults) && !isPlayerOpen && (
        <HeroBackdrop key={activeTab === "search" ? "search" : "catalog"} />
      )}

      {/* Шапка: Заголовок Projacktor и панель вкладок (скрыта в режиме плеера) */}
      {!isPlayerOpen && (
        <div className="projacktor-header-container">
          <Header />
          <TabBar
            tabs={tabsConfig}
            activeTab={activeTab}
            lockedTabs={sectionsLocked ? TAB_IDS.filter((id) => !OFFLINE_TABS.includes(id)) : undefined}
            onSelectTab={handleSelectTab}
            onPrevTab={prevTab}
            onNextTab={nextTab}
            onNavigateDown={() => ensureContentFocus(true)}
          />
        </div>
      )}

      {/* Контент текущей вкладки (скрыт и инертен в режиме плеера для сохранения состояния и скролла) */}
      <Focusable
        flow-children="column"
        noFocusRing
        className="projacktor-view-container"
        inert={isPlayerOpen ? true : undefined}
        style={{
          position: "relative",
          zIndex: 1,
          flex: 1,
          minHeight: 0,
          display: isPlayerOpen ? "none" : "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >

        {activeTab === "home" && (
          <CatalogView key={`home_${catalogScope}`} category="home" onSelectMovie={handleOpenMovie} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "movies" && (
          <CatalogView key={`movies_${catalogScope}`} category="movie" onSelectMovie={handleOpenMovie} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "tv" && (
          <CatalogView key={`tv_${catalogScope}`} category="tv" onSelectMovie={handleOpenMovie} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "cartoons" && (
          <CatalogView key={`cartoons_${catalogScope}`} category="cartoon" onSelectMovie={handleOpenMovie} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "anime" && (
          <CatalogView key={`anime_${catalogScope}`} category="anime" onSelectMovie={handleOpenMovie} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "search" && (
          <SearchView
            key={catalogScope}
            onSelectMovie={handleOpenMovie}
            onNavigateUp={focusActiveTab}
            onHasResultsChange={setSearchHasResults}
          />
        )}
        {activeTab === "watchlist" && (
          <WatchlistView onSelectMovie={handleOpenMovie} onNavigateToCatalog={() => handleSelectTab("movies")} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "history" && (
          <HistoryView onPlayVideo={handlePlayVideo} onSelectMovie={handleOpenMovie} onNavigateToCatalog={() => handleSelectTab("movies")} onNavigateUp={focusActiveTab} />
        )}
        {activeTab === "library" && (
          <LibraryView
            onPlayVideo={handlePlayVideo}
            onActivateMagicBlack={() => setMagicBlack(true)}
            onNavigateToCatalog={sectionsLocked ? undefined : () => handleSelectTab("home")}
            onNavigateToSettings={sectionsLocked ? () => handleSelectTab("settings") : undefined}
            onNavigateUp={focusActiveTab}
          />
        )}
        {activeTab === "settings" && (
          <SettingsView
            parserUrl={parser?.url ?? ""}
            parserConnected={!sectionsLocked}
            onParserSaved={handleSettingsParserSaved}
            onNavigateUp={focusActiveTab}
          />
        )}
      </Focusable>

      {/* Полноэкранный видеоплеер (рендерится напрямую в DOM без модального менеджера Steam) */}
      {isPlayerOpen && playerConfig && (
        <PlayerModal
          key={playerConfig.filePath}
          filePath={playerConfig.filePath}
          title={playerConfig.title}
          isOnline={playerConfig.isOnline}
          torrentHash={playerConfig.torrentHash}
          mediaInfo={playerConfig.mediaInfo}
          initialTime={playerConfig.initialTime}
          closeModal={closePlayer}
          nextEpisode={nextEpisode}
          onPlayNext={handlePlayNext}
          onPlayPrevious={previousEpisode ? handlePlayPrevious : undefined}
        />
      )}
    </Focusable>
  );
};
