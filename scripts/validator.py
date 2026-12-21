"""Data quality gates, ISO date normalization (D/W/M/Q/Y), SLA freshness, compact series codec, and atomic JSON writes."""
import json
import math
import os
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

Point = Tuple[str, float]
COMPACT_SERIES_FMT = "compact-v1"

_DATE_RE = re.compile(r"^(\d{4})-(\d{2})(?:-(\d{2}))?")
_YEAR_RE = re.compile(r"^(\d{4})$")
_QUARTER_RE = re.compile(r"^(\d{4})-?Q([1-4])$", re.IGNORECASE)
_Q_MONTH = {"1": "03", "2": "06", "3": "09", "4": "12"}

FRESHNESS_SLA_DAYS: Dict[str, Tuple[int, int]] = {
    # freq: (fresh_max_days, warn_max_days); > warn_max_days => stale
    # M and Q account for start-of-period date stamping (e.g. Q3 stamped YYYY-07-01) + normal release lags.
    "D": (14, 28),
    "W": (21, 40),
    "M": (105, 150),
    "Q": (185, 270),
    "Y": (450, 750),
}


def normalize_date(raw: Any, freq: str) -> Optional[str]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None

    qm = _QUARTER_RE.match(s)
    if qm:
        return f"{qm.group(1)}-{_Q_MONTH[qm.group(2)]}-01"

    ym = _YEAR_RE.match(s)
    if ym and freq == "Y":
        return f"{ym.group(1)}-01-01"

    m = _DATE_RE.match(s)
    if not m:
        return None
    year, month, day = m.group(1), m.group(2), m.group(3) or "01"
    if freq in ("M", "Q"):
        day = "01"
    elif freq == "Y":
        month, day = "01", "01"
    iso = f"{year}-{month}-{day}"
    try:
        date.fromisoformat(iso)
    except ValueError:
        return None
    return iso


def evaluate_freshness(
    latest_date: str,
    freq: str,
    today: Optional[date] = None,
    warn_days: Optional[int] = None,
    stale_days: Optional[int] = None,
) -> Tuple[int, str]:
    ref_today = today or datetime.utcnow().date()
    try:
        dt = date.fromisoformat(str(latest_date)[:10])
    except ValueError:
        return (9999, "stale")
    lag_days = max(0, (ref_today - dt).days)
    default_fresh, default_warn = FRESHNESS_SLA_DAYS.get(freq, (105, 150))
    fresh_max = int(warn_days) if warn_days is not None else default_fresh
    warn_max = int(stale_days) if stale_days is not None else default_warn
    if lag_days <= fresh_max:
        return (lag_days, "fresh")
    if lag_days <= warn_max:
        return (lag_days, "warn")
    return (lag_days, "stale")


def clean_and_validate_points(
    raw_points: Sequence[Sequence[Any]],
    freq: str,
    existing_count: int = 0,
    min_points: int = 3,
    max_drop_ratio: float = 0.20,
) -> List[List[Any]]:
    dedup: Dict[str, float] = {}
    for item in raw_points:
        if len(item) < 2:
            continue
        raw_date, raw_val = item[0], item[1]
        iso_date = normalize_date(raw_date, freq)
        if not iso_date or raw_val is None or raw_val == "":
            continue
        try:
            num = float(raw_val)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(num):
            continue
        dedup[iso_date] = round(num, 6)

    if len(dedup) < min_points:
        raise ValueError(f"Too few valid points: {len(dedup)} < {min_points}")

    if existing_count > 0:
        min_allowed = int(math.floor(existing_count * (1.0 - max_drop_ratio)))
        if len(dedup) < min_allowed:
            raise ValueError(
                f"Point count dropped >{int(max_drop_ratio * 100)}%: "
                f"new={len(dedup)} vs existing={existing_count}"
            )

    sorted_dates = sorted(dedup.keys())
    return [[d, dedup[d]] for d in sorted_dates]


def merge_incremental_points(
    existing_points: Optional[Sequence[Sequence[Any]]],
    fresh_points: Sequence[Sequence[Any]],
    freq: str,
) -> List[Tuple[str, float]]:
    """Merge incremental or tail-fallback observations onto existing points.
    Fresh observations overwrite overlapping dates to capture statistical revisions.
    """
    by_date: Dict[str, float] = {}
    for item in existing_points or []:
        if len(item) < 2:
            continue
        iso_d = normalize_date(item[0], freq)
        if not iso_d:
            continue
        try:
            val = float(item[1])
        except (TypeError, ValueError):
            continue
        if math.isfinite(val):
            by_date[iso_d] = round(val, 6)

    fresh_valid = 0
    for item in fresh_points:
        if len(item) < 2:
            continue
        iso_d = normalize_date(item[0], freq)
        if not iso_d or item[1] is None or item[1] == "":
            continue
        try:
            val = float(item[1])
        except (TypeError, ValueError):
            continue
        if math.isfinite(val):
            by_date[iso_d] = round(val, 6)
            fresh_valid += 1

    if fresh_valid == 0:
        raise ValueError("Incremental fetch returned 0 valid observations")

    return [(d, by_date[d]) for d in sorted(by_date.keys())]


def encode_compact_series(meta: Dict[str, Any], points: Sequence[Sequence[Any]]) -> Dict[str, Any]:
    """Encode time series in lossless compact-v1 format (start_date + ordinal day deltas + values)."""
    if not points:
        return {
            "fmt": COMPACT_SERIES_FMT,
            "id": meta["id"],
            "updated_at": meta["updated_at"],
            "freq": meta["freq"],
            "unit": meta["unit"],
            "source": meta["source"],
            "desc": meta.get("desc", ""),
            "start_date": "",
            "deltas": [],
            "values": [],
        }

    start_str = str(points[0][0])[:10]
    prev_ord = date.fromisoformat(start_str).toordinal()
    deltas: List[int] = []
    values: List[Any] = []
    for raw_d, raw_v in points:
        cur_ord = date.fromisoformat(str(raw_d)[:10]).toordinal()
        deltas.append(cur_ord - prev_ord)
        prev_ord = cur_ord
        fv = round(float(raw_v), 6)
        iv = int(fv)
        values.append(iv if fv == iv else fv)

    return {
        "fmt": COMPACT_SERIES_FMT,
        "id": meta["id"],
        "updated_at": meta["updated_at"],
        "freq": meta["freq"],
        "unit": meta["unit"],
        "source": meta["source"],
        "desc": meta.get("desc", ""),
        "start_date": start_str,
        "deltas": deltas,
        "values": values,
    }


def decode_series_points(payload: Optional[Dict[str, Any]]) -> List[List[Any]]:
    """Decode either compact-v1, columnar dates/values, or legacy points list into [[date, float], ...]."""
    if not isinstance(payload, dict):
        return []

    raw_pts = payload.get("points")
    if isinstance(raw_pts, list):
        out: List[List[Any]] = []
        for p in raw_pts:
            if isinstance(p, (list, tuple)) and len(p) >= 2 and p[0] and p[1] is not None:
                out.append([str(p[0])[:10], float(p[1])])
        return out

    if payload.get("fmt") == COMPACT_SERIES_FMT or (
        "start_date" in payload and "deltas" in payload and "values" in payload
    ):
        start_str = str(payload.get("start_date") or "")[:10]
        deltas = payload.get("deltas") or []
        values = payload.get("values") or []
        if not start_str or not deltas or len(deltas) != len(values):
            return []
        cur_ord = date.fromisoformat(start_str).toordinal()
        out_c: List[List[Any]] = []
        for dl, vl in zip(deltas, values):
            cur_ord += int(dl)
            out_c.append([date.fromordinal(cur_ord).isoformat(), float(vl)])
        return out_c

    if isinstance(payload.get("dates"), list) and isinstance(payload.get("values"), list):
        return [[str(d)[:10], float(v)] for d, v in zip(payload["dates"], payload["values"]) if d and v is not None]

    return []


def series_content_equal(
    existing_payload: Optional[Dict[str, Any]],
    meta: Dict[str, Any],
    new_points: Sequence[Sequence[Any]],
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> bool:
    """Return True if on-disk payload is already compact-v1 with identical metadata and observations."""
    if not isinstance(existing_payload, dict) or existing_payload.get("fmt") != COMPACT_SERIES_FMT:
        return False
    for k in ("id", "freq", "unit", "source"):
        if str(existing_payload.get(k) or "") != str(meta.get(k) or ""):
            return False
    if str(existing_payload.get("desc") or "") != str(meta.get("desc") or ""):
        return False
    old_pts = list(existing_points) if existing_points is not None else decode_series_points(existing_payload)
    if len(old_pts) != len(new_points):
        return False
    for (od, ov), (nd, nv) in zip(old_pts, new_points):
        if str(od) != str(nd) or round(float(ov), 6) != round(float(nv), 6):
            return False
    return True


def compute_change(points: Sequence[Sequence[Any]]) -> Optional[float]:
    if len(points) < 2:
        return None
    return round(float(points[-1][1]) - float(points[-2][1]), 4)


def compute_percentile_5y(points: Sequence[Sequence[Any]]) -> Optional[float]:
    if not points:
        return None
    latest_date, latest_val = str(points[-1][0]), float(points[-1][1])
    try:
        latest_dt = date.fromisoformat(latest_date[:10])
        try:
            cutoff_dt = latest_dt.replace(year=latest_dt.year - 5)
        except ValueError:
            cutoff_dt = latest_dt.replace(year=latest_dt.year - 5, day=28)
        cutoff_str = cutoff_dt.isoformat()
    except ValueError:
        cutoff_str = ""

    window_vals = [float(v) for d, v in points if not cutoff_str or str(d) >= cutoff_str]
    if not window_vals:
        return None
    if len(window_vals) == 1:
        return 50.0
    below = sum(1 for v in window_vals if v < latest_val)
    equal = sum(1 for v in window_vals if v == latest_val)
    rank = (below + 0.5 * (equal - 1)) / (len(window_vals) - 1)
    return round(max(0.0, min(100.0, rank * 100.0)), 1)


def compute_sparkline(points: Sequence[Sequence[Any]], max_points: int = 24) -> List[float]:
    if not points or max_points <= 0:
        return []
    n = len(points)
    if n <= max_points:
        return [round(float(v), 4) for _, v in points]
    if max_points == 1:
        return [round(float(points[-1][1]), 4)]
    indices = [round(i * (n - 1) / (max_points - 1)) for i in range(max_points)]
    return [round(float(points[idx][1]), 4) for idx in indices]


def atomic_write_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(f"{path.suffix}.tmp.{os.getpid()}")
    content = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    tmp_path.write_text(content, encoding="utf-8")
    os.replace(tmp_path, path)


def read_json_if_exists(path: Path) -> Optional[Dict[str, Any]]:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))
