import { callable } from "@decky/api";
import { TorrentFavorite } from "../types";

export const getTorrentFavorites = callable<[number?, ("movie" | "tv")?], TorrentFavorite[]>("get_torrent_favorites");
const rpcSetTorrentFavorite = callable<[string, boolean], boolean>("set_torrent_favorite");
const listeners = new Set<() => void>();

export async function setTorrentFavorite(item: TorrentFavorite, saved: boolean) {
  const success = await rpcSetTorrentFavorite(JSON.stringify(item), saved);
  if (success) listeners.forEach((listener) => listener());
  return success;
}

export function subscribeTorrentFavorites(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
