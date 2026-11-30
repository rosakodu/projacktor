import { RefObject, useCallback, useEffect, useRef, useState } from "react";
import { rpcGetLibrary } from "../api";
import { getActiveDocument } from "../runtime/activeDoc";
import { LibraryItem } from "../types";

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
    let hasActiveDownloads = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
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
          const request = rpcGetLibrary();
          requestRef.current = request;
          try {
            const items = await request;
            if (disposed) return;
            if (!Array.isArray(items)) throw new Error("Invalid library response");
            hasActiveDownloads = items.some(({ download_status }) =>
              download_status === "downloading" || download_status === "queued"
            );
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
      if (!disposed && !doc?.hidden && hasActiveDownloads) {
        timer = setTimeout(refresh, 1500);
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
