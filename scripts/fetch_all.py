#!/usr/bin/env python3
"""MacroView Next data pipeline: incremental watermarks, compact-v1 storage, dual-layer manifest, multi-source fallback & SLA telemetry."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timezone
import inspect
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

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
    decode_series_points,
    encode_compact_series,
    evaluate_freshness,
    merge_incremental_points,
    read_json_if_exists,
    series_content_equal,
)

US_RECESSIONS = [
    {"start": "1990-07-01", "end": "1991-03-01", "label": "1990 衰退"},
    {"start": "2001-03-01", "end": "2001-11-01", "label": "2001 互联网泡沫"},
    {"start": "2007-12-01", "end": "2009-06-01", "label": "2008 金融危机"},
    {"start": "2020-02-01", "end": "2020-04-01", "label": "2020 疫情衰退"},
]

MANIFEST_LITE_COLUMNS: List[str] = [
    "id",
    "group",
    "sub_group",
    "region",
    "name",
    "freq",
    "unit",
    "source",
    "important",
    "default_chart",
    "ref_line",
    "start_date",
    "latest_date",
    "latest_value",
    "prev_date",
    "prev_value",
    "chg",
    "percentile_5y",
    "count",
    "updated_at",
    "status",
]

TIER_FREQS: Dict[str, Set[str]] = {
    "all": {"D", "W", "M", "Q", "Y"},
    "daily": {"D"},
    "weekly": {"W"},
    "monthly": {"M", "Q", "Y"},
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_manifest_entry(
    spec: Dict[str, Any], points: Sequence[Sequence[Any]], updated_at: str, status: str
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


def build_manifest_lite_payload(
    ordered_items: Sequence[Dict[str, Any]],
    recessions_us: Sequence[Dict[str, str]],
    generated_at: str,
) -> Dict[str, Any]:
    rows = [[item.get(col) for col in MANIFEST_LITE_COLUMNS] for item in ordered_items]
    return {
        "fmt": "manifest-lite-v1",
        "generated_at": generated_at,
        "recessions_us": list(recessions_us),
        "columns": MANIFEST_LITE_COLUMNS,
        "rows": rows,
    }


def build_sparklines_pack_payload(
    ordered_items: Sequence[Dict[str, Any]],
    generated_at: str,
) -> Dict[str, Any]:
    return {
        "fmt": "sparklines-pack-v1",
        "generated_at": generated_at,
        "sparklines": {str(item["id"]): list(item.get("sparkline") or []) for item in ordered_items},
    }


def is_in_quiet_release_window(
    latest_date_str: str,
    freq: str,
    today: Optional[date] = None,
) -> bool:
    """Return True when a M/Q/Y series already captures the latest completed calendar period."""
    if freq not in ("M", "Q", "Y"):
        return False
    ref = today or datetime.now(timezone.utc).date()
    try:
        dt = date.fromisoformat(str(latest_date_str)[:10])
    except ValueError:
        return False

    if freq == "M":
        months_diff = (ref.year * 12 + ref.month) - (dt.year * 12 + dt.month)
        return months_diff <= 1
    if freq == "Q":
        ref_q = ref.year * 4 + ((ref.month - 1) // 3)
        dt_q = dt.year * 4 + ((dt.month - 1) // 3)
        return (ref_q - dt_q) <= 1
    if freq == "Y":
        return (ref.year - dt.year) <= 1
    return False


def _call_adapter(
    adapter_fn: Any,
    upstream: Dict[str, Any],
    timeout: int,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Any]:
    sig = inspect.signature(adapter_fn)
    kwargs: Dict[str, Any] = {}
    if "timeout" in sig.parameters:
        kwargs["timeout"] = timeout
    if "existing_points" in sig.parameters and existing_points is not None:
        kwargs["existing_points"] = existing_points
    return adapter_fn(upstream, **kwargs)


def _fetch_with_fallbacks(
    spec: Dict[str, Any],
    existing_points: Sequence[Sequence[Any]],
    skip_adapters: Set[str],
    timeout: int,
    full_refresh: bool = False,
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
    existing_count = len(existing_points)
    freq = str(spec["freq"])

    for cfg, is_fb in candidates:
        adapter_name = str(cfg.get("adapter") or "")
        if adapter_name in skip_adapters:
            continue
        adapter_fn = ADAPTERS.get(adapter_name)
        if not adapter_fn:
            errors.append(f"Unknown adapter: {adapter_name}")
            continue
        try:
            # Pass existing_points for incremental watermarks on primary (or explicit merge_existing fallbacks)
            pass_existing: Optional[Sequence[Sequence[Any]]] = None
            if not full_refresh and existing_points:
                if not is_fb or bool(cfg.get("merge_existing", False)):
                    pass_existing = existing_points

            raw_points = _call_adapter(
                adapter_fn,
                cfg,
                timeout=timeout,
                existing_points=pass_existing,
            )
            if is_fb and bool(cfg.get("merge_existing", False)) and existing_points:
                raw_points = merge_incremental_points(existing_points, raw_points, freq=freq)

            points = clean_and_validate_points(
                raw_points,
                freq=freq,
                existing_count=existing_count,
            )
            ms = int((time.monotonic() - t_start) * 1000)
            return (points, adapter_name, is_fb, ms)
        except Exception as exc:
            errors.append(f"{adapter_name}: {exc}")

    raise RuntimeError(" | ".join(errors) if errors else "All upstreams skipped or missing")


def _load_prev_health_state(health_path: Path) -> Tuple[Dict[str, int], Dict[str, Dict[str, Any]]]:
    prev = read_json_if_exists(health_path)
    failures: Dict[str, int] = {}
    prev_items: Dict[str, Dict[str, Any]] = {}
    if isinstance(prev, dict):
        for item in prev.get("indicators") or []:
            if isinstance(item, dict) and item.get("id"):
                iid = str(item["id"])
                failures[iid] = int(item.get("consecutive_failures") or 0)
                prev_items[iid] = item
    return failures, prev_items


ADAPTER_MAX_CONCURRENCY: Dict[str, int] = {
    "fred": 5,
    "eastmoney": 4,
    "eastmoney_kline": 2,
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
    tier: str = "all",
    smart_window: bool = False,
    full_refresh: bool = False,
    repack_only: bool = False,
) -> int:
    specs = load_indicators_config(config_path)
    series_dir = out_dir / "series"
    series_dir.mkdir(parents=True, exist_ok=True)
    health_path = out_dir / "health.json"
    prev_failures, prev_health_items = _load_prev_health_state(health_path)
    prev_manifest = read_json_if_exists(out_dir / "manifest.json")

    allowed_freqs = TIER_FREQS.get(tier, TIER_FREQS["all"])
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
    unchanged_writes_saved = 0
    recessions_us = list((prev_manifest or {}).get("recessions_us") or US_RECESSIONS)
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

    if not repack_only and "fred" not in skip_adapters and not only_ids and ("D" in allowed_freqs or "M" in allowed_freqs):
        try:
            recessions_us = fetch_us_recessions(timeout=timeout)
            print(f"[OK]   us_recessions      (fred       ) spans={len(recessions_us)}")
        except Exception as exc:
            print(f"[KEEP] us_recessions      (fallback   ) err={exc}")

    def _write_series_idempotent(
        series_path: Path,
        existing_payload: Optional[Dict[str, Any]],
        existing_points: Sequence[Sequence[Any]],
        spec: Dict[str, Any],
        points: Sequence[Sequence[Any]],
        default_updated_at: str,
    ) -> Tuple[str, bool]:
        meta = {
            "id": str(spec["id"]),
            "updated_at": default_updated_at,
            "freq": spec["freq"],
            "unit": spec["unit"],
            "source": spec["source"],
            "desc": spec.get("desc", ""),
        }
        if series_content_equal(existing_payload, meta, points, existing_points=existing_points):
            preserved_ts = str((existing_payload or {}).get("updated_at") or default_updated_at)
            return preserved_ts, False
        compact_payload = encode_compact_series(meta, points)
        atomic_write_json(series_path, compact_payload)
        return default_updated_at, True

    def process_spec(
        spec: Dict[str, Any],
    ) -> Tuple[str, Optional[Dict[str, Any]], Optional[Dict[str, Any]], str, int, int, int, int, int]:
        ind_id = str(spec["id"])
        freq = str(spec["freq"])
        series_path = series_dir / f"{ind_id}.json"
        existing = read_json_if_exists(series_path)
        existing_points = decode_series_points(existing)

        upstream = spec.get("upstream") or {}
        primary_adapter = str(upstream.get("adapter") or "")
        fallback_adapters = [str(fb.get("adapter") or "") for fb in (spec.get("fallback_upstreams") or [])]
        all_adapters_skipped = (primary_adapter in skip_adapters) and all(
            a in skip_adapters for a in fallback_adapters
        )

        # Offline repack & SLA refresh mode
        if repack_only:
            if not existing_points:
                return (ind_id, None, None, "", 0, 0, 0, 0, 0)
            prev_ts = str((existing or {}).get("updated_at") or now_iso)
            eff_ts, wrote = _write_series_idempotent(
                series_path, existing, existing_points, spec, existing_points, prev_ts
            )
            prev_h = prev_health_items.get(ind_id) or {}
            prev_status = str(prev_h.get("status") or "cached")
            m_status = prev_status if prev_status in ("ok", "fallback", "cached") else "cached"
            m_entry = build_manifest_entry(spec, existing_points, eff_ts, m_status)
            lag_days, sla = evaluate_freshness(
                existing_points[-1][0],
                freq,
                warn_days=spec.get("sla_warn_days"),
                stale_days=spec.get("sla_stale_days"),
            )
            h_entry = {
                "id": ind_id,
                "name": spec["name"],
                "group": spec["group"],
                "freq": freq,
                "source": spec["source"],
                "primary_adapter": primary_adapter,
                "active_adapter": str(prev_h.get("active_adapter") or primary_adapter),
                "status": prev_status,
                "used_fallback": bool(prev_h.get("used_fallback", False)),
                "consecutive_failures": prev_failures.get(ind_id, 0),
                "start_date": existing_points[0][0],
                "latest_date": existing_points[-1][0],
                "latest_value": existing_points[-1][1],
                "count": len(existing_points),
                "lag_days": lag_days,
                "freshness": sla,
                "error": prev_h.get("error"),
            }
            return (ind_id, m_entry, h_entry, "", 0, 0, 1, 0, 0 if wrote else 1)

        in_tier = freq in allowed_freqs
        quiet_skip = (
            smart_window
            and not full_refresh
            and not only_ids
            and bool(existing_points)
            and prev_failures.get(ind_id, 0) == 0
            and is_in_quiet_release_window(existing_points[-1][0], freq)
        )
        should_skip = (
            (bool(only_ids) and ind_id not in only_ids)
            or (not only_ids and not in_tier)
            or quiet_skip
            or all_adapters_skipped
        )
        if should_skip:
            if not existing_points:
                return (ind_id, None, None, "", 0, 0, 0, 0, 0)
            eff_ts, wrote = _write_series_idempotent(
                series_path,
                existing,
                existing_points,
                spec,
                existing_points,
                str((existing or {}).get("updated_at") or now_iso),
            )
            m_entry = build_manifest_entry(spec, existing_points, eff_ts, "cached")
            lag_days, sla = evaluate_freshness(
                existing_points[-1][0],
                freq,
                warn_days=spec.get("sla_warn_days"),
                stale_days=spec.get("sla_stale_days"),
            )
            h_entry = {
                "id": ind_id,
                "name": spec["name"],
                "group": spec["group"],
                "freq": freq,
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
            reason = "quiet-window" if quiet_skip else ("tier-skip" if not in_tier and not only_ids else "cached")
            msg = f"[SKIP] {ind_id:<24} ({primary_adapter:<14}) {reason} {len(existing_points)} pts"
            return (ind_id, m_entry, h_entry, msg, 0, 0, 1, 0, 0 if wrote else 1)

        t0 = time.monotonic()
        sem = adapter_sems.get(primary_adapter)
        try:
            if sem:
                with sem:
                    points, active_adapter, used_fb, ms = _fetch_with_fallbacks(
                        spec=spec,
                        existing_points=existing_points,
                        skip_adapters=skip_adapters,
                        timeout=timeout,
                        full_refresh=full_refresh,
                    )
            else:
                points, active_adapter, used_fb, ms = _fetch_with_fallbacks(
                    spec=spec,
                    existing_points=existing_points,
                    skip_adapters=skip_adapters,
                    timeout=timeout,
                    full_refresh=full_refresh,
                )

            eff_ts, wrote = _write_series_idempotent(
                series_path, existing, existing_points, spec, points, now_iso
            )
            status_tag = "fallback" if used_fb else "ok"
            m_entry = build_manifest_entry(spec, points, eff_ts, status_tag)
            record_adapter(active_adapter, True, ms)
            lag_days, sla = evaluate_freshness(
                points[-1][0],
                freq,
                warn_days=spec.get("sla_warn_days"),
                stale_days=spec.get("sla_stale_days"),
            )
            h_entry = {
                "id": ind_id,
                "name": spec["name"],
                "group": spec["group"],
                "freq": freq,
                "source": spec["source"],
                "primary_adapter": primary_adapter,
                "active_adapter": active_adapter,
                "status": status_tag,
                "used_fallback": used_fb,
                "consecutive_failures": 0,
                "start_date": points[0][0],
                "latest_date": points[-1][0],
                "latest_value": points[-1][1],
                "count": len(points),
                "lag_days": lag_days,
                "freshness": sla,
                "duration_ms": ms,
                "error": None,
            }
            tag = "[FB]  " if used_fb else "[OK]  "
            io_tag = "" if wrote else " (noop)"
            msg = f"{tag} {ind_id:<24} ({active_adapter:<14}) n={len(points):<5} latest={points[-1][0]} ({points[-1][1]}) [{ms}ms]{io_tag}"
            return (ind_id, m_entry, h_entry, msg, 1, 1 if used_fb else 0, 0, 0, 0 if wrote else 1)
        except Exception as exc:
            ms = int((time.monotonic() - t0) * 1000)
            record_adapter(primary_adapter, False, ms)
            consec = prev_failures.get(ind_id, 0) + 1
            if existing_points:
                eff_ts, wrote = _write_series_idempotent(
                    series_path,
                    existing,
                    existing_points,
                    spec,
                    existing_points,
                    str((existing or {}).get("updated_at") or now_iso),
                )
                m_entry = build_manifest_entry(spec, existing_points, eff_ts, "cached")
                lag_days, sla = evaluate_freshness(
                    existing_points[-1][0],
                    freq,
                    warn_days=spec.get("sla_warn_days"),
                    stale_days=spec.get("sla_stale_days"),
                )
                h_entry = {
                    "id": ind_id,
                    "name": spec["name"],
                    "group": spec["group"],
                    "freq": freq,
                    "source": spec["source"],
                    "primary_adapter": primary_adapter,
                    "active_adapter": primary_adapter,
                    "status": "preserved",
                    "used_fallback": False,
                    "consecutive_failures": consec,
                    "start_date": existing_points[0][0],
                    "latest_date": existing_points[-1][0],
                    "latest_value": existing_points[-1][1],
                    "count": len(existing_points),
                    "lag_days": lag_days,
                    "freshness": sla,
                    "duration_ms": ms,
                    "error": str(exc),
                }
                msg = f"[KEEP] {ind_id:<24} ({primary_adapter:<14}) preserved {len(existing_points)} pts (fails={consec}); err={exc} [{ms}ms]"
                return (ind_id, m_entry, h_entry, msg, 0, 0, 1, 0, 0 if wrote else 1)
            h_entry = {
                "id": ind_id,
                "name": spec["name"],
                "group": spec["group"],
                "freq": freq,
                "source": spec["source"],
                "primary_adapter": primary_adapter,
                "active_adapter": primary_adapter,
                "status": "failed",
                "used_fallback": False,
                "consecutive_failures": consec,
                "start_date": None,
                "latest_date": None,
                "latest_value": None,
                "count": 0,
                "lag_days": None,
                "freshness": "stale",
                "duration_ms": ms,
                "error": str(exc),
            }
            msg = f"[FAIL] {ind_id:<24} ({primary_adapter:<14}) (fails={consec}) err={exc} [{ms}ms]"
            return (ind_id, None, h_entry, msg, 0, 0, 0, 1, 0)

    try:
        max_w = max(1, int(workers))
        if max_w == 1 or len(specs) <= 1 or repack_only:
            for spec in specs:
                ind_id, m_entry, h_entry, msg, d_ok, d_fb, d_c, d_f, d_noop = process_spec(spec)
                if m_entry:
                    manifest_by_id[ind_id] = m_entry
                if h_entry:
                    health_by_id[ind_id] = h_entry
                ok_count += d_ok
                fallback_count += d_fb
                cached_count += d_c
                fail_count += d_f
                unchanged_writes_saved += d_noop
                if msg:
                    print(msg)
        else:
            with ThreadPoolExecutor(max_workers=max_w) as pool:
                futs = [pool.submit(process_spec, spec) for spec in specs]
                for fut in as_completed(futs):
                    ind_id, m_entry, h_entry, msg, d_ok, d_fb, d_c, d_f, d_noop = fut.result()
                    if m_entry:
                        manifest_by_id[ind_id] = m_entry
                    if h_entry:
                        health_by_id[ind_id] = h_entry
                    ok_count += d_ok
                    fallback_count += d_fb
                    cached_count += d_c
                    fail_count += d_f
                    unchanged_writes_saved += d_noop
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
            existing_points = decode_series_points(existing)
            if existing_points:
                manifest_by_id[ind_id] = build_manifest_entry(
                    spec,
                    existing_points,
                    str((existing or {}).get("updated_at") or now_iso),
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
            manifest_lite_payload = build_manifest_lite_payload(ordered_items, recessions_us, now_iso)
            sparklines_payload = build_sparklines_pack_payload(ordered_items, now_iso)

            atomic_write_json(out_dir / "manifest.json", manifest_payload)
            atomic_write_json(out_dir / "manifest_lite.json", manifest_lite_payload)
            atomic_write_json(out_dir / "sparklines_pack.json", sparklines_payload)
            print(
                f"\nDone: {ok_count} updated ({fallback_count} via fallback), {cached_count} preserved/cached, "
                f"{fail_count} failed, {unchanged_writes_saved} idempotent no-op writes skipped. "
                f"Emitted manifest ({len(ordered_items)}) + manifest_lite + sparklines_pack -> {out_dir}"
            )
        else:
            print(
                "[ERROR] No valid indicator series produced; manifest files not updated.",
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

        if repack_only and prev_health_items:
            prev_h_raw = read_json_if_exists(health_path) or {}
            adapters_summary = dict(prev_h_raw.get("adapters") or {})
        else:
            adapters_summary = {}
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
    parser.add_argument(
        "--tier",
        choices=("all", "daily", "weekly", "monthly"),
        default="all",
        help="Frequency tier to refresh (others use cached local series)",
    )
    parser.add_argument(
        "--smart-window",
        action="store_true",
        help="Skip M/Q/Y network polls when latest completed period is already stored locally",
    )
    parser.add_argument(
        "--full-refresh",
        action="store_true",
        help="Disable incremental watermarks and fetch full history from upstreams",
    )
    parser.add_argument(
        "--repack-only",
        action="store_true",
        help="Offline migration: repack existing series to compact-v1 and rebuild manifest_lite & sparklines_pack",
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
        tier=args.tier,
        smart_window=args.smart_window,
        full_refresh=args.full_refresh,
        repack_only=args.repack_only,
    )


if __name__ == "__main__":
    raise SystemExit(main())
