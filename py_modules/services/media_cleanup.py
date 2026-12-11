"""Remove files associated with a media item without deleting its parent directories."""

import os

from ..db import logger
from ..common import load_settings
from .library_scanner import LibraryScanner


def aria2_file_paths(dm, gid: str, download_dir: str) -> set[str]:
    """Read the files belonging to a recorded task before cancelling it."""
    if not dm or not gid or not download_dir or not os.path.isabs(download_dir):
        return set()
    root = os.path.realpath(download_dir)
    try:
        status = dm.get_status(gid) or {}
        gids = [gid, *(status.get("followedBy") or [])]
        paths = set()
        for task in gids:
            for entry in dm.get_files(task) or []:
                path = entry.get("path") or ""
                if path and os.path.isabs(path) and os.path.commonpath((root, os.path.realpath(path))) == root:
                    paths.add(path)
        return paths
    except Exception as error:
        logger.warning(f"Unable to read aria2 files for {gid}: {error}")
        return set()


def indexed_file_paths(db, media_id: int | None) -> set[str]:
    """Files that are downloaded or chosen: the library view of the media item."""
    if media_id is None:
        return set()
    return {
        row[0] for row in db.execute(
            "SELECT file_path FROM media_files WHERE media_id=? AND COALESCE(is_selected, 1) = 1",
            (media_id,),
        )
        if row[0]
    }


def cleanup_file_paths(db, media_id: int | None) -> set[str]:
    """Every known path of the media item, including unselected torrent files."""
    if media_id is None:
        return set()
    return {
        row[0] for row in db.execute(
            "SELECT file_path FROM media_files WHERE media_id=?", (media_id,)
        )
        if row[0]
    }


def torrent_listing_paths(dm, gid: str, download_dir: str) -> list[tuple[str, str, str, int]]:
    """Collects (index, path, name, size) for every file of a torrent.

    The listing is stored in media_files with is_selected=0, so delete_download can
    remove stale files even after aria2 dropped the task and lost its file map.
    """
    if not dm or not gid or not download_dir or not os.path.isabs(download_dir):
        return []
    root = os.path.realpath(download_dir)
    out: list[tuple[str, str, str, int]] = []
    try:
        status = dm.get_status(gid) or {}
        gids = [gid, *(status.get("followedBy") or [])]
        seen = set()
        for task in gids:
            for entry in dm.get_files(task) or []:
                path = entry.get("path") or ""
                if not path or not os.path.isabs(path) or path.startswith("[METADATA]"):
                    continue
                if os.path.commonpath((root, os.path.realpath(path))) != root:
                    continue
                if path in seen:
                    continue
                seen.add(path)
                size = int(entry.get("length") or 0)
                out.append((str(entry.get("index", "")), path, os.path.basename(path), size))
        return out
    except Exception as error:
        logger.warning(f"Unable to read torrent listing for {gid}: {error}")
        return []


def store_torrent_listing(db, media_id: int, files: list[tuple[str, str, str, int]], keep_indexes=None) -> None:
    """Memorises every torrent file path in media_files for later cleanup.

    Unselected files are stored with is_selected=0, so they stay out of the library
    view but are still known to delete_download. The current choice keeps is_selected=1.
    """
    if media_id is None or not files:
        return
    keep = {str(i) for i in (keep_indexes or ())}
    try:
        for af_index, path, name, size in files:
            is_selected = 1 if af_index in keep else 0
            row = db.execute(
                "SELECT id, is_selected FROM media_files WHERE media_id=? AND file_path=?",
                (media_id, path),
            ).fetchone()
            if row is None:
                row = db.execute(
                    "SELECT id, is_selected FROM media_files WHERE media_id=? AND file_name=? LIMIT 1",
                    (media_id, name),
                ).fetchone()
                if row is not None:
                    row_id = row["id"] if isinstance(row, dict) else row[0]
                    db.execute(
                        "UPDATE media_files SET file_path=?, is_selected=? WHERE id=?",
                        (path, is_selected, row_id),
                    )
                    continue
            if row is None:
                db.execute(
                    "INSERT INTO media_files (media_id, file_path, file_name, file_size, season_number, is_selected) "
                    "VALUES (?, ?, ?, ?, 1, ?)",
                    (media_id, path, name, size, is_selected),
                )
            else:
                row_id = row["id"] if isinstance(row, dict) else row[0]
                db.execute(
                    "UPDATE media_files SET is_selected=? WHERE id=?",
                    (is_selected, row_id),
                )
    except Exception as error:
        logger.warning(f"store_torrent_listing failed for media {media_id}: {error}")


def episode_file_paths(db, media_id: int, directory: str, name: str, *paths: str) -> set[str]:
    indexed = indexed_file_paths(db, media_id)
    result = {path for path in indexed if name and os.path.basename(path).casefold() == name.casefold()}
    if directory and os.path.isabs(directory):
        root = os.path.realpath(directory)
        for path in paths:
            if path:
                candidate = os.path.join(root, path)
                if os.path.commonpath((root, os.path.realpath(candidate))) == root:
                    result.add(candidate)
    return result


def remove_media_files(db, media_id: int | None, paths: set[str]) -> None:
    if not paths:
        return
    roots = LibraryScanner().get_search_roots(load_settings().get("download_path"))
    other_files = {
        os.path.realpath(row[0])
        for row in db.execute(
            "SELECT file_path FROM media_files WHERE media_id IS NOT ? AND COALESCE(is_selected, 1) = 1",
            (media_id,),
        )
        if row[0]
    }
    for path in paths:
        if not os.path.isabs(path):
            continue
        for candidate in (path, path + ".aria2"):
            real_path = os.path.realpath(candidate)
            if (
                real_path in other_files
                or os.path.realpath(path) in other_files
                or not any(os.path.commonpath((root, real_path)) == root for root in roots)
            ):
                continue
            if os.path.isfile(candidate) and not os.path.islink(candidate):
                try:
                    os.unlink(candidate)
                except FileNotFoundError:
                    pass
