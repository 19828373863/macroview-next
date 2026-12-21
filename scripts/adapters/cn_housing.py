"""Derived time-series adapter from official NBS 70-city monthly housing panel (data/cn_cities_house.json).

Computes empirical diffusion indices (% of 70 cities with MoM > 100) and Tier-1/2/3 equal-weighted
price index series with zero extra network requests.
"""
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_PANEL_PATH = ROOT_DIR / "data" / "cn_cities_house.json"

_PANEL_CACHE: Optional[Dict[str, Any]] = None


def _load_panel(panel_path: Path = DEFAULT_PANEL_PATH) -> Dict[str, Any]:
    global _PANEL_CACHE
    if _PANEL_CACHE is not None and panel_path == DEFAULT_PANEL_PATH:
        return _PANEL_CACHE
    if not panel_path.exists():
        raise FileNotFoundError(f"Missing 70-city housing dataset: {panel_path}")
    data = json.loads(panel_path.read_text(encoding="utf-8"))
    if panel_path == DEFAULT_PANEL_PATH:
        _PANEL_CACHE = data
    return data


def fetch_cn_housing(upstream: Dict[str, Any], timeout: int = 10) -> List[Tuple[str, float]]:
    del timeout
    metric = str(upstream["metric"]).strip()
    tier_filter = str(upstream.get("tier") or "ALL").strip()
    mode = str(upstream.get("mode") or "mean").strip().lower()  # mean | up_pct | flat_or_up_pct
    threshold = float(upstream.get("threshold", 100.0))

    series_key_map = {
        "new_yoy": "new_yoy_series",
        "new_mom": "new_mom_series",
        "sec_yoy": "sec_yoy_series",
        "sec_mom": "sec_mom_series",
    }
    if metric not in series_key_map:
        raise ValueError(f"Unsupported cn_housing metric: {metric}")
    s_key = series_key_map[metric]

    panel = _load_panel()
    dates: List[str] = panel.get("dates") or []
    cities: List[Dict[str, Any]] = panel.get("cities") or []
    if tier_filter and tier_filter != "ALL":
        cities = [c for c in cities if str(c.get("tier") or "") == tier_filter]
    if not dates or not cities:
        raise ValueError(f"No cities matched tier={tier_filter} in cn_cities_house.json")

    points: List[Tuple[str, float]] = []
    for idx, dt in enumerate(dates):
        vals: List[float] = []
        for c in cities:
            arr = c.get(s_key) or []
            if idx < len(arr) and arr[idx] is not None:
                try:
                    vals.append(float(arr[idx]))
                except (TypeError, ValueError):
                    pass
        if not vals:
            continue
        if mode == "up_pct":
            up_n = sum(1 for v in vals if v > threshold)
            points.append((dt, round(up_n * 100.0 / len(vals), 2)))
        elif mode == "flat_or_up_pct":
            up_n = sum(1 for v in vals if v >= threshold)
            points.append((dt, round(up_n * 100.0 / len(vals), 2)))
        else:
            points.append((dt, round(sum(vals) / len(vals), 3)))

    return points
