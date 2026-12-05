"""Data quality gates, ISO date normalization (D/W/M/Q/Y), SLA freshness, and atomic JSON writes."""
import json
import math
import os
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

Point = Tuple[str, float]

_DATE_RE = re.compile(r"^(\d{4})-(\d{2})(?:-(\d{2}))?")
_YEAR_RE = re.compile(r"^(\d{4})$")
_QUARTER_RE = re.compile(r"^(\d{4})-?Q([1-4])$", re.IGNORECASE)
_Q_MONTH = {"1": "03", "2": "06", "3": "09", "4": "12"}

FRESHNESS_SLA_DAYS: Dict[str, Tuple[int, int]] = {
    # freq: (fresh_max_days, warn_max_days); > warn_max_days => stale
    "D": (14, 28),
    "W": (21, 40),
    "M": (70, 115),
    "Q": (150, 220),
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
    try:
        datetime.strptime(f"{year}-{month}-{day}", "%Y-%m-%d")
    except ValueError:
        return None
    return f"{year}-{month}-{day}"


def evaluate_freshness(
    latest_date: str,
    freq: str,
    today: Optional[date] = None,
    warn_days: Optional[int] = None,
    stale_days: Optional[int] = None,
) -> Tuple[int, str]:
    ref_today = today or datetime.utcnow().date()
    try:
        dt = datetime.strptime(str(latest_date)[:10], "%Y-%m-%d").date()
    except ValueError:
        return (9999, "stale")
    lag_days = max(0, (ref_today - dt).days)
    default_fresh, default_warn = FRESHNESS_SLA_DAYS.get(freq, (70, 115))
    fresh_max = int(warn_days) if warn_days is not None else default_fresh
    warn_max = int(stale_days) if stale_days is not None else default_warn
    if lag_days <= fresh_max:
        return (lag_days, "fresh")
    if lag_days <= warn_max:
        return (lag_days, "warn")
    return (lag_days, "stale")


def clean_and_validate_points(
    raw_points: List[Tuple[Any, Any]],
    freq: str,
    existing_count: int = 0,
    min_points: int = 3,
    max_drop_ratio: float = 0.20,
) -> List[List[Any]]:
    dedup: Dict[str, float] = {}
    for raw_date, raw_val in raw_points:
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


def compute_change(points: List[List[Any]]) -> Optional[float]:
    if len(points) < 2:
        return None
    return round(float(points[-1][1]) - float(points[-2][1]), 4)


def compute_percentile_5y(points: List[List[Any]]) -> Optional[float]:
    if not points:
        return None
    latest_date, latest_val = str(points[-1][0]), float(points[-1][1])
    try:
        latest_dt = datetime.strptime(latest_date, "%Y-%m-%d")
        try:
            cutoff_dt = latest_dt.replace(year=latest_dt.year - 5)
        except ValueError:
            cutoff_dt = latest_dt.replace(year=latest_dt.year - 5, day=28)
        cutoff_str = cutoff_dt.strftime("%Y-%m-%d")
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


def compute_sparkline(points: List[List[Any]], max_points: int = 24) -> List[float]:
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
