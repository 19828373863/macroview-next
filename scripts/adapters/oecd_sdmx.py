"""OECD SDMX REST CSV adapter for the public OECD Data Explorer (no key).

The endpoint returns a ``csvfile`` for a dataflow/key pair:
``https://sdmx.oecd.org/public/rest/data/{dataflow}/{key}?startPeriod=...&format=csvfile``.
Only ``TIME_PERIOD`` and ``OBS_VALUE`` are consumed; periods are normalised via
the shared adapter helpers.
"""
import csv
import io
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .common import merge_points, normalize_date, to_float
from .http_client import get_text

OECD_BASE_URL = "https://sdmx.oecd.org/public/rest/data"
DEFAULT_DATAFLOW = "OECD.SDD.STES,DSD_STES@DF_CLI,4.1"

_DEFAULT_INCREMENTAL_START = "2018-01"
_DEFAULT_FULL_START = "1990-01"


def _normalise_mode(mode: Any) -> str:
    text = str(mode or "incremental").strip().lower()
    if text in ("full", "full_refresh", "refresh", "all"):
        return "full"
    if text in ("incremental", "incr", "delta"):
        return "incremental"
    raise ValueError(f"unsupported oecd_sdmx mode: {mode!r}")


def _normalise_row(row: Dict[str, Any]) -> Dict[str, str]:
    normalised: Dict[str, str] = {}
    for key, value in row.items():
        if key is None:
            continue
        normalised[str(key).strip().lstrip("\ufeff")] = "" if value is None else str(value)
    return normalised


def parse_oecd_csv(text: str, scale: float = 1.0) -> List[Tuple[str, float]]:
    """Parse an OECD SDMX CSV payload into sorted, de-duplicated points."""
    if not text:
        return []
    reader = csv.DictReader(io.StringIO(str(text).lstrip("\ufeff")))
    by_date: Dict[str, float] = {}
    for raw_row in reader:
        if not isinstance(raw_row, dict):
            continue
        row = _normalise_row(raw_row)
        iso_date = normalize_date(row.get("TIME_PERIOD"))
        if iso_date is None:
            continue
        value = to_float(row.get("OBS_VALUE"))
        if value is None:
            continue
        by_date[iso_date] = value * scale
    return [(iso_date, by_date[iso_date]) for iso_date in sorted(by_date)]


def _fetch_series(
    upstream: Dict[str, Any],
    mode: str,
    timeout: int = 25,
) -> List[Tuple[str, float]]:
    if not isinstance(upstream, dict):
        raise ValueError("upstream must be a mapping for oecd_sdmx")

    dataflow = str(upstream.get("dataflow") or DEFAULT_DATAFLOW).strip().strip("/")
    key = str(upstream.get("key") or "").strip().strip("/")
    if not dataflow:
        raise ValueError("dataflow is required for oecd_sdmx")
    if not key:
        raise ValueError("key is required for oecd_sdmx")

    start_period = str(upstream.get("start_period") or "").strip()
    if not start_period:
        start_period = _DEFAULT_FULL_START if mode == "full" else _DEFAULT_INCREMENTAL_START

    text = get_text(
        f"{OECD_BASE_URL}/{dataflow}/{key}",
        params={"startPeriod": start_period, "format": "csvfile"},
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )
    scale = to_float(upstream.get("scale", 1.0))
    return parse_oecd_csv(text, scale=1.0 if scale is None else scale)


def fetch(indicator: Dict[str, Any], mode: str = "incremental") -> List[Dict[str, Any]]:
    """Fetch an OECD series as ``[{"date": ..., "value": ...}]``."""
    if not isinstance(indicator, dict):
        raise ValueError("indicator must be a mapping for oecd_sdmx")
    upstream = indicator.get("upstream")
    if not isinstance(upstream, dict):
        raise ValueError("indicator.upstream is required for oecd_sdmx")

    points = _fetch_series(upstream, _normalise_mode(mode))
    return [{"date": iso_date, "value": value} for iso_date, value in points]


def fetch_oecd_sdmx(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    """Pipeline-compatible wrapper: incremental when local history exists."""
    if not isinstance(upstream, dict):
        raise ValueError("upstream must be a mapping for oecd_sdmx")
    mode = "incremental" if existing_points else "full"
    points = _fetch_series(upstream, mode, timeout=timeout)
    if existing_points:
        return merge_points(existing_points, points)
    return points