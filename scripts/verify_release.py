#!/usr/bin/env python3
"""Release contract verification gate (zero third-party dependencies).
Checks:
1. config/indicators.yaml vs data/manifest.json vs data/manifest_lite.json vs data/sparklines_pack.json vs data/series/*.json consistency, 0 NaN/Inf, strictly ascending dates, single-file size budget (<5MB).
2. web/knowledge.js + data/knowledge/*.json (6 shards) cover 100% of manifest.json indicator IDs with rich methodology & transparent upstream code lineage.
3. data/global_economy.json (>=180 countries) & data/cn_provinces.json (==31 provinces) & data/cn_cities_house.json (>=70 cities) & data/cn_rates_curves.json (>=12 curves).
4. data/health.json & data/ops_digest.json exist & valid schema.
5. index.html and web/ have zero root-absolute "/web/" or "/data/" paths and zero external CDNs.
6. Deployable static file count < 5,000 (Cloudflare Pages limit) & pure Python stdlib AST gate across scripts/**/*.py.
"""
import ast
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from config_loader import load_indicators_config
from validator import decode_series_points

MAX_SINGLE_JSON_BYTES = 5 * 1024 * 1024
MAX_MANIFEST_LITE_BYTES = 250 * 1024


def main() -> int:
    errors = []

    # 1. Config vs Manifest vs Manifest Lite vs Sparklines Pack vs Series
    specs = load_indicators_config(ROOT / "config" / "indicators.yaml")
    spec_ids = [str(s["id"]) for s in specs]
    if len(spec_ids) < 370:
        errors.append(f"config/indicators.yaml expected >=370 indicators, got {len(spec_ids)}")
    if len(spec_ids) != len(set(spec_ids)):
        errors.append("Duplicate indicator IDs in config/indicators.yaml")

    manifest_path = ROOT / "data" / "manifest.json"
    manifest_lite_path = ROOT / "data" / "manifest_lite.json"
    sparklines_path = ROOT / "data" / "sparklines_pack.json"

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
            fsize = sp.stat().st_size
            if fsize > MAX_SINGLE_JSON_BYTES:
                errors.append(f"Series {ind_id} exceeds 5MB single-file gate ({fsize} bytes)")
            sdata = json.loads(sp.read_text(encoding="utf-8"))
            pts = decode_series_points(sdata)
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

    # 1b. Dual-layer index (manifest_lite.json & sparklines_pack.json) contract
    lite_kb = 0.0
    if not manifest_lite_path.exists():
        errors.append("Missing data/manifest_lite.json")
    else:
        lite_bytes = manifest_lite_path.stat().st_size
        lite_kb = round(lite_bytes / 1024.0, 1)
        if lite_bytes > MAX_MANIFEST_LITE_BYTES:
            errors.append(
                f"data/manifest_lite.json ({lite_kb} KB) exceeds {MAX_MANIFEST_LITE_BYTES // 1024} KB budget"
            )
        lite = json.loads(manifest_lite_path.read_text(encoding="utf-8"))
        if lite.get("fmt") != "manifest-lite-v1":
            errors.append(f"Unexpected manifest_lite fmt: {lite.get('fmt')}")
        cols = lite.get("columns") or []
        rows = lite.get("rows") or []
        if "id" not in cols:
            errors.append("data/manifest_lite.json missing 'id' column")
        else:
            id_col = cols.index("id")
            lite_ids = [str(r[id_col]) for r in rows if isinstance(r, list) and len(r) == len(cols)]
            if set(lite_ids) != set(manifest_ids):
                errors.append(
                    f"data/manifest_lite.json row mismatch (got {len(lite_ids)} vs manifest {len(manifest_ids)})"
                )

    if not sparklines_path.exists():
        errors.append("Missing data/sparklines_pack.json")
    else:
        spack = json.loads(sparklines_path.read_text(encoding="utf-8"))
        smap = spack.get("sparklines") or {}
        if set(smap.keys()) != set(manifest_ids):
            errors.append(
                f"data/sparklines_pack.json key mismatch (got {len(smap)} vs manifest {len(manifest_ids)})"
            )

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

    # 2b. Knowledge v3.0 6-shard 100% authored methodology & transparent data lineage check
    k_idx_path = ROOT / "data" / "knowledge" / "index.json"
    k_shard_ids = set()
    if not k_idx_path.exists():
        errors.append("Missing data/knowledge/index.json")
    else:
        k_idx = json.loads(k_idx_path.read_text(encoding="utf-8"))
        shards_meta = k_idx.get("shards") or {}
        if len(shards_meta) != 6:
            errors.append(f"Expected 6 knowledge shards, got {len(shards_meta)}")
        for _, smeta in shards_meta.items():
            sp = ROOT / "data" / "knowledge" / f"{smeta.get('slug')}.json"
            if not sp.exists():
                errors.append(f"Missing knowledge shard file: {sp.relative_to(ROOT)}")
                continue
            if sp.stat().st_size > MAX_SINGLE_JSON_BYTES:
                errors.append(f"Knowledge shard {sp.name} exceeds 5MB limit")
            sdoc = json.loads(sp.read_text(encoding="utf-8"))
            for iid, rec in (sdoc.get("entries") or {}).items():
                k_shard_ids.add(iid)
                lin = rec.get("lineage") or {}
                if not (rec.get("summary") and rec.get("formula") and rec.get("pitfalls")):
                    errors.append(f"Knowledge shard {sp.name} entry {iid} missing summary/formula/pitfalls")
                if not (lin.get("adapter") and lin.get("upstream_code") and int(lin.get("points") or 0) >= 3):
                    errors.append(f"Knowledge shard {sp.name} entry {iid} incomplete lineage")
        if manifest_ids and k_shard_ids != set(manifest_ids):
            errors.append(f"Knowledge shards ID mismatch: shard={len(k_shard_ids)} vs manifest={len(manifest_ids)}")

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

    # 6. Cloudflare Pages <5,000 file budget & pure Python stdlib AST check across scripts/
    deploy_file_count = sum(
        1 for p in ROOT.rglob("*")
        if p.is_file() and ".git" not in p.parts and "__pycache__" not in p.parts
    )
    if deploy_file_count >= 5000:
        errors.append(f"Deployable file count ({deploy_file_count}) exceeds 5,000 static hosting gate")

    if hasattr(sys, "stdlib_module_names"):
        py_stdlib = set(sys.stdlib_module_names)
    else:
        import pkgutil
        import sysconfig

        paths = sysconfig.get_paths()
        py_stdlib = set(sys.builtin_module_names) | {"__future__"}
        for pkey in ("stdlib", "platstdlib"):
            sdir = Path(paths.get(pkey, ""))
            if not sdir.is_dir():
                continue
            for scan_dir in (sdir, sdir / "lib-dynload"):
                if scan_dir.is_dir():
                    py_stdlib |= {m.name for m in pkgutil.iter_modules([str(scan_dir)])}
            py_stdlib |= {p.stem for p in sdir.glob("*.py")}
            py_stdlib |= {p.name for p in sdir.iterdir() if p.is_dir() and (p / "__init__.py").exists()}
    stdlib_mods = py_stdlib | {
        "adapters", "config_loader", "validator", "fetch_all", "notify_ops",
        "build_cn_cities_house", "build_cn_provinces", "build_cn_rates_curves",
        "build_global_economy", "build_knowledge", "common", "http_client",
        "api_server",
    }
    for pyf in sorted((ROOT / "scripts").rglob("*.py")):
        tree = ast.parse(pyf.read_text(encoding="utf-8"), filename=str(pyf))
        for node in tree.body:
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    if top not in stdlib_mods:
                        errors.append(f"Unconditional non-stdlib import '{top}' in {pyf.relative_to(ROOT)}")
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                top = node.module.split(".")[0]
                if top not in stdlib_mods:
                    errors.append(f"Unconditional non-stdlib from-import '{top}' in {pyf.relative_to(ROOT)}")

    if errors:
        print("[VERIFY_RELEASE FAILED]")
        for e in errors:
            print(f"  - {e}")
        return 1

    print(
        f"[VERIFY_RELEASE PASSED] indicators={len(spec_ids)}, manifest_lite={lite_kb}KB, "
        f"knowledge=100%({len(k_shard_ids)}/6shards), models=parity_ok, global={ge_count}x{ge_metrics}, "
        f"country_archives={arch_count}, cities_house={cities_count}, provinces=31, "
        f"cn_rates_curves={curves_count}, files={deploy_file_count}, stdlib=pure, "
        f"health=ok, ops_digest=ok, pwa=ok, frontend_relative=ok"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
