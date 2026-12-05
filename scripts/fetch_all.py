#!/usr/bin/env python3
"""MacroView Next data pipeline: fetch, validate, and atomically write static JSON."""
import argparse
import inspect
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Set

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapters import ADAPTERS
from adapters.fred import fetch_us_recessions
from config_loader import load_indicators_config
from validator import (
    atomic_write_json,
    clean_and_validate_points,
    compute_change,
    compute_percentile_5y,
    compute_sparkline,
    read_json_if_exists,
)

US_RECESSIONS = [
    {"start": "1990-07-01", "end": "1991-03-01", "label": "1990 衰退"},
    {"start": "2001-03-01", "end": "2001-11-01", "label": "2001 互联网泡沫"},
    {"start": "2007-12-01", "end": "2009-06-01", "label": "2008 金融危机"},
    {"start": "2020-02-01", "end": "2020-04-01", "label": "2020 疫情衰退"},
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_manifest_entry(
    spec: Dict[str, Any], points: List[List[Any]], updated_at: str, status: str
) -> Dict[str, Any]:
    start_date = points[0][0]
    latest_date, latest_value = points[-1]
    prev_date, prev_value = points[-2] if len(points) >= 2 else (None, None)
    return {
        "id": spec["id"],
        "group": spec["group"],
        "region": spec["region"],
        "name": spec["name"],
        "freq": spec["freq"],
        "unit": spec["unit"],
        "source": spec["source"],
        "important": bool(spec.get("important", False)),
        "default_chart": spec.get("default_chart", "line"),
        "ref_line": spec.get("ref_line", None),
        "start_date": start_date,
        "latest_date": latest_date,
        "latest_value": latest_value,
        "prev_date": prev_date,
        "prev_value": prev_value,
        "chg": compute_change(points),
        "percentile_5y": compute_percentile_5y(points),
        "sparkline": compute_sparkline(points, max_points=24),
        "count": len(points),
        "updated_at": updated_at,
        "status": status,
    }


def _call_adapter(adapter_fn: Any, upstream: Dict[str, Any], timeout: int) -> List[Any]:
    sig = inspect.signature(adapter_fn)
    if "timeout" in sig.parameters:
        return adapter_fn(upstream, timeout=timeout)
    return adapter_fn(upstream)


def run_pipeline(
    config_path: Path,
    out_dir: Path,
    only_ids: Set[str],
    skip_adapters: Set[str],
    timeout: int = 20,
) -> int:
    specs = load_indicators_config(config_path)
    series_dir = out_dir / "series"
    series_dir.mkdir(parents=True, exist_ok=True)

    now_iso = utc_now_iso()
    manifest_by_id: Dict[str, Dict[str, Any]] = {}
    ok_count = 0
    cached_count = 0
    fail_count = 0
    recessions_us = list(US_RECESSIONS)
    interrupted = False

    if "fred" not in skip_adapters and not only_ids:
        try:
            recessions_us = fetch_us_recessions(timeout=timeout)
            print(f"[OK]   us_recessions      (fred       ) spans={len(recessions_us)}")
        except Exception as exc:
            print(f"[KEEP] us_recessions      (fallback   ) err={exc}")

    try:
        for spec in specs:
            ind_id = str(spec["id"])
            series_path = series_dir / f"{ind_id}.json"
            existing = read_json_if_exists(series_path)
            existing_points = (existing or {}).get("points") or []

            upstream = spec.get("upstream") or {}
            adapter_name = str(upstream.get("adapter") or "")

            should_skip = (bool(only_ids) and ind_id not in only_ids) or (
                adapter_name in skip_adapters
            )
            if should_skip:
                if existing_points:
                    cached_count += 1
                    manifest_by_id[ind_id] = build_manifest_entry(
                        spec,
                        existing_points,
                        existing.get("updated_at", now_iso),
                        "cached",
                    )
                    print(
                        f"[SKIP] {ind_id:<18} ({adapter_name:<11}) "
                        f"using cached {len(existing_points)} pts"
                    )
                continue

            adapter_fn = ADAPTERS.get(adapter_name)
            t0 = time.monotonic()

            try:
                if not adapter_fn:
                    raise ValueError(f"Unknown adapter: {adapter_name}")
                raw_points = _call_adapter(adapter_fn, upstream, timeout=timeout)
                points = clean_and_validate_points(
                    raw_points,
                    freq=str(spec["freq"]),
                    existing_count=len(existing_points),
                )
                payload = {
                    "id": ind_id,
                    "updated_at": now_iso,
                    "freq": spec["freq"],
                    "unit": spec["unit"],
                    "source": spec["source"],
                    "desc": spec.get("desc", ""),
                    "points": points,
                }
                atomic_write_json(series_path, payload)
                manifest_by_id[ind_id] = build_manifest_entry(spec, points, now_iso, "ok")
                ok_count += 1
                ms = int((time.monotonic() - t0) * 1000)
                print(
                    f"[OK]   {ind_id:<18} ({adapter_name:<11}) "
                    f"n={len(points):<5} latest={points[-1][0]} ({points[-1][1]}) [{ms}ms]"
                )
            except Exception as exc:
                ms = int((time.monotonic() - t0) * 1000)
                if existing_points:
                    cached_count += 1
                    manifest_by_id[ind_id] = build_manifest_entry(
                        spec,
                        existing_points,
                        existing.get("updated_at", now_iso),
                        "cached",
                    )
                    print(
                        f"[KEEP] {ind_id:<18} ({adapter_name:<11}) preserved {len(existing_points)} "
                        f"existing pts; err={exc} [{ms}ms]"
                    )
                else:
                    fail_count += 1
                    print(f"[FAIL] {ind_id:<18} ({adapter_name:<11}) err={exc} [{ms}ms]")
    except KeyboardInterrupt:
        interrupted = True
        print("\n[WARN] Interrupted by user; flushing available series to manifest.json...", file=sys.stderr)
    finally:
        # Ensure any unvisited specs with valid disk cache are still included in manifest.json
        for spec in specs:
            ind_id = str(spec["id"])
            if ind_id in manifest_by_id:
                continue
            existing = read_json_if_exists(series_dir / f"{ind_id}.json")
            existing_points = (existing or {}).get("points") or []
            if existing_points:
                manifest_by_id[ind_id] = build_manifest_entry(
                    spec,
                    existing_points,
                    existing.get("updated_at", now_iso),
                    "cached",
                )

        ordered_items = [manifest_by_id[str(s["id"])] for s in specs if str(s["id"]) in manifest_by_id]
        if ordered_items:
            manifest_payload = {
                "generated_at": now_iso,
                "recessions_us": recessions_us,
                "indicators": ordered_items,
            }
            atomic_write_json(out_dir / "manifest.json", manifest_payload)
            print(
                f"\nDone: {ok_count} updated, {cached_count} preserved, {fail_count} failed. "
                f"Manifest has {len(ordered_items)} indicators -> {out_dir / 'manifest.json'}"
            )
        else:
            print(
                "[ERROR] No valid indicator series produced; manifest.json not updated.",
                file=sys.stderr,
            )

    if interrupted:
        return 130
    return 0 if manifest_by_id else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch MacroView Next static JSON data.")
    parser.add_argument("--config", type=Path, default=ROOT_DIR / "config" / "indicators.yaml")
    parser.add_argument("--out-dir", type=Path, default=ROOT_DIR / "data")
    parser.add_argument("--only", type=str, default="", help="Comma-separated indicator IDs")
    parser.add_argument(
        "--skip-adapters",
        type=str,
        default="",
        help="Comma-separated adapter names to skip (e.g. fred,dbnomics)",
    )
    parser.add_argument("--timeout", type=int, default=20, help="HTTP request timeout in seconds")
    args = parser.parse_args()
    only_ids = {s.strip() for s in args.only.split(",") if s.strip()}
    skip_adapters = {s.strip() for s in args.skip_adapters.split(",") if s.strip()}
    return run_pipeline(args.config, args.out_dir, only_ids, skip_adapters, timeout=args.timeout)


if __name__ == "__main__":
    raise SystemExit(main())
