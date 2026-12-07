#!/usr/bin/env python3
"""Build data/cn_rates_curves.json: ChinaBond 14-curve term structure snapshots + PBOC monthly liquidity tables."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import median
import sys
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from adapters.chinabond import _match_tenor, fetch_curve_history
from adapters.pboc import _fetch_rate_tables, fetch_pboc_liquidity_monthly
from validator import atomic_write_json

TENORS: List[Dict[str, Any]] = [
    {"label": "1M", "years": 0.08},
    {"label": "3M", "years": 0.25},
    {"label": "6M", "years": 0.5},
    {"label": "1Y", "years": 1.0},
    {"label": "3Y", "years": 3.0},
    {"label": "5Y", "years": 5.0},
    {"label": "7Y", "years": 7.0},
    {"label": "10Y", "years": 10.0},
    {"label": "20Y", "years": 20.0},
    {"label": "30Y", "years": 30.0},
    {"label": "50Y", "years": 50.0},
]

CURVE_META: List[Dict[str, str]] = [
    {"key": "cgb", "name": "中债国债", "category": "利率债"},
    {"key": "cdb", "name": "中债国开债", "category": "利率债"},
    {"key": "lgb", "name": "地方政府债", "category": "利率债"},
    {"key": "ncd_aaa", "name": "同业存单 AAA", "category": "同业存单"},
    {"key": "ncd_aap", "name": "同业存单 AA+", "category": "同业存单"},
    {"key": "mtn_aaa", "name": "中短期票据 AAA", "category": "信用债"},
    {"key": "mtn_aap", "name": "中短期票据 AA+", "category": "信用债"},
    {"key": "mtn_aa", "name": "中短期票据 AA", "category": "信用债"},
    {"key": "mtn_aam", "name": "中短期票据 AA-", "category": "信用债"},
    {"key": "lgfv_aaa", "name": "城投债 AAA", "category": "城投债"},
    {"key": "lgfv_aap", "name": "城投债 AA+", "category": "城投债"},
    {"key": "lgfv_aa", "name": "城投债 AA", "category": "城投债"},
    {"key": "tier2_aaam", "name": "二级资本债 AAA-", "category": "金融债"},
    {"key": "tier2_aap", "name": "二级资本债 AA+", "category": "金融债"},
]

HORIZONS = [
    ("latest", 0),
    ("d_1w", 7),
    ("d_1m", 30),
    ("d_3m", 90),
    ("d_1y", 365),
    ("d_3y", 1095),
]


def _pick_nearest_on_or_before(sorted_dates: List[str], target_iso: str) -> Optional[str]:
    chosen: Optional[str] = None
    for d in sorted_dates:
        if d <= target_iso:
            chosen = d
        else:
            break
    return chosen


def _extract_curve_row(day_map: Optional[Dict[float, float]]) -> List[Optional[float]]:
    if not day_map:
        return [None] * len(TENORS)
    row: List[Optional[float]] = []
    for t in TENORS:
        v = _match_tenor(day_map, float(t["years"]))
        row.append(round(v, 4) if v is not None else None)
    return row


def build_curve_entry(meta: Dict[str, str], history: Dict[str, Dict[float, float]]) -> Dict[str, Any]:
    dates = sorted(history.keys())
    if not dates:
        raise RuntimeError(f"Empty ChinaBond history for {meta['key']}")
    latest_d = dates[-1]
    latest_dt = datetime.strptime(latest_d, "%Y-%m-%d").date()

    snapshots: Dict[str, List[Optional[float]]] = {}
    snapshot_dates: Dict[str, Optional[str]] = {}
    for h_key, days_back in HORIZONS:
        target = (latest_dt - timedelta(days=days_back)).strftime("%Y-%m-%d")
        matched = latest_d if days_back == 0 else _pick_nearest_on_or_before(dates, target)
        snapshot_dates[h_key] = matched
        snapshots[h_key] = _extract_curve_row(history.get(matched) if matched else None)

    cutoff_5y = (latest_dt - timedelta(days=365 * 5)).strftime("%Y-%m-%d")
    recent_dates = [d for d in dates if d >= cutoff_5y]
    r_min: List[Optional[float]] = []
    r_med: List[Optional[float]] = []
    r_max: List[Optional[float]] = []
    for t in TENORS:
        ty = float(t["years"])
        vals = [v for d in recent_dates if (v := _match_tenor(history[d], ty)) is not None]
        if vals:
            r_min.append(round(min(vals), 4))
            r_med.append(round(float(median(vals)), 4))
            r_max.append(round(max(vals), 4))
        else:
            r_min.append(None)
            r_med.append(None)
            r_max.append(None)

    return {
        "key": meta["key"],
        "name": meta["name"],
        "category": meta["category"],
        "latest_date": latest_d,
        "count_days": len(dates),
        "snapshot_dates": snapshot_dates,
        "snapshots": snapshots,
        "range_5y": {"min": r_min, "median": r_med, "max": r_max},
    }


def build_cn_rates_curves(start_year: int = 2021, timeout: int = 25) -> Dict[str, Any]:
    end_year = date.today().year

    def _one(meta: Dict[str, str]) -> Dict[str, Any]:
        hist = fetch_curve_history(meta["key"], start_year=start_year, end_year=end_year, timeout=timeout)
        return build_curve_entry(meta, hist)

    with ThreadPoolExecutor(max_workers=4) as ex:
        curves = list(ex.map(_one, CURVE_META))

    liquidity_monthly = fetch_pboc_liquidity_monthly(timeout=timeout)
    rate_tables = _fetch_rate_tables(timeout=timeout)
    slf_latest = sorted(rate_tables.get("slf") or [], key=lambda r: r.get("date", ""))[-1:] or []
    reloan_latest = sorted(rate_tables.get("reloan") or [], key=lambda r: r.get("date", ""))[-1:] or []

    latest_date = max((c["latest_date"] for c in curves), default="")
    return {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "latest_date": latest_date,
        "source": "中国人民银行 · 全国银行间同业拆借中心 · 中央国债登记结算有限责任公司",
        "tenors": TENORS,
        "curves": curves,
        "pboc_liquidity_monthly": list(reversed(liquidity_monthly)),
        "pboc_rate_tables": {
            "slf_latest": slf_latest[0] if slf_latest else {},
            "reloan_latest": reloan_latest[0] if reloan_latest else {},
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build China interest rate curves & PBOC liquidity package.")
    parser.add_argument("--start-year", type=int, default=2021, help="Earliest year for 5Y curve stats")
    parser.add_argument("--timeout", type=int, default=25, help="HTTP timeout in seconds")
    parser.add_argument("--out", default=str(ROOT_DIR / "data" / "cn_rates_curves.json"), help="Output JSON path")
    args = parser.parse_args()

    payload = build_cn_rates_curves(start_year=args.start_year, timeout=args.timeout)
    out_path = Path(args.out)
    atomic_write_json(out_path, payload)
    print(
        f"[OK] Wrote {out_path.relative_to(ROOT_DIR)} "
        f"(curves={len(payload['curves'])}, latest={payload['latest_date']}, "
        f"pboc_months={len(payload['pboc_liquidity_monthly'])}, bytes={out_path.stat().st_size})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
