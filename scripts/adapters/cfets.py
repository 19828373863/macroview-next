"""CFETS (chinamoney.com.cn) interbank repo fixing adapter (FDR001/007/014 & FR001/007/014).

Supports high-water-mark incremental window fetching via existing_points so daily runs
make 1 single HTTP request (last 30 days overlap) instead of 21 historical chunks since 2017.
"""
from datetime import date, datetime, timedelta
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

FRR_HIS_URL = "https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency/FrrHis"
_FRR_CACHE: Dict[str, List[Dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[str, threading.Lock] = {}


def _get_lock(key: str) -> threading.Lock:
    with _CACHE_LOCK:
        lk = _KEY_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _KEY_LOCKS[key] = lk
        return lk


def _fetch_frr_history(min_date: str = "2017-01-01", timeout: int = 20) -> List[Dict[str, Any]]:
    with _CACHE_LOCK:
        if min_date in _FRR_CACHE:
            return _FRR_CACHE[min_date]

    with _get_lock(min_date):
        with _CACHE_LOCK:
            if min_date in _FRR_CACHE:
                return _FRR_CACHE[min_date]

        start_dt = datetime.strptime(min_date[:10], "%Y-%m-%d").date()
        end_dt = date.today()
        by_date: Dict[str, Dict[str, Any]] = {}
        cur = start_dt
        while cur <= end_dt:
            chunk_end = min(end_dt, cur + timedelta(days=175))
            payload = get_json(
                FRR_HIS_URL,
                params={
                    "lang": "CN",
                    "startDate": cur.strftime("%Y-%m-%d"),
                    "endDate": chunk_end.strftime("%Y-%m-%d"),
                },
                timeout=timeout,
                curl_fallback=True,
            )
            for rec in payload.get("records") or []:
                row = rec.get("frValueMap") if isinstance(rec.get("frValueMap"), dict) else rec
                d = str(row.get("date") or rec.get("lfiProducDate") or "")[:10]
                if d:
                    merged_row = dict(row)
                    merged_row["date"] = d
                    by_date[d] = merged_row
            cur = chunk_end + timedelta(days=1)

        rows = [by_date[d] for d in sorted(by_date.keys())]
        with _CACHE_LOCK:
            _FRR_CACHE[min_date] = rows
        return rows


def parse_frr_records(
    records: List[Dict[str, Any]],
    field: str,
    diff_field: Optional[str] = None,
    scale: float = 1.0,
) -> List[Tuple[str, float]]:
    f_up = field.upper()
    df_up = diff_field.upper() if diff_field else None
    points: List[Tuple[str, float]] = []
    for rec in records:
        row = rec.get("frValueMap") if isinstance(rec.get("frValueMap"), dict) else rec
        d = str(row.get("date") or rec.get("lfiProducDate") or "")[:10]
        raw = row.get(field) if field in row else row.get(f_up)
        if not d or raw in (None, "", "---"):
            continue
        try:
            val = float(raw)
            if diff_field:
                d_raw = row.get(diff_field) if diff_field in row else (row.get(df_up) if df_up else None)
                if d_raw in (None, "", "---"):
                    continue
                val = val - float(d_raw)
            if scale != 1.0:
                val = val * scale
        except (TypeError, ValueError):
            continue
        points.append((d, val))
    return points


def fetch_cfets(
    upstream: Dict[str, Any],
    timeout: int = 20,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    kind = str(upstream.get("kind") or "frr_his")
    if kind != "frr_his":
        raise ValueError(f"Unsupported CFETS adapter kind: {kind}")
    min_date = str(upstream.get("min_date") or "2017-01-01")
    field = str(upstream["field"])
    diff_field = upstream.get("diff_field")
    scale = float(upstream.get("scale", 1.0))

    effective_min_date = min_date
    can_incremental = bool(existing_points and len(existing_points) >= 30)
    if can_incremental and existing_points:
        try:
            last_dt = date.fromisoformat(str(existing_points[-1][0])[:10])
            effective_min_date = max(min_date, (last_dt - timedelta(days=30)).isoformat())
        except ValueError:
            can_incremental = False

    records = _fetch_frr_history(min_date=effective_min_date, timeout=timeout)
    fresh_pts = parse_frr_records(records, field=field, diff_field=diff_field, scale=scale)

    if can_incremental and existing_points and fresh_pts:
        by_date: Dict[str, float] = {
            str(item[0])[:10]: float(item[1]) for item in existing_points if len(item) >= 2
        }
        for d, v in fresh_pts:
            by_date[str(d)[:10]] = float(v)
        return [(d, by_date[d]) for d in sorted(by_date.keys())]

    return fresh_pts
