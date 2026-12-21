"""Federal Reserve Bank of New York markets API adapter (no API key required).

Supports two public data families:

* ``ref_rate`` -- overnight reference rates such as SOFR and EFFR, including a
  single requested field or the spread between two percentile fields.
* ``rrp`` -- overnight reverse repo operation results, aggregated by operation
  date and optionally scaled (for example ``1e-9`` to report billions).

Responses are cached per endpoint/query so repeated references in one batch do
not issue duplicate HTTP requests.  Supplying ``existing_points`` switches to a
smaller incremental window and merges the local history with fresh data.
"""
from datetime import date, timedelta
import math
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

REF_RATE_URL = "https://markets.newyorkfed.org/api/rates/{bucket}/{rate_type}/last/{n}.json"
RRP_URL = "https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json"

_FULL_REF_N = 500
_INCREMENTAL_REF_N = 120
_INCREMENTAL_DAYS = 120

_JSON_CACHE: Dict[Tuple[Any, ...], Any] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[Any, ...], threading.Lock] = {}


def _get_lock(key: Tuple[Any, ...]) -> threading.Lock:
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _KEY_LOCKS[key] = lock
        return lock


def _cache_get(key: Tuple[Any, ...]) -> Any:
    with _CACHE_LOCK:
        return _JSON_CACHE.get(key)


def _cache_put(key: Tuple[Any, ...], payload: Any) -> None:
    with _CACHE_LOCK:
        _JSON_CACHE[key] = payload


def _fetch_json_rows(
    cache_key: Tuple[Any, ...],
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = 25,
) -> Any:
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    with _get_lock(cache_key):
        cached = _cache_get(cache_key)
        if cached is not None:
            return cached

        payload = get_json(
            url,
            params=params,
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        _cache_put(cache_key, payload)
        return payload


def _to_float(raw: Any) -> Optional[float]:
    if raw is None or raw == "":
        return None
    try:
        value = float(str(raw).replace(",", "").strip())
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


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


def _spread_fields(upstream: Dict[str, Any]) -> Optional[Tuple[str, str]]:
    raw = upstream.get("spread_fields")
    if raw is None:
        return None
    if isinstance(raw, str):
        fields = [part.strip().strip("\"'") for part in raw.strip().strip("[]").split(",") if part.strip().strip("\"'")]
    else:
        try:
            fields = [str(part).strip() for part in raw if str(part).strip()]
        except TypeError:
            fields = []
    if len(fields) != 2:
        raise ValueError("spread_fields must contain exactly two field names")
    return fields[0], fields[1]


def _fetch_ref_rate(
    upstream: Dict[str, Any],
    existing_points: Optional[Sequence[Sequence[Any]]],
    timeout: int,
) -> List[Tuple[str, float]]:
    bucket = str(upstream["bucket"]).strip()
    rate_type = str(upstream["rate_type"]).strip()
    if not bucket or not rate_type:
        raise ValueError("bucket and rate_type are required for ref_rate")

    incremental = bool(existing_points)
    raw_n = upstream.get("n")
    if raw_n is None or raw_n == "":
        n = _INCREMENTAL_REF_N if incremental else _FULL_REF_N
    else:
        n = int(raw_n)
    if n <= 0:
        raise ValueError("n must be a positive integer")

    field = str(upstream.get("field") or "percentRate").strip()
    spread = _spread_fields(upstream)
    scale = float(upstream.get("scale", 1.0))

    url = REF_RATE_URL.format(bucket=bucket, rate_type=rate_type, n=n)
    payload = _fetch_json_rows(("ref_rate", bucket, rate_type, n), url, timeout=timeout)
    rows = payload.get("refRates") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        rows = []

    points: List[Tuple[str, float]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        d = _valid_date(row.get("effectiveDate"))
        if d is None:
            continue
        if spread is not None:
            first = _to_float(row.get(spread[0]))
            second = _to_float(row.get(spread[1]))
            if first is None or second is None:
                continue
            value = first - second
        else:
            value = _to_float(row.get(field))
            if value is None:
                continue
        points.append((d, value * scale))

    by_date: Dict[str, float] = {}
    for d, val in points:
        by_date[d] = val
    points = [(d, by_date[d]) for d in sorted(by_date)]

    if incremental and existing_points:
        return _merge_points(existing_points, points)
    return points


def _rrp_start_date(
    upstream: Dict[str, Any],
    existing_points: Optional[Sequence[Sequence[Any]]],
) -> str:
    explicit = upstream.get("start_date")
    if explicit:
        parsed = _valid_date(explicit)
        if parsed is None:
            raise ValueError(f"invalid start_date: {explicit!r}")
        return parsed

    if not existing_points:
        return "2020-01-01"

    anchor = date.today()
    for item in reversed(existing_points):
        if len(item) < 2:
            continue
        d = _valid_date(item[0])
        if d is not None:
            anchor = min(date.fromisoformat(d), anchor)
            break
    return (anchor - timedelta(days=_INCREMENTAL_DAYS)).isoformat()


def _fetch_rrp(
    upstream: Dict[str, Any],
    existing_points: Optional[Sequence[Sequence[Any]]],
    timeout: int,
) -> List[Tuple[str, float]]:
    start_date = _rrp_start_date(upstream, existing_points)
    field = str(upstream.get("field") or "totalAmtAccepted").strip()
    scale = float(upstream.get("scale", 1.0))

    payload = _fetch_json_rows(
        ("rrp", start_date),
        RRP_URL,
        params={"startDate": start_date},
        timeout=timeout,
    )
    repo = payload.get("repo") if isinstance(payload, dict) else None
    operations = repo.get("operations") if isinstance(repo, dict) else None
    if not isinstance(operations, list):
        operations = []

    totals: Dict[str, float] = {}
    for operation in operations:
        if not isinstance(operation, dict):
            continue
        d = _valid_date(operation.get("operationDate"))
        if d is None:
            continue
        value = _to_float(operation.get(field))
        if value is None:
            continue
        totals[d] = totals.get(d, 0.0) + value

    points = [(d, totals[d] * scale) for d in sorted(totals)]

    if existing_points:
        return _merge_points(existing_points, points)
    return points


def fetch_nyfed_markets(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    kind = str(upstream.get("kind") or "").strip().lower()
    if kind == "ref_rate":
        return _fetch_ref_rate(upstream, existing_points, timeout)
    if kind == "rrp":
        return _fetch_rrp(upstream, existing_points, timeout)
    raise ValueError(f"unsupported nyfed kind: {kind!r}")