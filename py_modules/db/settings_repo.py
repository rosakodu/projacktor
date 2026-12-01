import os
import json
import tempfile
import stat
import sqlite3
from contextlib import closing
from typing import Optional, List, Dict, Any

from .connection import (
    CONFIG_DIR,
    SETTINGS_PATH,
    DECKY_SETTINGS_DIR,
    DECKY_SETTINGS_PATH,
    DEFAULT_SETTINGS,
    DB_LOCK,
    DB_PATH,
    get_user_home,
    logger
)
from ..core.env import get_all_settings_candidates

try:
    from ..core.network import normalize_jacred_url
except ImportError:
    import re
    def normalize_jacred_url(url: str) -> str:
        if not url:
            return ""
        u = str(url).strip()
        u = re.sub(r'/api(?:/.*)?$', '', u, flags=re.IGNORECASE).rstrip('/')
        if not (u.startswith("http://") or u.startswith("https://")):
            u = f"http://{u}"
        return u.rstrip('/')


def db_get_setting(key: str, default: str = "") -> str:
    """Reads a string setting value from the plugin_settings SQLite table."""
    if not os.path.isfile(DB_PATH):
        return default
    try:
        with DB_LOCK:
            with closing(sqlite3.connect(DB_PATH, timeout=5.0)) as conn:
                row = conn.execute("SELECT value FROM plugin_settings WHERE key = ?", (key,)).fetchone()
            if row and row[0] is not None:
                return str(row[0])
    except Exception as e:
        logger.debug(f"db_get_setting error for {key}: {e}")
    return default


def db_set_setting(key: str, value: str):
    _write_db_settings({key: value})


def _write_db_settings(settings: dict) -> None:
    try:
        os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)
        with DB_LOCK, closing(sqlite3.connect(DB_PATH, timeout=5.0)) as conn, conn:
            conn.execute("CREATE TABLE IF NOT EXISTS plugin_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
            conn.executemany(
                "INSERT INTO plugin_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP "
                "WHERE plugin_settings.value IS NOT excluded.value",
                [(key, str(value) if value is not None else "") for key, value in settings.items()],
            )
    except Exception as e:
        logger.warning(f"Failed to mirror settings to DB: {e}")
        raise


def db_get_all_settings() -> Dict[str, str]:
    """Returns all settings from plugin_settings as a dictionary."""
    res = {}
    try:
        if not os.path.isfile(DB_PATH):
            return res
        with DB_LOCK, closing(sqlite3.connect(DB_PATH, timeout=5.0)) as conn:
            for key, value in conn.execute("SELECT key, value FROM plugin_settings"):
                if key:
                    res[key] = value
    except Exception as e:
        logger.debug(f"db_get_all_settings error: {e}")
    return res


def _get_all_settings_candidates() -> List[str]:
    """Delegates to core.env.get_all_settings_candidates for backward compatibility."""
    return get_all_settings_candidates()


def _read_settings_file(path: str) -> Optional[dict]:
    """Safely loads settings JSON from file if it exists and has content."""
    if not path or not os.path.isfile(path) or os.path.getsize(path) == 0:
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            if isinstance(data, dict):
                return data
    except Exception as e:
        logger.debug(f"Could not read settings from {path}: {e}")
    return None


def load_settings() -> dict:
    with DB_LOCK:
        return _load_settings()


def _load_settings() -> dict:
    """
    Loads settings from settings.json, backup candidates, and SQLite DB.
    Performs multi-location disaster recovery and synchronizes stores.
    """
    merged = DEFAULT_SETTINGS.copy()
    loaded_any = False
    has_sound_field = False
    has_haptic_field = False

    # 1. Читаем основной файл settings.json
    primary_data = _read_settings_file(SETTINGS_PATH)
    if primary_data:
        merged.update(primary_data)
        loaded_any = True
        if "sound_effects_enabled" in primary_data:
            has_sound_field = True
        if "haptic_feedback_enabled" in primary_data:
            has_haptic_field = True

    recovered = primary_data or {}
    candidates = _get_all_settings_candidates()

    # 1b. Если основной файл поврежден — восстанавливаем настройки целиком из бэкапов
    if not loaded_any:
        for cand in candidates:
            if cand == SETTINGS_PATH:
                continue
            cand_data = _read_settings_file(cand)
            if cand_data and isinstance(cand_data, dict):
                recovered = cand_data
                merged.update(cand_data)
                loaded_any = True
                if "sound_effects_enabled" in cand_data:
                    has_sound_field = True
                if "haptic_feedback_enabled" in cand_data:
                    has_haptic_field = True
                logger.info(f"Restored full settings from backup {cand}")
                break

        if not loaded_any:
            try:
                db_all = db_get_setting("all_settings", "")
                if db_all:
                    parsed = json.loads(db_all)
                    if isinstance(parsed, dict) and parsed:
                        recovered = parsed
                        merged.update(parsed)
                        loaded_any = True
                        if "sound_effects_enabled" in parsed:
                            has_sound_field = True
                        if "haptic_feedback_enabled" in parsed:
                            has_haptic_field = True
            except Exception:
                pass

    # 2. Если файл отсутствует или ссылка на парсер пустая — ищем по резервным и официальным копиям
    if "jacred_url" not in recovered and not merged.get("jacred_url"):
        for cand in candidates:
            if cand == SETTINGS_PATH:
                continue
            cand_data = _read_settings_file(cand)
            if cand_data and cand_data.get("jacred_url"):
                norm = normalize_jacred_url(cand_data["jacred_url"])
                if norm:
                    merged["jacred_url"] = norm
                    logger.info(f"Restored jacred_url from {cand} -> {norm}")
                    break

    # 3. Если ссылка всё ещё не найдена — проверяем таблицу настроек внутри SQLite базы данных
    if "jacred_url" not in recovered and not merged.get("jacred_url"):
        try:
            db_url = db_get_setting("jacred_url", "")
            if db_url:
                norm = normalize_jacred_url(db_url)
                if norm:
                    merged["jacred_url"] = norm
                    logger.info(f"Restored jacred_url from SQLite DB -> {norm}")
        except Exception as e:
            logger.debug(f"Error querying db for jacred_url: {e}")

    # 4. Проверяем путь загрузок (при необходимости восстанавливаем из альтернативных мест)
    if not recovered.get("download_path"):
        for candidate in candidates:
            path = (_read_settings_file(candidate) or {}).get("download_path")
            if path:
                merged["download_path"] = path
                break
        else:
            merged["download_path"] = db_get_setting("download_path") or DEFAULT_SETTINGS["download_path"]

    if merged.get("tmdb_api_key") == "aa86d1a6876222de71c258408e1a4ed3":
        merged["tmdb_api_key"] = DEFAULT_SETTINGS["tmdb_api_key"]

    if merged.get("jacred_url"):
        merged["jacred_url"] = normalize_jacred_url(merged["jacred_url"])

    # Двунаправленная синхронизация звука и вибро (Feature 12)
    if loaded_any:
        if not has_sound_field:
            merged["sound_effects_enabled"] = bool(merged.get("haptic_and_sound_enabled", True))
        else:
            merged["sound_effects_enabled"] = bool(merged["sound_effects_enabled"])

        if not has_haptic_field:
            merged["haptic_feedback_enabled"] = bool(merged.get("haptic_and_sound_enabled", True))
        else:
            merged["haptic_feedback_enabled"] = bool(merged["haptic_feedback_enabled"])

        merged["haptic_and_sound_enabled"] = bool(
            merged["sound_effects_enabled"] and merged["haptic_feedback_enabled"]
        )

    if (loaded_any or merged != DEFAULT_SETTINGS) and merged != primary_data:
        save_settings(merged)
    return merged


def _secure_fd(fd, mode):
    info = os.fstat(fd)
    if os.geteuid() == 0:
        owner = os.stat(get_user_home())
        if (info.st_uid, info.st_gid) != (owner.st_uid, owner.st_gid):
            os.fchown(fd, owner.st_uid, owner.st_gid)
    if stat.S_IMODE(info.st_mode) != mode:
        os.fchmod(fd, mode)


def _write_json(path, data):
    directory = os.path.dirname(path)
    os.makedirs(directory, mode=0o700, exist_ok=True)
    if _read_settings_file(path) == data and not os.path.islink(path):
        return
    with tempfile.NamedTemporaryFile(mode="w", dir=directory, delete=False, encoding="utf-8") as file:
        try:
            _secure_fd(file.fileno(), 0o600)
            json.dump(data, file, indent=4)
            file.flush()
            os.replace(file.name, path)
        finally:
            if os.path.exists(file.name):
                os.unlink(file.name)


def reconcile_settings():
    with DB_LOCK:
        for directory in {CONFIG_DIR, DECKY_SETTINGS_DIR}:
            try:
                os.makedirs(directory, mode=0o700, exist_ok=True)
                for path, mode in [(directory, 0o700), (os.path.join(directory, "settings.json"), 0o600),
                                   (os.path.join(directory, "settings.json.bak"), 0o600)]:
                    try:
                        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
                    except FileNotFoundError:
                        continue
                    try:
                        _secure_fd(fd, mode)
                    finally:
                        os.close(fd)
            except OSError as error:
                if directory == CONFIG_DIR:
                    raise
                logger.warning(f"Settings mirror permissions: {error}")
        settings = load_settings()
        if _read_settings_file(SETTINGS_PATH):
            save_settings(settings)
        return settings


def save_settings(settings: Any) -> None:
    with DB_LOCK:
        _save_settings(settings)


def _save_settings(settings: Any) -> None:
    """
    Atomically saves settings to settings.json, creates .bak, mirrors to Decky settings dir,
    and saves key values to plugin_settings SQLite table.
    """
    os.makedirs(CONFIG_DIR, mode=0o700, exist_ok=True)
    try:
        os.makedirs(DECKY_SETTINGS_DIR, mode=0o700, exist_ok=True)
    except Exception:
        pass

    current = DEFAULT_SETTINGS.copy()
    has_sound_on_disk = False
    has_haptic_on_disk = False

    # Считываем текущее состояние из существующих файлов
    for p in [SETTINGS_PATH, SETTINGS_PATH + ".bak", DECKY_SETTINGS_PATH, DECKY_SETTINGS_PATH + ".bak"]:
        data = _read_settings_file(p)
        if data:
            current.update(data)
            if "sound_effects_enabled" in data:
                has_sound_on_disk = True
            if "haptic_feedback_enabled" in data:
                has_haptic_on_disk = True
            break

    if not has_sound_on_disk and "haptic_and_sound_enabled" in current:
        current["sound_effects_enabled"] = bool(current["haptic_and_sound_enabled"])
    if not has_haptic_on_disk and "haptic_and_sound_enabled" in current:
        current["haptic_feedback_enabled"] = bool(current["haptic_and_sound_enabled"])

    # Если в файлах не было ссылки на парсер, подтягиваем из базы данных
    if "jacred_url" not in (data or {}):
        try:
            db_url = db_get_setting("jacred_url", "")
            if db_url:
                current["jacred_url"] = db_url
        except Exception:
            pass

    if isinstance(settings, dict):
        has_legacy = "haptic_and_sound_enabled" in settings
        has_sound = "sound_effects_enabled" in settings
        has_haptic = "haptic_feedback_enabled" in settings

        if has_legacy and not has_sound and not has_haptic:
            leg_val = bool(settings["haptic_and_sound_enabled"])
            current["haptic_and_sound_enabled"] = leg_val
            current["sound_effects_enabled"] = leg_val
            current["haptic_feedback_enabled"] = leg_val
        elif has_sound or has_haptic:
            if has_sound:
                current["sound_effects_enabled"] = bool(settings["sound_effects_enabled"])
            if has_haptic:
                current["haptic_feedback_enabled"] = bool(settings["haptic_feedback_enabled"])
            current["haptic_and_sound_enabled"] = bool(
                current.get("sound_effects_enabled", True) and current.get("haptic_feedback_enabled", True)
            )

        for k, v in settings.items():
            if k == "_force_clear":
                continue
            if v is not None:
                # Защита от случайного стирания jacred_url
                if k == "jacred_url" and not str(v).strip() and current.get("jacred_url") and not settings.get("_force_clear"):
                    continue
                if k in ("haptic_and_sound_enabled", "sound_effects_enabled", "haptic_feedback_enabled"):
                    continue
                current[k] = v

    if "sound_effects_enabled" not in current:
        current["sound_effects_enabled"] = bool(current.get("haptic_and_sound_enabled", True))
    if "haptic_feedback_enabled" not in current:
        current["haptic_feedback_enabled"] = bool(current.get("haptic_and_sound_enabled", True))
    current["haptic_and_sound_enabled"] = bool(
        current.get("sound_effects_enabled", True) and current.get("haptic_feedback_enabled", True)
    )

    if "jacred_url" in current and current["jacred_url"]:
        current["jacred_url"] = normalize_jacred_url(current.get("jacred_url"))

    force_clear = bool(isinstance(settings, dict) and settings.get("_force_clear") and settings.get("jacred_url") == "")
    current.pop("_force_clear", None)
    _write_json(SETTINGS_PATH, current)
    failures = []
    mirrors = [SETTINGS_PATH + ".bak", DECKY_SETTINGS_PATH, DECKY_SETTINGS_PATH + ".bak"]
    for path in dict.fromkeys(mirrors):
        try:
            _write_json(path, current)
        except OSError as error:
            logger.warning(f"Settings mirror {path}: {error}")
            failures.append(error)
    if force_clear:
        legacy = set(_get_all_settings_candidates()) - set(mirrors) - {SETTINGS_PATH}
        for path in legacy | {name + ".bak" for name in legacy}:
            old = _read_settings_file(path)
            if old and old.get("jacred_url"):
                try:
                    _write_json(path, {**old, "jacred_url": ""})
                except OSError as error:
                    failures.append(error)

    # Commit the mirrors in a single transaction.
    mirrored = {
        key: "1" if current.get(key) else "0"
        for key in ("sound_effects_enabled", "haptic_feedback_enabled", "haptic_and_sound_enabled")
    }
    for key in ("jacred_url", "download_path"):
        mirrored[key] = current.get(key, "")
    mirrored["all_settings"] = json.dumps(current, sort_keys=True)
    try:
        _write_db_settings(mirrored)
    except (OSError, sqlite3.Error) as error:
        failures.append(error)
    if force_clear and failures:
        raise failures[0]
