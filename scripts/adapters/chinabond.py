"""ChinaBond (yield.chinabond.com.cn) official annual yield curve .xlsx adapter (stdlib only)."""
from datetime import date
import io
import threading
from typing import Any, Dict, List, Optional, Tuple
import xml.etree.ElementTree as ET
import zipfile

from .http_client import get_bytes

CHINABOND_YEAR_URL = "https://yield.chinabond.com.cn/cbweb-mn/yc/downYearBzqx"

CURVE_IDS: Dict[str, str] = {
    "cgb": "2c9081e50a2f9606010a3068cae70001",        # 中债国债收益率曲线
    "cdb": "8a8b2ca037a7ca910137bfaa94fa5057",        # 中债国开债收益率曲线
    "lgb": "998183ff8c00f640018c32d4721a0d16",        # 财政部-中国地方政府债券收益率曲线
    "ncd_aaa": "8308218D1D030E0DE0540010E03EE6DA",    # 中债商业银行同业存单收益率曲线(AAA)
    "ncd_aap": "8308218DB7D90E0DE0540010E03EE6DA",    # 中债商业银行同业存单收益率曲线(AA+)
    "mtn_aaa": "2c9081880fa9d507010fb8505b393fe7",    # 中债中短期票据收益率曲线(AAA)
    "mtn_aap": "2c90818811d3f4ae0111e8b341f560e0",    # 中债中短期票据收益率曲线(AA+)
    "mtn_aa": "2c9081e50a2f9606010a30acdae40176",     # 中债中短期票据收益率曲线(AA)
    "mtn_aam": "2c90818811d3f4ae0111e8d016e560e6",    # 中债中短期票据收益率曲线(AA-)
    "lgfv_aaa": "2c9081e91b55cc84011be3c53b710598",   # 中债城投债收益率曲线(AAA)
    "lgfv_aap": "2c9081e91b55cc84011bd98af3dc1533",   # 中债城投债收益率曲线(AA+)
    "lgfv_aa": "2c9081e91b55cc84011c07e9991e15c9",    # 中债城投债收益率曲线(AA)
    "tier2_aaam": "8a8b2cee67a9cd3a0167ac48fc234850", # 中债商业银行二级资本债收益率曲线(AAA-)
    "tier2_aap": "8a8b2cee67a9cd3a0167ac533bc03f4f",  # 中债商业银行二级资本债收益率曲线(AA+)
}

_YEAR_CACHE: Dict[Tuple[str, int], Dict[str, Dict[float, float]]] = {}
_CACHE_LOCK = threading.Lock()
_KEY_LOCKS: Dict[Tuple[str, int], threading.Lock] = {}


def _get_lock(key: Tuple[str, int]) -> threading.Lock:
    with _CACHE_LOCK:
        lk = _KEY_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _KEY_LOCKS[key] = lk
        return lk


def resolve_curve_id(curve: str) -> str:
    return CURVE_IDS.get(curve, curve)


def parse_chinabond_xlsx(raw_bytes: bytes) -> Dict[str, Dict[float, float]]:
    """Parse ChinaBond annual curve .xlsx into { 'YYYY-MM-DD': { tenor_years: yield_pct } }."""
    if not raw_bytes or not raw_bytes[:2] == b"PK":
        return {}
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    out: Dict[str, Dict[float, float]] = {}
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        shared: List[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            sroot = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sroot.findall("s:si", ns):
                shared.append("".join(t.text or "" for t in si.findall(".//s:t", ns)))

        sheet_name = "xl/worksheets/sheet1.xml"
        if sheet_name not in zf.namelist():
            sheets = [n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")]
            if not sheets:
                return {}
            sheet_name = sorted(sheets)[0]

        root = ET.fromstring(zf.read(sheet_name))
        for row_idx, row in enumerate(root.findall(".//s:sheetData/s:row", ns)):
            if row_idx == 0:
                continue
            vals: List[str] = []
            for cell in row.findall("s:c", ns):
                ctype = cell.attrib.get("t", "")
                if ctype == "inlineStr":
                    val = "".join(t.text or "" for t in cell.findall(".//s:t", ns))
                elif ctype == "s":
                    vnode = cell.find("s:v", ns)
                    idx = int(vnode.text) if vnode is not None and vnode.text else -1
                    val = shared[idx] if 0 <= idx < len(shared) else ""
                else:
                    vnode = cell.find("s:v", ns)
                    val = vnode.text if vnode is not None and vnode.text else ""
                vals.append(val.strip())
            if len(vals) < 4:
                continue
            raw_date = vals[0].replace("/", "-")[:10]
            if len(raw_date) != 10 or raw_date[4] != "-":
                continue
            try:
                tenor = round(float(vals[2]), 4)
                yld = float(vals[3])
            except ValueError:
                continue
            out.setdefault(raw_date, {})[tenor] = yld
    return out


def _match_tenor(day_map: Dict[float, float], target: float) -> Optional[float]:
    if target in day_map:
        return day_map[target]
    best_k: Optional[float] = None
    best_diff = 0.02
    for k in day_map:
        diff = abs(k - target)
        if diff < best_diff:
            best_diff = diff
            best_k = k
    return day_map[best_k] if best_k is not None else None


def fetch_curve_year(curve: str, year: int, timeout: int = 25) -> Dict[str, Dict[float, float]]:
    yc_id = resolve_curve_id(curve)
    key = (yc_id, int(year))
    with _CACHE_LOCK:
        cached = _YEAR_CACHE.get(key)
        if cached is not None:
            return cached

    with _get_lock(key):
        with _CACHE_LOCK:
            cached = _YEAR_CACHE.get(key)
            if cached is not None:
                return cached

        raw = get_bytes(
            CHINABOND_YEAR_URL,
            params={
                "year": str(year),
                "wrjxCBFlag": "0",
                "zblx": "txy",
                "ycDefId": yc_id,
                "locale": "zh_CN",
            },
            timeout=timeout,
            curl_fallback=True,
        )
        parsed = parse_chinabond_xlsx(raw)
        with _CACHE_LOCK:
            _YEAR_CACHE[key] = parsed
        return parsed


def fetch_curve_history(
    curve: str,
    start_year: int = 2018,
    end_year: Optional[int] = None,
    timeout: int = 25,
) -> Dict[str, Dict[float, float]]:
    ey = end_year or date.today().year
    merged: Dict[str, Dict[float, float]] = {}
    errors: List[str] = []
    for yr in range(int(start_year), int(ey) + 1):
        try:
            yr_data = fetch_curve_year(curve, yr, timeout=timeout)
            merged.update(yr_data)
        except Exception as exc:
            errors.append(f"{yr}:{exc}")
    if not merged and errors:
        raise RuntimeError(f"ChinaBond fetch failed for {curve}: {'; '.join(errors[:3])}")
    return merged


def fetch_chinabond(upstream: Dict[str, Any], timeout: int = 25) -> List[Tuple[Any, Any]]:
    curve = str(upstream["curve"])
    tenor = float(upstream["tenor"])
    start_year = int(upstream.get("start_year", 2018))
    minus_curve: Optional[str] = upstream.get("minus_curve")
    minus_tenor: Optional[float] = (
        float(upstream["minus_tenor"]) if upstream.get("minus_tenor") is not None else None
    )
    scale = float(upstream.get("scale", 1.0))

    primary = fetch_curve_history(curve, start_year=start_year, timeout=timeout)
    secondary = (
        fetch_curve_history(minus_curve, start_year=start_year, timeout=timeout)
        if minus_curve
        else (primary if minus_tenor is not None else None)
    )

    points: List[Tuple[str, float]] = []
    for d in sorted(primary.keys()):
        v1 = _match_tenor(primary[d], tenor)
        if v1 is None:
            continue
        val = v1
        if secondary is not None and minus_tenor is not None:
            d2 = secondary.get(d)
            if not d2:
                continue
            v2 = _match_tenor(d2, minus_tenor)
            if v2 is None:
                continue
            val = v1 - v2
        if scale != 1.0:
            val = val * scale
        points.append((d, val))
    return points
