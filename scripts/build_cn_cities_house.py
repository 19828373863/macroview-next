#!/usr/bin/env python3
"""Build data/cn_cities_house.json from Eastmoney NBS 70-city monthly housing price index."""
import argparse
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapters.http_client import get_json
from validator import atomic_write_json

BASE_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"

# Official NBS 70-city tier classification (4 Tier-1, 31 Tier-2, 35 Tier-3)
TIER1_CITIES = {"北京", "上海", "广州", "深圳"}
TIER2_CITIES = {
    "天津", "石家庄", "太原", "呼和浩特", "沈阳", "大连", "长春", "哈尔滨",
    "南京", "杭州", "宁波", "合肥", "福州", "厦门", "南昌", "济南", "青岛",
    "郑州", "武汉", "长沙", "南宁", "海口", "重庆", "成都", "贵阳", "昆明",
    "西安", "兰州", "西宁", "银川", "乌鲁木齐",
}

CITY_TO_PROVINCE: Dict[str, str] = {
    "北京": "北京", "上海": "上海", "天津": "天津", "重庆": "重庆",
    "广州": "广东", "深圳": "广东", "惠州": "广东", "湛江": "广东", "韶关": "广东",
    "南京": "江苏", "无锡": "江苏", "徐州": "江苏", "扬州": "江苏",
    "杭州": "浙江", "宁波": "浙江", "温州": "浙江", "金华": "浙江",
    "济南": "山东", "青岛": "山东", "烟台": "山东", "济宁": "山东",
    "福州": "福建", "厦门": "福建", "泉州": "福建",
    "石家庄": "河北", "唐山": "河北", "秦皇岛": "河北",
    "沈阳": "辽宁", "大连": "辽宁", "丹东": "辽宁", "锦州": "辽宁",
    "长春": "吉林", "吉林": "吉林", "哈尔滨": "黑龙江", "牡丹江": "黑龙江",
    "合肥": "安徽", "蚌埠": "安徽", "安庆": "安徽",
    "南昌": "江西", "九江": "江西", "赣州": "江西",
    "郑州": "河南", "洛阳": "河南", "平顶山": "河南",
    "武汉": "湖北", "宜昌": "湖北", "襄阳": "湖北",
    "长沙": "湖南", "岳阳": "湖南", "常德": "湖南",
    "成都": "四川", "泸州": "四川", "南充": "四川",
    "南宁": "广西", "桂林": "广西", "北海": "广西",
    "海口": "海南", "三亚": "海南", "昆明": "云南", "大理": "云南",
    "贵阳": "贵州", "遵义": "贵州", "太原": "山西", "呼和浩特": "内蒙古",
    "包头": "内蒙古", "西安": "陕西", "兰州": "甘肃", "西宁": "青海",
    "银川": "宁夏", "乌鲁木齐": "新疆",
}


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


def _tier_for(city: str) -> str:
    if city in TIER1_CITIES:
        return "一线"
    if city in TIER2_CITIES:
        return "二线"
    return "三线"


def fetch_all_70_city_rows(min_date: str = "2011-01-01", timeout: int = 25) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for page in range(1, 35):
        payload = get_json(
            BASE_URL,
            params={
                "reportName": "RPT_ECONOMY_HOUSE_PRICE",
                "columns": "REPORT_DATE,CITY,FIRST_COMHOUSE_SAME,FIRST_COMHOUSE_SEQUENTIAL,SECOND_HOUSE_SAME,SECOND_HOUSE_SEQUENTIAL",
                "pageSize": 500,
                "pageNumber": page,
                "sortColumns": "REPORT_DATE",
                "sortTypes": "-1",
            },
            timeout=timeout,
            curl_fallback=True,
        )
        if not payload.get("success"):
            raise RuntimeError(f"Eastmoney 70-city API error: {payload.get('message')}")
        res = payload.get("result") or {}
        batch = res.get("data") or []
        if not batch:
            break
        rows.extend(batch)
        oldest = str(batch[-1].get("REPORT_DATE") or "")[:10]
        total_pages = int(res.get("pages") or 1)
        if page >= total_pages or (min_date and oldest and oldest < min_date):
            break
    return rows


def build_cn_cities_payload(rows: List[Dict[str, Any]], updated_at: str) -> Dict[str, Any]:
    by_city: Dict[str, Dict[str, Dict[str, Optional[float]]]] = {}
    all_dates: set = set()
    for r in rows:
        city = str(r.get("CITY") or "").strip()
        dt = str(r.get("REPORT_DATE") or "")[:10]
        if not city or len(dt) != 10:
            continue
        all_dates.add(dt)
        by_city.setdefault(city, {})[dt] = {
            "ny": _to_float(r.get("FIRST_COMHOUSE_SAME")),
            "nm": _to_float(r.get("FIRST_COMHOUSE_SEQUENTIAL")),
            "sy": _to_float(r.get("SECOND_HOUSE_SAME")),
            "sm": _to_float(r.get("SECOND_HOUSE_SEQUENTIAL")),
        }

    if not all_dates:
        raise ValueError("No valid 70-city housing rows found")

    dates = sorted(all_dates)
    latest_date = dates[-1]
    tier_order = {"一线": 0, "二线": 1, "三线": 2}
    cities_out: List[Dict[str, Any]] = []
    tier_buckets: Dict[str, Dict[str, List[float]]] = {
        "一线": {"ny": [], "nm": [], "sy": [], "sm": []},
        "二线": {"ny": [], "nm": [], "sy": [], "sm": []},
        "三线": {"ny": [], "nm": [], "sy": [], "sm": []},
    }

    for city, dmap in by_city.items():
        tier = _tier_for(city)
        c_dates = sorted(dmap.keys())
        cur_dt = c_dates[-1]
        cur = dmap[cur_dt]
        for k in ("ny", "nm", "sy", "sm"):
            if cur[k] is not None and cur_dt == latest_date:
                tier_buckets[tier][k].append(cur[k])

        ny_arr = [dmap.get(d, {}).get("ny") for d in dates]
        nm_arr = [dmap.get(d, {}).get("nm") for d in dates]
        sy_arr = [dmap.get(d, {}).get("sy") for d in dates]
        sm_arr = [dmap.get(d, {}).get("sm") for d in dates]

        cities_out.append({
            "city": city,
            "province": CITY_TO_PROVINCE.get(city, ""),
            "tier": tier,
            "latest_date": cur_dt,
            "new_yoy": cur["ny"],
            "new_mom": cur["nm"],
            "sec_yoy": cur["sy"],
            "sec_mom": cur["sm"],
            "new_yoy_series": ny_arr,
            "new_mom_series": nm_arr,
            "sec_yoy_series": sy_arr,
            "sec_mom_series": sm_arr,
        })

    cities_out.sort(key=lambda c: (tier_order.get(c["tier"], 9), -(c["sec_yoy"] if c["sec_yoy"] is not None else -999)))

    def _avg(vals: List[float]) -> Optional[float]:
        return round(sum(vals) / len(vals), 2) if vals else None

    tier_summary = []
    for t_name in ("一线", "二线", "三线"):
        b = tier_buckets[t_name]
        tier_summary.append({
            "tier": t_name,
            "count": sum(1 for c in cities_out if c["tier"] == t_name),
            "new_yoy_avg": _avg(b["ny"]),
            "new_mom_avg": _avg(b["nm"]),
            "sec_yoy_avg": _avg(b["sy"]),
            "sec_mom_avg": _avg(b["sm"]),
        })

    return {
        "updated_at": updated_at,
        "source": "国家统计局 70 个大中城市商品住宅销售价格变动情况（via 东方财富）",
        "base_note": "同比指数：上年同月=100；环比指数：上月=100",
        "latest_date": latest_date,
        "city_count": len(cities_out),
        "dates": dates,
        "tier_summary": tier_summary,
        "cities": cities_out,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build China 70-city monthly housing price dataset.")
    parser.add_argument("--output", type=Path, default=ROOT_DIR / "data" / "cn_cities_house.json")
    parser.add_argument("--min-date", type=str, default="2011-01-01")
    parser.add_argument("--timeout", type=int, default=25)
    args = parser.parse_args()

    t0 = time.monotonic()
    rows = fetch_all_70_city_rows(min_date=args.min_date, timeout=args.timeout)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = build_cn_cities_payload(rows, updated_at=now_iso)
    atomic_write_json(args.output, payload)
    size_kb = args.output.stat().st_size / 1024.0
    print(
        f"[OK] Built {args.output} ({size_kb:.1f} KB, cities={payload['city_count']}, "
        f"months={len(payload['dates'])}, latest={payload['latest_date']}) in {time.monotonic() - t0:.1f}s"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
