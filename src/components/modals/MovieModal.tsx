import { FC, useEffect, useRef, useState } from "react";
import { ModalRoot, Focusable } from "@decky/ui";
import { WatchHistoryItem, rpcGetWatchHistory } from "../../api";
import { getActiveDocument } from "../../runtime/activeDoc";
import { PROJACKTOR_STYLES } from "../../styles";
import {
  MovieModalProps, MovieHero, TorrentSortBar, TorrentList,
  useMovieModalState, useEpisodeState, useMovieModalGamepad,
} from "./movie";
import { findLastStartedEpisodeIndex } from "./movie/episodeHistory";
import { useTorrentFavorites } from "./movie/useTorrentFavorites";

export const MovieModal: FC<MovieModalProps> = ({ movie, selectedTorrent, closeModal, onWatchOnline, onStartMagicBlack }) => {
  const torrentsRef = useRef<HTMLDivElement>(null);
  const isTv = movie.media_type === "tv";

  const state = useMovieModalState({ movie, selectedTorrent, closeModal, onWatchOnline, onStartMagicBlack });
  const favorites = useTorrentFavorites(movie);
  const episodes = useEpisodeState({
    movie, selectedTorrent, title: state.title, currentMediaInfo: state.currentMediaInfo,
    getOrCreateMediaId: state.getOrCreateMediaId, closeModal, onWatchOnline, onStartMagicBlack,
  });
  const gamepad = useMovieModalGamepad({
    torrentsRef, sortedTorrents: state.sortedTorrents, sortMode: state.sortMode,
    setSortMode: state.setSortMode, loading: state.loading, closeModal,
  });
  const { navigateDownToTorrents, navigateToEpisode } = gamepad;
  const { autoExpandTorrentId } = episodes;
  const isCompactSelectedTv = Boolean(autoExpandTorrentId);
  const autoExpandedEpisodes = autoExpandTorrentId ? episodes.episodesMap[autoExpandTorrentId] : undefined;
  const autoExpandedEpisodesCount = autoExpandedEpisodes?.length ?? 0;
  const autoFocusedEpisodeRef = useRef(false);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [historyReady, setHistoryReady] = useState(!autoExpandTorrentId);

  useEffect(() => {
    if (!autoExpandTorrentId) {
      setHistoryReady(true);
      return;
    }
    let active = true;
    setHistoryReady(false);
    rpcGetWatchHistory()
      .then((items) => {
        if (active && Array.isArray(items)) setWatchHistory(items);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHistoryReady(true);
      });
    return () => { active = false; };
  }, [autoExpandTorrentId]);

  useEffect(() => {
    if (selectedTorrent) navigateDownToTorrents();
  }, [selectedTorrent, navigateDownToTorrents]);

  useEffect(() => {
    if (!autoExpandTorrentId || !historyReady || autoExpandedEpisodesCount === 0 || autoFocusedEpisodeRef.current) return;
    if (episodes.expandedTorrentId !== autoExpandTorrentId) {
      autoFocusedEpisodeRef.current = true;
      return;
    }
    const root = torrentsRef.current;
    if (!root) return;
    const doc = getActiveDocument(root) || document;
    const firstCardAction = root.querySelector<HTMLElement>(".projacktor-torrent-card .projacktor-torrent-actions .projacktor-icon-btn");
    const active = doc.activeElement;
    if (!active || active === doc.body || active === firstCardAction) {
      const targetEpIdx = findLastStartedEpisodeIndex(autoExpandedEpisodes || [], watchHistory, movie, selectedTorrent);
      if (navigateToEpisode(0, targetEpIdx)) autoFocusedEpisodeRef.current = true;
    } else {
      autoFocusedEpisodeRef.current = true;
    }
  }, [autoExpandTorrentId, historyReady, autoExpandedEpisodesCount, autoExpandedEpisodes, watchHistory, movie, selectedTorrent, episodes.expandedTorrentId, navigateToEpisode]);

  return (
    <ModalRoot onCancel={closeModal} closeModal={closeModal} bAllowFullSize={false} bHideCloseIcon={true}>
      <Focusable className="projacktor-modal-root" style={{ margin: "auto", alignSelf: "center" }} onCancelButton={closeModal}>
        <style>{PROJACKTOR_STYLES}</style>
        <MovieHero
          movie={movie} title={state.title} year={state.year} ageRating={state.ageRating}
          rating={state.rating} inWatchlist={state.inWatchlist} watchlistLoading={state.watchlistLoading}
          onToggleWatchlist={state.handleToggleWatchlist} torrentsRef={torrentsRef}
          sortedTorrentsCount={state.sortedTorrents.length} focusEl={gamepad.focusEl}
          navigateDownToTorrents={gamepad.navigateDownToTorrents}
        />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 120, overflow: "hidden", padding: isCompactSelectedTv ? "2px 12px 6px 12px" : "4px 12px 8px 12px" }}>
          {!isCompactSelectedTv && (
            <TorrentSortBar
              sortMode={state.sortMode} onSortChange={state.handleSortChange}
              onGamepadDirection={gamepad.handleSortPillGamepad} torrentsCount={state.sortedTorrents.length}
            />
          )}
          <TorrentList
            torrentsRef={torrentsRef} loading={state.loading} sortedTorrents={state.sortedTorrents}
            closeModal={closeModal} isTv={isTv} compactSelectedTv={isCompactSelectedTv}
            focusedTorrentId={state.focusedTorrentId}
            expandedTorrentId={episodes.expandedTorrentId} streamingTorrentId={state.streamingTorrentId}
            downloadingTorrentId={state.downloadingTorrentId} episodesMap={episodes.episodesMap}
            loadingEpisodesMap={episodes.loadingEpisodesMap} streamingEpIdx={episodes.streamingEpIdx}
            downloadingEpIdx={episodes.downloadingEpIdx} onFocusCard={state.setFocusedTorrentId}
            onToggleEpisodes={episodes.handleToggleEpisodes} onWatchOnlineMovie={state.handleWatchOnlineMovie}
            onDownloadTorrent={state.handleDownloadTorrent} onDownloadMagicBlack={state.handleDownloadWithMagicBlack}
            onWatchEpisode={episodes.handleWatchEpisodeOnline} onDownloadEpisode={episodes.handleDownloadEpisode}
            onDownloadEpisodeMagicBlack={episodes.handleDownloadEpisodeWithMagicBlack}
            onRetryEpisodes={episodes.fetchEpisodesForTorrent} handleCardGamepad={gamepad.handleCardGamepad}
            handleEpisodeGamepad={gamepad.handleEpisodeGamepad} handleTorrentFocus={gamepad.handleTorrentFocus}
            navigateToCard={gamepad.navigateToCard}
            navigateUpToWatchlist={gamepad.navigateUpToWatchlist}
            favoriteMagnets={favorites.saved} onToggleFavorite={favorites.toggle}
          />
        </div>
      </Focusable>
    </ModalRoot>
  );
};

export default MovieModal;
