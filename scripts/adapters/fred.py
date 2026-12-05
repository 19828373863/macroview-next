"""FRED adapter supporting public CSV, JSON API (with copyright check), scale, transforms, and USREC."""
import csv
import io
import os
from typing import Any, Dict, List, Optional, Tuple

from .http_client import get_json, get_text

FRED_CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
FRED_API_URL = "https://api.stlouisfed.org/fred/series/observations"
FRED_SERIES_META_URL = "https://api.stlouisfed.org/fred/series"

KNOWN_RECESSION_LABELS = {
    "1990": "1990 衰退",
    "2001": "2001 互联网泡沫",
    "2007": "2008 金融危机",
    "2020": "2020 疫情衰退",
}


def _apply_yoy_pct(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    by_ym: Dict[str, float] = {}
    for d, v in points:
        by_ym[d[:7]] = v

    out: List[Tuple[str, float]] = []
    for d, v in sorted(points, key=lambda x: x[0]):
        year = int(d[:4])
        prev_key = f"{year - 1:04d}-{d[5:7]}"
        prev_val = by_ym.get(prev_key)
        if prev_val is not None and prev_val != 0:
            yoy = ((v / prev_val) - 1.0) * 100.0
            out.append((d, yoy))
    return out


def _apply_mom_diff(points: List[Tuple[str, float]]) -> List[Tuple[str, float]]:
    ordered = sorted(points, key=lambda x: x[0])
    out: List[Tuple[str, float]] = []
    for idx in range(1, len(ordered)):
        d, v = ordered[idx]
        _, prev_v = ordered[idx - 1]
        out.append((d, v - prev_v))
    return out


def _check_fred_copyright(series_id: str, api_key: str, timeout: int = 20) -> None:
    meta = get_json(
        FRED_SERIES_META_URL,
        params={"series_id": series_id, "api_key": api_key, "file_type": "json"},
        timeout=timeout,
        curl_fallback=True,
        prefer_curl=True,
    )
    seriess = meta.get("seriess") or []
    if not seriess:
        return
    notes = str(seriess[0].get("notes") or "").lower()
    if "copyright" in notes and "public domain" not in notes:
        raise PermissionError(f"FRED series {series_id} contains third-party copyright restrictions")


def _fetch_fred_raw(series_id: str, timeout: int = 25) -> List[Tuple[str, float]]:
    api_key = os.environ.get("FRED_API_KEY", "").strip()
    raw_points: List[Tuple[str, float]] = []

    if api_key:
        _check_fred_copyright(series_id, api_key, timeout=timeout)
        payload = get_json(
            FRED_API_URL,
            params={"series_id": series_id, "api_key": api_key, "file_type": "json"},
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        for obs in payload.get("observations") or []:
            val = obs.get("value")
            if val in (None, "", "."):
                continue
            raw_points.append((str(obs["date"]), float(val)))
    else:
        csv_text = get_text(
            FRED_CSV_URL,
            params={"id": series_id},
            timeout=timeout,
            curl_fallback=True,
            prefer_curl=True,
        )
        reader = csv.reader(io.StringIO(csv_text))
        next(reader, None)  # skip header
        for row in reader:
            if len(row) < 2 or row[1] in ("", "."):
                continue
            try:
                raw_points.append((row[0].strip(), float(row[1])))
            except ValueError:
                continue

    return raw_points


def fetch_fred(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    series_id = str(upstream["series_id"])
    scale = float(upstream.get("scale", 1.0))
    raw_points = _fetch_fred_raw(series_id, timeout=timeout)
    if scale != 1.0:
        raw_points = [(d, v * scale) for d, v in raw_points]
    transform = upstream.get("transform")
    if transform == "yoy_pct":
        return _apply_yoy_pct(raw_points)
    if transform == "mom_diff":
        return _apply_mom_diff(raw_points)
    return raw_points


def merge_usrec_recessions(
    points: List[Tuple[str, float]], min_year: int = 1990
) -> List[Dict[str, str]]:
    ordered = sorted(points, key=lambda x: x[0])
    recessions: List[Dict[str, str]] = []
    start: Optional[str] = None
    last_active: Optional[str] = None

    for date_str, val in ordered:
        if len(date_str) < 4:
            continue
        try:
            year = int(date_str[:4])
        except ValueError:
            continue
        if year < min_year:
            continue

        is_rec = round(float(val)) == 1
        if is_rec:
            if start is None:
                start = date_str
            last_active = date_str
        elif start is not None and last_active is not None:
            label = KNOWN_RECESSION_LABELS.get(start[:4], f"{start[:4]} 衰退")
            recessions.append({"start": start, "end": last_active, "label": label})
            start = None
            last_active = None

    if start is not None and last_active is not None:
        label = KNOWN_RECESSION_LABELS.get(start[:4], f"{start[:4]} 衰退")
        recessions.append({"start": start, "end": last_active, "label": label})

    return recessions


def fetch_us_recessions(timeout: int = 20, min_year: int = 1990) -> List[Dict[str, str]]:
    raw_points = _fetch_fred_raw("USREC", timeout=timeout)
    recessions = merge_usrec_recessions(raw_points, min_year=min_year)
    if not recessions:
        raise ValueError("USREC produced empty recession list")
    return recessions
