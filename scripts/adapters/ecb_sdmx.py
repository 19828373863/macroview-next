"""European Central Bank SDMX REST adapter (no API key required).

Downloads ``csvdata`` from the public ECB Data Portal and exposes the
``TIME_PERIOD`` / ``OBS_VALUE`` pair as a date-sorted series.  Period formats
used by the portal are normalised to ``YYYY-MM-DD``:

* ``YYYY-MM-DD`` is kept as-is.
* ``YYYY-MM`` becomes ``YYYY-MM-01``.
* ``YYYY-Qn`` becomes the first day of the quarter's final month.
* ``YYYY`` becomes ``YYYY-12-31``.

Supplying ``existing_points`` narrows the request with ``startPeriod`` and
merges the result into the local history.  Responses are cached per flow/key
and query window for thread-safe batch reuse.
"""
from datetime import date
import csv
import io
import math
import re
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_text

ECB_BASE_URL = "https://data-api.ecb.europa.eu/service/data"

_QUARTER_END_MONTH = {1: "03", 2: "06", 3: "09", 4: "12"}

_CSV_CACHE: Dict[Tuple[str, str, str, str], List[Dict[str, str]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, str, str], threading.Lock] = {}


def _get_lock(key: Tuple[str, str, str, str]) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[key] = lock
        return lock


def _fetch_csv_rows(
    flow: str,
    key: str,
    start_period: str,
    last_n: str,
    timeout: int = 25,
) -> List[Dict[str, str]]:
    cache_key = (flow, key, start_period, last_n)
    with _CACHE_LOCK:
        cached = _CSV_CACHE.get(cache_key)
        if cached is not None:
            return cached

    with _get_lock(cache_key):
        with _CACHE_LOCK:
            cached = _CSV_CACHE.get(cache_key)
            if cached is not None:
                return cached

        url = f"{ECB_BASE_URL}/{flow}/{key}"
        params: Dict[str, Any] = {"format": "csvdata"}
        if start_period:
            params["startPeriod"] = start_period
        if last_n:
            params["lastNObservations"] = last_n

        text = get_text(
            url,
            params=params,
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
        rows = [dict(row) for row in reader]

        with _CACHE_LOCK:
            _CSV_CACHE[cache_key] = rows
        return rows


def _normalize_period(raw: Any) -> Optional[str]:
    text = str(raw or "").strip()
    if not text:
        return None

    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text).isoformat()
        except ValueError:
            return None

    match = re.fullmatch(r"(\d{4})-(\d{2})", text)
    if match:
        year, month = match.groups()
        try:
            return date.fromisoformat(f"{year}-{month}-01").isoformat()
        except ValueError:
            return None

    match = re.fullmatch(r"(\d{4})-[Qq]([1-4])", text)
    if match:
        year, quarter = match.groups()
        return f"{year}-{_QUARTER_END_MONTH[int(quarter)]}-01"

    match = re.fullmatch(r"(\d{4})", text)
    if match:
        return f"{match.group(1)}-12-31"

    return None


def _apply_yoy_pct(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    by_date = {d: v for d, v in points}
    out: List[Tuple[str, float]] = []
    for d, value in sorted(points, key=lambda item: item[0]):
        previous = f"{int(d[:4]) - 1:04d}{d[4:]}"
        previous_value = by_date.get(previous)
        if previous_value is None and d[5:10] == "02-29":
            previous_value = by_date.get(f"{int(d[:4]) - 1:04d}-02-28")
        if previous_value is None or previous_value == 0:
            continue
        out.append((d, ((value / previous_value) - 1.0) * 100.0))
    return out


def _latest_existing_date(existing_points: Sequence[Sequence[Any]]) -> Optional[str]:
    latest: Optional[str] = None
    for item in existing_points:
        if len(item) < 2:
            continue
        normalized = _normalize_period(item[0])
        if normalized is not None and (latest is None or normalized > latest):
            latest = normalized
    return latest


def _merge_points(
    existing_points: Sequence[Sequence[Any]],
    points: List[Tuple[str, float]],
) -> List[Tuple[str, float]]:
    by_date: Dict[str, float] = {}
    for item in existing_points:
        if len(item) < 2:
            continue
        d = _normalize_period(item[0])
        if d is None:
            continue
        try:
            by_date[d] = float(item[1])
        except (TypeError, ValueError):
            continue
    for d, val in points:
        by_date[d] = val
    return [(d, by_date[d]) for d in sorted(by_date)]


def fetch_ecb_sdmx(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    flow = str(upstream["flow"]).strip().strip("/")
    key = str(upstream["key"]).strip().strip("/")
    if not flow or not key:
        raise ValueError("flow and key are required for ecb_sdmx")

    start_period = str(upstream.get("startPeriod") or "").strip()
    last_n = str(upstream.get("lastNObservations") or "").strip()
    transform = str(upstream.get("transform") or "").strip().lower()
    scale = float(upstream.get("scale", 1.0))

    # Without an explicit window, use the local high-water mark for a cheap
    # incremental fetch.  YoY needs a full history, so never narrow that case.
    if existing_points and not transform and not start_period and not last_n:
        latest = _latest_existing_date(existing_points)
        if latest is not None:
            start_period = latest

    incremental = bool(existing_points and not transform)

    rows = _fetch_csv_rows(flow, key, start_period, last_n, timeout=timeout)

    points: List[Tuple[str, float]] = []
    for row in rows:
        d = _normalize_period(row.get("TIME_PERIOD"))
        if d is None:
            continue
        raw_value = str(row.get("OBS_VALUE") or "").strip()
        if not raw_value:
            continue
        try:
            value = float(raw_value.replace(",", ""))
        except (TypeError, ValueError):
            continue
        if not math.isfinite(value):
            continue
        points.append((d, value * scale))

    by_date: Dict[str, float] = {}
    for d, val in points:
        by_date[d] = val
    points = [(d, by_date[d]) for d in sorted(by_date)]

    if transform == "yoy_pct":
        return _apply_yoy_pct(points)

    if incremental and existing_points:
        return _merge_points(existing_points, points)
    return points