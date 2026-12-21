"""Shared HTTP client with retries, stdlib fallback, and curl --http1.1 backoff."""
import http.client
import json
import ssl
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import warnings
from typing import Any, Dict, List, Optional, Tuple

warnings.filterwarnings("ignore", message="urllib3 v2 only supports OpenSSL")

try:
    import requests  # type: ignore
except ImportError:
    requests = None

DEFAULT_HEADERS = {
    "User-Agent": "MacroViewNext/1.0 (+https://macroview.local)",
    "Accept": "application/json, text/csv, */*",
}

CURL_RETRY_BACKOFFS: Tuple[float, ...] = (0.8, 1.6, 2.4)

_SESSION = requests.Session() if requests is not None else None
if _SESSION is not None:
    _SESSION.headers.update(DEFAULT_HEADERS)


def _is_recoverable_transport_error(exc: Exception) -> bool:
    if isinstance(exc, (ssl.SSLError, ConnectionError, http.client.IncompleteRead, http.client.RemoteDisconnected)):
        return True
    cause = getattr(exc, "__cause__", None) or getattr(exc, "__context__", None)
    if isinstance(cause, (ssl.SSLError, ConnectionError, http.client.IncompleteRead, http.client.RemoteDisconnected)):
        return True
    if isinstance(exc, urllib.error.URLError) and isinstance(
        exc.reason, (ssl.SSLError, ConnectionError)
    ):
        return True
    msg = str(exc).upper()
    return any(
        tok in msg
        for tok in (
            "SSL",
            "TLS",
            "EOF OCCURRED IN VIOLATION",
            "CERTIFICATE_VERIFY_FAILED",
            "CONNECTION RESET",
            "REMOTE DISCONNECTED",
            "CONNECTION ABORTED",
            "INCOMPLETEREAD",
        )
    )


def _curl_get(
    url: str,
    timeout: int = 20,
    max_retries: int = 3,
    headers: Optional[Dict[str, str]] = None,
) -> str:
    last_err = ""
    last_rc = -1
    attempts = max(1, max_retries + 1)
    merged_headers = dict(DEFAULT_HEADERS)
    if headers:
        merged_headers.update(headers)

    cmd_base: List[str] = [
        "curl",
        "--http1.1",
        "--compressed",
        "-fsSL",
        "--max-time",
        str(timeout),
        "-A",
        merged_headers.get("User-Agent", DEFAULT_HEADERS["User-Agent"]),
    ]
    for hk, hv in merged_headers.items():
        if hk.lower() == "user-agent":
            continue
        cmd_base.extend(["-H", f"{hk}: {hv}"])
    cmd_base.append(url)

    for attempt in range(attempts):
        proc = subprocess.run(
            cmd_base,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout
        last_rc = proc.returncode
        last_err = proc.stderr.strip()
        if attempt < len(CURL_RETRY_BACKOFFS) and attempt < attempts - 1:
            time.sleep(CURL_RETRY_BACKOFFS[attempt])
        elif attempt < attempts - 1:
            time.sleep(CURL_RETRY_BACKOFFS[-1])
    raise RuntimeError(f"curl --http1.1 failed ({last_rc}) after {attempts} attempts: {last_err}")


def _python_http_get(
    full_url: str,
    timeout: int,
    headers: Optional[Dict[str, str]] = None,
) -> str:
    if _SESSION is not None:
        resp = _SESSION.get(full_url, headers=headers, timeout=timeout)
        resp.raise_for_status()
        if not resp.encoding or resp.encoding.lower() in ("iso-8859-1", "latin-1"):
            return resp.content.decode("utf-8", "ignore")
        return resp.text

    merged_headers = dict(DEFAULT_HEADERS)
    if headers:
        merged_headers.update(headers)
    req = urllib.request.Request(full_url, headers=merged_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "ignore")


def get_text(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = 20,
    retries: int = 2,
    curl_fallback: bool = False,
    prefer_curl: bool = False,
    headers: Optional[Dict[str, str]] = None,
) -> str:
    full_url = url
    if params:
        qs = urllib.parse.urlencode(params)
        full_url = f"{url}{'&' if '?' in url else '?'}{qs}"

    if prefer_curl:
        return _curl_get(full_url, timeout=timeout, max_retries=3, headers=headers)

    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            return _python_http_get(full_url, timeout=timeout, headers=headers)
        except Exception as exc:
            last_err = exc
            if curl_fallback and _is_recoverable_transport_error(exc):
                return _curl_get(full_url, timeout=timeout, max_retries=3, headers=headers)
            if attempt < retries:
                time.sleep(0.6 * (attempt + 1))

    if curl_fallback:
        return _curl_get(full_url, timeout=timeout, max_retries=3, headers=headers)
    raise RuntimeError(f"GET failed for {full_url}: {last_err}") from last_err


def _curl_get_bytes(url: str, timeout: int = 25, max_retries: int = 3) -> bytes:
    last_err = ""
    last_rc = -1
    attempts = max(1, max_retries + 1)
    for attempt in range(attempts):
        proc = subprocess.run(
            [
                "curl",
                "--http1.1",
                "-fsSL",
                "--max-time",
                str(timeout),
                "-A",
                DEFAULT_HEADERS["User-Agent"],
                url,
            ],
            capture_output=True,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout
        last_rc = proc.returncode
        last_err = proc.stderr.decode("utf-8", "ignore").strip()
        if attempt < attempts - 1:
            time.sleep(CURL_RETRY_BACKOFFS[min(attempt, len(CURL_RETRY_BACKOFFS) - 1)])
    raise RuntimeError(f"curl binary failed ({last_rc}) after {attempts} attempts: {last_err}")


def get_bytes(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = 25,
    retries: int = 2,
    curl_fallback: bool = True,
) -> bytes:
    full_url = url
    if params:
        qs = urllib.parse.urlencode(params)
        full_url = f"{url}{'&' if '?' in url else '?'}{qs}"
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            if _SESSION is not None:
                resp = _SESSION.get(full_url, timeout=timeout)
                resp.raise_for_status()
                return resp.content
            req = urllib.request.Request(full_url, headers=DEFAULT_HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:
            last_err = exc
            if curl_fallback and _is_recoverable_transport_error(exc):
                return _curl_get_bytes(full_url, timeout=timeout, max_retries=3)
            if attempt < retries:
                time.sleep(0.6 * (attempt + 1))
    if curl_fallback:
        return _curl_get_bytes(full_url, timeout=timeout, max_retries=3)
    raise RuntimeError(f"GET bytes failed for {full_url}: {last_err}") from last_err


def get_json(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = 20,
    retries: int = 2,
    curl_fallback: bool = False,
    prefer_curl: bool = False,
    headers: Optional[Dict[str, str]] = None,
) -> Any:
    text = get_text(
        url,
        params=params,
        timeout=timeout,
        retries=retries,
        curl_fallback=curl_fallback,
        prefer_curl=prefer_curl,
        headers=headers,
    )
    return json.loads(text)
