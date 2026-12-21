"""Shared parsing helpers for the official free macro data adapters.

The helpers here are deliberately small and dependency-free so the Eurostat
JSON-stat and OECD SDMX adapters can share one implementation of transport,
numeric coercion and period normalisation.
"""
from datetime import date
import math
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .http_client import get_json

_QUARTER_END_MONTH = {1: "03", 2: "06", 3: "09", 4: "12"}


def http_get_json(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = 25,
) -> Any:
    """Fetch and decode JSON with the shared retry/curl fallback policy."""
    return get_json(
        url,
        params=params,
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )


def to_float(raw: Any) -> Optional[float]:
    """Coerce a raw cell to a finite float, or return ``None``."""
    if raw is None:
        return None
    text = str(raw).strip().replace(",", "")
    if not text or text.lower() in ("nan", "null", "none", "na", "n/a", ":"):
        return None
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def normalize_date(raw: Any) -> Optional[str]:
    """Normalise Eurostat/OECD period strings to ``YYYY-MM-DD``.

    * ``YYYY-MM-DD`` is validated and kept.
    * ``YYYY-MM`` becomes ``YYYY-MM-01``.
    * ``YYYY-Qn`` / ``YYYYQn`` becomes the first day of the quarter's final
      month (``YYYY-03/06/09/12-01``).
    * ``YYYY`` becomes ``YYYY-01-01``.
    """
    text = str(raw or "").strip()
    if not text:
        return None

    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text).isoformat()
        except ValueError:
            return None

    match = re.fullmatch(r"(\d{4})-(\d{2})", text)
    if match:
        year, month = match.groups()
        try:
            return date.fromisoformat(f"{year}-{month}-01").isoformat()
        except ValueError:
            return None

    match = re.fullmatch(r"(\d{4})-?[Qq]([1-4])", text)
    if match:
        year, quarter = match.groups()
        return f"{year}-{_QUARTER_END_MONTH[int(quarter)]}-01"

    match = re.fullmatch(r"(\d{4})", text)
    if match:
        return f"{match.group(1)}-01-01"

    return None


def merge_points(
    existing_points: Sequence[Sequence[Any]],
    fresh_points: Sequence[Tuple[str, float]],
) -> List[Tuple[str, float]]:
    """Overlay fresh observations on local history and sort by date."""
    by_date: Dict[str, float] = {}
    for item in existing_points:
        if len(item) < 2:
            continue
        d = normalize_date(item[0])
        if d is None:
            continue
        value = to_float(item[1])
        if value is None:
            continue
        by_date[d] = value
    for d, value in fresh_points:
        by_date[d] = value
    return [(d, by_date[d]) for d in sorted(by_date)]