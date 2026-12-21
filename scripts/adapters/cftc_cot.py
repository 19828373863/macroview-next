"""CFTC Commitments of Traders (COT) public Socrata adapter (no API key required).

Supports the disaggregated futures-only report and the Traders in Financial
Futures (TFF) report.  A single contract can be reduced to net positioning,
net positioning as a percentage of open interest, or open interest itself.

Rows are cached per (dataset, contract code, limit) so a batch that references
the same contract more than once only downloads it once.  When existing local
points are supplied the query is narrowed to the most recent 60 weekly reports
and the fresh observations are merged back into the local history.
"""
from datetime import date
import math
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

DATASET_URLS: Dict[str, str] = {
    "disagg": "https://publicreporting.cftc.gov/resource/72hh-3qpy.json",
    "tff": "https://publicreporting.cftc.gov/resource/gpe5-46if.json",
}

_FULL_LIMIT = 520
_INCREMENTAL_LIMIT = 60

# metric -> (long field, short field, denominator field, multiply by 100?)
_NET_METRICS: Dict[str, Tuple[str, str, Optional[str], bool]] = {
    "mm_net": ("m_money_positions_long_all", "m_money_positions_short_all", None, False),
    "mm_net_pct_oi": (
        "m_money_positions_long_all",
        "m_money_positions_short_all",
        "open_interest_all",
        True,
    ),
    "prod_net": ("prod_merc_positions_long", "prod_merc_positions_short", None, False),
    "lev_net": ("lev_money_positions_long", "lev_money_positions_short", None, False),
    "lev_net_pct_oi": (
        "lev_money_positions_long",
        "lev_money_positions_short",
        "open_interest_all",
        True,
    ),
    "asset_mgr_net": ("asset_mgr_positions_long", "asset_mgr_positions_short", None, False),
}

_ROW_CACHE: Dict[Tuple[str, str, int], List[Dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, int], threading.Lock] = {}


def _get_lock(key: Tuple[str, str, int]) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[key] = lock
        return lock


def _fetch_rows(
    dataset: str,
    contract_code: str,
    limit: int,
    timeout: int = 25,
) -> List[Dict[str, Any]]:
    cache_key = (dataset, contract_code, limit)
    with _CACHE_LOCK:
        cached = _ROW_CACHE.get(cache_key)
        if cached is not None:
            return cached

    with _get_lock(cache_key):
        with _CACHE_LOCK:
            cached = _ROW_CACHE.get(cache_key)
            if cached is not None:
                return cached

        url = DATASET_URLS[dataset]
        params: Dict[str, Any] = {
            "$limit": limit,
            "$order": "report_date_as_yyyy_mm_dd DESC",
            "cftc_contract_market_code": contract_code,
        }
        payload = get_json(
            url,
            params=params,
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        rows = payload if isinstance(payload, list) else []
        rows = [row for row in rows if isinstance(row, dict)]

        with _CACHE_LOCK:
            _ROW_CACHE[cache_key] = rows
        return rows


def _to_float(row: Dict[str, Any], field: str) -> Optional[float]:
    raw = row.get(field)
    if raw is None or raw == "":
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def _metric_value(row: Dict[str, Any], metric: str) -> Optional[float]:
    if metric == "open_interest":
        return _to_float(row, "open_interest_all")

    spec = _NET_METRICS.get(metric)
    if spec is None:
        raise ValueError(f"unsupported cftc metric: {metric!r}")
    long_field, short_field, denom_field, as_pct = spec

    long_val = _to_float(row, long_field)
    short_val = _to_float(row, short_field)
    if long_val is None or short_val is None:
        return None
    value = long_val - short_val
    if denom_field is not None:
        denom = _to_float(row, denom_field)
        if denom is None or denom == 0:
            return None
        value = value / denom
        if as_pct:
            value *= 100.0
    return value


def _valid_date(raw: Any) -> Optional[str]:
    text = str(raw or "").strip()[:10]
    if len(text) != 10 or text[4] != "-" or text[7] != "-":
        return None
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return None


def _merge_points(
    existing_points: Sequence[Sequence[Any]],
    points: List[Tuple[str, float]],
) -> List[Tuple[str, float]]:
    by_date: Dict[str, float] = {}
    for item in existing_points:
        if len(item) < 2:
            continue
        d = _valid_date(item[0])
        if d is None:
            continue
        try:
            by_date[d] = float(item[1])
        except (TypeError, ValueError):
            continue
    for d, val in points:
        by_date[d] = val
    return [(d, by_date[d]) for d in sorted(by_date)]


def fetch_cftc_cot(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    dataset = str(upstream.get("dataset") or "").strip().lower()
    if dataset not in DATASET_URLS:
        raise ValueError(f"unsupported cftc dataset: {dataset!r}")

    contract_code = str(upstream["contract_code"]).strip()
    metric = str(upstream.get("metric") or "").strip().lower()
    if metric not in _NET_METRICS and metric != "open_interest":
        raise ValueError(f"unsupported cftc metric: {metric!r}")
    scale = float(upstream.get("scale", 1.0))

    incremental = bool(existing_points)
    raw_limit = upstream.get("limit")
    if raw_limit is None or raw_limit == "":
        raw_limit = _FULL_LIMIT
    if incremental:
        limit = min(int(raw_limit), _INCREMENTAL_LIMIT)
    else:
        limit = int(raw_limit)

    rows = _fetch_rows(dataset, contract_code, limit, timeout=timeout)

    points: List[Tuple[str, float]] = []
    for row in rows:
        d = _valid_date(row.get("report_date_as_yyyy_mm_dd"))
        if d is None:
            continue
        value = _metric_value(row, metric)
        if value is None:
            continue
        points.append((d, value * scale))

    # De-duplicate while preserving the latest observation for each report date.
    by_date: Dict[str, float] = {}
    for d, val in points:
        by_date[d] = val
    points = [(d, by_date[d]) for d in sorted(by_date)]

    if incremental and existing_points:
        return _merge_points(existing_points, points)
    return points