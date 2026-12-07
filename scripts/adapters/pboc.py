"""PBOC (pbc.gov.cn) official policy rates & liquidity tools adapter (zero third-party deps)."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import threading
from typing import Any, Dict, List, Optional, Tuple

from .http_client import get_text

PBOC_BASE = "https://www.pbc.gov.cn"
OMO_INDEX_URL = f"{PBOC_BASE}/zhengcehuobisi/125207/125213/125431/125475/index.html"
RATE_TABLE_INDEX_URL = f"{PBOC_BASE}/zhengcehuobisi/125207/125213/125440/125838/125885/125896/index.html"
MORTGAGE_INDEX_URL = f"{PBOC_BASE}/zhengcehuobisi/125207/125213/125440/125838/5470606/index.html"
LIQUIDITY_INDEX_URL = f"{PBOC_BASE}/zhengcehuobisi/125207/125213/5727710/index.html"
STATIC_HISTORY_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "static" / "pboc_policy_history.json"

_CACHE: Dict[str, Any] = {}
_LOCK = threading.Lock()
_KEY_LOCKS: Dict[str, threading.Lock] = {}
_Q_CN = {"一": "03", "二": "06", "三": "09", "四": "12"}


def _get_lock(key: str) -> threading.Lock:
    with _LOCK:
        lk = _KEY_LOCKS.get(key)
        if lk is None:
            lk = threading.Lock()
            _KEY_LOCKS[key] = lk
        return lk


def _clean_html(html: str) -> str:
    h = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h)).strip()
    txt = re.sub(r"(\d)\s*\.\s*(\d)", r"\1.\2", txt)
    txt = re.sub(r"(\d)\s+%", r"\1%", txt)
    return txt


def _extract_cn_date(txt: str) -> Optional[str]:
    m = re.search(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", txt)
    if m:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m2 = re.search(r"(\d{4})-(\d{2})-(\d{2})", txt)
    if m2:
        return f"{m2.group(1)}-{m2.group(2)}-{m2.group(3)}"
    return None


def _parse_num_cell(raw: str) -> Optional[float]:
    s = re.sub(r"[\s,亿元%]", "", raw or "")
    if not s or s in ("-", "—", "--", "－", "无"):
        return 0.0
    try:
        return float(s)
    except ValueError:
        return None


def parse_omo_notice_html(html: str) -> Dict[str, Any]:
    txt = _clean_html(html)
    dt = _extract_cn_date(txt)
    if not dt:
        return {}
    out: Dict[str, Any] = {"date": dt}
    # Match exact table/text tokens for 隔夜 & 7天 reverse repo
    if "隔夜逆回购" in txt:
        m_on = re.search(r"隔夜\s+(\d+\.\d+)%", txt)
        if not m_on:
            m_on = re.search(r"隔夜[^%]{0,25}?(\d+\.\d+)%", txt)
        if m_on and 0.3 <= float(m_on.group(1)) <= 6.0:
            out["隔夜"] = float(m_on.group(1))
    if "逆回购" in txt:
        m_7d = re.search(r"7\s*天\s+(\d+\.\d+)%", txt)
        if not m_7d:
            m_7d = re.search(r"7\s*天[^%]{0,25}?(\d+\.\d+)%", txt)
        if m_7d and 0.5 <= float(m_7d.group(1)) <= 6.0:
            out["7天"] = float(m_7d.group(1))
    return out


def parse_slf_table_html(html: str) -> Dict[str, Any]:
    txt = _clean_html(html)
    dt = _extract_cn_date(txt)
    if not dt or "常备借贷便利" not in txt:
        return {}
    out: Dict[str, Any] = {"date": dt}
    for label, pat in (
        ("隔夜", r"隔夜\s+(\d+\.\d+)%"),
        ("7天", r"7\s*天\s+(\d+\.\d+)%"),
        ("1个月", r"1\s*个\s*月\s+(\d+\.\d+)%"),
    ):
        m = re.search(pat, txt)
        if m:
            out[label] = float(m.group(1))
    return out


def parse_reloan_table_html(html: str) -> Dict[str, Any]:
    txt = _clean_html(html)
    dt = _extract_cn_date(txt)
    if not dt or "再贷款" not in txt:
        return {}
    out: Dict[str, Any] = {"date": dt}
    for label, pat in (
        ("支农支小3月", r"3\s*个\s*月\s+(\d+\.\d+)%"),
        ("支农支小6月", r"6\s*个\s*月\s+(\d+\.\d+)%"),
        ("支农支小1年", r"1\s*年\s+(\d+\.\d+)%"),
        ("金融稳定", r"金融稳定再贷款\s+(\d+\.\d+)%"),
        ("再贴现", r"再贴现\s+(\d+\.\d+)%"),
    ):
        m = re.search(pat, txt)
        if m:
            out[label] = float(m.group(1))
    return out


def parse_mortgage_notice_html(html: str) -> Optional[Tuple[str, float]]:
    txt = _clean_html(html)
    m_q = re.search(r"(\d{4})\s*年\s*第\s*([一二三四])\s*季度", txt)
    m_v = re.search(r"加权平均利率为\s*(\d+\.\d+)%", txt)
    if not m_q or not m_v:
        return None
    dt = f"{m_q.group(1)}-{_Q_CN[m_q.group(2)]}-01"
    return (dt, float(m_v.group(1)))


def parse_liquidity_table_html(html: str) -> Optional[Dict[str, Any]]:
    txt = _clean_html(html)
    m_ym = re.search(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*中央银行各项工具", txt)
    if not m_ym:
        return None
    ym = f"{int(m_ym.group(1)):04d}-{int(m_ym.group(2)):02d}-01"

    # Isolate the innermost data <table> containing 工具名称 & 净投放 (skip PBOC site header nav tables)
    target_html = ""
    for tbl in re.findall(r"<table[^>]*>(?:(?!</?table).)*?</table>", html, flags=re.S | re.I):
        if "工具名称" in tbl and "净投放" in tbl:
            target_html = tbl
            break
    if not target_html:
        return None

    rows_out: List[Dict[str, Any]] = []
    cur_group = ""
    saw_header = False
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", target_html, flags=re.S | re.I):
        cells = [_clean_html(td) for td in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, flags=re.S | re.I)]
        if len(cells) < 4:
            continue
        if any("工具名称" in c or "工具类型" in c for c in cells):
            saw_header = True
            continue
        if not saw_header:
            continue
        if len(cells) >= 5:
            cur_group = cells[0] or cur_group
            name, inj, drn, net = cells[1], cells[2], cells[3], cells[4]
        else:
            name, inj, drn, net = cells[0], cells[1], cells[2], cells[3]
        if not name:
            continue
        p_inj, p_drn, p_net = _parse_num_cell(inj), _parse_num_cell(drn), _parse_num_cell(net)
        if p_inj is None and p_drn is None and p_net is None:
            continue
        rows_out.append(
            {
                "group": cur_group,
                "name": name,
                "inject": p_inj,
                "drain": p_drn,
                "net": p_net,
            }
        )
    if not rows_out:
        return None
    return {"date": ym, "month": ym[:7], "rows": rows_out}


def _cached_fetch(key: str, loader: Any) -> Any:
    with _LOCK:
        if key in _CACHE:
            return _CACHE[key]
    with _get_lock(key):
        with _LOCK:
            if key in _CACHE:
                return _CACHE[key]
        val = loader()
        with _LOCK:
            _CACHE[key] = val
        return val


def _load_static_history() -> Dict[str, Any]:
    if not STATIC_HISTORY_PATH.exists():
        return {}
    return json.loads(STATIC_HISTORY_PATH.read_text(encoding="utf-8"))


def _fetch_latest_omo(timeout: int = 20) -> List[Dict[str, Any]]:
    def _load() -> List[Dict[str, Any]]:
        idx = get_text(OMO_INDEX_URL, timeout=timeout, curl_fallback=True)
        links = [
            u
            for u in re.findall(r'href="(/zhengcehuobisi/125207/125213/125431/125475/[^"]+/index\.html)"', idx)
            if not u.endswith("/125475/index.html")
        ]
        links = list(dict.fromkeys(links))[:20]

        def _one(u: str) -> Dict[str, Any]:
            try:
                return parse_omo_notice_html(get_text(PBOC_BASE + u, timeout=timeout, curl_fallback=True))
            except Exception:
                return {}

        with ThreadPoolExecutor(max_workers=6) as ex:
            return [r for r in ex.map(_one, links) if r.get("date")]

    return _cached_fetch("omo_latest", _load)


def _fetch_rate_tables(timeout: int = 20) -> Dict[str, List[Dict[str, Any]]]:
    def _load() -> Dict[str, List[Dict[str, Any]]]:
        idx = get_text(RATE_TABLE_INDEX_URL, timeout=timeout, curl_fallback=True)
        pairs = re.findall(
            r'href="(/zhengcehuobisi/125207/125213/125440/125838/125885/125896/[^"]+/index\.html)"[^>]*>([^<]+)<',
            idx,
        )
        slf_urls = [u for u, t in pairs if "常备借贷便利" in t]
        reloan_urls = [u for u, t in pairs if "再贷款" in t]

        def _get_slf(u: str) -> Dict[str, Any]:
            try:
                return parse_slf_table_html(get_text(PBOC_BASE + u, timeout=timeout, curl_fallback=True))
            except Exception:
                return {}

        def _get_reloan(u: str) -> Dict[str, Any]:
            try:
                return parse_reloan_table_html(get_text(PBOC_BASE + u, timeout=timeout, curl_fallback=True))
            except Exception:
                return {}

        with ThreadPoolExecutor(max_workers=6) as ex:
            slf_rows = [r for r in ex.map(_get_slf, list(dict.fromkeys(slf_urls))) if r.get("date")]
            reloan_rows = [r for r in ex.map(_get_reloan, list(dict.fromkeys(reloan_urls))) if r.get("date")]
        return {"slf": slf_rows, "reloan": reloan_rows}

    return _cached_fetch("rate_tables", _load)


def fetch_pboc_liquidity_monthly(timeout: int = 20) -> List[Dict[str, Any]]:
    def _load() -> List[Dict[str, Any]]:
        idx = get_text(LIQUIDITY_INDEX_URL, timeout=timeout, curl_fallback=True)
        urls = list(
            dict.fromkeys(
                u
                for u in re.findall(r'href="(/zhengcehuobisi/125207/125213/5727710/[^"]+/index\.html)"', idx)
                if not u.endswith("/5727710/index.html")
            )
        )

        def _one(u: str) -> Optional[Dict[str, Any]]:
            try:
                return parse_liquidity_table_html(get_text(PBOC_BASE + u, timeout=timeout, curl_fallback=True))
            except Exception:
                return None

        with ThreadPoolExecutor(max_workers=6) as ex:
            items = [r for r in ex.map(_one, urls) if r]
        items.sort(key=lambda x: x["date"])
        return items

    return _cached_fetch("liquidity_monthly", _load)


def _fetch_mortgage_rates(timeout: int = 20) -> List[Tuple[str, float]]:
    def _load() -> List[Tuple[str, float]]:
        idx = get_text(MORTGAGE_INDEX_URL, timeout=timeout, curl_fallback=True)
        urls = list(
            dict.fromkeys(
                u
                for u in re.findall(
                    r'href="(/zhengcehuobisi/125207/125213/125440/125838/5470606/[^"]+/index\.html)"',
                    idx,
                )
                if not u.endswith("/5470606/index.html")
            )
        )

        def _one(u: str) -> Optional[Tuple[str, float]]:
            try:
                return parse_mortgage_notice_html(get_text(PBOC_BASE + u, timeout=timeout, curl_fallback=True))
            except Exception:
                return None

        with ThreadPoolExecutor(max_workers=6) as ex:
            return [r for r in ex.map(_one, urls) if r]

    return _cached_fetch("mortgage_rates", _load)


def fetch_pboc(upstream: Dict[str, Any], timeout: int = 20) -> List[Tuple[Any, Any]]:
    kind = str(upstream["kind"])
    hist = _load_static_history()

    if kind == "omo_rate":
        tenor = str(upstream["tenor"])
        base_key = "omo_on" if tenor == "隔夜" else "omo_7d"
        merged: Dict[str, float] = {str(d): float(v) for d, v in (hist.get(base_key) or [])}
        for row in _fetch_latest_omo(timeout=timeout):
            if tenor in row:
                merged[str(row["date"])] = float(row[tenor])
        return [(d, merged[d]) for d in sorted(merged.keys())]

    if kind == "mlf_rate":
        return [(str(d), float(v)) for d, v in (hist.get("mlf_1y") or [])]

    if kind == "ioer_rate":
        return [(str(d), float(v)) for d, v in (hist.get("ioer") or [])]

    if kind == "slf_rate":
        tenor = str(upstream["tenor"])
        rows = _fetch_rate_tables(timeout=timeout)["slf"]
        return [(r["date"], r[tenor]) for r in rows if tenor in r]

    if kind == "reloan_rate":
        item = str(upstream["item"])
        rows = _fetch_rate_tables(timeout=timeout)["reloan"]
        return [(r["date"], r[item]) for r in rows if item in r]

    if kind == "mortgage_rate":
        return _fetch_mortgage_rates(timeout=timeout)

    if kind == "liquidity_net":
        tool = str(upstream["tool"])
        months = fetch_pboc_liquidity_monthly(timeout=timeout)
        pts: List[Tuple[str, float]] = []
        for m in months:
            if tool == "OMO_ALL":
                vals = [
                    r["net"]
                    for r in m["rows"]
                    if ("逆回购" in r["name"]) and r["net"] is not None
                ]
                if vals:
                    pts.append((m["date"], round(sum(vals), 2)))
            else:
                match_map = {
                    "MLF": "中期借贷便利",
                    "SLF": "常备借贷便利",
                    "PSL": "抵押补充贷款",
                    "STRUCTURAL": "其他结构性货币政策工具",
                    "BOND": "国债买卖",
                    "TREASURY": "中央国库现金管理",
                }
                needle = match_map.get(tool, tool)
                for r in m["rows"]:
                    if needle in r["name"] and r["net"] is not None:
                        pts.append((m["date"], float(r["net"])))
                        break
        return pts

    raise ValueError(f"Unsupported PBOC kind: {kind}")
