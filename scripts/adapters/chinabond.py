"""ChinaBond (yield.chinabond.com.cn) official annual yield curve .xlsx adapter (stdlib only).

Supports:
1. Gzipped cold-year archive (data/static/chinabond_archive.json.gz) so completed historical years
   (< current_year) are never re-downloaded across runs or across build_cn_rates_curves.py.
2. High-water-mark incremental fetching via existing_points so daily runs only download current_year.
"""
from datetime import date, timedelta
import gzip
import io
import json
import os
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple
import xml.etree.ElementTree as ET
import zipfile

from .http_client import get_bytes

CHINABOND_YEAR_URL = "https://yield.chinabond.com.cn/cbweb-mn/yc/downYearBzqx"
COLD_ARCHIVE_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "static" / "chinabond_archive.json.gz"
ARCHIVE_TENORS: Tuple[float, ...] = (0.08, 0.25, 0.5, 1.0, 2.0, 3.0, 5.0, 7.0, 10.0, 15.0, 20.0, 30.0, 50.0)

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

_COLD_LOADED = False
_COLD_DIRTY = False
_COLD_DATA: Dict[str, Dict[str, Dict[str, float]]] = {}
_COLD_LOCK = threading.Lock()


def _get_lock(key: Tuple[str, int]) -> threading.Lock:
    with _CACHE_LOCK:
        lk = _KEY_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _KEY_LOCKS[key] = lk
        return lk


def resolve_curve_id(curve: str) -> str:
    return CURVE_IDS.get(curve, curve)


def _immutable_before_year(today: Optional[date] = None) -> int:
    ref = today or date.today()
    # Allow prior year refresh during Jan 1..15 for year-end settlement completeness
    if ref.month == 1 and ref.day <= 15:
        return ref.year - 1
    return ref.year


def _ensure_cold_loaded() -> None:
    global _COLD_LOADED, _COLD_DATA
    if _COLD_LOADED:
        return
    with _COLD_LOCK:
        if _COLD_LOADED:
            return
        if COLD_ARCHIVE_PATH.exists():
            try:
                with gzip.open(COLD_ARCHIVE_PATH, "rt", encoding="utf-8") as gz:
                    loaded = json.load(gz)
                if isinstance(loaded, dict) and isinstance(loaded.get("curves"), dict):
                    _COLD_DATA = loaded["curves"]
            except Exception:
                _COLD_DATA = {}
        _COLD_LOADED = True


def flush_cold_archive() -> bool:
    """Persist any newly fetched immutable historical years to data/static/chinabond_archive.json.gz."""
    global _COLD_DIRTY
    with _COLD_LOCK:
        if not _COLD_DIRTY or not _COLD_DATA:
            return False
        COLD_ARCHIVE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = COLD_ARCHIVE_PATH.with_suffix(f".tmp.{os.getpid()}.gz")
        payload = {"fmt": "chinabond-cold-v1", "tenors": list(ARCHIVE_TENORS), "curves": _COLD_DATA}
        raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        with gzip.open(tmp_path, "wb", compresslevel=6) as gz:
            gz.write(raw_bytes)
        os.replace(tmp_path, COLD_ARCHIVE_PATH)
        _COLD_DIRTY = False
        return True


def _read_from_cold(yc_id: str, year: int) -> Optional[Dict[str, Dict[float, float]]]:
    _ensure_cold_loaded()
    y_str = str(year)
    with _COLD_LOCK:
        c_block = _COLD_DATA.get(yc_id)
        if not c_block or y_str not in c_block:
            return None
        raw_days = c_block[y_str]
        out: Dict[str, Dict[float, float]] = {}
        for d_str, t_list in raw_days.items():
            if isinstance(t_list, list):
                day_map: Dict[float, float] = {}
                for idx, val in enumerate(t_list):
                    if val is not None and idx < len(ARCHIVE_TENORS):
                        day_map[ARCHIVE_TENORS[idx]] = float(val)
                if day_map:
                    out[d_str] = day_map
            elif isinstance(t_list, dict):
                out[d_str] = {float(k): float(v) for k, v in t_list.items() if v is not None}
        return out


def _record_to_cold(yc_id: str, year: int, parsed: Dict[str, Dict[float, float]]) -> None:
    global _COLD_DIRTY
    if not parsed or hasattr(get_bytes, "_mock_name"):
        return
    _ensure_cold_loaded()
    y_str = str(year)
    compact_year: Dict[str, Any] = {}
    for d_str in sorted(parsed.keys()):
        day_map = parsed[d_str]
        row = []
        has_any = False
        for t in ARCHIVE_TENORS:
            v = _match_tenor(day_map, t)
            if v is not None:
                row.append(round(float(v), 4))
                has_any = True
            else:
                row.append(None)
        if has_any:
            compact_year[d_str] = row
    if not compact_year:
        return
    with _COLD_LOCK:
        c_block = _COLD_DATA.setdefault(yc_id, {})
        if c_block.get(y_str) != compact_year:
            c_block[y_str] = compact_year
            _COLD_DIRTY = True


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


def fetch_curve_year(
    curve: str,
    year: int,
    timeout: int = 25,
    use_cold_archive: bool = True,
) -> Dict[str, Dict[float, float]]:
    yc_id = resolve_curve_id(curve)
    yr_int = int(year)
    key = (yc_id, yr_int)
    with _CACHE_LOCK:
        cached = _YEAR_CACHE.get(key)
        if cached is not None:
            return cached

    is_immutable = use_cold_archive and yr_int < _immutable_before_year() and not hasattr(get_bytes, "_mock_name")
    if is_immutable:
        cold_hit = _read_from_cold(yc_id, yr_int)
        if cold_hit is not None:
            with _CACHE_LOCK:
                _YEAR_CACHE[key] = cold_hit
            return cold_hit

    with _get_lock(key):
        with _CACHE_LOCK:
            cached = _YEAR_CACHE.get(key)
            if cached is not None:
                return cached

        if is_immutable:
            cold_hit = _read_from_cold(yc_id, yr_int)
            if cold_hit is not None:
                with _CACHE_LOCK:
                    _YEAR_CACHE[key] = cold_hit
                return cold_hit

        raw = get_bytes(
            CHINABOND_YEAR_URL,
            params={
                "year": str(yr_int),
                "wrjxCBFlag": "0",
                "zblx": "txy",
                "ycDefId": yc_id,
                "locale": "zh_CN",
            },
            timeout=timeout,
            curl_fallback=True,
        )
        parsed = parse_chinabond_xlsx(raw)
        if is_immutable and parsed:
            _record_to_cold(yc_id, yr_int, parsed)
        with _CACHE_LOCK:
            _YEAR_CACHE[key] = parsed
        return parsed


def fetch_curve_history(
    curve: str,
    start_year: int = 2018,
    end_year: Optional[int] = None,
    timeout: int = 25,
    use_cold_archive: bool = True,
) -> Dict[str, Dict[float, float]]:
    ey = end_year or date.today().year
    merged: Dict[str, Dict[float, float]] = {}
    errors: List[str] = []
    for yr in range(int(start_year), int(ey) + 1):
        try:
            yr_data = fetch_curve_year(curve, yr, timeout=timeout, use_cold_archive=use_cold_archive)
            merged.update(yr_data)
        except Exception as exc:
            errors.append(f"{yr}:{exc}")
    flush_cold_archive()
    if not merged and errors:
        raise RuntimeError(f"ChinaBond fetch failed for {curve}: {'; '.join(errors[:3])}")
    return merged


def fetch_chinabond(
    upstream: Dict[str, Any],
    timeout: int = 25,
    existing_points: Optional[Sequence[Sequence[Any]]] = None,
) -> List[Tuple[Any, Any]]:
    curve = str(upstream["curve"])
    tenor = float(upstream["tenor"])
    start_year = int(upstream.get("start_year", 2018))
    minus_curve: Optional[str] = upstream.get("minus_curve")
    minus_tenor: Optional[float] = (
        float(upstream["minus_tenor"]) if upstream.get("minus_tenor") is not None else None
    )
    scale = float(upstream.get("scale", 1.0))

    effective_start_year = start_year
    can_incremental = bool(existing_points and len(existing_points) >= 60)
    if can_incremental and existing_points:
        try:
            last_dt = date.fromisoformat(str(existing_points[-1][0])[:10])
            effective_start_year = max(start_year, (last_dt - timedelta(days=40)).year)
        except ValueError:
            can_incremental = False

    primary = fetch_curve_history(curve, start_year=effective_start_year, timeout=timeout)
    secondary = (
        fetch_curve_history(minus_curve, start_year=effective_start_year, timeout=timeout)
        if minus_curve
        else (primary if minus_tenor is not None else None)
    )

    fresh_points: Dict[str, float] = {}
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
        fresh_points[d] = val

    if can_incremental and existing_points and fresh_points:
        merged_by_date: Dict[str, float] = {
            str(item[0])[:10]: float(item[1]) for item in existing_points if len(item) >= 2
        }
        merged_by_date.update(fresh_points)
        return [(d, merged_by_date[d]) for d in sorted(merged_by_date.keys())]

    return [(d, fresh_points[d]) for d in sorted(fresh_points.keys())]
