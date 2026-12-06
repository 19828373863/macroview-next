"""Eastmoney public historical K-line API adapter (global indices, commodities & FX)."""
from typing import Any, Dict, List, Tuple

from .http_client import get_json

KLINE_URL = "https://push2his.eastmoney.com/api/qt/stock/kline/get"


def parse_eastmoney_kline_response(
    payload: Any,
    value_index: int = 2,
    scale: float = 1.0,
    min_date: str = "2000-01-01",
) -> List[Tuple[Any, Any]]:
    """Parse Eastmoney kline JSON payload -> [(date_str, float_value)].

    Default fields2='f51,f52,f53,f54,f55' yields CSV bars:
    [0]=date, [1]=open, [2]=close, [3]=high, [4]=low.
    """
    if not isinstance(payload, dict):
        raise ValueError("Unexpected Eastmoney kline response format")
    data = payload.get("data")
    if not isinstance(data, dict):
        raise ValueError("Eastmoney kline response missing data block")
    klines = data.get("klines") or []

    points: List[Tuple[Any, Any]] = []
    for row in klines:
        if not isinstance(row, str):
            continue
        parts = row.split(",")
        if len(parts) <= value_index:
            continue
        raw_date = parts[0].strip()
        if min_date and raw_date < min_date:
            continue
        raw_val = parts[value_index].strip()
        if not raw_val:
            continue
        try:
            num = float(raw_val)
            if scale != 1.0:
                num = num * scale
        except (TypeError, ValueError):
            continue
        points.append((raw_date, num))
    return points


def fetch_eastmoney_kline(
    upstream: Dict[str, Any], timeout: int = 20
) -> List[Tuple[Any, Any]]:
    secid = str(upstream["secid"]).strip()
    klt = int(upstream.get("klt", 101))
    fqt = int(upstream.get("fqt", 0))
    beg = str(upstream.get("beg", "20050101"))
    end = str(upstream.get("end", "20500101"))
    lmt = int(upstream.get("lmt", 10000))
    value_index = int(upstream.get("value_index", 2))
    scale = float(upstream.get("scale", 1.0))
    min_date = str(upstream.get("min_date") or "2000-01-01")

    payload = get_json(
        KLINE_URL,
        params={
            "secid": secid,
            "fields1": "f1,f2,f3,f4,f5,f6",
            "fields2": "f51,f52,f53,f54,f55",
            "klt": klt,
            "fqt": fqt,
            "beg": beg,
            "end": end,
            "lmt": lmt,
        },
        timeout=timeout,
        curl_fallback=True,
    )
    return parse_eastmoney_kline_response(
        payload, value_index=value_index, scale=scale, min_date=min_date
    )
