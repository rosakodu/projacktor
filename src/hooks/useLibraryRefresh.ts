import { RefObject, useCallback, useEffect, useRef, useState } from "react";
import { rpcGetLibrary, rpcGetLibraryProgress } from "../api";
import { getActiveDocument } from "../runtime/activeDoc";
import { LibraryItem } from "../types";

function isActiveDownload(item: LibraryItem) {
  return item.download_status === "downloading" || item.download_status === "queued";
}

async function fetchLibraryProgress(items: LibraryItem[]): Promise<LibraryItem[]> {
  const active = items.filter(isActiveDownload);
  const ids = active.flatMap(({ download_id }) => download_id ? [download_id] : []);
  if (active.length === 0 || ids.length !== active.length) return rpcGetLibrary();

  let progress;
  try {
    progress = await rpcGetLibraryProgress(ids);
  } catch {
    // Older backends only expose the full library RPC.
    return rpcGetLibrary();
  }
  if (!Array.isArray(progress)) return rpcGetLibrary();

  const byId = new Map(progress.map((entry) => [entry.download_id, entry]));
  for (const item of active) {
    const entry = byId.get(item.download_id);
    if (!entry || entry.download_status !== item.download_status || entry.file_count !== item.file_count ||
        ((entry.download_progress ?? 0) >= 99.9 && (item.download_progress ?? 0) < 99.9)) {
      return rpcGetLibrary();
    }
  }
  return items.map((item) => isActiveDownload(item) ? { ...item, ...byId.get(item.download_id) } : item);
}

export function useLibraryRefresh(rootRef: RefObject<HTMLElement | null>) {
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [libraryError, setLibraryError] = useState(false);
  const requestRef = useRef<Promise<LibraryItem[]> | null>(null);
  const refreshRef = useRef<(() => void) | null>(null);
  const refreshLibrary = useCallback(() => refreshRef.current?.(), []);

  useEffect(() => {
    const doc = getActiveDocument(rootRef.current);
    let disposed = false;
    let running = false;
    let queued = false;
    let items: LibraryItem[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh(progressOnly = false) {
      if (running) {
        queued = true;
        return;
      }

      clearTimeout(timer);
      running = true;
      do {
        queued = false;
        try {
          // A previous effect may still be finishing a request during remount.
          if (requestRef.current) await requestRef.current.catch(() => {});
          if (disposed) return;
          const request = progressOnly ? fetchLibraryProgress(items) : rpcGetLibrary();
          progressOnly = false;
          requestRef.current = request;
          try {
            const updated = await request;
            if (disposed) return;
            if (!Array.isArray(updated)) throw new Error("Invalid library response");
            items = updated;
            setLibrary(items);
            setLibraryError(false);
          } finally {
            requestRef.current = null;
          }
        } catch {
          if (!disposed) setLibraryError(true);
        } finally {
          if (!disposed) setIsInitialLoading(false);
        }
      } while (queued && !disposed);

      running = false;
      if (!disposed && !doc?.hidden && items.some(isActiveDownload)) {
        timer = setTimeout(() => refresh(true), 1500);
      }
    }

    const onVisibilityChange = () => {
      if (doc?.hidden) clearTimeout(timer);
      else void refresh();
    };
    refreshRef.current = refresh;
    doc?.addEventListener("visibilitychange", onVisibilityChange);
    if (!doc?.hidden) void refresh();
    return () => {
      disposed = true;
      refreshRef.current = null;
      clearTimeout(timer);
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [rootRef]);

  return { library, isInitialLoading, libraryError, refreshLibrary };
}
