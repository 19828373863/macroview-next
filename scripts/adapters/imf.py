"""IMF World Economic Outlook (WEO) bulk adapter: direct DataMapper API with DBnomics fallback."""
import json
import math
import re
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from .http_client import get_json

DATAMAPPER_BASE = "https://www.imf.org/external/datamapper/api/v1"
DBNOMICS_BASE = "https://api.db.nomics.world/v22"
DEFAULT_WEO_DATASET = "WEO:2025-04"
_WEO_CODE_RE = re.compile(r"WEO:\d{4}-\d{2}")


def parse_imf_datamapper_response(
    payload: Any,
    subject: str,
    start_year: int = 1980,
    end_year: Optional[int] = None,
) -> Dict[str, Dict[int, float]]:
    """Parse IMF DataMapper JSON -> {ISO3: {year: value}}."""
    if not isinstance(payload, dict):
        raise ValueError("Unexpected IMF DataMapper response format")
    values_root = payload.get("values") or {}
    subj_map = values_root.get(subject) or {}
    by_iso3: Dict[str, Dict[int, float]] = {}
    for raw_iso, year_dict in subj_map.items():
        iso3 = str(raw_iso).strip().upper()
        if len(iso3) != 3 or not iso3.isalpha() or not isinstance(year_dict, dict):
            continue
        year_map: Dict[int, float] = {}
        for y_str, raw_val in year_dict.items():
            if not str(y_str).isdigit() or raw_val in (None, "", "NA"):
                continue
            year = int(y_str)
            if year < start_year or (end_year is not None and year > end_year):
                continue
            try:
                num = float(raw_val)
            except (TypeError, ValueError):
                continue
            if math.isfinite(num):
                year_map[year] = num
        if year_map:
            by_iso3[iso3] = year_map
    return by_iso3


def fetch_imf_datamapper_indicator(
    subject: str,
    start_year: int = 1980,
    end_year: Optional[int] = None,
    timeout: int = 25,
) -> Tuple[str, Dict[str, Dict[int, float]]]:
    """Fetch an IMF WEO indicator directly from IMF DataMapper API (all economies in 1 call)."""
    cap_year = end_year if end_year is not None else datetime.now(timezone.utc).year
    payload = get_json(
        f"{DATAMAPPER_BASE}/{subject}",
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )
    by_iso3 = parse_imf_datamapper_response(
        payload, subject=subject, start_year=start_year, end_year=cap_year
    )
    if not by_iso3:
        raise RuntimeError(f"IMF DataMapper returned empty series for {subject}")
    return f"IMF-WEO-DataMapper({cap_year})", by_iso3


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
    end_year: Optional[int] = None,
    timeout: int = 30,
) -> Tuple[str, Dict[str, Dict[int, float]]]:
    """Fetch an IMF WEO cross-country indicator: direct DataMapper first, DBnomics fallback."""
    if not dataset:
        try:
            return fetch_imf_datamapper_indicator(
                subject=subject,
                start_year=start_year,
                end_year=end_year,
                timeout=timeout,
            )
        except Exception:
            pass

    resolved = dataset or discover_latest_weo_dataset(timeout=timeout)
    dims_json = json.dumps({"weo-subject": [subject]}, separators=(",", ":"))
    merged: Dict[str, Dict[int, float]] = {}
    offset = 0
    limit = 300
    cap_year = end_year if end_year is not None else datetime.now(timezone.utc).year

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
            filtered = {y: v for y, v in ys.items() if y <= cap_year}
            if filtered:
                merged.setdefault(iso3, {}).update(filtered)
        offset += limit
        if offset >= num_found or not batch:
            break

    return resolved, merged
