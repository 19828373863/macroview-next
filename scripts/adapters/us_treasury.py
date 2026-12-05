"""US Treasury Fiscal Data v2 API adapter (no API key required)."""
from typing import Any, Dict, List, Tuple

from .http_client import get_json

BASE_URL = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2"


def fetch_us_treasury(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    endpoint = str(upstream["endpoint"]).lstrip("/")
    date_col = str(upstream["date_col"])
    value_col = str(upstream["value_col"])
    scale = float(upstream.get("scale", 1.0))

    url = f"{BASE_URL}/{endpoint}"
    payload = get_json(
        url,
        params={
            "sort": f"-{date_col}",
            "page[size]": 5000,
            "fields": f"{date_col},{value_col}",
        },
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )
    rows = payload.get("data") or []
    points: List[Tuple[Any, Any]] = []
    for row in rows:
        raw_val = row.get(value_col)
        if raw_val in (None, "", "null"):
            continue
        try:
            scaled = float(raw_val) * scale
        except (TypeError, ValueError):
            continue
        points.append((row.get(date_col), scaled))
    return points
