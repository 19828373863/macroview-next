"""BIS official SDMX REST API v2 adapter with thread-safe batch caching."""
import csv
import io
import threading
from typing import Any, Dict, List, Optional, Tuple

from .http_client import get_text

BIS_BASE_URL = "https://stats.bis.org/api/v2/data/dataflow/BIS"
_BATCH_CACHE: Dict[Tuple[str, str, str, str], List[Dict[str, str]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, str, str], threading.Lock] = {}


def _get_key_lock(cache_key: Tuple[str, str, str, str]) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.get(cache_key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[cache_key] = lock
        return lock


def _fetch_bis_rows(
    dataset: str,
    version: str,
    query_key: str,
    start_period: str,
    timeout: int = 25,
) -> List[Dict[str, str]]:
    cache_key = (dataset, version, query_key, start_period)
    with _CACHE_LOCK:
        cached = _BATCH_CACHE.get(cache_key)
        if cached is not None:
            return cached

    with _get_key_lock(cache_key):
        with _CACHE_LOCK:
            cached = _BATCH_CACHE.get(cache_key)
            if cached is not None:
                return cached

        url = f"{BIS_BASE_URL}/{dataset}/{version}/{query_key}"
        params = {"format": "csv"}
        if start_period:
            params["startPeriod"] = start_period
        csv_text = get_text(
            url,
            params=params,
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        rows = list(csv.DictReader(io.StringIO(csv_text)))
        with _CACHE_LOCK:
            _BATCH_CACHE[cache_key] = rows
        return rows


def _apply_yoy_pct(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    by_period = {p: v for p, v in points}
    out: List[Tuple[str, float]] = []
    for p, v in sorted(points, key=lambda x: x[0]):
        if len(p) >= 7 and p[4] == "-":
            prev = f"{int(p[:4]) - 1:04d}{p[4:]}"
            prev_val = by_period.get(prev)
            if prev_val is not None and prev_val != 0:
                out.append((p, ((v / prev_val) - 1.0) * 100.0))
    return out


def fetch_bis(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    dataset = str(upstream["dataset"]).strip()
    version = str(upstream.get("version") or "1.0").strip()
    query_key = str(upstream.get("batch_key") or upstream["key"]).strip()
    ref_area: Optional[str] = upstream.get("ref_area")
    unit_measure: Optional[str] = upstream.get("unit_measure")
    start_period = str(upstream.get("start_period") or "2000-01").strip()
    transform = str(upstream.get("transform") or "").strip().lower()
    scale = float(upstream.get("scale", 1.0))

    rows = _fetch_bis_rows(dataset, version, query_key, start_period, timeout=timeout)
    points: List[Tuple[str, float]] = []
    for row in rows:
        if ref_area and str(row.get("REF_AREA") or "").strip() != str(ref_area):
            continue
        if unit_measure and str(row.get("UNIT_MEASURE") or "").strip() != str(unit_measure):
            continue
        raw_t = str(row.get("TIME_PERIOD") or "").strip()
        raw_v = str(row.get("OBS_VALUE") or "").strip()
        if not raw_t or not raw_v:
            continue
        try:
            num = float(raw_v) * scale
        except (TypeError, ValueError):
            continue
        points.append((raw_t, num))

    if transform == "yoy_pct":
        points = _apply_yoy_pct(points)
    return points
