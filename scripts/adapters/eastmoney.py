"""Eastmoney datacenter public API adapter with thread-safe caching and diff/scale math."""
import threading
from typing import Any, Dict, List, Optional, Tuple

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


def fetch_eastmoney(upstream: Dict[str, Any], timeout: int = 20) -> List[Tuple[Any, Any]]:
    report = str(upstream["report"])
    date_col = str(upstream["date_col"])
    value_col = str(upstream["value_col"])
    diff_col: Optional[str] = upstream.get("diff_col")
    api_filter = str(upstream.get("filter") or "")
    min_date = str(upstream.get("min_date") or "2000-01-01")
    match_col: Optional[str] = upstream.get("match_col")
    match_val: Any = upstream.get("match_val")
    scale = float(upstream.get("scale", 1.0))
    max_pages = int(upstream.get("max_pages", 12))

    rows = _fetch_report_rows(
        report=report,
        date_col=date_col,
        api_filter=api_filter,
        max_pages=max_pages,
        min_date=min_date,
        timeout=timeout,
    )

    points: List[Tuple[Any, Any]] = []
    for row in rows:
        if match_col is not None and str(row.get(match_col)) != str(match_val):
            continue
        raw_date = row.get(date_col)
        if min_date and raw_date is not None and str(raw_date)[:10] < min_date:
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
            if scale != 1.0:
                num_val = num_val * scale
        except (TypeError, ValueError):
            continue

        points.append((raw_date, num_val))
    return points
