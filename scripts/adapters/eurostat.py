"""Eurostat Dissemination Statistics JSON-stat 2.0 adapter (no API key).

The public endpoint exposes one JSON-stat dataset per statistical product:
``https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{dataset}``.
Filters are passed as query parameters (``geo``, ``unit``, ``indic`` ...) and
the response carries the observations in ``value`` with a flat index derived
from ``id`` / ``size``.

The adapter reads ``indicator["upstream"]`` and understands ``dataset``,
``params`` / ``query`` (dict, query string or list of ``k=v`` parts),
``since`` / ``full_since``, ``scale`` and direct top-level filter keys.
"""
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import parse_qsl

from .common import http_get_json, merge_points, normalize_date, to_float

EUROSTAT_BASE_URL = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data"

_DEFAULT_INCREMENTAL_SINCE = "2020-01"
_DEFAULT_FULL_SINCE = {"M": "1995-01", "Q": "1995-Q1"}

# Metadata keys that are never forwarded as Eurostat query filters.
_RESERVED_UPSTREAM_KEYS = frozenset(
    {
        "adapter",
        "dataset",
        "since",
        "full_since",
        "scale",
        "params",
        "query",
        "freq",
        "timeout",
        "mode",
        "name",
    }
)


def _normalise_mode(mode: Any) -> str:
    text = str(mode or "incremental").strip().lower()
    if text in ("full", "full_refresh", "refresh", "all"):
        return "full"
    if text in ("incremental", "incr", "delta"):
        return "incremental"
    raise ValueError(f"unsupported eurostat mode: {mode!r}")


def _parse_query(raw: Any) -> Dict[str, str]:
    """Parse dict / query-string / list-of-parts filters into a flat mapping."""
    if raw is None:
        return {}
    if isinstance(raw, dict):
        items = list(raw.items())
    elif isinstance(raw, str):
        items = list(parse_qsl(raw.strip().lstrip("?"), keep_blank_values=False))
    elif isinstance(raw, (list, tuple)):
        items = []
        for part in raw:
            if isinstance(part, str):
                items.extend(parse_qsl(part.strip().lstrip("?"), keep_blank_values=False))
            elif isinstance(part, dict):
                items.extend(part.items())
    else:
        return {}

    parsed: Dict[str, str] = {}
    for key, value in items:
        key = str(key).strip()
        if not key or value is None:
            continue
        text = str(value).strip()
        if not text:
            continue
        parsed[key] = text
    return parsed


def _infer_frequency(dataset: str) -> str:
    """Best-effort frequency inference for the default ``full_since`` value."""
    lower = dataset.lower()
    if "namq" in lower or re.search(r"(?:^|[._-])\d*q(?:[._-]|$)", lower):
        return "Q"
    if re.search(r"(?:^|[._-])q(?:[._-]|$)", lower):
        return "Q"
    return "M"


def _default_full_since(
    upstream: Dict[str, Any],
    dataset: str,
    indicator: Optional[Dict[str, Any]] = None,
) -> str:
    freq = ""
    if isinstance(indicator, dict):
        freq = str(indicator.get("freq") or "").strip().upper()
    if not freq:
        freq = str(upstream.get("freq") or "").strip().upper()
    freq = freq[:1] or _infer_frequency(dataset)
    return _DEFAULT_FULL_SINCE.get(freq, _DEFAULT_FULL_SINCE["M"])


def _collect_filters(upstream: Dict[str, Any]) -> Dict[str, str]:
    """Merge direct top-level filters with ``params`` / ``query`` overrides."""
    filters: Dict[str, str] = {}
    for key, value in upstream.items():
        key = str(key)
        if key in _RESERVED_UPSTREAM_KEYS or value is None:
            continue
        text = str(value).strip()
        if not text:
            continue
        filters[key] = text

    filters.update(_parse_query(upstream.get("params")))
    filters.update(_parse_query(upstream.get("query")))
    return filters


def _build_request(
    upstream: Dict[str, Any],
    mode: str,
    indicator: Optional[Dict[str, Any]] = None,
) -> Tuple[str, Dict[str, str]]:
    dataset = str(upstream.get("dataset") or "").strip().strip("/")
    if not dataset:
        raise ValueError("dataset is required for eurostat")

    params = _collect_filters(upstream)

    if mode == "full":
        since = str(upstream.get("full_since") or _default_full_since(upstream, dataset, indicator))
    else:
        since = str(upstream.get("since") or _DEFAULT_INCREMENTAL_SINCE)
    since = since.strip()
    if since and "sinceTimePeriod" not in params:
        params["sinceTimePeriod"] = since

    params["format"] = "JSON"
    return dataset, params


def _category_codes(dimension: Any) -> List[str]:
    """Return category codes ordered by their JSON-stat position."""
    if not isinstance(dimension, dict):
        return []
    category = dimension.get("category")
    if not isinstance(category, dict):
        return []

    index = category.get("index")
    if isinstance(index, dict):
        positioned: List[Tuple[int, str]] = []
        for code, position in index.items():
            try:
                pos = int(position)
            except (TypeError, ValueError):
                continue
            positioned.append((pos, str(code)))
        positioned.sort(key=lambda item: item[0])
        return [code for _, code in positioned]
    if isinstance(index, list):
        return [str(code) for code in index]

    label = category.get("label")
    if isinstance(label, dict):
        return [str(code) for code in label.keys()]
    if isinstance(label, list):
        return [str(code) for code in label]
    return []


def _value_at(value: Any, flat_index: int) -> Any:
    if isinstance(value, dict):
        if str(flat_index) in value:
            return value[str(flat_index)]
        return value.get(flat_index)
    if isinstance(value, list) and 0 <= flat_index < len(value):
        return value[flat_index]
    return None


def parse_jsonstat(payload: Any, scale: float = 1.0) -> List[Tuple[str, float]]:
    """Parse a JSON-stat 2.0 dataset into sorted, de-duplicated points."""
    if not isinstance(payload, dict):
        return []

    ids = payload.get("id")
    sizes = payload.get("size")
    dimensions = payload.get("dimension")
    if not isinstance(ids, list) or not isinstance(sizes, list) or not isinstance(dimensions, dict):
        return []
    if len(ids) != len(sizes) or "time" not in ids:
        return []

    try:
        size_ints = [int(size) for size in sizes]
    except (TypeError, ValueError):
        return []
    if any(size < 0 for size in size_ints):
        return []

    time_position = ids.index("time")
    time_codes = _category_codes(dimensions.get("time"))
    if not time_codes:
        return []

    # Strides map a dimension's position to the flat ``value`` index.  Using
    # the product of all trailing sizes keeps this correct when time is not
    # the final dimension.
    strides = [1] * len(size_ints)
    stride = 1
    for position in range(len(size_ints) - 1, -1, -1):
        strides[position] = stride
        stride *= max(1, size_ints[position])

    values = payload.get("value")
    time_size = size_ints[time_position]
    if time_size <= 0:
        return []
    by_date: Dict[str, float] = {}
    for time_index, code in enumerate(time_codes):
        if time_index >= time_size:
            break
        flat_index = time_index * strides[time_position]
        value = to_float(_value_at(values, flat_index))
        if value is None:
            continue
        iso_date = normalize_date(code)
        if iso_date is None:
            continue
        by_date[iso_date] = value * scale

    return [(iso_date, by_date[iso_date]) for iso_date in sorted(by_date)]


def _fetch_series(
    upstream: Dict[str, Any],
    mode: str,
    timeout: int = 25,
    indicator: Optional[Dict[str, Any]] = None,
) -> List[Tuple[str, float]]:
    if not isinstance(upstream, dict):
        raise ValueError("upstream must be a mapping for eurostat")
    dataset, params = _build_request(upstream, mode, indicator)
    payload = http_get_json(f"{EUROSTAT_BASE_URL}/{dataset}", params=params, timeout=timeout)
    scale = to_float(upstream.get("scale", 1.0))
    return parse_jsonstat(payload, scale=1.0 if scale is None else scale)


def fetch(indicator: Dict[str, Any], mode: str = "incremental") -> List[Dict[str, Any]]:
    """Fetch a Eurostat series as ``[{"date": ..., "value": ...}]``."""
    if not isinstance(indicator, dict):
        raise ValueError("indicator must be a mapping for eurostat")
    upstream = indicator.get("upstream")
    if not isinstance(upstream, dict):
        raise ValueError("indicator.upstream is required for eurostat")

    points = _fetch_series(upstream, _normalise_mode(mode), indicator=indicator)
    return [{"date": iso_date, "value": value} for iso_date, value in points]


def fetch_eurostat(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    """Pipeline-compatible wrapper: incremental when local history exists."""
    if not isinstance(upstream, dict):
        raise ValueError("upstream must be a mapping for eurostat")
    mode = "incremental" if existing_points else "full"
    points = _fetch_series(upstream, mode, timeout=timeout)
    if existing_points:
        return merge_points(existing_points, points)
    return points