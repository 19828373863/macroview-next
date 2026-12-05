"""World Bank Open Data API v2 adapter (no API key required, CC BY 4.0)."""
from typing import Any, Dict, List, Optional, Tuple

from .http_client import get_json

BASE_URL = "https://api.worldbank.org/v2"


def parse_wb_countries_response(payload: Any) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Parse a World Bank v2 countries response [meta, rows], filtering aggregates."""
    if not isinstance(payload, list) or len(payload) < 2:
        raise ValueError("Unexpected World Bank countries response format")
    meta = payload[0] if isinstance(payload[0], dict) else {}
    raw_rows = payload[1] if isinstance(payload[1], list) else []

    countries: List[Dict[str, Any]] = []
    for row in raw_rows:
        if not isinstance(row, dict):
            continue
        iso3 = str(row.get("id") or "").strip().upper()
        region = row.get("region") or {}
        region_id = str(region.get("id") or "").strip().upper()
        if not iso3 or len(iso3) != 3 or region_id in ("", "NA"):
            continue
        countries.append(
            {
                "iso3": iso3,
                "iso2": str(row.get("iso2Code") or "").strip().upper(),
                "name_en": str(row.get("name") or "").strip(),
                "region_id": region_id,
                "region": str(region.get("value") or "").strip(),
                "income_level": str((row.get("incomeLevel") or {}).get("value") or "").strip(),
            }
        )
    return meta, countries


def parse_wb_indicator_response(payload: Any) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Parse a World Bank v2 indicator response [meta, rows], returning numeric observations."""
    if not isinstance(payload, list) or len(payload) < 2:
        raise ValueError("Unexpected World Bank indicator response format")
    meta = payload[0] if isinstance(payload[0], dict) else {}
    raw_rows = payload[1] if isinstance(payload[1], list) else []

    observations: List[Dict[str, Any]] = []
    for row in raw_rows:
        if not isinstance(row, dict):
            continue
        iso3 = str(row.get("countryiso3code") or "").strip().upper()
        raw_year = row.get("date")
        raw_val = row.get("value")
        if not iso3 or len(iso3) != 3 or raw_val is None or raw_year in (None, ""):
            continue
        try:
            year = int(str(raw_year)[:4])
            val = float(raw_val)
        except (TypeError, ValueError):
            continue
        observations.append({"iso3": iso3, "year": year, "value": val})
    return meta, observations


def fetch_wb_countries(timeout: int = 25, per_page: int = 400) -> Dict[str, Dict[str, Any]]:
    """Fetch all sovereign/territory metadata from World Bank API, excluding aggregates."""
    countries_by_iso3: Dict[str, Dict[str, Any]] = {}
    page = 1
    while True:
        payload = get_json(
            f"{BASE_URL}/country",
            params={"format": "json", "per_page": per_page, "page": page},
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        meta, rows = parse_wb_countries_response(payload)
        for c in rows:
            countries_by_iso3[c["iso3"]] = c
        pages = int(meta.get("pages") or 1)
        if page >= pages:
            break
        page += 1
    return countries_by_iso3


def fetch_wb_indicator(
    indicator_code: str,
    start_year: int = 1980,
    end_year: Optional[int] = None,
    timeout: int = 30,
    per_page: int = 20000,
) -> Dict[str, Dict[int, float]]:
    """Fetch a World Bank indicator for all countries across pages -> {iso3: {year: value}}."""
    date_range = f"{start_year}:{end_year}" if end_year else f"{start_year}:2030"
    series_by_iso3: Dict[str, Dict[int, float]] = {}
    page = 1
    while True:
        payload = get_json(
            f"{BASE_URL}/country/all/indicator/{indicator_code}",
            params={
                "format": "json",
                "date": date_range,
                "per_page": per_page,
                "page": page,
            },
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        meta, obs_list = parse_wb_indicator_response(payload)
        for obs in obs_list:
            series_by_iso3.setdefault(obs["iso3"], {})[obs["year"]] = obs["value"]
        pages = int(meta.get("pages") or 1)
        if page >= pages:
            break
        page += 1
    return series_by_iso3
