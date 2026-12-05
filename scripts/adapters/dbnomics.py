"""DBnomics v22 public API adapter (no API key required)."""
from typing import Any, Dict, List, Tuple

from .http_client import get_json

BASE_URL = "https://api.db.nomics.world/v22/series"


def fetch_dbnomics(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    provider = str(upstream["provider"])
    dataset = str(upstream["dataset"])
    series = str(upstream["series"])
    url = f"{BASE_URL}/{provider}/{dataset}/{series}"
    payload = get_json(
        url,
        params={"observations": 1},
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )
    docs = (payload.get("series") or {}).get("docs") or []
    if not docs:
        raise RuntimeError(f"DBnomics returned empty docs for {provider}/{dataset}/{series}")

    doc = docs[0]
    periods = doc.get("period") or []
    values = doc.get("value") or []
    points: List[Tuple[Any, Any]] = []
    for p, v in zip(periods, values):
        if v is None or v == "NA":
            continue
        points.append((p, v))
    return points
