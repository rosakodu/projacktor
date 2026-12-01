import { useState, useEffect, useCallback, useRef } from "react";
import { MediaItem, CatalogCategory } from "../types";
import { fetchCatalog, getCachedCatalog } from "../api";

export interface CatalogCategoryState {
  watchingItems: MediaItem[];
  trendingItems: MediaItem[];
  topRatedItems: MediaItem[];
  loading: boolean;
  refresh: () => void;
}

export function useCatalogCategory(category: CatalogCategory): CatalogCategoryState {
  const [watchingItems, setWatchingItems] = useState<MediaItem[]>(
    () => getCachedCatalog("watching_today", category) || []
  );
  const [trendingItems, setTrendingItems] = useState<MediaItem[]>(
    () => getCachedCatalog("trending_today", category) || []
  );
  const [topRatedItems, setTopRatedItems] = useState<MediaItem[]>(
    () => getCachedCatalog("top_rated", category) || []
  );

  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCachedCatalog("watching_today", category);
    return !(cached && cached.length > 0);
  });

  const requestRef = useRef(0);

  const loadData = useCallback(() => {
    const request = ++requestRef.current;
    let completed = 0;
    const markCompleted = () => {
      completed++;
      if (request === requestRef.current && completed === 1) {
        setLoading(false);
      }
    };

    fetchCatalog("watching_today", category)
      .then((items) => {
        if (request === requestRef.current) {
          setWatchingItems(items);
        }
        markCompleted();
      })
      .catch(markCompleted);

    fetchCatalog("trending_today", category)
      .then((items) => {
        if (request === requestRef.current) {
          setTrendingItems(items);
        }
        markCompleted();
      })
      .catch(markCompleted);

    fetchCatalog("top_rated", category)
      .then((items) => {
        if (request === requestRef.current) {
          setTopRatedItems(items);
        }
        markCompleted();
      })
      .catch(markCompleted);
  }, [category]);

  useEffect(() => {
    loadData();
    return () => {
      requestRef.current++;
    };
  }, [loadData]);

  const mediaKey = (item: MediaItem) => `${item.media_type || (category === "tv" || category === "anime" ? "tv" : "movie")}_${item.id}`;
  const watchingKeys = new Set(watchingItems.map(mediaKey));
  const distinctTrending = trendingItems.filter((item) => !watchingKeys.has(mediaKey(item)));
  const shownKeys = new Set([...watchingKeys, ...distinctTrending.map(mediaKey)]);
  const distinctTopRated = topRatedItems.filter((item) => !shownKeys.has(mediaKey(item)));

  return {
    watchingItems,
    trendingItems: distinctTrending,
    topRatedItems: distinctTopRated,
    loading,
    refresh: loadData,
  };
}
