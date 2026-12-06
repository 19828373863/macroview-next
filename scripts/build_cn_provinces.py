#!/usr/bin/env python3
"""Build data/cn_provinces.json from verified 2025 official provincial communique data."""
import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from validator import atomic_write_json

REGION_ORDER = ["东部", "中部", "西部", "东北"]


def build_provinces_payload(
    raw: Dict[str, Any],
    updated_at: str,
    cities_house: Dict[str, Any] = None,
) -> Dict[str, Any]:
    raw_provinces = raw.get("provinces") or []
    if not raw_provinces:
        raise ValueError("Source provinces list is empty")

    total_gdp = sum(float(p["gdp_cny_100m"]) for p in raw_provinces)
    total_pop = sum(float(p["population_10k"]) for p in raw_provinces)
    if total_gdp <= 0:
        raise ValueError("Total provincial GDP must be positive")

    nat_bench = raw.get("national_benchmark") or {}
    nat_yoy = float(nat_bench.get("gdp_yoy") or 0.0)
    nat_pc = float(nat_bench.get("gdp_per_capita_cny") or 0.0)

    house_by_prov: Dict[str, List[Dict[str, Any]]] = {}
    if isinstance(cities_house, dict):
        for c in cities_house.get("cities") or []:
            prov_name = str(c.get("province") or "").strip()
            if prov_name:
                house_by_prov.setdefault(prov_name, []).append(c)

    sorted_rows = sorted(raw_provinces, key=lambda x: float(x["gdp_cny_100m"]), reverse=True)
    provinces: List[Dict[str, Any]] = []
    region_buckets: Dict[str, Dict[str, Any]] = {}

    for idx, p in enumerate(sorted_rows, start=1):
        name = str(p["name"]).strip()
        gdp = round(float(p["gdp_cny_100m"]), 2)
        pop = round(float(p["population_10k"]), 2)
        yoy = round(float(p["gdp_yoy"]), 2)
        pop_chg = round(float(p.get("pop_chg_10k", 0.0)), 2)
        region = str(p["region"]).strip()

        gdp_per_capita_cny = round(gdp * 10000.0 / pop) if pop > 0 else None
        share_pct = round(gdp / total_gdp * 100.0, 2)
        pop_share_pct = round(pop / total_pop * 100.0, 2) if total_pop > 0 else None
        pop_yoy_pct = round(pop_chg / max(1.0, pop - pop_chg) * 100.0, 2) if pop > 0 else None
        gdp_vs_nat_pp = round(yoy - nat_yoy, 2) if nat_yoy else None
        per_capita_vs_nat_pct = (
            round(gdp_per_capita_cny / nat_pc * 100.0, 1)
            if gdp_per_capita_cny and nat_pc > 0
            else None
        )

        prov_cities = house_by_prov.get(name) or []
        new_vals = [c["new_yoy"] for c in prov_cities if c.get("new_yoy") is not None]
        sec_vals = [c["sec_yoy"] for c in prov_cities if c.get("sec_yoy") is not None]

        provinces.append(
            {
                "rank": idx,
                "name": name,
                "region": region,
                "gdp_cny_100m": gdp,
                "gdp_yoy": yoy,
                "gdp_vs_nat_pp": gdp_vs_nat_pp,
                "population_10k": pop,
                "pop_share_pct": pop_share_pct,
                "pop_chg_10k": pop_chg,
                "pop_yoy_pct": pop_yoy_pct,
                "gdp_per_capita_cny": gdp_per_capita_cny,
                "per_capita_vs_nat_pct": per_capita_vs_nat_pct,
                "share_pct": share_pct,
                "house_cities_count": len(prov_cities),
                "house_new_yoy_avg": round(sum(new_vals) / len(new_vals), 2) if new_vals else None,
                "house_sec_yoy_avg": round(sum(sec_vals) / len(sec_vals), 2) if sec_vals else None,
            }
        )

        bucket = region_buckets.setdefault(
            region, {"region": region, "count": 0, "gdp_cny_100m": 0.0, "population_10k": 0.0}
        )
        bucket["count"] += 1
        bucket["gdp_cny_100m"] += gdp
        bucket["population_10k"] += pop

    region_summary: List[Dict[str, Any]] = []
    ordered_regions = [r for r in REGION_ORDER if r in region_buckets] + [
        r for r in sorted(region_buckets.keys()) if r not in REGION_ORDER
    ]
    for r in ordered_regions:
        b = region_buckets[r]
        reg_gdp = round(b["gdp_cny_100m"], 2)
        reg_pop = round(b["population_10k"], 2)
        region_summary.append(
            {
                "region": r,
                "count": b["count"],
                "gdp_cny_100m": reg_gdp,
                "share_pct": round(reg_gdp / total_gdp * 100.0, 2),
                "population_10k": reg_pop,
                "gdp_per_capita_cny": round(reg_gdp * 10000.0 / reg_pop) if reg_pop > 0 else None,
            }
        )

    return {
        "updated_at": updated_at,
        "year": int(raw.get("year", 2025)),
        "source": str(raw.get("source") or ""),
        "national_benchmark": raw.get("national_benchmark") or {},
        "provincial_total": {
            "count": len(provinces),
            "gdp_cny_100m": round(total_gdp, 2),
            "population_10k": round(total_pop, 2),
        },
        "region_summary": region_summary,
        "provinces": provinces,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build China 31-province macro dataset.")
    parser.add_argument(
        "--input",
        type=Path,
        default=ROOT_DIR / "data" / "static" / "cn_provinces_2025.json",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT_DIR / "data" / "cn_provinces.json",
    )
    parser.add_argument(
        "--cities-house",
        type=Path,
        default=ROOT_DIR / "data" / "cn_cities_house.json",
    )
    args = parser.parse_args()

    raw = json.loads(args.input.read_text(encoding="utf-8"))
    cities_house = (
        json.loads(args.cities_house.read_text(encoding="utf-8"))
        if args.cities_house.exists()
        else None
    )
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = build_provinces_payload(raw, updated_at=now_iso, cities_house=cities_house)
    if cities_house:
        payload["house_latest_date"] = cities_house.get("latest_date")
    atomic_write_json(args.output, payload)
    print(
        f"[OK] Built {args.output} ({len(payload['provinces'])} provinces, "
        f"top3={[p['name'] for p in payload['provinces'][:3]]})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
