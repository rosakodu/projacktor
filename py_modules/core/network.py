import json
import time
import ssl
import re
import urllib.request
import urllib.parse
import urllib.error
from typing import List

try:
    import decky
    logger = decky.logger
except ImportError:
    import logging
    logger = logging.getLogger("projacktor.network")


def get_ssl_context() -> ssl.SSLContext:
    context = ssl.create_default_context()
    try:
        import certifi
        context.load_verify_locations(certifi.where())
    except (ImportError, OSError):
        pass
    return context


class _ParserRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if req.type == "https" and urllib.parse.urlsplit(newurl).scheme != "https":
            raise urllib.error.URLError("Insecure parser redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def normalize_jacred_url(url: str) -> str:
    """
    Normalizes JacRed / Jackett URL by trimming API paths and ensuring http/https scheme.
    """
    if not url:
        return ""
    u = str(url).strip()
    if not u:
        return ""
    # Strip API paths if user pasted a full URL
    u = re.sub(r'/api(?:/.*)?$', '', u, flags=re.IGNORECASE)
    u = u.rstrip('/')

    if not (u.startswith("http://") or u.startswith("https://")):
        # If localhost, local IP or port (e.g. :9117, :8090), default to http://
        is_local = bool(
            re.search(r'^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)', u, re.IGNORECASE)
            or re.search(r':(9117|8090|8095|8080|80)\b', u)
        )
        u = f"http://{u}" if is_local else f"https://{u}"
    return u.rstrip('/')


def ping_jacred(url: str, timeout: int = 4) -> bool:
    """
    Checks JacRed/Jackett availability by querying indexers endpoint.
    """
    url = normalize_jacred_url(url)
    if not url:
        return False

    deadline = time.monotonic() + min(timeout, 4)
    opener = urllib.request.build_opener(_ParserRedirect(), urllib.request.HTTPSHandler(context=get_ssl_context()))

    headers = {
        "User-Agent": "Mozilla/5.0 (X11; SteamOS; Linux x86_64) AppleWebKit/537.36",
        "Accept": "application/json"
    }
    endpoints = [
        "/api/v2.0/indexers",
        "/api/v2.0/indexers/all/results?apikey=1&Query=test"
    ]

    for ep in endpoints:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        try:
            req = urllib.request.Request(f"{url}{ep}", headers=headers)
            with opener.open(req, timeout=remaining) as response:
                if response.status != 200:
                    continue
                try:
                    data = json.loads(response.read(1024 * 1024))
                except (ValueError, UnicodeError):
                    continue

                if ep == endpoints[0]:
                    indexers = data.get("indexers") if isinstance(data, dict) else data
                    if isinstance(indexers, list) and any(
                        isinstance(indexer, dict)
                        and isinstance(indexer.get("id"), str)
                        and isinstance(indexer.get("name"), str)
                        for indexer in indexers
                    ):
                        return True
                elif isinstance(data, dict) and isinstance(data.get("Results"), list):
                    return True
        except urllib.error.HTTPError as error:
            error.close()
            continue
        except Exception as e:
            logger.debug(f"Jacred ping error for {url}{ep}: {e}")
            break
    return False


POPULAR_TRACKERS: List[str] = [
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://explodie.org:6969/announce",
    "udp://opentor.net:6969",
    "udp://tracker.dler.com:6969/announce",
    "http://retracker.local/announce",
    "udp://bt1.archive.org:6969/announce",
    "udp://9.rarbg.to:2920/announce",
    "udp://tracker.openbittorrent.com:6969/announce"
]
