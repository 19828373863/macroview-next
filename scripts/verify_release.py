#!/usr/bin/env python3
"""Release contract verification gate (zero third-party dependencies).
Checks:
1. config/indicators.yaml vs data/manifest.json vs data/series/*.json consistency, 0 NaN/Inf, strictly ascending dates.
2. web/knowledge.js covers 100% of manifest.json indicator IDs.
3. data/global_economy.json (>=70 countries) & data/cn_provinces.json (==31 provinces).
4. data/health.json exists & valid schema.
5. index.html and web/ have zero root-absolute "/web/" or "/data/" paths and zero external CDNs.
"""
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from config_loader import load_indicators_config


def main() -> int:
    errors = []

    # 1. Config vs Manifest vs Series
    specs = load_indicators_config(ROOT / "config" / "indicators.yaml")
    spec_ids = [str(s["id"]) for s in specs]
    if len(spec_ids) < 370:
        errors.append(f"config/indicators.yaml expected >=370 indicators, got {len(spec_ids)}")
    if len(spec_ids) != len(set(spec_ids)):
        errors.append("Duplicate indicator IDs in config/indicators.yaml")

    manifest_path = ROOT / "data" / "manifest.json"
    manifest_by_id = {}
    if not manifest_path.exists():
        errors.append("Missing data/manifest.json")
        manifest_ids = []
    else:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest_inds = manifest.get("indicators") or []
        manifest_ids = [str(i["id"]) for i in manifest_inds]
        manifest_by_id = {str(i["id"]): i for i in manifest_inds}
        if set(manifest_ids) != set(spec_ids):
            missing_in_manifest = sorted(set(spec_ids) - set(manifest_ids))
            extra_in_manifest = sorted(set(manifest_ids) - set(spec_ids))
            errors.append(
                f"Manifest/config ID mismatch: missing={missing_in_manifest}, extra={extra_in_manifest}"
            )

        for ind_id in manifest_ids:
            sp = ROOT / "data" / "series" / f"{ind_id}.json"
            if not sp.exists():
                errors.append(f"Missing series file: data/series/{ind_id}.json")
                continue
            sdata = json.loads(sp.read_text(encoding="utf-8"))
            pts = sdata.get("points") or []
            if len(pts) < 3:
                errors.append(f"Series {ind_id} has too few points ({len(pts)})")
                continue
            prev_d = ""
            for d, v in pts:
                if prev_d and d <= prev_d:
                    errors.append(f"Series {ind_id} dates not strictly ascending at {d} <= {prev_d}")
                    break
                prev_d = d
                if v is None or not math.isfinite(float(v)):
                    errors.append(f"Series {ind_id} contains NaN/Inf at {d}")
                    break

    # 2. web/knowledge.js + manifest structured caliber 100% effective coverage
    know_path = ROOT / "web" / "knowledge.js"
    if not know_path.exists():
        errors.append("Missing web/knowledge.js")
    else:
        know_txt = know_path.read_text(encoding="utf-8")
        ind_section = know_txt.split("export const MODEL_GUIDES")[0]
        check_ids = manifest_ids or spec_ids
        manual_ids = {
            mid for mid in check_ids if re.search(rf"\b{re.escape(mid)}\s*:\s*\{{", ind_section)
        }
        if len(manual_ids) < 100:
            errors.append(f"web/knowledge.js manual guide coverage dropped below 100 ({len(manual_ids)})")
        missing_effective = []
        for mid in check_ids:
            if mid in manual_ids:
                continue
            m = manifest_by_id.get(mid) or {}
            if not (m.get("desc") and m.get("source") and m.get("unit")):
                missing_effective.append(mid)
        if missing_effective:
            errors.append(
                f"Indicators missing both manual knowledge.js entry and manifest desc/source/unit ({len(missing_effective)}): {missing_effective[:15]}"
            )

    # 3. global_economy.json + data/countries/*.json + cn_cities_house.json + cn_provinces.json
    ge_path = ROOT / "data" / "global_economy.json"
    ge_count = 0
    ge_metrics = 0
    arch_count = 0
    if not ge_path.exists():
        errors.append("Missing data/global_economy.json")
    else:
        ge = json.loads(ge_path.read_text(encoding="utf-8"))
        ge_countries = ge.get("countries") or []
        ge_count = len(ge_countries)
        ge_metrics = len(ge.get("metrics_meta") or [])
        if ge_count < 180:
            errors.append(f"data/global_economy.json has <180 countries ({ge_count})")
        if ge_metrics < 20:
            errors.append(f"data/global_economy.json has <20 metrics_meta ({ge_metrics})")
        countries_dir = ROOT / "data" / "countries"
        missing_arch = []
        for c in ge_countries:
            iso3 = str(c.get("iso3") or "").strip().upper()
            ap = countries_dir / f"{iso3}.json"
            if not ap.exists():
                missing_arch.append(iso3)
            else:
                arch_count += 1
        if missing_arch:
            errors.append(f"Missing {len(missing_arch)} country archives under data/countries/: {missing_arch[:10]}")

    cities_path = ROOT / "data" / "cn_cities_house.json"
    cities_count = 0
    if not cities_path.exists():
        errors.append("Missing data/cn_cities_house.json")
    else:
        ch = json.loads(cities_path.read_text(encoding="utf-8"))
        cities_count = len(ch.get("cities") or [])
        if cities_count < 70:
            errors.append(f"data/cn_cities_house.json expected >=70 cities, got {cities_count}")
        if len(ch.get("dates") or []) < 150:
            errors.append(f"data/cn_cities_house.json expected >=150 months, got {len(ch.get('dates') or [])}")

    prov_path = ROOT / "data" / "cn_provinces.json"
    if not prov_path.exists():
        errors.append("Missing data/cn_provinces.json")
    else:
        prov = json.loads(prov_path.read_text(encoding="utf-8"))
        if len(prov.get("provinces") or []) != 31:
            errors.append(f"data/cn_provinces.json expected 31 provinces, got {len(prov.get('provinces') or [])}")

    rates_curves_path = ROOT / "data" / "cn_rates_curves.json"
    curves_count = 0
    if not rates_curves_path.exists():
        errors.append("Missing data/cn_rates_curves.json")
    else:
        rc = json.loads(rates_curves_path.read_text(encoding="utf-8"))
        curves_count = len(rc.get("curves") or [])
        if curves_count < 12:
            errors.append(f"data/cn_rates_curves.json expected >=12 curves, got {curves_count}")
        if len(rc.get("pboc_liquidity_monthly") or []) < 10:
            errors.append(
                f"data/cn_rates_curves.json expected >=10 pboc_liquidity_monthly rows, got {len(rc.get('pboc_liquidity_monthly') or [])}"
            )

    # 4. data/health.json & data/ops_digest.json
    health_path = ROOT / "data" / "health.json"
    if not health_path.exists():
        errors.append("Missing data/health.json")
    else:
        health = json.loads(health_path.read_text(encoding="utf-8"))
        for key in ("generated_at", "overall_status", "summary", "indicators"):
            if key not in health:
                errors.append(f"data/health.json missing key: {key}")

    digest_path = ROOT / "data" / "ops_digest.json"
    if not digest_path.exists():
        errors.append("Missing data/ops_digest.json")
    else:
        digest = json.loads(digest_path.read_text(encoding="utf-8"))
        for key in ("generated_at", "digest_text", "extreme_highs", "extreme_lows"):
            if key not in digest:
                errors.append(f"data/ops_digest.json missing key: {key}")

    # 4b. PWA manifest & icon & MODEL_GUIDES / MODEL_ROUTE_MAP parity
    pwa_path = ROOT / "manifest.webmanifest"
    icon_path = ROOT / "web" / "icon.svg"
    if not pwa_path.exists():
        errors.append("Missing manifest.webmanifest")
    else:
        pwa = json.loads(pwa_path.read_text(encoding="utf-8"))
        if not pwa.get("name") or not pwa.get("icons"):
            errors.append("manifest.webmanifest missing name or icons")
    if not icon_path.exists():
        errors.append("Missing web/icon.svg")

    if know_path.exists() and (ROOT / "web" / "app.js").exists():
        model_section = know_path.read_text(encoding="utf-8").split("export const MODEL_GUIDES")[1]
        app_txt = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
        rmap_match = re.search(r"const MODEL_ROUTE_MAP = \{(.*?)\n\};", app_txt, re.S)
        if rmap_match:
            route_keys = re.findall(r"^\s*([a-z0-9_]+)\s*:", rmap_match.group(1), re.M)
            missing_models = [mk for mk in route_keys if not re.search(rf"\b{re.escape(mk)}\s*:\s*\{{", model_section)]
            if missing_models:
                errors.append(f"web/knowledge.js MODEL_GUIDES missing route models: {missing_models}")

    # 5. Frontend relative path & zero-CDN check
    front_files = [ROOT / "index.html"] + sorted((ROOT / "web").rglob("*.js")) + sorted((ROOT / "web").rglob("*.css"))
    for f in front_files:
        txt = f.read_text(encoding="utf-8")
        if re.search(r'["\'(]/(?:web|data)/', txt):
            errors.append(f"Root-absolute path (/web/ or /data/) found in {f.relative_to(ROOT)}")
        if re.search(r"https?://", txt):
            errors.append(f"External URL found in {f.relative_to(ROOT)}")

    if errors:
        print("[VERIFY_RELEASE FAILED]")
        for e in errors:
            print(f"  - {e}")
        return 1

    print(
        f"[VERIFY_RELEASE PASSED] indicators={len(spec_ids)}, "
        f"knowledge=100%, models=parity_ok, global={ge_count}x{ge_metrics}, "
        f"country_archives={arch_count}, cities_house={cities_count}, provinces=31, "
        f"cn_rates_curves={curves_count}, health=ok, ops_digest=ok, pwa=ok, frontend_relative=ok"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
