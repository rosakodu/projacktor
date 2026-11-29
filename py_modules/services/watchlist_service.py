"""Watchlist domain service for Projacktor."""

import json
from ..db import get_db, logger


class WatchlistService:
    def __init__(self, context=None):
        self.context = context

    def get_watchlist(self) -> list[dict]:
        db = get_db()
        try:
            rows = db.execute("SELECT * FROM watchlist ORDER BY id DESC").fetchall()
            return [dict(r) for r in rows]
        finally:
            db.close()

    def get_torrent_favorites(self, tmdb_id: int | None = None, media_type: str = "movie") -> list[dict]:
        db = get_db()
        try:
            query = "SELECT id, media_json, torrent_json, created_at FROM torrent_favorites"
            if tmdb_id is None:
                rows = db.execute(query + " ORDER BY id DESC")
            else:
                rows = db.execute(
                    query + " WHERE tmdb_id=? AND media_type=? ORDER BY id DESC", (tmdb_id, media_type)
                )
            return [
                {
                    **json.loads(row["media_json"]),
                    "id": row["id"],
                    "torrent": json.loads(row["torrent_json"]),
                    "created_at": row["created_at"],
                }
                for row in rows
            ]
        finally:
            db.close()

    def set_torrent_favorite(self, data: str, saved: bool) -> bool:
        body = json.loads(data)
        tmdb_id = body["tmdb_id"]
        media_type = body["media_type"]
        torrent = body["torrent"]
        magnet = torrent["magnet"]
        if not tmdb_id or not isinstance(magnet, str) or not magnet.strip():
            return False

        db = get_db()
        try:
            if saved:
                media = {key: value for key, value in body.items() if key != "torrent"}
                db.execute("""
                    INSERT INTO torrent_favorites (tmdb_id, media_type, magnet, media_json, torrent_json)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(tmdb_id, media_type, magnet) DO UPDATE SET
                        media_json=excluded.media_json, torrent_json=excluded.torrent_json
                """, (tmdb_id, media_type, magnet, json.dumps(media), json.dumps(torrent)))
            else:
                db.execute(
                    "DELETE FROM torrent_favorites WHERE tmdb_id=? AND media_type=? AND magnet=?",
                    (tmdb_id, media_type, magnet),
                )
            db.commit()
            return True
        finally:
            db.close()

    def add_to_watchlist(self, data) -> dict:
        try:
            body = json.loads(data) if isinstance(data, str) else (data or {})
            tmdb_id = body.get('tmdb_id') or body.get('id')
            if not tmdb_id:
                return {"success": False, "error": "tmdb_id is required"}
            title = body.get('title') or body.get('name') or "Без названия"
            original_title = body.get('original_title') or body.get('original_name') or ""
            media_type = body.get('media_type') or "movie"
            year = str(body.get('year') or body.get('release_date') or body.get('first_air_date') or "")[:4]
            overview = body.get('overview') or ""
            poster_path = body.get('poster_path') or ""
            backdrop_path = body.get('backdrop_path') or ""
            vote_average = float(body.get('vote_average') or 0)

            db = get_db()
            try:
                db.execute("""
                    INSERT INTO watchlist (tmdb_id, media_type, title, original_title, year, overview, poster_path, backdrop_path, vote_average)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(media_type, tmdb_id) DO UPDATE SET
                        title=excluded.title,
                        original_title=excluded.original_title,
                        year=excluded.year,
                        overview=excluded.overview,
                        poster_path=excluded.poster_path,
                        backdrop_path=excluded.backdrop_path,
                        vote_average=excluded.vote_average
                """, (tmdb_id, media_type, title, original_title, year, overview, poster_path, backdrop_path, vote_average))
                db.commit()
                return {"success": True}
            finally:
                db.close()
        except Exception as e:
            logger.error(f"WatchlistService add_to_watchlist error: {e}")
            return {"success": False, "error": str(e)}

    def remove_from_watchlist(self, tmdb_id: int, media_type: str | None = None) -> bool:
        try:
            db = get_db()
            try:
                if media_type is None:
                    db.execute("BEGIN IMMEDIATE")
                    matches = db.execute("SELECT id FROM watchlist WHERE tmdb_id=?", (tmdb_id,)).fetchall()
                    if len(matches) > 1:
                        return False
                    if matches:
                        db.execute("DELETE FROM watchlist WHERE id=?", (matches[0][0],))
                else:
                    db.execute("DELETE FROM watchlist WHERE tmdb_id=? AND media_type=?", (tmdb_id, media_type))
                db.commit()
                return True
            finally:
                db.close()
        except Exception as e:
            logger.error(f"WatchlistService remove_from_watchlist error: {e}")
            return False

    def is_in_watchlist(self, tmdb_id: int, media_type: str | None = None) -> bool:
        try:
            db = get_db()
            try:
                row = db.execute(
                    "SELECT id FROM watchlist WHERE tmdb_id=? AND (? IS NULL OR media_type=?)",
                    (tmdb_id, media_type, media_type),
                ).fetchone()
                return bool(row)
            finally:
                db.close()
        except Exception as e:
            logger.error(f"WatchlistService is_in_watchlist error: {e}")
            return False
