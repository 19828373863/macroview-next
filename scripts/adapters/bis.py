"""BIS official SDMX REST API v2 adapter with thread-safe batch caching, multi-dimension filters, invert, and transforms."""
import csv
import io
import threading
from typing import Any, Dict, List, Optional, Tuple

from .http_client import get_text

BIS_BASE_URL = "https://stats.bis.org/api/v2/data/dataflow/BIS"
_BATCH_CACHE: Dict[Tuple[str, str, str, str], List[Dict[str, str]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, str, str], threading.Lock] = {}

_DIM_KEY_MAP = (
    ("ref_area", "REF_AREA"),
    ("unit_measure", "UNIT_MEASURE"),
    ("currency", "CURRENCY"),
    ("collection", "COLLECTION"),
    ("borrowers_cty", "BORROWERS_CTY"),
    ("borrowers_ctry", "BORROWERS_CTY"),
    ("tc_borrowers", "TC_BORROWERS"),
    ("borrowing_sector", "BORROWING_SECTOR"),
    ("tc_lenders", "TC_LENDERS"),
    ("lending_sector", "LENDING_SECTOR"),
    ("valuation", "VALUATION"),
    ("unit_type", "UNIT_TYPE"),
    ("tc_adjust", "TC_ADJUST"),
    ("dsr_borrowers", "DSR_BORROWERS"),
    ("borrowers_sector", "BORROWERS_SECTOR"),
    ("cg_dtype", "CG_DTYPE"),
    ("curr_denom", "CURR_DENOM"),
    ("lenders_sector", "LENDERS_SECTOR"),
    ("l_pos_type", "L_POS_TYPE"),
    ("l_instr", "L_INSTR"),
)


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


def _apply_mom_diff(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    ordered = sorted(points, key=lambda x: x[0])
    return [(ordered[i][0], ordered[i][1] - ordered[i - 1][1]) for i in range(1, len(ordered))]


def _parse_row_filter(raw_filter: Optional[str]) -> List[Tuple[str, str]]:
    if not raw_filter:
        return []
    pairs: List[Tuple[str, str]] = []
    for part in str(raw_filter).split(";"):
        part = part.strip()
        if "=" in part:
            k, _, v = part.partition("=")
            if k.strip():
                pairs.append((k.strip(), v.strip()))
    return pairs


def fetch_bis(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    dataset = str(upstream["dataset"]).strip()
    version = str(upstream.get("version") or "1.0").strip()
    query_key = str(upstream.get("batch_key") or upstream["key"]).strip()
    start_period = str(upstream.get("start_period") or "2000-01").strip()
    transform = str(upstream.get("transform") or "").strip().lower()
    scale = float(upstream.get("scale", 1.0))
    invert = bool(upstream.get("invert", False))

    checks: List[Tuple[str, str]] = []
    for cfg_key, col_name in _DIM_KEY_MAP:
        val = upstream.get(cfg_key)
        if val is not None and str(val) != "":
            checks.append((col_name, str(val).strip()))
    checks.extend(_parse_row_filter(upstream.get("row_filter")))

    rows = _fetch_bis_rows(dataset, version, query_key, start_period, timeout=timeout)
    points: List[Tuple[str, float]] = []
    for row in rows:
        matched = True
        for col_name, expected in checks:
            if col_name in row and str(row.get(col_name) or "").strip() != expected:
                matched = False
                break
        if not matched:
            continue
        raw_t = str(row.get("TIME_PERIOD") or "").strip()
        raw_v = str(row.get("OBS_VALUE") or "").strip()
        if not raw_t or not raw_v:
            continue
        try:
            num = float(raw_v)
            if invert:
                if num == 0:
                    continue
                num = 1.0 / num
            if scale != 1.0:
                num = num * scale
        except (TypeError, ValueError):
            continue
        points.append((raw_t, num))

    if transform == "yoy_pct":
        points = _apply_yoy_pct(points)
    elif transform == "mom_diff":
        points = _apply_mom_diff(points)
    return points
