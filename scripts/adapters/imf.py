"""IMF World Economic Outlook (WEO) bulk adapter via DBnomics (no API key required)."""
import json
import math
import re
from typing import Any, Dict, Optional, Tuple

from .http_client import get_json

DBNOMICS_BASE = "https://api.db.nomics.world/v22"
DEFAULT_WEO_DATASET = "WEO:2025-04"
_WEO_CODE_RE = re.compile(r"WEO:\d{4}-\d{2}")


def discover_latest_weo_dataset(timeout: int = 20) -> str:
    """Query DBnomics IMF provider catalog for the newest WEO:YYYY-MM vintage."""
    try:
        payload = get_json(
            f"{DBNOMICS_BASE}/providers/IMF",
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=False,
        )
        vintages = sorted(set(_WEO_CODE_RE.findall(json.dumps(payload))))
        if vintages:
            return vintages[-1]
    except Exception:
        pass
    return DEFAULT_WEO_DATASET


def parse_imf_weo_response(
    payload: Any, start_year: int = 1980
) -> Tuple[int, Dict[str, Dict[int, float]]]:
    """Parse DBnomics IMF WEO series list -> (num_found, {ISO3: {year: value}})."""
    if not isinstance(payload, dict):
        raise ValueError("Unexpected DBnomics IMF WEO response format")
    series_block = payload.get("series") or {}
    docs = series_block.get("docs") or []
    num_found = int(series_block.get("num_found") or len(docs))

    by_iso3: Dict[str, Dict[int, float]] = {}
    for doc in docs:
        if not isinstance(doc, dict):
            continue
        series_code = str(doc.get("series_code") or "").strip()
        iso3 = series_code.split(".")[0].upper()
        if len(iso3) != 3 or not iso3.isalpha():
            continue
        periods = doc.get("period") or []
        values = doc.get("value") or []
        year_map: Dict[int, float] = {}
        for p, v in zip(periods, values):
            p_str = str(p).strip()
            if not p_str.isdigit() or v in (None, "", "NA"):
                continue
            year = int(p_str)
            if year < start_year:
                continue
            try:
                num = float(v)
            except (TypeError, ValueError):
                continue
            if math.isfinite(num):
                year_map[year] = num
        if year_map:
            by_iso3[iso3] = year_map
    return num_found, by_iso3


def fetch_imf_weo_indicator(
    subject: str = "GGXWDG_NGDP",
    dataset: Optional[str] = None,
    start_year: int = 1980,
    timeout: int = 30,
) -> Tuple[str, Dict[str, Dict[int, float]]]:
    """Fetch an IMF WEO cross-country indicator across all economies via DBnomics."""
    resolved = dataset or discover_latest_weo_dataset(timeout=timeout)
    dims_json = json.dumps({"weo-subject": [subject]}, separators=(",", ":"))
    merged: Dict[str, Dict[int, float]] = {}
    offset = 0
    limit = 300

    while True:
        payload = get_json(
            f"{DBNOMICS_BASE}/series/IMF/{resolved}",
            params={
                "dimensions": dims_json,
                "observations": "1",
                "limit": limit,
                "offset": offset,
            },
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=False,
        )
        num_found, batch = parse_imf_weo_response(payload, start_year=start_year)
        for iso3, ys in batch.items():
            merged.setdefault(iso3, {}).update(ys)
        offset += limit
        if offset >= num_found or not batch:
            break

    return resolved, merged
