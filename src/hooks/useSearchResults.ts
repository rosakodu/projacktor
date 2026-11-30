import { useCallback, useEffect, useRef, useState } from "react";
import { MediaItem } from "../types";
import { searchCatalog } from "../api";
import { DiscoverFilters, discoverMedia } from "../services/discoverService";

type SearchRequest = { query: string } | { filters: DiscoverFilters };

export function useSearchResults() {
  const [results, setResults] = useState<MediaItem[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const latestId = useRef(0);
  const lastRequest = useRef<SearchRequest | null>(null);

  useEffect(() => () => { latestId.current++; }, []);

  const run = useCallback(async (request: SearchRequest) => {
    const id = ++latestId.current;
    lastRequest.current = request;
    setStatus("loading");
    try {
      const items = await ("query" in request ? searchCatalog(request.query) : discoverMedia(request.filters));
      if (id !== latestId.current) return;
      setResults(items);
      setStatus("success");
    } catch {
      if (id === latestId.current) setStatus("error");
    }
  }, []);

  const retry = useCallback(() => {
    if (lastRequest.current) void run(lastRequest.current);
  }, [run]);

  return { results, status, run, retry };
}
