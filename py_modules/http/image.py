"""Image proxy and caching handler for /api/image."""

import os
import tempfile
from concurrent.futures import Future
from threading import Lock
import urllib.parse
import urllib.request

from ..core.env import CONFIG_DIR, logger
from ..core.network import get_ssl_context
from ..clients.tmdb import get_tmdb_image_urls


_IMAGE_LOCK = Lock()
_IMAGE_REQUESTS: dict[str, Future] = {}


def _detect_ctype(data: bytes, name: str) -> str:
    if data.startswith(b'RIFF') and b'WEBP' in data[:12]:
        return 'image/webp'
    if data.startswith(b'\x89PNG'):
        return 'image/png'
    if data.startswith(b'<svg') or b'<svg' in data[:200] or name.lower().endswith('.svg'):
        return 'image/svg+xml'
    if data.startswith(b'GIF8'):
        return 'image/gif'
    return 'image/jpeg'


def handle_image_proxy(handler, path="", query=None):
    query = query or {}
    img_path = query.get('path', [''])[0].lstrip('/')
    url_param = query.get('url', [''])[0]
    size = query.get('size', ['w342'])[0]

    if not img_path and url_param:
        parts = urllib.parse.urlparse(url_param).path.strip('/').split('/')
        if len(parts) >= 3 and parts[0] == 't' and parts[1] == 'p':
            size, img_path = parts[2], '/'.join(parts[3:])
        else:
            img_path = parts[-1]

    if not img_path:
        handler.send_response(400)
        handler.end_headers()
        return

    sizes = {"w45", "w92", "w154", "w185", "w300", "w342", "w500", "w780", "w1280", "h632", "original"}
    if size not in sizes or os.path.basename(img_path) in {"", ".", ".."}:
        handler.send_error(400)
        return
    if img_path.lower().endswith('.svg'):
        size = 'original'

    cache_dir = os.path.join(CONFIG_DIR, "cache", "images", size)
    local_file = os.path.abspath(os.path.join(cache_dir, os.path.basename(img_path)))
    root = os.path.abspath(os.path.join(CONFIG_DIR, "cache", "images"))
    if os.path.commonpath((root, os.path.realpath(local_file))) != root:
        handler.send_error(400)
        return
    content = _get_image(local_file, img_path, size)
    if content:
        _send_image(handler, content, _detect_ctype(content, img_path))
        return

    handler.send_response(404)
    handler.send_cors_headers()
    handler.send_header('Content-Type', 'text/plain')
    handler.end_headers()
    handler.wfile.write(b'Image not found')


def _get_image(local_file: str, img_path: str, size: str) -> bytes | None:
    with _IMAGE_LOCK:
        future = _IMAGE_REQUESTS.get(local_file)
        if future is None:
            future = Future()
            _IMAGE_REQUESTS[local_file] = future
            leader = True
        else:
            leader = False

    if not leader:
        return future.result()

    try:
        try:
            with open(local_file, 'rb') as cached:
                content = cached.read()
                if len(content) > 50:
                    future.set_result(content)
                    return content
        except OSError:
            pass
        content = _download_image(img_path, size)
        if content:
            _cache_image(local_file, content)
        future.set_result(content)
        return content
    except Exception as error:
        future.set_exception(error)
        raise
    finally:
        with _IMAGE_LOCK:
            del _IMAGE_REQUESTS[local_file]


def _cache_image(local_file: str, content: bytes) -> None:
    directory = os.path.dirname(local_file)
    temporary = None
    try:
        os.makedirs(directory, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as file:
            temporary = file.name
            file.write(content)
        os.replace(temporary, local_file)
        temporary = None
    except OSError:
        pass
    finally:
        if temporary is not None:
            try:
                os.unlink(temporary)
            except OSError:
                pass


def _download_image(img_path: str, size: str) -> bytes | None:
    content = None
    ctx = get_ssl_context()
    for target_url in get_tmdb_image_urls(img_path, size):
        try:
            req = urllib.request.Request(
                target_url,
                headers={
                    "User-Agent": "Mozilla/5.0 (X11; SteamOS; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"
                }
            )
            with urllib.request.urlopen(req, timeout=12, context=ctx) as resp:
                content = resp.read()
                if len(content) > 50:
                    break
        except Exception as e:
            logger.warning(f"Failed to fetch image {target_url}: {e}")

    return content if content and len(content) > 50 else None


def _send_image(handler, content: bytes, ctype: str):
    handler.send_response(200)
    handler.send_cors_headers()
    handler.send_header('Content-Type', ctype)
    handler.send_header('Cache-Control', 'public, max-age=31536000')
    handler.end_headers()
    handler.wfile.write(content)
