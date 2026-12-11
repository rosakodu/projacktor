import asyncio
import json
import sqlite3
import tempfile
import unittest
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import closing
from threading import Event
from pathlib import Path
from urllib.error import HTTPError
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from py_modules.core.network import ping_jacred
from py_modules.db import settings_repo
from py_modules.db.connection import SafeRow
from py_modules.db.schema import _execute_schema_and_migrations
from py_modules.download_manager import DownloadManager
from py_modules.http import api_downloads, api_library, image, stream_local
from py_modules.media import probe
from py_modules.services.download_service import DownloadService
from py_modules.services.history_service import HistoryService
from py_modules.services.library_service import LibraryService
from py_modules.services.watchlist_service import WatchlistService


class BackendRegressionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.db_path = self.root / "library.db"

    def connect(self):
        db = sqlite3.connect(self.db_path)
        db.row_factory = SafeRow
        db.execute("PRAGMA foreign_keys=ON")
        self.addCleanup(db.close)
        return db

    def test_settings_read_only_after_save_or_recovery(self):
        primary = self.root / "settings.json"
        mirror = self.root / "decky" / "settings.json"
        db = self.root / "settings.db"
        backup = primary.with_suffix(".json.bak")
        with patch.multiple(
            settings_repo, CONFIG_DIR=str(self.root), SETTINGS_PATH=str(primary),
            DECKY_SETTINGS_DIR=str(mirror.parent), DECKY_SETTINGS_PATH=str(mirror), DB_PATH=str(db),
        ), patch.object(settings_repo, "_get_all_settings_candidates", return_value=[
            str(primary), str(backup), str(mirror),
        ]):
            settings_repo.save_settings({"jacred_url": "https://parser.example", "sound_effects_enabled": False})
            with patch.object(settings_repo, "save_settings", wraps=settings_repo.save_settings) as save:
                loaded = settings_repo.load_settings()
                self.assertEqual(loaded["jacred_url"], "https://parser.example")
                self.assertFalse(loaded["sound_effects_enabled"])
                save.assert_not_called()

                primary.write_text("{", encoding="utf-8")
                self.assertEqual(settings_repo.load_settings(), loaded)
                save.assert_called_once_with(loaded)
                self.assertEqual(json.loads(primary.read_text()), loaded)
                save.reset_mock()
                self.assertEqual(settings_repo.load_settings(), loaded)
                save.assert_not_called()

            with patch.object(settings_repo.os, "replace") as replace:
                settings_repo.save_settings({"sound_effects_enabled": False})
                replace.assert_not_called()

    def test_reset_permissions_and_empty_download_folder_survive_restart(self):
        primary = self.root / "settings.json"
        mirror = self.root / "official" / "settings.json"
        empty = self.root / "sd"
        empty.mkdir()
        old = self.root / "Movies" / "Projacktor"
        old.mkdir(parents=True)
        (old / "movie").touch()
        with patch.multiple(settings_repo, CONFIG_DIR=str(self.root), SETTINGS_PATH=str(primary),
                            DECKY_SETTINGS_DIR=str(mirror.parent), DECKY_SETTINGS_PATH=str(mirror),
                            DB_PATH=str(self.db_path)), patch.object(settings_repo, "get_user_home", return_value=str(self.root)), \
                patch.object(settings_repo, "_get_all_settings_candidates", return_value=[str(primary), str(mirror)]):
            settings_repo.save_settings({"download_path": str(empty), "jacred_url": "https://parser.example"})
            primary.chmod(0o666)
            mirror.parent.chmod(0o777)
            self.assertEqual(settings_repo.reconcile_settings()["download_path"], str(empty))
            self.assertEqual(primary.stat().st_mode & 0o777, 0o600)
            self.assertEqual(mirror.parent.stat().st_mode & 0o777, 0o700)
            settings_repo.save_settings({"jacred_url": "", "_force_clear": True})
            for path in (primary, mirror, Path(str(primary) + ".bak"), Path(str(mirror) + ".bak")):
                data = json.loads(path.read_text())
                self.assertEqual(data["jacred_url"], "")
                self.assertNotIn("_force_clear", data)
            self.assertEqual(settings_repo.db_get_setting("jacred_url"), "")
            primary.unlink()
            self.assertEqual(settings_repo.reconcile_settings()["jacred_url"], "")
            with patch.object(settings_repo.os, "replace", side_effect=PermissionError):
                with self.assertRaises(PermissionError):
                    settings_repo.save_settings({"download_path": "/new"})
            self.assertEqual(settings_repo.load_settings()["download_path"], str(empty))

    def test_image_rejects_unknown_size_and_outside_symlink(self):
        cache = self.root / "cache" / "images"
        cache.mkdir(parents=True)
        (cache / "w342").symlink_to(self.root)
        with patch.object(image, "CONFIG_DIR", str(self.root)), patch.object(image, "_get_image") as fetch:
            for size in ["unsupported", "w342"]:
                handler = Mock()
                image.handle_image_proxy(handler, query={"size": [size], "path": ["poster.jpg"]})
                handler.send_error.assert_called_once_with(400)
            fetch.assert_not_called()

    def test_parser_transport_policy_and_deadline(self):
        from py_modules.core import network
        from urllib.request import Request
        from urllib.error import URLError
        with self.assertRaises(URLError):
            network._ParserRedirect().redirect_request(Request("https://example.test"), None, 302,
                                                       "Found", {}, "http://example.test/")
        with patch("urllib.request.OpenerDirector.open", side_effect=URLError("certificate")) as send:
            self.assertFalse(ping_jacred("https://example.test"))
            self.assertEqual(send.call_count, 1)
            self.assertEqual(send.call_args.args[0].type, "https")
        with patch.object(network.time, "monotonic", side_effect=[10, 15]), patch("urllib.request.OpenerDirector.open") as send:
            self.assertFalse(ping_jacred("http://localhost:9117"))
            send.assert_not_called()

    def test_library_progress_queries_selected_rows_and_file_counts(self):
        path = self.root / "library.db"
        _execute_schema_and_migrations(path)
        with closing(sqlite3.connect(path)) as db, db:
            db.executescript("""
                INSERT INTO media (id, media_type, title) VALUES (1, 'tv', 'Series'), (2, 'movie', 'Film');
                INSERT INTO downloads (id, media_id, magnet_uri, status, progress, download_speed)
                  VALUES (3, 1, 'fixture', 'downloading', 42.5, 120), (4, 2, 'fixture', 'queued', 0, 0);
                INSERT INTO media_files (media_id, file_path, file_name) VALUES (1, '/missing.mkv', 'episode');
            """)

        def connect():
            db = sqlite3.connect(path)
            db.row_factory = sqlite3.Row
            return db

        with patch("py_modules.services.library_service.get_db", side_effect=connect), patch(
            "py_modules.services.library_service.is_header_ready", side_effect=AssertionError("unexpected file check"),
        ):
            rows = LibraryService().get_library_progress([3, 3, 999])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["download_id"], 3)
        self.assertEqual(rows[0]["download_status"], "downloading")
        self.assertEqual(rows[0]["download_progress"], 42.5)
        self.assertEqual(rows[0]["download_speed"], 120)
        self.assertEqual(rows[0]["file_count"], 1)

    def test_image_requests_share_one_download_and_publish_complete_file(self):
        path = self.root / "poster.jpg"
        content = b"image" * 20
        downloading = Event()
        waiting = Event()
        release = Event()

        class ObservedFuture(Future):
            def result(self, timeout=None):
                waiting.set()
                return super().result(timeout)

        def download(*_):
            downloading.set()
            if not release.wait(5):
                raise TimeoutError("test did not release image download")
            return content

        with ThreadPoolExecutor(max_workers=2) as pool, patch.object(image, "Future", ObservedFuture), patch.object(
            image, "_download_image", side_effect=download,
        ) as fetch:
            first = pool.submit(image._get_image, str(path), "poster.jpg", "w342")
            try:
                self.assertTrue(downloading.wait(5))
                second = pool.submit(image._get_image, str(path), "poster.jpg", "w342")
                self.assertTrue(waiting.wait(5))
                self.assertFalse(path.exists())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=5), content)
            self.assertEqual(second.result(timeout=5), content)
            self.assertEqual(path.read_bytes(), content)
            self.assertEqual(image._get_image(str(path), "poster.jpg", "w342"), content)
            fetch.assert_called_once()

    def test_probe_cache_key_changes_when_local_file_is_replaced(self):
        path = self.root / "film.mkv"
        path.write_bytes(b"first")
        initial = probe._normalize_probe_key(str(path))
        self.assertEqual(initial, probe._normalize_probe_key(str(path)))
        replacement = self.root / "replacement.mkv"
        replacement.write_bytes(b"second")
        replacement.replace(path)
        self.assertNotEqual(initial, probe._normalize_probe_key(str(path)))
        self.assertEqual(
            probe._normalize_probe_key("http://example.test/stream?index=2&timestamp=23"),
            probe._normalize_probe_key("http://example.test/stream?index=2&timestamp=24"),
        )

    def test_parser_connection_requires_a_recognizable_api_response(self):
        def response(body):
            result = Mock(status=200)
            result.read.return_value = body
            context = Mock()
            context.__enter__ = Mock(return_value=result)
            context.__exit__ = Mock(return_value=False)
            return context

        with patch("py_modules.core.network.urllib.request.OpenerDirector.open") as open_url:
            open_url.return_value = response(b"<html>Not a parser</html>")
            self.assertFalse(ping_jacred("https://example.test"))
            open_url.side_effect = HTTPError("https://example.test", 403, "Forbidden", {}, None)
            self.assertFalse(ping_jacred("https://example.test"))
            open_url.side_effect = None
            open_url.return_value = response(b'[{"id":"all","name":"JacRed"}]')
            self.assertTrue(ping_jacred("https://example.test"))
            open_url.return_value = response(b'{"Results":[]}')
            self.assertTrue(ping_jacred("https://example.test"))

    def test_torrent_favorites_store_and_remove_the_exact_release(self):
        _execute_schema_and_migrations(self.db_path)
        watchlist = WatchlistService()
        movie = {"tmdb_id": 101, "media_type": "movie", "title": "Film"}
        first = {"title": "Film 1080p", "magnet": "magnet:?xt=urn:btih:" + "1" * 40, "quality": "1080p"}
        second = {"title": "Film 4K", "magnet": "magnet:?xt=urn:btih:" + "2" * 40, "quality": "4K"}
        first_entry = json.dumps({**movie, "torrent": first})
        second_entry = json.dumps({**movie, "torrent": second})

        with patch("py_modules.services.watchlist_service.get_db", self.connect):
            self.assertTrue(watchlist.set_torrent_favorite(first_entry, True))
            self.assertTrue(watchlist.set_torrent_favorite(first_entry, True))
            self.assertTrue(watchlist.set_torrent_favorite(second_entry, True))
            self.assertFalse(watchlist.is_in_watchlist(101, "movie"))
            self.assertTrue(watchlist.add_to_watchlist(movie)["success"])
            self.assertEqual(watchlist.get_torrent_favorites(101, "tv"), [])
            self.assertEqual(
                [item["torrent"] for item in watchlist.get_torrent_favorites(101, "movie")],
                [second, first],
            )
            self.assertTrue(watchlist.set_torrent_favorite(first_entry, False))
            self.assertEqual([item["torrent"] for item in watchlist.get_torrent_favorites()], [second])
            self.assertTrue(watchlist.is_in_watchlist(101, "movie"))
            self.assertTrue(watchlist.remove_from_watchlist(101, "movie"))
            self.assertEqual([item["torrent"] for item in watchlist.get_torrent_favorites()], [second])

    def test_legacy_migration_preserves_references_and_separates_media_types(self):
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE media (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, tmdb_id INTEGER UNIQUE,
                    media_type TEXT NOT NULL, title TEXT, poster_path TEXT, backdrop_path TEXT
                );
                CREATE TABLE watchlist (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, tmdb_id INTEGER UNIQUE,
                    media_type TEXT NOT NULL, title TEXT, original_title TEXT, year TEXT,
                    overview TEXT, poster_path TEXT, backdrop_path TEXT, vote_average REAL
                );
                CREATE TABLE media_files (
                    id INTEGER PRIMARY KEY, media_id INTEGER REFERENCES media(id) ON DELETE CASCADE,
                    file_path TEXT
                );
                INSERT INTO media VALUES (11, 101, 'tv', 'Series', '', '');
                INSERT INTO watchlist (id, tmdb_id, media_type, title) VALUES (9, 101, 'tv', 'Series');
                INSERT INTO media_files VALUES (5, 11, '/library/example.mp4');
                INSERT INTO media VALUES (50, 102, 'tv', 'Deleted', '', '');
                DELETE FROM media WHERE id=50;
            """)

        _execute_schema_and_migrations(self.db_path)
        _execute_schema_and_migrations(self.db_path)
        with self.connect() as db:
            movie_id = db.execute(
                "INSERT INTO media (tmdb_id, media_type, title) VALUES (101, 'movie', 'Movie')"
            ).lastrowid
            self.assertEqual(movie_id, 51)
            self.assertEqual(db.execute("SELECT media_id FROM media_files").fetchone()[0], 11)
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

        watchlist = WatchlistService()
        with patch("py_modules.services.watchlist_service.get_db", self.connect):
            self.assertTrue(watchlist.add_to_watchlist({"tmdb_id": 101, "media_type": "movie"})["success"])
            self.assertFalse(watchlist.remove_from_watchlist(101))
            self.assertTrue(watchlist.remove_from_watchlist(101, "movie"))
            self.assertFalse(watchlist.is_in_watchlist(101, "movie"))
            self.assertTrue(watchlist.is_in_watchlist(101, "tv"))

        history = HistoryService()
        with patch("py_modules.services.history_service.get_db", self.connect):
            for media_type in ("movie", "tv"):
                self.assertTrue(history.save_watch_progress({
                    "tmdb_id": 101, "title": "Same title", "media_type": media_type,
                    "current_time": 10, "duration": 100,
                }))
            self.assertEqual(
                {(item["media_type"], item["media_id"]) for item in history.get_watch_history()},
                {("movie", movie_id), ("tv", 11)},
            )

    def test_episode_download_pauses_metadata_and_selects_single_file(self):
        _execute_schema_and_migrations(self.db_path)
        with self.connect() as db:
            mid = db.execute(
                "INSERT INTO media (media_type, title) VALUES ('tv', 'Show')"
            ).lastrowid
            db.execute(
                "UPDATE media SET magnet_uri=?, download_dir=?, torrent_title='Show', quality='1080p' WHERE id=?",
                ("magnet:?xt=urn:btih:" + "b" * 40, str(self.root), mid),
            )
        dm = Mock()
        dm._rpc_call.return_value = []
        dm.add_download.return_value = "gidNew"
        dm.get_status.return_value = {"gid": "gidNew", "status": "paused"}
        dm.get_files.return_value = [
            {"index": "1", "path": str(self.root / "Show.S01E01.mkv"), "selected": "true", "completedLength": "0"},
            {"index": "2", "path": str(self.root / "Show.S01E02.mkv"), "selected": "true", "completedLength": "0"},
        ]
        library = Mock()
        library.get_episodes = AsyncMock(return_value=[
            {"index": 1, "name": "Show.S01E01.mkv", "size": 100},
            {"index": 2, "name": "Show.S01E02.mkv", "size": 100},
        ])
        with patch("py_modules.services.download_service.get_db", self.connect):
            result = asyncio.run(
                DownloadService().download_episode(mid, 2, dm=dm, library_service=library)
            )

        self.assertTrue(result["success"], result)
        options = dm.add_download.call_args.args[2]
        self.assertEqual(options.get("pause-metadata"), "true")
        self.assertNotIn("select-file", options)
        dm.select_files.assert_called_once_with("gidNew", "2")
        dm.resume.assert_called_once_with("gidNew")
        with self.connect() as db:
            self.assertEqual(
                db.execute("SELECT selected_files FROM media WHERE id=?", (mid,)).fetchone()[0], "2"
            )

    def test_episode_selection_keeps_only_requested_file_when_nothing_started(self):
        dm = Mock()
        af_list = [
            {"index": "1", "path": "/tmp/Show.S01E01.mkv", "selected": "true", "completedLength": "0"},
            {"index": "2", "path": "/tmp/Show.S01E02.mkv", "selected": "true", "completedLength": "0"},
        ]
        target = {"index": 2, "name": "Show.S01E02.mkv"}

        result = DownloadService()._apply_episode_selection(
            dm, "gid1", af_list, target, "Show.S01E02.mkv", 2, True
        )

        self.assertEqual(result["aria2_index"], "2")
        dm.select_files.assert_called_once_with("gid1", "2")
        dm.resume.assert_called_once_with("gid1")

    def test_episode_selection_overwrites_previous_stored_choice(self):
        dm = Mock()
        af_list = [
            {"index": "1", "path": "/tmp/Show.S01E01.mkv", "selected": "true", "completedLength": "512"},
            {"index": "2", "path": "/tmp/Show.S01E02.mkv", "selected": "false", "completedLength": "0"},
            {"index": "3", "path": "/tmp/Show.S01E03.mkv", "selected": "false", "completedLength": "0"},
        ]
        target = {"index": 3, "name": "Show.S01E03.mkv"}

        result = DownloadService()._apply_episode_selection(
            dm, "gid1", af_list, target, "Show.S01E03.mkv", 3, False, stored_selected={"1", "2"}
        )

        self.assertEqual(result["aria2_index"], "3")
        dm.select_files.assert_called_once_with("gid1", "3")

    def test_stale_aria2_bytes_cleared_only_for_unselected_files(self):
        root = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: None)
        rows = []
        for name, size in (("E01.mkv", 500), ("E02.mkv", 400), ("E03.mkv", 300)):
            path = root / name
            path.write_bytes(b"x" * size)
            rows.append(path)
        dm = Mock()
        dm.get_files.return_value = [
            {"index": "1", "path": str(rows[0]), "selected": "true", "completedLength": "250", "length": "1000"},
            {"index": "2", "path": str(rows[1]), "selected": "false", "completedLength": "400", "length": "1000"},
            {"index": "3", "path": str(rows[2]), "selected": "false", "completedLength": "1000", "length": "1000"},
            {"index": "4", "path": "[METADATA]Show", "selected": "false", "completedLength": "50", "length": "50"},
        ]
        cleared = DownloadService()._clear_stale_aria2_bytes(dm, "gid1", {"download_dir": str(root)}, {"1"})

        self.assertEqual(cleared, ["2"])
        self.assertEqual(rows[0].stat().st_size, 500)
        self.assertEqual(rows[1].stat().st_size, 0)
        self.assertEqual(rows[2].stat().st_size, 300)

    def test_stale_bytes_cleanup_skips_files_outside_download_dir(self):
        root = Path(tempfile.mkdtemp())
        outside = Path(tempfile.mkdtemp()) / "other.mkv"
        outside.write_bytes(b"x" * 10)
        dm = Mock()
        dm.get_files.return_value = [
            {"index": "1", "path": str(outside), "selected": "false", "completedLength": "5", "length": "10"},
        ]
        cleared = DownloadService()._clear_stale_aria2_bytes(dm, "gid1", {"download_dir": str(root)}, set())

        self.assertEqual(cleared, [])
        self.assertEqual(outside.stat().st_size, 10)

    def test_background_waiter_is_not_duplicated_for_same_episode(self):
        async def run():
            svc = DownloadService()
            order = []

            async def slow():
                order.append("run")

            svc._track_background(slow(), key="1:E01")
            svc._track_background(slow(), key="1:E01")
            self.assertEqual(len(svc._pending_tasks), 1)
            await asyncio.gather(*svc._pending_tasks)

        asyncio.run(run())

    def test_episode_selection_ignores_default_select_all_with_extra_files(self):
        dm = Mock()
        af_list = [
            {"index": str(i), "path": f"/tmp/Show.S01E{i:02d}.mkv", "selected": "true", "completedLength": "0"}
            for i in range(1, 67)
        ]
        af_list.append({"index": "67", "path": "/tmp/RARBG.txt", "selected": "false", "completedLength": "0"})
        target = {"index": 1, "name": "Show.S01E01.mkv"}

        result = DownloadService()._apply_episode_selection(
            dm, "gid1", af_list, target, "Show.S01E01.mkv", 1, False
        )

        self.assertEqual(result["aria2_index"], "1")
        dm.select_files.assert_called_once_with("gid1", "1")

    def test_aria2_failure_does_not_create_pending_download(self):
        _execute_schema_and_migrations(self.db_path)
        dm = Mock()
        dm.add_download.return_value = None
        handler = Mock(app_context=SimpleNamespace(dm=dm))
        handler.get_body.return_value = {"magnet": "fixture", "tmdb_id": 1}
        with patch.object(api_downloads, "get_db", self.connect), patch.object(
            api_downloads, "load_settings", return_value={"download_path": str(self.root)}
        ):
            api_downloads.handle_downloads_add(handler)

        handler.send_json.assert_called_once_with(
            {"success": False, "error": "aria2 failed to add download"}, status=502
        )
        with self.connect() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM downloads").fetchone()[0], 0)

    def test_decky_download_failure_does_not_create_active_download(self):
        _execute_schema_and_migrations(self.db_path)
        with self.connect() as db:
            mid = db.execute(
                "INSERT INTO media (media_type, title, magnet_uri, download_dir) VALUES (?, ?, ?, ?)",
                ("movie", "Fixture", "magnet:?xt=urn:btih:" + "a" * 40, str(self.root)),
            ).lastrowid
        dm = Mock()
        dm._rpc_call.return_value = []
        dm.add_download.return_value = None
        with patch("py_modules.services.download_service.get_db", self.connect):
            result = asyncio.run(DownloadService().start_download(mid, dm=dm))

        self.assertFalse(result["success"])
        with self.connect() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM downloads").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT status FROM media WHERE id=?", (mid,)).fetchone()[0], "catalog")

    def test_delete_library_item_preserves_shared_directory_and_other_files(self):
        _execute_schema_and_migrations(self.db_path)
        library = self.root / "Videos"
        library.mkdir()
        target = library / "first.mp4"
        unrelated = library / "second.mp4"
        sidecar = library / "first.mp4.aria2"
        unrelated_sidecar = library / "second.mp4.aria2"
        for file in (target, unrelated, sidecar, unrelated_sidecar):
            file.touch()

        with self.connect() as db:
            for mid, path in [(1, target), (2, unrelated)]:
                db.execute("INSERT INTO media (id, title, media_type, download_dir) VALUES (?, ?, 'tv', ?)",
                           (mid, path.stem, str(library)))
                db.execute("INSERT INTO media_files (media_id, file_path, file_name) VALUES (?, ?, ?)",
                           (mid, str(path), path.name))

        with patch("py_modules.services.library_service.get_db", self.connect), patch(
            "py_modules.services.media_cleanup.load_settings", return_value={"download_path": str(library)}
        ):
            self.assertTrue(asyncio.run(LibraryService().delete_library_item(1)))

        self.assertTrue(library.is_dir())
        self.assertTrue(unrelated.is_file())
        self.assertTrue(unrelated_sidecar.is_file())
        self.assertFalse(target.exists())
        self.assertFalse(sidecar.exists())
        with self.connect() as db:
            self.assertEqual(db.execute("SELECT id FROM media").fetchone()[0], 2)

    def test_delete_download_removes_unselected_torrent_files(self):
        _execute_schema_and_migrations(self.db_path)
        library = self.root / "Videos"
        library.mkdir()
        selected = library / "E01.mkv"
        stale = library / "E02.mkv"
        for path in (selected, stale):
            path.write_bytes(b"x" * 32)

        with self.connect() as db:
            db.execute(
                "INSERT INTO media (id, title, media_type, download_dir) VALUES (1, 'Show', 'tv', ?)",
                (str(library),),
            )
            db.execute(
                "INSERT INTO media_files (media_id, file_path, file_name, is_selected) VALUES (1, ?, ?, 1)",
                (str(selected), selected.name),
            )
            db.execute(
                "INSERT INTO media_files (media_id, file_path, file_name, is_selected) VALUES (1, ?, ?, 0)",
                (str(stale), stale.name),
            )
            db.execute(
                "INSERT INTO downloads (id, media_id, magnet_uri, status, progress, download_speed) "
                "VALUES (1, 1, 'magnet:?xt=urn:btih:" + "a" * 40 + "', 'completed', 100, 0)"
            )

        with patch("py_modules.services.download_service.get_db", self.connect), patch(
            "py_modules.services.media_cleanup.load_settings", return_value={"download_path": str(library)}
        ):
            self.assertTrue(DownloadService().delete_download(1))

        self.assertFalse(selected.exists())
        self.assertFalse(stale.exists())
        self.assertTrue(library.is_dir())

    def test_torrent_listing_marks_only_chosen_file_as_selected(self):
        _execute_schema_and_migrations(self.db_path)
        with self.connect() as db:
            db.execute("INSERT INTO media (id, title, media_type) VALUES (1, 'Show', 'tv')")
            from py_modules.services.media_cleanup import store_torrent_listing
            store_torrent_listing(
                db,
                1,
                [("1", "/v/E01.mkv", "E01.mkv", 10), ("2", "/v/E02.mkv", "E02.mkv", 10)],
                keep_indexes={"2"},
            )
            rows = {
                row["file_name"]: row["is_selected"]
                for row in db.execute("SELECT file_name, is_selected FROM media_files WHERE media_id=1")
            }

        self.assertEqual(rows, {"E01.mkv": 0, "E02.mkv": 1})
        with patch("py_modules.services.media_cleanup.load_settings", return_value={"download_path": "/v"}), self.connect() as db:
            from py_modules.services.media_cleanup import cleanup_file_paths, indexed_file_paths
            self.assertEqual(len(cleanup_file_paths(db, 1)), 2)
            self.assertEqual(indexed_file_paths(db, 1), {"/v/E02.mkv"})

    def test_delete_episode_does_not_search_shared_directory_for_same_name(self):
        _execute_schema_and_migrations(self.db_path)
        library = self.root / "Videos"
        first = library / "first"
        second = library / "second"
        for folder in (first, second):
            folder.mkdir(parents=True)
            (folder / "episode01.mp4").touch()

        with self.connect() as db:
            db.execute("INSERT INTO media (id, title, media_type, download_dir) VALUES (1, 'Fixture', 'tv', ?)",
                       (str(library),))
        episode = {"index": 1, "name": "episode01.mp4", "path": "first/episode01.mp4", "downloaded": True}
        service = Mock(get_episodes=AsyncMock(return_value=[episode]))
        with patch("py_modules.services.download_service.get_db", self.connect), patch(
            "py_modules.services.media_cleanup.load_settings", return_value={"download_path": str(library)}
        ):
            result = asyncio.run(DownloadService().delete_episode(1, 1, library_service=service))

        self.assertTrue(result["success"])
        self.assertFalse((first / episode["name"]).exists())
        self.assertTrue((second / episode["name"]).is_file())

    def test_missing_completed_download_is_marked_for_retry(self):
        _execute_schema_and_migrations(self.db_path)
        missing_dir = str(self.root / "missing")
        with self.connect() as db:
            db.execute("INSERT INTO media (id, title, media_type, status) VALUES (1, 'Fixture', 'tv', 'downloaded')")
            db.execute("""
                INSERT INTO downloads (media_id, magnet_uri, download_dir, status, progress, downloaded_size)
                VALUES (1, 'fixture', ?, 'completed', 100, 500)
            """, (missing_dir,))

        with self.connect() as db:
            DownloadManager.__new__(DownloadManager)._update_db_inner(db, {}, [])
            row = db.execute("SELECT status, progress, downloaded_size FROM downloads").fetchone()
            self.assertEqual(dict(row), {"status": "error", "progress": 0, "downloaded_size": 0})
            self.assertEqual(db.execute("SELECT status FROM media").fetchone()[0], "catalog")

    def test_library_hides_missing_download_without_hiding_other_failures(self):
        _execute_schema_and_migrations(self.db_path)
        with self.connect() as db:
            for mid in (1, 2):
                db.execute("INSERT INTO media (id, title, media_type) VALUES (?, 'Fixture', 'tv')", (mid,))
                db.execute("""
                    INSERT INTO downloads (media_id, magnet_uri, download_dir, status)
                    VALUES (?, 'fixture', ?, 'completed')
                """, (mid, str(self.root / "missing")))
            DownloadManager.__new__(DownloadManager)._update_db_inner(db, {}, [])
            db.execute("UPDATE downloads SET error_message='Network failure' WHERE media_id=2")

        with patch("py_modules.services.library_service.get_db", self.connect), patch(
            "py_modules.services.library_service.trigger_background_auto_scan"
        ):
            items = asyncio.run(LibraryService().get_library())
        self.assertEqual([item["id"] for item in items], [2])

        handler = Mock()
        with patch.object(api_library, "get_db", self.connect):
            api_library.handle_library_list(handler)
        self.assertEqual([item["id"] for item in handler.send_json.call_args.args[0]], [2])

    def test_library_hides_deleted_files_in_existing_directories_including_legacy_items(self):
        _execute_schema_and_migrations(self.db_path)
        empty_dir = self.root / "Empty"
        shared_dir = self.root / "Shared"
        empty_dir.mkdir()
        shared_dir.mkdir()
        existing = shared_dir / "neighbour.mp4"
        existing.write_bytes(b"xxxxftyp" + bytes(120_000))

        with self.connect() as db:
            for mid, status, directory in [
                (1, "downloaded", empty_dir),
                (2, "downloaded", shared_dir),
                (3, "downloaded", shared_dir),
                (4, "catalog", empty_dir),
                (5, "downloaded", shared_dir),
            ]:
                db.execute("""
                    INSERT INTO media (id, title, media_type, in_library, status, download_dir)
                    VALUES (?, 'Fixture', 'movie', 1, ?, ?)
                """, (mid, status, str(directory)))
            for mid, status in [(1, "completed"), (4, "queued"), (5, "completed")]:
                db.execute("INSERT INTO downloads (media_id, magnet_uri, status) VALUES (?, 'fixture', ?)", (mid, status))
            for mid, path in [(2, shared_dir / "deleted.mp4"), (5, existing)]:
                db.execute("""
                    INSERT INTO media_files (media_id, file_path, file_name, file_size) VALUES (?, ?, ?, ?)
                """, (mid, str(path), path.name, existing.stat().st_size))

        with patch("py_modules.services.library_service.get_db", self.connect), patch(
            "py_modules.services.library_service.trigger_background_auto_scan"
        ):
            items = asyncio.run(LibraryService().get_library())
        self.assertEqual([item["id"] for item in items], [5, 4, 3])

        handler = Mock()
        with patch.object(api_library, "get_db", self.connect):
            api_library.handle_library_list(handler)
        self.assertEqual([item["id"] for item in handler.send_json.call_args.args[0]], [5, 4, 3])

    def test_stream_requires_file_within_library_root(self):
        library = self.root / "Videos"
        sibling = self.root / "Videos-other"
        library.mkdir()
        sibling.mkdir()
        video = library / "movie.mp4"
        outside = sibling / "movie.mp4"
        video.touch()
        outside.touch()
        link = library / "link.mp4"
        link.symlink_to(outside)

        with patch.object(stream_local, "load_settings", return_value={"download_path": str(library)}):
            self.assertEqual(
                stream_local.check_stream_security(Mock(), str(video), False, str(video)), str(video)
            )
            for path, status in ((outside, 403), (link, 403), (library, 404)):
                with self.subTest(path=path):
                    handler = Mock()
                    self.assertIsNone(stream_local.check_stream_security(handler, str(path), False, str(path)))
                    handler.send_response.assert_called_once_with(status)

    def test_torrserver_applies_optimal_settings_once_before_returning(self):
        import threading
        import time
        from py_modules.torrserver import TorrServerManager

        calls = []

        class _Resp:
            status = 200
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=None):
            calls.append(req.full_url)
            time.sleep(0.03)
            return _Resp()

        mgr = TorrServerManager(port=18095)
        with patch.object(mgr, "is_running", return_value=True), patch(
            "py_modules.torrserver.urllib.request.urlopen", side_effect=fake_urlopen
        ):
            results = []
            threads = [threading.Thread(target=lambda: results.append(mgr.ensure_running())) for _ in range(6)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()

        self.assertEqual(results, [True] * 6)
        self.assertEqual(len(calls), 1)
        self.assertTrue(mgr._settings_applied)
