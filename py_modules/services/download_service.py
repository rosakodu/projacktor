"""Download management domain service for Projacktor."""

import os
import asyncio

from ..db import get_db, logger
from ..core.env import ensure_download_directory
from ..common import is_executable_release
from ..media.episodes import (
    find_target_episode,
    match_aria2_file,
)
from .aria2_helpers import (
    parse_magnet_hash,
    remove_aria2_tasks,
)

from .media_cleanup import (
    aria2_file_paths,
    cleanup_file_paths,
    episode_file_paths,
    indexed_file_paths,
    remove_media_files,
    store_torrent_listing,
    torrent_listing_paths,
)


class DownloadService:
    def __init__(self, context=None):
        self.context = context
        self._pending_tasks: set = set()
        self._pending_keys: dict = {}

    @staticmethod
    def _clear_stale_aria2_bytes(dm, gid, media_row, keep_indexes) -> list[str]:
        """Drops already downloaded bytes of files that are no longer selected.

        aria2 keeps partial data for every file it ever touched, so the UI shows stale
        progress for episodes nobody downloads. Truncating those files removes it without
        touching selected files, indexed DB files or completed episodes.
        """
        if not dm or not gid:
            return []
        keep = {str(i) for i in (keep_indexes or ())}
        try:
            files = dm.get_files(gid) or []
        except Exception as e:
            logger.warning(f"_clear_stale_aria2_bytes: get_files failed for gid {gid}: {e}")
            return []
        ddir = (media_row.get('download_dir') or '') if media_row is not None else ''
        root = os.path.realpath(ddir) if ddir and os.path.isabs(ddir) else None
        protected = set()
        if media_row is not None:
            try:
                mid = media_row['id']
            except (KeyError, IndexError, TypeError):
                mid = None
            if mid is not None:
                protected = {os.path.realpath(path) for path in indexed_file_paths(get_db(), mid)}
        cleared = []
        for af in files:
            idx = str(af.get('index', ''))
            path = af.get('path') or ''
            if not idx or idx in keep or af.get('selected') == 'true':
                continue
            if not path or not os.path.isabs(path) or path.startswith('[METADATA]'):
                continue
            completed = int(af.get('completedLength', 0) or 0)
            total = int(af.get('length', 0) or 0)
            if completed <= 0 or (total > 0 and completed >= total):
                continue
            if root and os.path.commonpath((root, os.path.realpath(path))) != root:
                continue
            if os.path.realpath(path) in protected:
                continue
            try:
                with open(path, 'r+b') as fh:
                    fh.truncate(0)
                cleared.append(idx)
            except FileNotFoundError:
                cleared.append(idx)
            except Exception as e:
                logger.warning(f"_clear_stale_aria2_bytes: could not truncate {path}: {e}")
        if cleared:
            logger.info(f"_clear_stale_aria2_bytes: cleared bytes of files {','.join(cleared)} for gid {gid}")
        return cleared

    def _unselect_and_restart_aria2(self, dm, gid, media_row, target_aria2_idx, af_list, db, mid) -> tuple[str | None, str]:
        current_selected = set(str(af['index']) for af in af_list if af.get('selected') == 'true')
        if target_aria2_idx in current_selected:
            current_selected.remove(target_aria2_idx)

        dm._rpc_call('aria2.forceRemove', [gid])
        dm._rpc_call('aria2.removeDownloadResult', [gid])

        ddir = media_row.get('download_dir') or ''
        if len(current_selected) > 0:
            selected_str = ','.join(sorted(current_selected, key=int))
            target_hash = parse_magnet_hash(media_row.get('magnet_uri') or '')

            torrent_path = os.path.join(ddir, f'{target_hash}.torrent') if (target_hash and ddir) else ''
            new_gid = None
            if torrent_path and os.path.isfile(torrent_path):
                try:
                    import base64
                    with open(torrent_path, 'rb') as tf:
                        b64 = base64.b64encode(tf.read()).decode('utf-8')
                    opt = {
                        'dir': ddir,
                        'file-allocation': 'none',
                        'allow-overwrite': 'true',
                        'auto-file-renaming': 'false',
                        'bt-prioritize-piece': 'head=50M,tail=15M',
                        'select-file': selected_str
                    }
                    new_gid = dm.add_torrent(b64, ddir, opt)
                except Exception as te:
                    logger.warning(f'_unselect_and_restart_aria2: failed to add_torrent: {te}')

            if not new_gid:
                opt = {
                    'dir': ddir,
                    'file-allocation': 'none',
                    'allow-overwrite': 'true',
                    'auto-file-renaming': 'false',
                    'bt-prioritize-piece': 'head=50M,tail=15M',
                    'select-file': selected_str
                }
                new_gid = dm.add_download(media_row['magnet_uri'], ddir, opt)

            db.execute('UPDATE downloads SET aria2_gid=?, status="downloading" WHERE media_id=?', (new_gid, mid))
            db.commit()
            return new_gid, selected_str
        else:
            db.execute('UPDATE downloads SET status="paused", progress=0 WHERE media_id=?', (mid,))
            db.execute('UPDATE media SET status="paused" WHERE id=?', (mid,))
            db.commit()
            return None, ''
    @staticmethod
    def cleanup_old_torrent_download(mid: int, ddir: str, old_gid: str = "", old_hash: str = "", dm=None):
        logger.info(f"Replacing torrent: cleaning old task mid={mid}, gid={old_gid}, hash={old_hash}")
        paths = aria2_file_paths(dm, old_gid, ddir)
        remove_aria2_tasks(dm, gid=old_gid, target_hash=old_hash)

        db = get_db()
        try:
            paths.update(indexed_file_paths(db, mid))
            remove_media_files(db, mid, paths)
            db.execute("DELETE FROM media_files WHERE media_id=?", (mid,))
            db.commit()
        finally:
            db.close()

    def get_downloads_count(self) -> int:
        db = get_db()
        try:
            c = db.execute("SELECT COUNT(*) as cnt FROM downloads WHERE status IN ('downloading', 'queued')").fetchone()
            return c['cnt'] if c else 0
        finally:
            db.close()

    def get_downloads(self) -> list[dict]:
        db = get_db()
        try:
            dls = db.execute("""
                SELECT d.*, 
                       COALESCE(m.title, d.torrent_title, 'Медиа') AS title,
                       m.year,
                       m.poster_path,
                       m.backdrop_path,
                       m.media_type,
                       m.overview
                FROM downloads d
                LEFT JOIN media m ON d.media_id = m.id
                WHERE d.status IN ('downloading', 'paused', 'queued', 'seeding', 'completed', 'error')
                  AND (d.downloaded_size > 0 OR (d.aria2_gid IS NOT NULL AND d.aria2_gid != '') OR d.status != 'queued')
                ORDER BY d.id DESC
            """).fetchall()
            return [dict(row) for row in dls]
        finally:
            db.close()

    async def start_download(self, mid: int, file_indices: str = "", dm=None, pause_after_metadata: bool = False) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        try:
            db = get_db()
            try:
                cursor = db.cursor()
                m = cursor.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
                if not m:
                    return {"success": False, "error": "Media not found"}
                
                magnet = m['magnet_uri']
                ddir = m['download_dir']
                if not magnet or not ddir:
                    return {"success": False, "error": "Magnet link missing"}

                if is_executable_release(m.get('torrent_title', ''), magnet):
                    logger.warning(f"start_download blocked executable release: {m.get('torrent_title')}")
                    return {"success": False, "error": "Раздачи с исполняемыми файлами (.exe) запрещены"}
                    
                ensure_download_directory(ddir)
                dl = cursor.execute("SELECT * FROM downloads WHERE media_id=?", (mid,)).fetchone()
                gid = dl['aria2_gid'] if dl else None
                
                options = {
                    "dir": ddir,
                    "file-allocation": "none",
                    "bt-prioritize-piece": "head=50M,tail=15M"
                }
                if file_indices:
                    options["select-file"] = str(file_indices)
                elif pause_after_metadata:
                    options["pause-metadata"] = "true"

                target_hash = parse_magnet_hash(magnet)

                st = None
                if gid and dm:
                    cand_st = dm.get_status(gid)
                    if cand_st and not (cand_st.get('status') == 'error' and str(cand_st.get('errorCode', '')) in ('12', '13')):
                        cand_hash = (cand_st.get('infoHash') or '').lower()
                        if cand_hash and target_hash and cand_hash != target_hash:
                            logger.info(f"start_download: Detected different torrent {cand_hash} != {target_hash}, cleaning old task")
                            self.cleanup_old_torrent_download(mid, ddir, gid, cand_hash, dm)
                            cursor.execute("UPDATE media SET selected_files=NULL WHERE id=?", (mid,))
                            gid = None
                            cursor.execute("""
                                UPDATE downloads
                                SET aria2_gid=NULL, status='queued', progress=0, download_speed=0,
                                    downloaded_size=0, total_size=0, error_message=NULL
                                WHERE media_id=?
                            """, (mid,))
                            db.commit()
                        else:
                            st = cand_st

                if dl and not st:
                    dl_hash = parse_magnet_hash(dl.get('magnet_uri') or '')
                    if dl_hash and target_hash and dl_hash != target_hash:
                        logger.info(f"start_download: dl_hash {dl_hash} != {target_hash}, cleaning old task")
                        self.cleanup_old_torrent_download(mid, ddir, gid or '', dl_hash, dm)
                        cursor.execute("UPDATE media SET selected_files=NULL WHERE id=?", (mid,))
                        gid = None

                if not st and target_hash and dm:
                    active = dm._rpc_call("aria2.tellActive") or []
                    waiting = dm._rpc_call("aria2.tellWaiting", [0, 100]) or []
                    stopped = dm._rpc_call("aria2.tellStopped", [0, 100]) or []
                    for cand in active + waiting + stopped:
                        if cand.get('infoHash', '').lower() == target_hash:
                            if cand.get('status') == 'error' and str(cand.get('errorCode', '')) in ('12', '13'):
                                continue
                            followed = cand.get('followedBy')
                            if followed and len(followed) > 0:
                                f_cand = dm.get_status(followed[0])
                                if f_cand and not (f_cand.get('status') == 'error' and str(f_cand.get('errorCode', '')) in ('12', '13')):
                                    st = f_cand
                                    gid = st.get('gid')
                                    break
                            st = cand
                            gid = st.get('gid')
                            break

                if st and dm:
                    followed = st.get('followedBy')
                    if followed and len(followed) > 0:
                        gid = followed[0]
                        st = dm.get_status(gid) or st
                    if file_indices:
                        dm.select_files(gid, str(file_indices))
                    elif not pause_after_metadata:
                        try:
                            flist = dm.get_files(gid) or []
                            if flist:
                                dm.select_files(gid, f"1-{len(flist)}")
                        except Exception as e:
                            logger.warning(f"Failed to select all files for gid {gid}: {e}")
                    if not pause_after_metadata:
                        dm.resume(gid)
                    if dl:
                        cursor.execute("UPDATE downloads SET aria2_gid=?, status='downloading', error_message=NULL, magnet_uri=?, torrent_title=?, quality=? WHERE id=?", 
                                       (gid, magnet, m['torrent_title'], m['quality'], dl['id']))
                    else:
                        cursor.execute("""
                            INSERT INTO downloads (media_id, magnet_uri, torrent_title, download_dir, aria2_gid, status, quality)
                            VALUES (?, ?, ?, ?, ?, 'downloading', ?)
                        """, (mid, magnet, m['torrent_title'], ddir, gid, m['quality']))
                    cursor.execute("UPDATE media SET in_library=1, status='downloading' WHERE id=?", (mid,))
                    
                    if target_hash:
                        try:
                            cursor.execute("UPDATE watch_history SET torrent_hash=?, is_downloaded=0, watched_at=CURRENT_TIMESTAMP WHERE media_id=? OR (tmdb_id=? AND media_type=?)",
                                           (target_hash, mid, m['tmdb_id'], m['media_type']))
                        except Exception as e:
                            logger.warning(f"Failed to update watch_history: {e}")
                        
                    db.commit()
                    if dm:
                        dm.sync_once()
                    return {"success": True, "gid": gid, "created": False}

                new_gid = dm.add_download(magnet, ddir, options) if dm else None
                if not new_gid:
                    return {"success": False, "error": "aria2 failed to add download"}
                if dl:
                    cursor.execute("UPDATE downloads SET aria2_gid=?, status='downloading', error_message=NULL, magnet_uri=?, torrent_title=?, quality=? WHERE id=?", 
                                   (new_gid, magnet, m['torrent_title'], m['quality'], dl['id']))
                else:
                    cursor.execute("""
                        INSERT INTO downloads (media_id, magnet_uri, torrent_title, download_dir, aria2_gid, status, quality)
                        VALUES (?, ?, ?, ?, ?, 'downloading', ?)
                    """, (mid, magnet, m['torrent_title'], ddir, new_gid, m['quality']))
                    
                cursor.execute("UPDATE media SET in_library=1, status='downloading' WHERE id=?", (mid,))
                
                if target_hash:
                    try:
                        cursor.execute("UPDATE watch_history SET torrent_hash=?, is_downloaded=0, watched_at=CURRENT_TIMESTAMP WHERE media_id=? OR (tmdb_id=? AND media_type=?)",
                                       (target_hash, mid, m['tmdb_id'], m['media_type']))
                    except Exception as e:
                        logger.warning(f"Failed to update watch_history: {e}")
                    
                db.commit()
                if dm:
                    dm.sync_once()
                return {"success": True, "gid": new_gid, "created": True}
            finally:
                db.close()
        except Exception as e:
            logger.error(f"DownloadService start_download error: {e}")
            return {"success": False, "error": str(e)}

    @staticmethod
    def _aria2_real_files(af_list) -> list[dict]:
        return [
            af for af in (af_list or [])
            if isinstance(af, dict) and af.get('path') and not str(af['path']).startswith('[METADATA]')
        ]

    @staticmethod
    def _load_selected_files(media_row) -> set:
        if media_row is None:
            return set()
        try:
            raw = media_row['selected_files']
        except (KeyError, IndexError, TypeError):
            return set()
        return {part.strip() for part in str(raw or '').split(',') if part.strip()}

    @staticmethod
    def _store_selected_files(mid, indexes) -> None:
        value = ",".join(sorted({str(i) for i in indexes if str(i).strip()}, key=int)) or None
        db = get_db()
        try:
            db.execute("UPDATE media SET selected_files=? WHERE id=?", (value, mid))
            db.commit()
        finally:
            db.close()

    def _apply_episode_selection(self, dm, gid, af_list, target_ep, target_name, idx, created: bool,
                                 stored_selected=None, mid=None, media_row=None) -> dict:
        real_files = self._aria2_real_files(af_list)
        matched_af = match_aria2_file(real_files, target_ep=target_ep, target_name=target_name, ep_index=idx)
        if not matched_af:
            logger.warning(f"download_episode: could not match aria2 file for {target_name}, keeping task paused")
            if created:
                try:
                    dm.pause(gid)
                except Exception:
                    pass
                return {"success": True, "gid": gid, "note": "download_paused_unmatched"}
            try:
                dm.resume(gid)
            except Exception:
                pass
            return {"success": True, "gid": gid, "note": "download_started_unmatched"}

        target_aria2_idx = str(matched_af['index'])
        if created and mid is not None:
            try:
                self._store_selected_files(mid, [])
                logger.info(f"download_episode: torrent recreated for media {mid}, selection reset")
            except Exception as e:
                logger.warning(f"download_episode: failed to reset selection for media {mid}: {e}")
        selected = {target_aria2_idx}

        selected_str = ",".join(sorted(selected, key=int))
        try:
            dm.select_files(gid, selected_str)
        except Exception as ce:
            logger.warning(f"download_episode: changeOption select-file failed: {ce}")
            if created:
                try:
                    dm.pause(gid)
                except Exception:
                    pass
                return {"success": True, "gid": gid, "note": "download_paused_select_failed"}
        # Cleanup runs only after aria2 applied select-file, so the real flags are visible.
        try:
            self._clear_stale_aria2_bytes(dm, gid, media_row, selected)
        except Exception as ce:
            logger.warning(f"download_episode: stale byte cleanup failed for gid {gid}: {ce}")
        try:
            dm.resume(gid)
        except Exception:
            pass
        logger.info(f"download_episode: selected file(s) {selected_str} for gid {gid}")
        if mid is not None:
            try:
                self._store_selected_files(mid, selected)
            except Exception as e:
                logger.warning(f"download_episode: failed to store selection for media {mid}: {e}")
            # Remember every torrent file (selected or not) so delete_download can clean
            # stale files later, even if aria2 no longer holds the task.
            try:
                ddir = (media_row.get('download_dir') if media_row is not None else '') or ''
                listing = torrent_listing_paths(dm, gid, ddir)
                if listing:
                    db = get_db()
                    try:
                        store_torrent_listing(db, mid, listing, keep_indexes=selected)
                        db.commit()
                    finally:
                        db.close()
            except Exception as e:
                logger.warning(f"download_episode: failed to store torrent listing for media {mid}: {e}")

        return {"success": True, "gid": gid, "aria2_index": target_aria2_idx}

    def _track_background(self, coro, key=None) -> None:
        if key is not None:
            existing = self._pending_keys.get(key)
            if existing is not None and not existing.done():
                coro.close()
                logger.info(f"download_episode: background selection already waiting for {key}, reused")
                return
        task = asyncio.create_task(coro)
        self._pending_tasks.add(task)
        if key is not None:
            self._pending_keys[key] = task

        def _done(t):
            self._pending_tasks.discard(t)
            if key is not None and self._pending_keys.get(key) is t:
                self._pending_keys.pop(key, None)

        task.add_done_callback(_done)

    async def _select_episode_when_metadata_ready(self, mid, gid, idx, target_ep, target_name, dm) -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + 300
        db = None
        try:
            while loop.time() < deadline:
                try:
                    st = dm.get_status(gid)
                except Exception as e:
                    logger.debug(f"download_episode: status check failed for gid {gid}: {e}")
                    st = None
                if not st:
                    return
                followed = st.get('followedBy') or []
                if followed:
                    gid = followed[0]
                    try:
                        db = db or get_db()
                        db.execute("UPDATE downloads SET aria2_gid=? WHERE media_id=?", (gid, mid))
                        db.commit()
                    except Exception as e:
                        logger.warning(f"download_episode: failed to store new gid {gid}: {e}")
                try:
                    af_list = dm.get_files(gid) or []
                except Exception:
                    af_list = []
                if self._aria2_real_files(af_list):
                    try:
                        db = db or get_db()
                        row = db.execute("SELECT selected_files FROM media WHERE id=?", (mid,)).fetchone()
                        stored = self._load_selected_files(row)
                    except Exception as e:
                        logger.warning(f"download_episode: failed to read stored selection for media {mid}: {e}")
                        stored = set()
                    logger.info(f"download_episode: metadata ready in background for gid {gid}, applying selection once")
                    self._apply_episode_selection(dm, gid, af_list, target_ep, target_name, idx, False, stored, mid)
                    return
                await asyncio.sleep(2)
            logger.info(f"download_episode: metadata for gid {gid} did not arrive in background window")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.error(f"download_episode: background selection error: {e}")
        finally:
            if db is not None:
                try:
                    db.close()
                except Exception:
                    pass

    async def download_episode(self, mid: int, file_index: int, dm=None, library_service=None, ts=None) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        ts = ts or (self.context.ts if self.context else None)
        library_service = library_service or (self.context.library if self.context else None)
        idx = int(file_index) if file_index is not None else 0
        db = get_db()
        try:
            m = db.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
            if not m:
                return {"success": False, "error": "Медиа не найдено"}

            episodes = await library_service.get_episodes(mid, ts=ts, dm=dm) if library_service else []
            target_ep = find_target_episode(episodes, idx)
            target_name = target_ep.get('name', '') if target_ep else ''
            stored_selected = self._load_selected_files(m)

            start_res = await self.start_download(mid, "", dm, pause_after_metadata=True)
            gid = start_res.get('gid')
            if not gid or not dm:
                return start_res
            created = bool(start_res.get('created'))

            af_list = []
            for _ in range(30):
                st = dm.get_status(gid)
                if st and st.get('followedBy') and len(st['followedBy']) > 0:
                    gid = st['followedBy'][0]
                    created = True
                    try:
                        db.execute("UPDATE downloads SET aria2_gid=? WHERE media_id=?", (gid, mid))
                        db.commit()
                    except Exception:
                        pass
                af_list = dm.get_files(gid) or []
                if self._aria2_real_files(af_list):
                    break
                await asyncio.sleep(0.5)

            if not self._aria2_real_files(af_list):
                logger.info(f"download_episode: aria2 has no real file list yet for gid {gid}, waiting in background")
                self._track_background(
                    self._select_episode_when_metadata_ready(mid, gid, idx, target_ep, target_name, dm),
                    key=f"{mid}:{target_name}",
                )
                return {"success": True, "gid": gid, "note": "download_started_waiting_metadata"}

            return self._apply_episode_selection(
                dm, gid, af_list, target_ep, target_name, idx, created, stored_selected, mid
            )
        except Exception as e:
            logger.error(f"DownloadService download_episode error: {e}")
            return {"success": False, "error": str(e)}
        finally:
            try:
                db.close()
            except Exception:
                pass

    async def cancel_episode_download(self, mid: int, file_index: int, dm=None, library_service=None, ts=None) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        ts = ts or (self.context.ts if self.context else None)
        library_service = library_service or (self.context.library if self.context else None)
        idx = int(file_index) if file_index is not None else 0
        db = get_db()
        try:
            m = db.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
            if not m:
                return {"success": False, "error": "Медиа не найдено"}

            episodes = await library_service.get_episodes(mid, ts=ts, dm=dm) if library_service else []
            target_ep = find_target_episode(episodes, idx)
            target_name = target_ep.get('name', '') if target_ep else ''
            target_path = target_ep.get('path', '') if target_ep else ''

            dl = db.execute("SELECT * FROM downloads WHERE media_id=?", (mid,)).fetchone()
            if not dl or not dl['aria2_gid'] or not dm:
                return {"success": True, "note": "no_active_download"}

            gid = dl['aria2_gid']
            st = dm.get_status(gid)
            if st and st.get('followedBy') and len(st['followedBy']) > 0:
                gid = st['followedBy'][0]
                try:
                    db.execute("UPDATE downloads SET aria2_gid=? WHERE media_id=?", (gid, mid))
                    db.commit()
                except Exception:
                    pass

            af_list = dm.get_files(gid) or []
            matched_af = match_aria2_file(af_list, target_ep=target_ep, target_name=target_name, ep_index=idx)
            target_file_path = matched_af.get('path', '') if matched_af else ''

            # Collect all candidate file paths for this episode to delete from disk
            ddir = m.get('download_dir') or dl.get('download_dir') or ''
            candidate_paths = episode_file_paths(db, mid, ddir, target_name, target_path, target_file_path)

            if matched_af:
                target_aria2_idx = str(matched_af['index'])
                new_gid, selected_str = self._unselect_and_restart_aria2(
                    dm, gid, m, target_aria2_idx, af_list, db, mid
                )
                if new_gid:
                    logger.info(f"cancel_episode_download: restarted aria2 without ep {target_aria2_idx}, new files {selected_str}")
                else:
                    logger.info(f"cancel_episode_download: no episodes left selected, marked download as paused for mid {mid}")
                try:
                    self._store_selected_files(mid, selected_str.split(',') if selected_str else [])
                except Exception as dbe:
                    logger.warning(f"cancel_episode_download: failed to store selection: {dbe}")

            remove_media_files(db, mid, candidate_paths)

            if dm:
                try:
                    dm.purge_download_result()
                    dm._rpc_call("aria2.saveSession")
                except Exception:
                    pass

            # Remove records from media_files
            try:
                if target_name:
                    db.execute("DELETE FROM media_files WHERE media_id=? AND file_name=?", (mid, target_name))
                for p in candidate_paths:
                    db.execute("DELETE FROM media_files WHERE media_id=? AND file_path=?", (mid, p))
                db.commit()
            except Exception as dbe:
                logger.warning(f"cancel_episode_download: error deleting media_files record: {dbe}")

            has_completed_files = any(
                os.path.isfile(path) and not os.path.exists(path + ".aria2")
                for path in indexed_file_paths(db, mid)
            )

            has_aria2_tasks = False
            if dm and dl and dl.get('aria2_gid'):
                try:
                    cst = dm.get_status(dl['aria2_gid'])
                    if cst and cst.get('status') in ('active', 'waiting'):
                        has_aria2_tasks = True
                except Exception:
                    pass

            if not has_completed_files and not has_aria2_tasks:
                db.execute("DELETE FROM media_files WHERE media_id=?", (mid,))
                db.execute("DELETE FROM downloads WHERE media_id=?", (mid,))
                db.execute("UPDATE media SET in_library=0, status='catalog' WHERE id=?", (mid,))
                try:
                    db.execute("UPDATE watch_history SET is_downloaded=0, file_path=NULL WHERE media_id=? OR (tmdb_id=? AND media_type=?)", (mid, m.get('tmdb_id'), m['media_type']))
                except Exception:
                    pass
                db.commit()
            elif has_completed_files:
                db.execute("UPDATE media SET in_library=1, status='downloaded' WHERE id=?", (mid,))
                db.commit()

            if dm:
                dm.sync_once()
            return {"success": True}
        except Exception as e:
            logger.error(f"DownloadService cancel_episode_download error: {e}")
            return {"success": False, "error": str(e)}
        finally:
            try:
                db.close()
            except Exception:
                pass

    async def pause_episode_download(self, mid: int, file_index: int, dm=None, library_service=None, ts=None) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        ts = ts or (self.context.ts if self.context else None)
        library_service = library_service or (self.context.library if self.context else None)
        idx = int(file_index) if file_index is not None else 0
        db = get_db()
        try:
            m = db.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
            if not m:
                return {"success": False, "error": "Медиа не найдено"}

            dl = db.execute("SELECT * FROM downloads WHERE media_id=?", (mid,)).fetchone()
            if not dl or not dl['aria2_gid'] or not dm:
                return {"success": True, "note": "no_active_download"}

            gid = dl['aria2_gid']
            st = dm.get_status(gid)
            if st and st.get('followedBy') and len(st['followedBy']) > 0:
                gid = st['followedBy'][0]

            af_list = dm.get_files(gid) or []
            selected_count = sum(1 for af in af_list if af.get('selected') == 'true')

            if selected_count <= 1:
                dm.pause(gid)
                db.execute("UPDATE downloads SET status='paused' WHERE media_id=?", (mid,))
                db.execute("UPDATE media SET status='paused' WHERE id=?", (mid,))
                db.commit()
                if dm:
                    dm.sync_once()
                return {"success": True, "note": "paused_task"}

            episodes = await library_service.get_episodes(mid, ts=ts, dm=dm) if library_service else []
            target_ep = find_target_episode(episodes, idx)
            target_name = target_ep.get('name', '') if target_ep else ''

            matched_af = match_aria2_file(af_list, target_ep=target_ep, target_name=target_name, ep_index=idx)
            if matched_af:
                target_aria2_idx = str(matched_af['index'])
                new_gid, _ = self._unselect_and_restart_aria2(
                    dm, gid, m, target_aria2_idx, af_list, db, mid
                )
                if not new_gid:
                    logger.info(f"pause_episode_download: no episodes left downloading, marked as paused for mid {mid}")

            if dm:
                dm.sync_once()
            return {"success": True}
        except Exception as e:
            logger.error(f"DownloadService pause_episode_download error: {e}")
            return {"success": False, "error": str(e)}
        finally:
            try:
                db.close()
            except Exception:
                pass

    async def delete_episode(self, mid: int, file_index: int, dm=None, library_service=None, ts=None) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        ts = ts or (self.context.ts if self.context else None)
        library_service = library_service or (self.context.library if self.context else None)
        idx = int(file_index) if file_index is not None else 0
        db = get_db()
        try:
            m = db.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
            if not m:
                return {"success": False, "error": "Медиа не найдено"}

            episodes = await library_service.get_episodes(mid, ts=ts, dm=dm) if library_service else []
            target_ep = find_target_episode(episodes, idx)
            target_name = target_ep.get('name', '') if target_ep else ''
            target_path = target_ep.get('path', '') if target_ep else ''

            # 1. Remove file and .aria2 control file from disk
            ddir = m.get('download_dir') or ''
            candidate_paths = episode_file_paths(db, mid, ddir, target_name, target_path)
            remove_media_files(db, mid, candidate_paths)

            if dm:
                try:
                    dm.purge_download_result()
                    dm._rpc_call("aria2.saveSession")
                except Exception:
                    pass

            # 2. Delete from media_files table
            try:
                if target_name:
                    db.execute("DELETE FROM media_files WHERE media_id=? AND file_name=?", (mid, target_name))
                for p in candidate_paths:
                    db.execute("DELETE FROM media_files WHERE media_id=? AND file_path=?", (mid, p))
                db.commit()
            except Exception as dbe:
                logger.warning(f"delete_episode: db error: {dbe}")

            # 3. If there is an active aria2 task, unselect this file
            dl = db.execute("SELECT * FROM downloads WHERE media_id=?", (mid,)).fetchone()
            if dl and dl.get('aria2_gid') and dm:
                gid = dl['aria2_gid']
                st = dm.get_status(gid)
                if st and st.get('followedBy') and len(st['followedBy']) > 0:
                    gid = st['followedBy'][0]

                af_list = dm.get_files(gid) or []
                matched_af = match_aria2_file(af_list, target_ep=target_ep, target_name=target_name, ep_index=idx)
                if matched_af:
                    target_aria2_idx = str(matched_af['index'])
                    self._unselect_and_restart_aria2(dm, gid, m, target_aria2_idx, af_list, db, mid)

            # 4. Check if any remaining video files exist on disk for this media
            remaining_eps = await library_service.get_episodes(mid, ts=ts, dm=dm) if library_service else []
            has_remaining_files = any(e.get('downloaded') for e in remaining_eps if e.get('index') != idx)
            is_active_dl = dl and dl.get('status') == 'downloading'

            if not has_remaining_files and not is_active_dl:
                db.execute("DELETE FROM media_files WHERE media_id=?", (mid,))
                db.execute("DELETE FROM downloads WHERE media_id=?", (mid,))
                db.execute("UPDATE media SET in_library=0, status='catalog' WHERE id=?", (mid,))
                try:
                    db.execute("UPDATE watch_history SET is_downloaded=0, file_path=NULL WHERE media_id=? OR (tmdb_id=? AND media_type=?)", (mid, m['tmdb_id'], m['media_type']))
                except Exception:
                    pass
                db.commit()
            elif has_remaining_files:
                has_aria2_active = False
                if dm and dl and dl.get('aria2_gid'):
                    try:
                        cst = dm.get_status(dl['aria2_gid'])
                        if cst and cst.get('status') in ('active', 'waiting'):
                            has_aria2_active = True
                    except Exception:
                        pass
                if not has_aria2_active:
                    db.execute("UPDATE downloads SET status='paused', download_speed=0 WHERE media_id=?", (mid,))
                db.execute("UPDATE media SET in_library=1, status='downloaded' WHERE id=?", (mid,))
                db.commit()

            if dm:
                dm.sync_once()
            return {"success": True}
        except Exception as e:
            logger.error(f"DownloadService delete_episode error: {e}")
            return {"success": False, "error": str(e)}
        finally:
            try:
                db.close()
            except Exception:
                pass

    async def add_download(self, data: str, library_service=None, dm=None) -> dict:
        dm = dm or (self.context.dm if self.context else None)
        library_service = library_service or (self.context.library if self.context else None)
        if not library_service:
            return {"success": False, "error": "Library service unavailable"}
        res = await library_service.add_to_library(data, dm=dm, cleanup_cb=lambda mid, ddir, gid, h: self.cleanup_old_torrent_download(mid, ddir, gid, h, dm))
        if res.get("success") and res.get("id"):
            await self.start_download(res["id"], "", dm)
        return res

    def pause_download(self, did: int, dm=None) -> bool:
        dm = dm or (self.context.dm if self.context else None)
        db = get_db()
        try:
            row = db.execute("SELECT aria2_gid, id FROM downloads WHERE id=? OR media_id=?", (did, did)).fetchone()
            if row and row['aria2_gid'] and dm:
                try:
                    dm.pause(row['aria2_gid'])
                except Exception as e:
                    logger.warning(f"aria2 pause warning: {e}")
            if row:
                db.execute("UPDATE downloads SET status='paused', download_speed=0, upload_speed=0 WHERE id=?", (row['id'],))
            else:
                db.execute("UPDATE downloads SET status='paused', download_speed=0, upload_speed=0 WHERE media_id=?", (did,))
            db.commit()
            return True
        except Exception as e:
            logger.error(f"DownloadService pause_download error: {e}")
            return False
        finally:
            db.close()

    async def resume_download(self, did: int, dm=None) -> bool:
        dm = dm or (self.context.dm if self.context else None)
        db = get_db()
        try:
            row = db.execute("SELECT aria2_gid, magnet_uri, download_dir, id, media_id FROM downloads WHERE id=? OR media_id=?", (did, did)).fetchone()
            if not row:
                m = db.execute("SELECT id FROM media WHERE id=?", (did,)).fetchone()
                if m:
                    db.close()
                    res = await self.start_download(m['id'], "", dm)
                    return bool(res and res.get('success'))
                return False

            if row and dm:
                res = None
                if row['aria2_gid']:
                    try:
                        res = dm.resume(row['aria2_gid'])
                    except Exception:
                        res = None
                if not res and row.get('magnet_uri') and row.get('download_dir'):
                    try:
                        new_gid = dm.add_download(row['magnet_uri'], row['download_dir'])
                        if new_gid:
                            db.execute("UPDATE downloads SET aria2_gid=? WHERE id=?", (new_gid, row['id']))
                    except Exception as e:
                        logger.error(f"Failed to re-add torrent on resume: {e}")
            db.execute("UPDATE downloads SET status='downloading' WHERE id=?", (row['id'],))
            db.commit()
            return True
        except Exception as e:
            logger.error(f"DownloadService resume_download error: {e}")
            return False
        finally:
            db.close()

    def resume_all_downloads(self, dm=None) -> bool:
        dm = dm or (self.context.dm if self.context else None)
        try:
            if dm:
                dm.unpause_all()
            db = get_db()
            try:
                cursor = db.cursor()
                rows = cursor.execute("SELECT aria2_gid FROM downloads WHERE status='paused'").fetchall()
                if dm:
                    for r in rows:
                        if r['aria2_gid']:
                            try:
                                dm.resume(r['aria2_gid'])
                            except Exception:
                                pass
                cursor.execute("UPDATE downloads SET status='downloading' WHERE status='paused'")
                db.commit()
            finally:
                db.close()
            if dm:
                dm._update_db()
            return True
        except Exception as e:
            logger.error(f"DownloadService resume_all_downloads error: {e}")
            return False

    def delete_download(self, did: int, dm=None) -> bool:
        dm = dm or (self.context.dm if self.context else None)
        db = get_db()
        try:
            row = db.execute("SELECT * FROM downloads WHERE id=?", (did,)).fetchone()
            if not row:
                return True

            mid = row.get('media_id')
            m = db.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone() if mid else None

            gid = row.get("aria2_gid") or ""
            paths = cleanup_file_paths(db, mid)
            paths.update(aria2_file_paths(dm, gid, row.get("download_dir") or ""))
            remove_aria2_tasks(dm, gid=gid, target_hash=parse_magnet_hash(row.get("magnet_uri") or ""))
            remove_media_files(db, mid, paths)

            # 3. Clean up DB records
            if mid:
                db.execute("DELETE FROM media_files WHERE media_id=?", (mid,))
                db.execute("UPDATE media SET in_library=0, status='catalog' WHERE id=?", (mid,))
                try:
                    db.execute(
                        "UPDATE watch_history SET is_downloaded = 0, file_path = NULL, is_online = 1 WHERE media_id = ?",
                        (mid,)
                    )
                except Exception: pass
                if m and m.get('tmdb_id'):
                    try:
                        db.execute(
                            "UPDATE watch_history SET is_downloaded = 0, file_path = NULL, is_online = 1 WHERE tmdb_id = ? AND media_type = ?",
                            (m['tmdb_id'], m['media_type'])
                        )
                    except Exception: pass

            db.execute("DELETE FROM downloads WHERE id=?", (did,))
            db.commit()
            if dm:
                dm.sync_once()
            return True
        except Exception as e:
            logger.error(f"DownloadService delete_download error: {e}")
            return False
        finally:
            db.close()
