"""US Treasury Fiscal Data v1/v2 REST API adapter (no API key required).

Supports:
- v1 and v2 endpoints (e.g. 'v2/accounting/od/avg_interest_rates', 'v1/accounting/dts/operating_cash_balance',
  or legacy v2-relative 'accounting/od/debt_to_penny').
- Shared thread-safe endpoint caching, API filter strings, client-side match_col/match_val row selection,
  incremental high-water-mark fetching via existing_points, diff_col, scale, and yoy_pct/mom_diff transforms.
"""
from datetime import date, timedelta
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

ROOT_URL = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service"
_TABLE_CACHE: Dict[Tuple[str, str, str, int], List[Dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, str, str, int], threading.Lock] = {}


def _get_lock(key: Tuple[str, str, str, int]) -> threading.Lock:
    with _CACHE_LOCK:
        lk = _KEY_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _KEY_LOCKS[key] = lk
        return lk


def _resolve_url(endpoint: str) -> str:
    ep = endpoint.lstrip("/")
    if ep.startswith("v1/") or ep.startswith("v2/"):
        return f"{ROOT_URL}/{ep}"
    return f"{ROOT_URL}/v2/{ep}"


def _apply_yoy_pct(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    by_ym = {str(d)[:7]: v for d, v in points}
    out: List[Tuple[str, float]] = []
    for d, v in sorted(points, key=lambda x: str(x[0])):
        ds = str(d)
        if len(ds) >= 7:
            prev_ym = f"{int(ds[:4]) - 1:04d}-{ds[5:7]}"
            pv = by_ym.get(prev_ym)
            if pv is not None and pv != 0:
                out.append((ds, ((v / pv) - 1.0) * 100.0))
    return out


def _apply_mom_diff(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    ordered = sorted(points, key=lambda x: str(x[0]))
    return [(ordered[i][0], ordered[i][1] - ordered[i - 1][1]) for i in range(1, len(ordered))]


def _fetch_fiscal_rows(
    endpoint: str,
    date_col: str,
    fields_csv: str,
    api_filter: str,
    page_size: int,
    max_pages: int = 2,
    timeout: int = 25,
) -> List[Dict[str, Any]]:
    cache_key = (endpoint, fields_csv, api_filter, page_size * max_pages)
    with _CACHE_LOCK:
        cached = _TABLE_CACHE.get(cache_key)
        if cached is not None:
            return cached

    with _get_lock(cache_key):
        with _CACHE_LOCK:
            cached = _TABLE_CACHE.get(cache_key)
            if cached is not None:
                return cached

        url = _resolve_url(endpoint)
        rows: List[Dict[str, Any]] = []
        for page in range(1, max_pages + 1):
            params: Dict[str, Any] = {
                "sort": f"-{date_col}",
                "page[size]": page_size,
                "page[number]": page,
            }
            if fields_csv:
                params["fields"] = fields_csv
            if api_filter:
                params["filter"] = api_filter

            payload = get_json(
                url,
                params=params,
                timeout=timeout,
                curl_fallback=True,
                prefer_curl=True,
            )
            batch = payload.get("data") or []
            if not batch:
                break
            rows.extend(batch)
            meta = payload.get("meta") or {}
            total_pages = int(meta.get("total-pages") or 1)
            if page >= total_pages:
                break

        with _CACHE_LOCK:
            _TABLE_CACHE[cache_key] = rows
        return rows


def fetch_us_treasury(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    endpoint = str(upstream["endpoint"]).lstrip("/")
    date_col = str(upstream["date_col"])
    value_col = str(upstream["value_col"])
    diff_col: Optional[str] = upstream.get("diff_col")
    match_col: Optional[str] = upstream.get("match_col")
    match_val: Optional[str] = str(upstream["match_val"]) if upstream.get("match_val") is not None else None
    match_col2: Optional[str] = upstream.get("match_col2")
    match_val2: Optional[str] = str(upstream["match_val2"]) if upstream.get("match_val2") is not None else None
    api_filter = str(upstream.get("filter") or "").strip()
    scale = float(upstream.get("scale", 1.0))
    page_size = int(upstream.get("page_size", 5000))
    max_pages = int(upstream.get("max_pages", 1))
    transform = str(upstream.get("transform") or "").strip().lower()

    field_list = [date_col, value_col]
    if diff_col and diff_col not in field_list:
        field_list.append(diff_col)
    if match_col and match_col not in field_list:
        field_list.append(match_col)
    if match_col2 and match_col2 not in field_list:
        field_list.append(match_col2)
    fields_csv = "" if upstream.get("all_fields") else ",".join(field_list)

    effective_filter = api_filter
    effective_page_size = page_size
    effective_max_pages = max_pages
    can_incremental = bool(
        existing_points
        and len(existing_points) >= 60
        and not transform
        and "gte:" not in api_filter
    )
    if can_incremental and existing_points:
        try:
            last_dt = date.fromisoformat(str(existing_points[-1][0])[:10])
            cutoff = (last_dt - timedelta(days=90)).strftime("%Y-%m-01")
            date_clause = f"{date_col}:gte:{cutoff}"
            effective_filter = f"{api_filter},{date_clause}" if api_filter else date_clause
            effective_page_size = min(page_size, 1000)
            effective_max_pages = 1
        except ValueError:
            can_incremental = False

    rows = _fetch_fiscal_rows(
        endpoint=endpoint,
        date_col=date_col,
        fields_csv=fields_csv,
        api_filter=effective_filter,
        page_size=effective_page_size,
        max_pages=effective_max_pages,
        timeout=timeout,
    )

    points: List[Tuple[str, float]] = []
    for row in rows:
        if match_col and str(row.get(match_col) or "").strip() != match_val:
            continue
        if match_col2 and str(row.get(match_col2) or "").strip() != match_val2:
            continue
        raw_d = row.get(date_col)
        raw_val = row.get(value_col)
        if not raw_d or raw_val in (None, "", "null", "(*)", "N/A"):
            continue
        try:
            num = float(raw_val)
            if diff_col:
                raw_diff = row.get(diff_col)
                if raw_diff in (None, "", "null", "(*)", "N/A"):
                    continue
                num = num - float(raw_diff)
            scaled = num * scale
        except (TypeError, ValueError):
            continue
        points.append((str(raw_d), scaled))

    if can_incremental and existing_points and points:
        by_d: Dict[str, float] = {str(p[0])[:10]: float(p[1]) for p in existing_points if len(p) >= 2}
        for d, v in points:
            by_d[str(d)[:10]] = v
        return [(d, by_d[d]) for d in sorted(by_d.keys())]

    if transform == "yoy_pct":
        return _apply_yoy_pct(points)
    if transform == "mom_diff":
        return _apply_mom_diff(points)
    return points
