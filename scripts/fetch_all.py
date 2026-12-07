#!/usr/bin/env python3
"""MacroView Next data pipeline: multi-source fallback, validation, SLA health report & atomic writes."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import inspect
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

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
    evaluate_freshness,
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
        "sub_group": spec.get("sub_group", ""),
        "region": spec["region"],
        "name": spec["name"],
        "freq": spec["freq"],
        "unit": spec["unit"],
        "source": spec["source"],
        "desc": spec.get("desc", ""),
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


def _fetch_with_fallbacks(
    spec: Dict[str, Any],
    existing_count: int,
    skip_adapters: Set[str],
    timeout: int,
) -> Tuple[List[List[Any]], str, bool, int]:
    """Try primary upstream, then fallback_upstreams in order.
    Returns (cleaned_points, active_adapter, used_fallback, elapsed_ms).
    """
    candidates: List[Tuple[Dict[str, Any], bool]] = []
    primary = spec.get("upstream") or {}
    if primary:
        candidates.append((primary, False))
    for fb in spec.get("fallback_upstreams") or []:
        if isinstance(fb, dict) and fb.get("adapter"):
            candidates.append((fb, True))

    errors: List[str] = []
    t_start = time.monotonic()
    for cfg, is_fb in candidates:
        adapter_name = str(cfg.get("adapter") or "")
        if adapter_name in skip_adapters:
            continue
        adapter_fn = ADAPTERS.get(adapter_name)
        if not adapter_fn:
            errors.append(f"Unknown adapter: {adapter_name}")
            continue
        try:
            raw_points = _call_adapter(adapter_fn, cfg, timeout=timeout)
            points = clean_and_validate_points(
                raw_points,
                freq=str(spec["freq"]),
                existing_count=existing_count,
            )
            ms = int((time.monotonic() - t_start) * 1000)
            return (points, adapter_name, is_fb, ms)
        except Exception as exc:
            errors.append(f"{adapter_name}: {exc}")

    raise RuntimeError(" | ".join(errors) if errors else "All upstreams skipped or missing")


def _load_prev_failures(health_path: Path) -> Dict[str, int]:
    prev = read_json_if_exists(health_path)
    out: Dict[str, int] = {}
    if isinstance(prev, dict):
        for item in prev.get("indicators") or []:
            if isinstance(item, dict) and item.get("id"):
                out[str(item["id"])] = int(item.get("consecutive_failures") or 0)
    return out


ADAPTER_MAX_CONCURRENCY: Dict[str, int] = {
    "fred": 5,
    "eastmoney": 4,
    "eastmoney_kline": 5,
    "bis": 3,
    "cfets": 3,
    "chinabond": 4,
    "pboc": 3,
    "dbnomics": 3,
    "us_treasury": 2,
}


def run_pipeline(
    config_path: Path,
    out_dir: Path,
    only_ids: Set[str],
    skip_adapters: Set[str],
    timeout: int = 20,
    workers: int = 8,
) -> int:
    specs = load_indicators_config(config_path)
    series_dir = out_dir / "series"
    series_dir.mkdir(parents=True, exist_ok=True)
    health_path = out_dir / "health.json"
    prev_failures = _load_prev_failures(health_path)

    now_iso = utc_now_iso()
    manifest_by_id: Dict[str, Dict[str, Any]] = {}
    health_by_id: Dict[str, Dict[str, Any]] = {}
    adapter_stats: Dict[str, Dict[str, Any]] = {}
    state_lock = threading.Lock()
    adapter_sems = {k: threading.Semaphore(v) for k, v in ADAPTER_MAX_CONCURRENCY.items()}

    ok_count = 0
    fallback_count = 0
    cached_count = 0
    fail_count = 0
    recessions_us = list(US_RECESSIONS)
    interrupted = False

    def record_adapter(name: str, success: bool, ms: int) -> None:
        if not name:
            return
        with state_lock:
            st = adapter_stats.setdefault(name, {"ok": 0, "fail": 0, "total_ms": 0})
            if success:
                st["ok"] += 1
                st["total_ms"] += ms
            else:
                st["fail"] += 1

    if "fred" not in skip_adapters and not only_ids:
        try:
            recessions_us = fetch_us_recessions(timeout=timeout)
            print(f"[OK]   us_recessions      (fred       ) spans={len(recessions_us)}")
        except Exception as exc:
            print(f"[KEEP] us_recessions      (fallback   ) err={exc}")

    def process_spec(spec: Dict[str, Any]) -> Tuple[str, Optional[Dict[str, Any]], Optional[Dict[str, Any]], str, int, int, int, int]:
        ind_id = str(spec["id"])
        series_path = series_dir / f"{ind_id}.json"
        existing = read_json_if_exists(series_path)
        existing_points = (existing or {}).get("points") or []

        upstream = spec.get("upstream") or {}
        primary_adapter = str(upstream.get("adapter") or "")
        fallback_adapters = [str(fb.get("adapter") or "") for fb in (spec.get("fallback_upstreams") or [])]
        all_adapters_skipped = (primary_adapter in skip_adapters) and all(
            a in skip_adapters for a in fallback_adapters
        )

        should_skip = (bool(only_ids) and ind_id not in only_ids) or all_adapters_skipped
        if should_skip:
            if not existing_points:
                return (ind_id, None, None, "", 0, 0, 0, 0)
            m_entry = build_manifest_entry(spec, existing_points, existing.get("updated_at", now_iso), "cached")
            lag_days, sla = evaluate_freshness(
                existing_points[-1][0],
                str(spec["freq"]),
                warn_days=spec.get("sla_warn_days"),
                stale_days=spec.get("sla_stale_days"),
            )
            h_entry = {
                "id": ind_id, "name": spec["name"], "group": spec["group"], "freq": spec["freq"],
                "source": spec["source"], "primary_adapter": primary_adapter, "active_adapter": primary_adapter,
                "status": "cached", "used_fallback": False, "consecutive_failures": prev_failures.get(ind_id, 0),
                "start_date": existing_points[0][0], "latest_date": existing_points[-1][0],
                "latest_value": existing_points[-1][1], "count": len(existing_points),
                "lag_days": lag_days, "freshness": sla, "error": None,
            }
            msg = f"[SKIP] {ind_id:<24} ({primary_adapter:<14}) using cached {len(existing_points)} pts"
            return (ind_id, m_entry, h_entry, msg, 0, 0, 1, 0)

        t0 = time.monotonic()
        sem = adapter_sems.get(primary_adapter)
        try:
            if sem:
                with sem:
                    points, active_adapter, used_fb, ms = _fetch_with_fallbacks(
                        spec=spec, existing_count=len(existing_points),
                        skip_adapters=skip_adapters, timeout=timeout,
                    )
            else:
                points, active_adapter, used_fb, ms = _fetch_with_fallbacks(
                    spec=spec, existing_count=len(existing_points),
                    skip_adapters=skip_adapters, timeout=timeout,
                )
            payload = {
                "id": ind_id, "updated_at": now_iso, "freq": spec["freq"],
                "unit": spec["unit"], "source": spec["source"],
                "desc": spec.get("desc", ""), "points": points,
            }
            atomic_write_json(series_path, payload)
            status_tag = "fallback" if used_fb else "ok"
            m_entry = build_manifest_entry(spec, points, now_iso, status_tag)
            record_adapter(active_adapter, True, ms)
            lag_days, sla = evaluate_freshness(
                points[-1][0], str(spec["freq"]),
                warn_days=spec.get("sla_warn_days"), stale_days=spec.get("sla_stale_days"),
            )
            h_entry = {
                "id": ind_id, "name": spec["name"], "group": spec["group"], "freq": spec["freq"],
                "source": spec["source"], "primary_adapter": primary_adapter, "active_adapter": active_adapter,
                "status": status_tag, "used_fallback": used_fb, "consecutive_failures": 0,
                "start_date": points[0][0], "latest_date": points[-1][0], "latest_value": points[-1][1],
                "count": len(points), "lag_days": lag_days, "freshness": sla, "duration_ms": ms, "error": None,
            }
            tag = "[FB]  " if used_fb else "[OK]  "
            msg = f"{tag} {ind_id:<24} ({active_adapter:<14}) n={len(points):<5} latest={points[-1][0]} ({points[-1][1]}) [{ms}ms]"
            return (ind_id, m_entry, h_entry, msg, 1, 1 if used_fb else 0, 0, 0)
        except Exception as exc:
            ms = int((time.monotonic() - t0) * 1000)
            record_adapter(primary_adapter, False, ms)
            consec = prev_failures.get(ind_id, 0) + 1
            if existing_points:
                m_entry = build_manifest_entry(spec, existing_points, existing.get("updated_at", now_iso), "cached")
                lag_days, sla = evaluate_freshness(
                    existing_points[-1][0], str(spec["freq"]),
                    warn_days=spec.get("sla_warn_days"), stale_days=spec.get("sla_stale_days"),
                )
                h_entry = {
                    "id": ind_id, "name": spec["name"], "group": spec["group"], "freq": spec["freq"],
                    "source": spec["source"], "primary_adapter": primary_adapter, "active_adapter": primary_adapter,
                    "status": "preserved", "used_fallback": False, "consecutive_failures": consec,
                    "start_date": existing_points[0][0], "latest_date": existing_points[-1][0],
                    "latest_value": existing_points[-1][1], "count": len(existing_points),
                    "lag_days": lag_days, "freshness": sla, "duration_ms": ms, "error": str(exc),
                }
                msg = f"[KEEP] {ind_id:<24} ({primary_adapter:<14}) preserved {len(existing_points)} pts (fails={consec}); err={exc} [{ms}ms]"
                return (ind_id, m_entry, h_entry, msg, 0, 0, 1, 0)
            h_entry = {
                "id": ind_id, "name": spec["name"], "group": spec["group"], "freq": spec["freq"],
                "source": spec["source"], "primary_adapter": primary_adapter, "active_adapter": primary_adapter,
                "status": "failed", "used_fallback": False, "consecutive_failures": consec,
                "start_date": None, "latest_date": None, "latest_value": None,
                "count": 0, "lag_days": None, "freshness": "stale", "duration_ms": ms, "error": str(exc),
            }
            msg = f"[FAIL] {ind_id:<24} ({primary_adapter:<14}) (fails={consec}) err={exc} [{ms}ms]"
            return (ind_id, None, h_entry, msg, 0, 0, 0, 1)

    try:
        max_w = max(1, int(workers))
        if max_w == 1 or len(specs) <= 1:
            for spec in specs:
                ind_id, m_entry, h_entry, msg, d_ok, d_fb, d_c, d_f = process_spec(spec)
                if m_entry:
                    manifest_by_id[ind_id] = m_entry
                if h_entry:
                    health_by_id[ind_id] = h_entry
                ok_count += d_ok
                fallback_count += d_fb
                cached_count += d_c
                fail_count += d_f
                if msg:
                    print(msg)
        else:
            with ThreadPoolExecutor(max_workers=max_w) as pool:
                futs = [pool.submit(process_spec, spec) for spec in specs]
                for fut in as_completed(futs):
                    ind_id, m_entry, h_entry, msg, d_ok, d_fb, d_c, d_f = fut.result()
                    if m_entry:
                        manifest_by_id[ind_id] = m_entry
                    if h_entry:
                        health_by_id[ind_id] = h_entry
                    ok_count += d_ok
                    fallback_count += d_fb
                    cached_count += d_c
                    fail_count += d_f
                    if msg:
                        print(msg)
    except KeyboardInterrupt:
        interrupted = True
        print("\n[WARN] Interrupted by user; flushing available series & health.json...", file=sys.stderr)
    finally:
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
                if ind_id not in health_by_id:
                    lag_days, sla = evaluate_freshness(
                        existing_points[-1][0],
                        str(spec["freq"]),
                        warn_days=spec.get("sla_warn_days"),
                        stale_days=spec.get("sla_stale_days"),
                    )
                    primary_adapter = str((spec.get("upstream") or {}).get("adapter") or "")
                    health_by_id[ind_id] = {
                        "id": ind_id,
                        "name": spec["name"],
                        "group": spec["group"],
                        "freq": spec["freq"],
                        "source": spec["source"],
                        "primary_adapter": primary_adapter,
                        "active_adapter": primary_adapter,
                        "status": "cached",
                        "used_fallback": False,
                        "consecutive_failures": prev_failures.get(ind_id, 0),
                        "start_date": existing_points[0][0],
                        "latest_date": existing_points[-1][0],
                        "latest_value": existing_points[-1][1],
                        "count": len(existing_points),
                        "lag_days": lag_days,
                        "freshness": sla,
                        "error": None,
                    }

        ordered_items = [manifest_by_id[str(s["id"])] for s in specs if str(s["id"]) in manifest_by_id]
        if ordered_items:
            manifest_payload = {
                "generated_at": now_iso,
                "recessions_us": recessions_us,
                "indicators": ordered_items,
            }
            atomic_write_json(out_dir / "manifest.json", manifest_payload)
            print(
                f"\nDone: {ok_count} updated ({fallback_count} via fallback), {cached_count} preserved, "
                f"{fail_count} failed. Manifest has {len(ordered_items)} indicators -> {out_dir / 'manifest.json'}"
            )
        else:
            print(
                "[ERROR] No valid indicator series produced; manifest.json not updated.",
                file=sys.stderr,
            )

        # Always emit data/health.json with SLA & adapter telemetry
        ordered_health = [health_by_id[str(s["id"])] for s in specs if str(s["id"]) in health_by_id]
        fresh_n = sum(1 for h in ordered_health if h["freshness"] == "fresh")
        warn_n = sum(1 for h in ordered_health if h["freshness"] == "warn")
        stale_n = sum(1 for h in ordered_health if h["freshness"] == "stale")
        total_obs = sum(int(h.get("count") or 0) for h in ordered_health)

        alerts: List[Dict[str, Any]] = []
        for h in ordered_health:
            if h["consecutive_failures"] >= 3 or h["freshness"] == "stale":
                alerts.append(
                    {
                        "id": h["id"],
                        "name": h["name"],
                        "consecutive_failures": h["consecutive_failures"],
                        "freshness": h["freshness"],
                        "lag_days": h["lag_days"],
                        "error": h.get("error"),
                    }
                )

        if fail_count >= 5 or any(h["consecutive_failures"] >= 3 for h in ordered_health):
            overall_status = "critical"
        elif fail_count > 0 or stale_n > 0 or fallback_count > 0:
            overall_status = "degraded"
        else:
            overall_status = "healthy"

        adapters_summary: Dict[str, Dict[str, Any]] = {}
        for aname, st in sorted(adapter_stats.items()):
            avg_ms = int(round(st["total_ms"] / st["ok"])) if st["ok"] > 0 else 0
            adapters_summary[aname] = {"ok": st["ok"], "fail": st["fail"], "avg_ms": avg_ms}

        health_payload = {
            "generated_at": now_iso,
            "overall_status": overall_status,
            "summary": {
                "total": len(ordered_health),
                "updated": ok_count,
                "fallback_used": fallback_count,
                "preserved": cached_count,
                "failed": fail_count,
                "fresh": fresh_n,
                "warn": warn_n,
                "stale": stale_n,
                "total_observations": total_obs,
            },
            "adapters": adapters_summary,
            "alerts": alerts,
            "indicators": ordered_health,
        }
        atomic_write_json(health_path, health_payload)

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
    parser.add_argument("--workers", type=int, default=8, help="Concurrent fetch worker threads")
    args = parser.parse_args()
    only_ids = {s.strip() for s in args.only.split(",") if s.strip()}
    skip_adapters = {s.strip() for s in args.skip_adapters.split(",") if s.strip()}
    return run_pipeline(
        args.config,
        args.out_dir,
        only_ids,
        skip_adapters,
        timeout=args.timeout,
        workers=args.workers,
    )


if __name__ == "__main__":
    raise SystemExit(main())
