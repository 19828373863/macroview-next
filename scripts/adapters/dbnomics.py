"""DBnomics v22 public API adapter (no API key required) with scale, invert, and transforms."""
from typing import Any, Dict, List, Tuple

from .http_client import get_json

BASE_URL = "https://api.db.nomics.world/v22/series"


def _apply_yoy_pct(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    by_ym: Dict[str, float] = {str(d)[:7]: v for d, v in points if len(str(d)) >= 7}
    out: List[Tuple[str, float]] = []
    for d, v in sorted(points, key=lambda x: str(x[0])):
        ds = str(d)
        if len(ds) < 7 or ds[4] != "-":
            continue
        prev_key = f"{int(ds[:4]) - 1:04d}-{ds[5:7]}"
        prev_val = by_ym.get(prev_key)
        if prev_val is not None and prev_val != 0:
            out.append((ds, ((v / prev_val) - 1.0) * 100.0))
    return out


def _apply_mom_diff(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    ordered = sorted(points, key=lambda x: str(x[0]))
    return [(str(ordered[i][0]), ordered[i][1] - ordered[i - 1][1]) for i in range(1, len(ordered))]


def fetch_dbnomics(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    provider = str(upstream["provider"]).strip()
    dataset = str(upstream["dataset"]).strip()
    series = str(upstream["series"]).strip()
    scale = float(upstream.get("scale", 1.0))
    invert = bool(upstream.get("invert", False))
    min_date = str(upstream.get("min_date") or "").strip()
    transform = str(upstream.get("transform") or "").strip().lower()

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
    points: List[Tuple[str, float]] = []
    for p, v in zip(periods, values):
        if v is None or v == "NA":
            continue
        ps = str(p).strip()
        if min_date and ps[: len(min_date)] < min_date:
            continue
        try:
            num = float(v)
            if invert:
                if num == 0:
                    continue
                num = 1.0 / num
            if scale != 1.0:
                num = num * scale
        except (TypeError, ValueError):
            continue
        points.append((ps, num))

    if transform == "yoy_pct":
        return _apply_yoy_pct(points)
    if transform == "mom_diff":
        return _apply_mom_diff(points)
    return points
