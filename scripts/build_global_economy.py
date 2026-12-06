#!/usr/bin/env python3
"""Build data/global_economy.json from World Bank Open Data API v2."""
import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapters.imf import fetch_imf_weo_indicator
from adapters.worldbank import fetch_wb_countries, fetch_wb_indicator
from validator import atomic_write_json

WB_INDICATORS: Dict[str, Tuple[str, float, int]] = {
    # metric_key: (wb_code, scale, decimals)
    "gdp_usd_bn": ("NY.GDP.MKTP.CD", 1e-9, 2),
    "gdp_growth": ("NY.GDP.MKTP.KD.ZG", 1.0, 2),
    "gdp_per_capita": ("NY.GDP.PCAP.CD", 1.0, 0),
    "cpi": ("FP.CPI.TOTL.ZG", 1.0, 2),
    "unemp": ("SL.UEM.TOTL.ZS", 1.0, 2),
    "trade_gdp": ("NE.TRD.GNFS.ZS", 1.0, 1),
    "debt_gdp": ("GC.DOD.TOTL.GD.ZS", 1.0, 1),
}

NAME_ZH: Dict[str, str] = {
    "USA": "美国",
    "CHN": "中国",
    "DEU": "德国",
    "JPN": "日本",
    "IND": "印度",
    "GBR": "英国",
    "FRA": "法国",
    "ITA": "意大利",
    "BRA": "巴西",
    "CAN": "加拿大",
    "RUS": "俄罗斯",
    "MEX": "墨西哥",
    "KOR": "韩国",
    "AUS": "澳大利亚",
    "ESP": "西班牙",
    "IDN": "印度尼西亚",
    "TUR": "土耳其",
    "NLD": "荷兰",
    "SAU": "沙特阿拉伯",
    "CHE": "瑞士",
    "POL": "波兰",
    "ARG": "阿根廷",
    "BEL": "比利时",
    "SWE": "瑞典",
    "IRL": "爱尔兰",
    "ARE": "阿联酋",
    "SGP": "新加坡",
    "ISR": "以色列",
    "AUT": "奥地利",
    "THA": "泰国",
    "NOR": "挪威",
    "PHL": "菲律宾",
    "VNM": "越南",
    "BGD": "孟加拉国",
    "MYS": "马来西亚",
    "DNK": "丹麦",
    "COL": "哥伦比亚",
    "HKG": "中国香港",
    "ZAF": "南非",
    "EGY": "埃及",
    "IRN": "伊朗",
    "PAK": "巴基斯坦",
    "ROU": "罗马尼亚",
    "CHL": "智利",
    "CZE": "捷克",
    "FIN": "芬兰",
    "PRT": "葡萄牙",
    "PER": "秘鲁",
    "KAZ": "哈萨克斯坦",
    "IRQ": "伊拉克",
    "NZL": "新西兰",
    "GRC": "希腊",
    "DZA": "阿尔及利亚",
    "NGA": "尼日利亚",
    "QAT": "卡塔尔",
    "HUN": "匈牙利",
    "UKR": "乌克兰",
    "KWT": "科威特",
    "ETH": "埃塞俄比亚",
    "MAR": "摩洛哥",
    "SVK": "斯洛伐克",
    "CUB": "古巴",
    "DOM": "多米尼加",
    "ECU": "厄瓜多尔",
    "PRI": "波多黎各",
    "KEN": "肯尼亚",
    "OMN": "阿曼",
    "BGR": "保加利亚",
    "GTM": "危地马拉",
    "UZB": "乌兹别克斯坦",
    "AGO": "安哥拉",
    "VEN": "委内瑞拉",
    "HRV": "克罗地亚",
    "LUX": "卢森堡",
    "LKA": "斯里兰卡",
    "CRI": "哥斯达黎加",
    "PAN": "巴拿马",
    "URY": "乌拉圭",
    "LTU": "立陶宛",
    "SRB": "塞尔维亚",
    "TZA": "坦桑尼亚",
    "GHA": "加纳",
    "BLR": "白俄罗斯",
    "AZE": "阿塞拜疆",
    "SVN": "斯洛文尼亚",
    "MMR": "缅甸",
    "CIV": "科特迪瓦",
    "MAC": "中国澳门",
    "KHM": "柬埔寨",
    "LAO": "老挝",
    "BRN": "文莱",
}

G7_SET: Set[str] = {"USA", "JPN", "DEU", "GBR", "FRA", "ITA", "CAN"}
G20_SET: Set[str] = {
    "ARG", "AUS", "BRA", "CAN", "CHN", "FRA", "DEU", "IND", "IDN", "ITA",
    "JPN", "MEX", "RUS", "SAU", "ZAF", "KOR", "TUR", "GBR", "USA",
}
BRICS_SET: Set[str] = {"BRA", "RUS", "IND", "CHN", "ZAF", "EGY", "ETH", "IRN", "ARE", "IDN"}
ASEAN_SET: Set[str] = {"BRN", "KHM", "IDN", "LAO", "MYS", "MMR", "PHL", "SGP", "THA", "VNM"}
OCEANIA_SET: Set[str] = {"AUS", "NZL", "PNG", "FJI", "WSM", "TON", "VUT", "SLB", "FSM", "KIR", "PLW", "MHL"}
AFRICA_MEA_SET: Set[str] = {"DZA", "EGY", "LBY", "MAR", "TUN", "DJI"}
ASIA_ECS_SET: Set[str] = {"KAZ", "UZB", "TKM", "KGZ", "TJK", "AZE", "ARM", "GEO", "TUR"}


def _continent_tag(iso3: str, region_id: str) -> str:
    if iso3 in OCEANIA_SET:
        return "OCEANIA"
    if region_id == "EAS":
        return "ASIA"
    if region_id == "SAS":
        return "ASIA"
    if region_id == "MEA":
        return "AFRICA" if iso3 in AFRICA_MEA_SET else "ASIA"
    if region_id == "ECS":
        return "ASIA" if iso3 in ASIA_ECS_SET else "EUROPE"
    if region_id in ("NAC", "LCN"):
        return "AMERICAS"
    if region_id == "SSF":
        return "AFRICA"
    return "OTHER"


def _region_zh(continent: str) -> str:
    mapping = {
        "ASIA": "亚洲",
        "EUROPE": "欧洲",
        "AMERICAS": "美洲",
        "AFRICA": "非洲",
        "OCEANIA": "大洋洲",
    }
    return mapping.get(continent, "其他")


def _groups_for(iso3: str, continent: str) -> List[str]:
    groups: List[str] = []
    if iso3 in G7_SET:
        groups.append("G7")
    if iso3 in G20_SET:
        groups.append("G20")
    if iso3 in BRICS_SET:
        groups.append("BRICS")
    if iso3 in ASEAN_SET:
        groups.append("ASEAN")
    if continent != "OTHER":
        groups.append(continent)
    return groups


def _latest_value(
    series: Dict[int, float],
    scale: float,
    decimals: int,
    max_year: Optional[int] = None,
) -> Tuple[Optional[int], Optional[float]]:
    if not series:
        return None, None
    keys = [y for y in series.keys() if max_year is None or y <= max_year]
    if not keys:
        return None, None
    latest_y = max(keys)
    val = round(series[latest_y] * scale, decimals)
    if decimals == 0:
        val = int(val)
    return latest_y, val


def _recent_sparkline(
    series: Dict[int, float], end_year: int, span: int, scale: float, decimals: int
) -> List[Optional[float]]:
    start_y = end_year - span + 1
    out: List[Optional[float]] = []
    for y in range(start_y, end_year + 1):
        raw = series.get(y)
        if raw is None:
            out.append(None)
        else:
            v = round(raw * scale, decimals)
            out.append(int(v) if decimals == 0 else v)
    return out


def build_global_economy_payload(
    countries_meta: Dict[str, Dict[str, Any]],
    indicator_data: Dict[str, Dict[str, Dict[int, float]]],
    updated_at: str,
    start_year: int = 1980,
    top_n: int = 80,
    race_top_k: int = 20,
    imf_debt_data: Optional[Dict[str, Dict[int, float]]] = None,
    imf_vintage: str = "",
) -> Dict[str, Any]:
    gdp_map = indicator_data.get("gdp_usd_bn") or {}
    growth_map = indicator_data.get("gdp_growth") or {}

    all_gdp_years = [
        y
        for iso3, ys in gdp_map.items()
        if iso3 in countries_meta
        for y in ys.keys()
        if y >= start_year
    ]
    if not all_gdp_years:
        raise ValueError("No valid sovereign GDP observations found")

    latest_year = max(all_gdp_years)
    # Require a recent GDP reading (within 3 years of latest_year) to enter the main table
    min_recent_year = latest_year - 3

    country_entries: List[Dict[str, Any]] = []
    for iso3, meta in countries_meta.items():
        gdp_series = gdp_map.get(iso3) or {}
        year_gdp, gdp_val = _latest_value(gdp_series, 1e-9, 2)
        if gdp_val is None or year_gdp is None or year_gdp < min_recent_year:
            continue

        continent = _continent_tag(iso3, str(meta.get("region_id") or ""))
        latest_block: Dict[str, Any] = {
            "gdp_usd_bn": gdp_val,
            "year_gdp": year_gdp,
        }
        for key, (_, scale, decimals) in WB_INDICATORS.items():
            if key == "gdp_usd_bn":
                continue
            if key == "debt_gdp" and imf_debt_data:
                y_imf, v_imf = _latest_value(
                    imf_debt_data.get(iso3) or {}, scale, decimals, max_year=latest_year
                )
                if v_imf is not None and y_imf is not None:
                    latest_block["debt_gdp"] = v_imf
                    latest_block["year_debt_gdp"] = y_imf
                    latest_block["debt_source"] = "IMF WEO"
                    continue
            y_m, v_m = _latest_value((indicator_data.get(key) or {}).get(iso3) or {}, scale, decimals)
            latest_block[key] = v_m
            if y_m is not None:
                latest_block[f"year_{key}"] = y_m
                if key == "debt_gdp":
                    latest_block["debt_source"] = "World Bank"

        country_entries.append(
            {
                "iso3": iso3,
                "name_zh": NAME_ZH.get(iso3, meta["name_en"]),
                "name_en": meta["name_en"],
                "region": _region_zh(continent),
                "groups": _groups_for(iso3, continent),
                "latest": latest_block,
                "gdp_sparkline": _recent_sparkline(gdp_series, year_gdp, 15, 1e-9, 2),
                "growth_sparkline": _recent_sparkline(
                    growth_map.get(iso3) or {}, year_gdp, 15, 1.0, 2
                ),
            }
        )

    country_entries.sort(key=lambda item: float(item["latest"]["gdp_usd_bn"]), reverse=True)
    top_countries = country_entries[:top_n]

    # Build Bar Chart Race: every sovereign country that ever entered global Top-K since start_year
    race_years = list(range(start_year, latest_year + 1))
    race_iso3s: Set[str] = set()
    for y in race_years:
        ranked_y = [
            (iso3, ys[y])
            for iso3, ys in gdp_map.items()
            if iso3 in countries_meta and y in ys and ys[y] is not None
        ]
        ranked_y.sort(key=lambda pair: pair[1], reverse=True)
        for iso3, _ in ranked_y[:race_top_k]:
            race_iso3s.add(iso3)

    race_series: List[Dict[str, Any]] = []
    for iso3 in sorted(
        race_iso3s,
        key=lambda code: max((gdp_map.get(code) or {}).values(), default=0.0),
        reverse=True,
    ):
        meta = countries_meta[iso3]
        continent = _continent_tag(iso3, str(meta.get("region_id") or ""))
        ys = gdp_map.get(iso3) or {}
        values = [
            round(ys[y] * 1e-9, 2) if y in ys and ys[y] is not None else None for y in race_years
        ]
        race_series.append(
            {
                "iso3": iso3,
                "name_zh": NAME_ZH.get(iso3, meta["name_en"]),
                "region": _region_zh(continent),
                "values": values,
            }
        )

    source_label = (
        f"World Bank Open Data (CC BY 4.0) · IMF {imf_vintage or 'WEO'} (via DBnomics)"
        if imf_debt_data
        else "World Bank Open Data (CC BY 4.0)"
    )

    return {
        "updated_at": updated_at,
        "latest_year": latest_year,
        "source": source_label,
        "countries": top_countries,
        "race": {
            "years": race_years,
            "series": race_series,
        },
    }


def patch_global_economy_imf_debt(
    existing: Dict[str, Any],
    imf_debt_data: Dict[str, Dict[int, float]],
    imf_vintage: str,
    updated_at: str,
) -> Dict[str, Any]:
    """Patch an existing global_economy.json payload with IMF WEO General Government Debt."""
    latest_year = int(existing.get("latest_year") or 2025)
    patched = dict(existing)
    countries = []
    for c in existing.get("countries") or []:
        c_copy = dict(c)
        latest = dict(c.get("latest") or {})
        iso3 = str(c.get("iso3") or "").upper()
        y_imf, v_imf = _latest_value(imf_debt_data.get(iso3) or {}, 1.0, 1, max_year=latest_year)
        if v_imf is not None and y_imf is not None:
            latest["debt_gdp"] = v_imf
            latest["year_debt_gdp"] = y_imf
            latest["debt_source"] = "IMF WEO"
        elif latest.get("debt_gdp") is not None and "debt_source" not in latest:
            latest["debt_source"] = "World Bank"
        c_copy["latest"] = latest
        countries.append(c_copy)
    patched["updated_at"] = updated_at
    patched["source"] = (
        f"World Bank Open Data (CC BY 4.0) · IMF {imf_vintage or 'WEO'} (via DBnomics)"
    )
    patched["countries"] = countries
    return patched


def main() -> int:
    parser = argparse.ArgumentParser(description="Build global_economy.json from World Bank & IMF WEO APIs.")
    parser.add_argument(
        "--output", type=Path, default=ROOT_DIR / "data" / "global_economy.json"
    )
    parser.add_argument("--start-year", type=int, default=1980)
    parser.add_argument("--timeout", type=int, default=30)
    parser.add_argument(
        "--patch-imf-debt",
        action="store_true",
        help="Fast incremental mode: keep existing WB indicators and refresh debt_gdp from live IMF WEO.",
    )
    args = parser.parse_args()

    t0 = time.monotonic()
    if args.patch_imf_debt:
        existing = json.loads(args.output.read_text(encoding="utf-8"))
        t_imf = time.monotonic()
        imf_vintage, imf_debt_data = fetch_imf_weo_indicator(
            "GGXWDG_NGDP", start_year=args.start_year, timeout=args.timeout
        )
        ms_imf = int((time.monotonic() - t_imf) * 1000)
        print(
            f"[OK]   {'debt_gdp_imf':<16} ({imf_vintage + '/GGXWDG':<18}) "
            f"countries={len(imf_debt_data)} [{ms_imf}ms]"
        )
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        payload = patch_global_economy_imf_debt(existing, imf_debt_data, imf_vintage, now_iso)
        atomic_write_json(args.output, payload)
        covered = sum(1 for c in payload["countries"] if c["latest"].get("debt_gdp") is not None)
        print(
            f"\n[DONE] Patched {args.output} (debt_gdp={covered}/{len(payload['countries'])}) "
            f"in {time.monotonic() - t0:.1f}s"
        )
        return 0
    print("[INFO] Fetching World Bank sovereign countries metadata...")
    countries_meta = fetch_wb_countries(timeout=args.timeout)
    print(f"[OK]   Loaded {len(countries_meta)} sovereign countries/territories")

    indicator_data: Dict[str, Dict[str, Dict[int, float]]] = {}
    for metric_key, (wb_code, _, _) in WB_INDICATORS.items():
        t1 = time.monotonic()
        data = fetch_wb_indicator(wb_code, start_year=args.start_year, timeout=args.timeout)
        indicator_data[metric_key] = data
        ms = int((time.monotonic() - t1) * 1000)
        print(f"[OK]   {metric_key:<16} ({wb_code:<18}) countries={len(data)} [{ms}ms]")

    t_imf = time.monotonic()
    imf_vintage, imf_debt_data = fetch_imf_weo_indicator(
        "GGXWDG_NGDP", start_year=args.start_year, timeout=args.timeout
    )
    ms_imf = int((time.monotonic() - t_imf) * 1000)
    print(
        f"[OK]   {'debt_gdp_imf':<16} ({imf_vintage + '/GGXWDG':<18}) "
        f"countries={len(imf_debt_data)} [{ms_imf}ms]"
    )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = build_global_economy_payload(
        countries_meta=countries_meta,
        indicator_data=indicator_data,
        updated_at=now_iso,
        start_year=args.start_year,
        imf_debt_data=imf_debt_data,
        imf_vintage=imf_vintage,
    )
    atomic_write_json(args.output, payload)
    size_kb = args.output.stat().st_size / 1024.0
    total_s = time.monotonic() - t0
    print(
        f"\n[DONE] Wrote {args.output} ({size_kb:.1f} KB, "
        f"countries={len(payload['countries'])}, race_series={len(payload['race']['series'])}, "
        f"latest_year={payload['latest_year']}) in {total_s:.1f}s"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
