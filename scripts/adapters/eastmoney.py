"""Eastmoney datacenter public API adapter with thread-safe caching, incremental pagination, and diff/ratio/transform math."""
from datetime import date, timedelta
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

BASE_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
_REPORT_CACHE: Dict[Tuple[str, str, str, str, int], List[Dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, str, str, int], threading.Lock] = {}


def _get_key_lock(cache_key: Tuple[str, str, str, str, int]) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.get(cache_key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[cache_key] = lock
        return lock


def _apply_yoy_pct(points: List[Tuple[Any, float]]) -> List[Tuple[str, float]]:
    by_ym = {str(d)[:7]: v for d, v in points}
    out: List[Tuple[str, float]] = []
    for d, v in sorted(points, key=lambda x: str(x[0])):
        ds = str(d)[:10]
        if len(ds) >= 7:
            prev_ym = f"{int(ds[:4]) - 1:04d}-{ds[5:7]}"
            pv = by_ym.get(prev_ym)
            if pv is not None and pv != 0:
                out.append((ds, ((v / pv) - 1.0) * 100.0))
    return out


def _apply_mom_diff(points: List[Tuple[Any, float]]) -> List[Tuple[str, float]]:
    ordered = sorted(points, key=lambda x: str(x[0]))
    return [(str(ordered[i][0])[:10], ordered[i][1] - ordered[i - 1][1]) for i in range(1, len(ordered))]


def _fetch_report_rows(
    report: str,
    date_col: str,
    api_filter: str = "",
    page_size: int = 500,
    max_pages: int = 12,
    min_date: str = "2000-01-01",
    timeout: int = 20,
) -> List[Dict[str, Any]]:
    cache_key = (report, date_col, api_filter, min_date, max_pages)
    with _CACHE_LOCK:
        cached = _REPORT_CACHE.get(cache_key)
        if cached is not None:
            return cached

    with _get_key_lock(cache_key):
        with _CACHE_LOCK:
            cached = _REPORT_CACHE.get(cache_key)
            if cached is not None:
                return cached

        rows: List[Dict[str, Any]] = []
        for page in range(1, max_pages + 1):
            params: Dict[str, Any] = {
                "reportName": report,
                "columns": "ALL",
                "pageSize": page_size,
                "pageNumber": page,
                "sortColumns": date_col,
                "sortTypes": "-1",
            }
            if api_filter:
                params["filter"] = api_filter

            payload = get_json(
                BASE_URL,
                params=params,
                timeout=timeout,
                curl_fallback=True,
            )
            if not payload.get("success"):
                raise RuntimeError(f"Eastmoney API error for {report}: {payload.get('message')}")
            result = payload.get("result") or {}
            batch = result.get("data") or []
            if not batch:
                break
            rows.extend(batch)

            total_pages = int(result.get("pages") or 1)
            oldest = str(batch[-1].get(date_col) or "")[:10]
            if page >= total_pages or (min_date and oldest and oldest < min_date):
                break

        with _CACHE_LOCK:
            _REPORT_CACHE[cache_key] = rows
        return rows


def fetch_eastmoney(
    upstream: Dict[str, Any],
    timeout: int = 20,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    report = str(upstream["report"])
    date_col = str(upstream["date_col"])
    value_col = str(upstream["value_col"])
    diff_col: Optional[str] = upstream.get("diff_col")
    ratio_col: Optional[str] = upstream.get("ratio_col")
    transform = str(upstream.get("transform") or "").strip().lower()
    api_filter = str(upstream.get("filter") or "")
    min_date = str(upstream.get("min_date") or "2000-01-01")
    match_col: Optional[str] = upstream.get("match_col")
    match_val: Any = upstream.get("match_val")
    scale = float(upstream.get("scale", 1.0))
    max_pages = int(upstream.get("max_pages", 12))

    # Incremental page-1 fast path for long daily tables (>500 rows) when local history exists.
    effective_min_date = min_date
    effective_max_pages = max_pages
    can_incremental = bool(
        existing_points and len(existing_points) >= 450 and match_col is None and not transform
    )
    if can_incremental and existing_points:
        try:
            last_dt = date.fromisoformat(str(existing_points[-1][0])[:10])
            cutoff = last_dt - timedelta(days=180)
            aligned = f"{cutoff.year}-01-01" if cutoff.month <= 6 else f"{cutoff.year}-07-01"
            effective_min_date = max(min_date, aligned)
            effective_max_pages = min(max_pages, 2)
        except ValueError:
            can_incremental = False

    rows = _fetch_report_rows(
        report=report,
        date_col=date_col,
        api_filter=api_filter,
        max_pages=effective_max_pages,
        min_date=effective_min_date,
        timeout=timeout,
    )

    points: List[Tuple[Any, float]] = []
    for row in rows:
        if match_col is not None and str(row.get(match_col)) != str(match_val):
            continue
        raw_date = row.get(date_col)
        if effective_min_date and raw_date is not None and str(raw_date)[:10] < effective_min_date:
            continue
        raw_val = row.get(value_col)
        if raw_val is None or raw_val == "":
            continue

        try:
            num_val = float(raw_val)
            if diff_col:
                raw_diff = row.get(diff_col)
                if raw_diff is None or raw_diff == "":
                    continue
                num_val = num_val - float(raw_diff)
            if ratio_col:
                raw_den = row.get(ratio_col)
                if raw_den in (None, "") or float(raw_den) == 0:
                    continue
                num_val = num_val / float(raw_den)
            if scale != 1.0:
                num_val = num_val * scale
        except (TypeError, ValueError):
            continue

        points.append((raw_date, num_val))

    if transform == "yoy_pct":
        return _apply_yoy_pct(points)
    if transform == "mom_diff":
        return _apply_mom_diff(points)

    if can_incremental and existing_points and points:
        merged: List[Tuple[Any, Any]] = [(item[0], item[1]) for item in existing_points if len(item) >= 2]
        merged.extend(points)
        return merged

    return points
