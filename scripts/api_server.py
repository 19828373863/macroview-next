#!/usr/bin/env python3
"""MacroView Next Outbound Open Data API v1 + Static Preview Server (Pure Python stdlib).

Serves both the static web application (/) and the RESTful Open Data API (/api/v1/*)
on a single port with JSON/CSV formatting, date-range slicing, multi-series batch alignment,
official caliber/link metadata, CORS, ETag caching, and optional API-key enforcement via
the MACROVIEW_API_KEYS environment variable (comma-separated).
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import re
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from validator import decode_series_points

ID_RE = re.compile(r"^[a-z0-9_]{1,64}$")
ISO3_RE = re.compile(r"^[A-Z]{3}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

GROUP_SLUGS = {
    "中国宏观": "cn_macro",
    "美国宏观": "us_macro",
    "国际宏观": "global_macro",
    "利率与债券": "rates_bonds",
    "外汇与大宗": "fx_commodities",
    "股市与金融压力": "equities_stress",
}


class MacroDataApiEngine:
    """Stateless-friendly file-backed MacroView API v1 request processor."""

    def __init__(self, root_dir: Path = ROOT, api_keys: set[str] | None = None):
        self.root = Path(root_dir)
        self.data_dir = self.root / "data"
        self._cache: dict[str, tuple[float, Any]] = {}
        env_keys = os.environ.get("MACROVIEW_API_KEYS", "")
        if api_keys is not None:
            self.api_keys = {k.strip() for k in api_keys if k.strip()}
        else:
            self.api_keys = {k.strip() for k in env_keys.split(",") if k.strip()}

    def _read_json(self, rel_path: str) -> Any | None:
        p = self.data_dir / rel_path
        if not p.is_file():
            return None
        mtime = p.stat().st_mtime
        hit = self._cache.get(rel_path)
        if hit and hit[0] == mtime:
            return hit[1]
        doc = json.loads(p.read_text(encoding="utf-8"))
        self._cache[rel_path] = (mtime, doc)
        return doc

    def _get_manifest_index(self) -> tuple[dict, list[dict], dict[str, dict]]:
        manifest = self._read_json("manifest.json") or {}
        inds = manifest.get("indicators") or []
        by_id = {str(i["id"]): i for i in inds if isinstance(i, dict) and i.get("id")}
        return manifest, inds, by_id

    def _get_knowledge_entry(self, ind_id: str, group: str) -> dict:
        slug = GROUP_SLUGS.get(group)
        if not slug:
            return {}
        shard = self._read_json(f"knowledge/{slug}.json") or {}
        return (shard.get("entries") or {}).get(ind_id) or {}

    def _check_auth(self, headers: dict[str, str]) -> bool:
        if not self.api_keys:
            return True
        low = {k.lower(): v.strip() for k, v in headers.items()}
        key = low.get("x-api-key", "")
        if not key:
            auth = low.get("authorization", "")
            if auth.lower().startswith("bearer "):
                key = auth[7:].strip()
        return bool(key and key in self.api_keys)

    @staticmethod
    def _csv_bytes(fieldnames: list[str], rows: list[dict[str, Any]]) -> bytes:
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)
        return buf.getvalue().encode("utf-8")

    @staticmethod
    def _json_response(payload: Any, status: int = 200) -> tuple[int, str, bytes, dict[str, str]]:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        etag = f'W/"{hashlib.sha256(body).hexdigest()[:16]}"'
        return status, "application/json; charset=utf-8", body, {"ETag": etag}

    @staticmethod
    def _csv_response(body: bytes, filename: str) -> tuple[int, str, bytes, dict[str, str]]:
        etag = f'W/"{hashlib.sha256(body).hexdigest()[:16]}"'
        hdrs = {
            "ETag": etag,
            "Content-Disposition": f'inline; filename="{filename}"',
        }
        return 200, "text/csv; charset=utf-8", body, hdrs

    @classmethod
    def _error(cls, status: int, code: str, message: str) -> tuple[int, str, bytes, dict[str, str]]:
        return cls._json_response({"ok": False, "error": {"code": code, "message": message}}, status=status)

    @staticmethod
    def _slice_points(
        pts: list[list[Any]],
        start: str = "",
        end: str = "",
        tail: int | None = None,
        order: str = "asc",
    ) -> list[dict[str, Any]]:
        out = []
        for d, v in pts:
            ds = str(d)
            if start and ds < start:
                continue
            if end and ds > end:
                continue
            out.append({"date": ds, "value": v})
        if tail is not None and tail > 0:
            out = out[-tail:]
        if order == "desc":
            out.reverse()
        return out

    def handle(
        self,
        raw_path: str,
        raw_query: str = "",
        headers: dict[str, str] | None = None,
        method: str = "GET",
    ) -> tuple[int, str, bytes, dict[str, str]]:
        if method == "OPTIONS":
            return 204, "text/plain; charset=utf-8", b"", {}
        if method not in ("GET", "HEAD"):
            return self._error(405, "METHOD_NOT_ALLOWED", "Only GET/HEAD/OPTIONS are supported on /api/v1")
        if not self._check_auth(headers or {}):
            return self._error(401, "UNAUTHORIZED", "Missing or invalid X-API-Key / Bearer token")

        path = unquote(raw_path).rstrip("/") or "/"
        if ".." in path or "//" in path:
            return self._error(400, "INVALID_PATH", "Path traversal sequences are forbidden")

        qs = {k: v[-1] for k, v in parse_qs(raw_query, keep_blank_values=False).items()}
        fmt = qs.get("format", "json").lower()
        if fmt not in ("json", "csv"):
            return self._error(400, "INVALID_FORMAT", "format must be 'json' or 'csv'")

        if path in ("/api/v1", "/api/v1/"):
            manifest, inds, _ = self._get_manifest_index()
            return self._json_response({
                "ok": True,
                "name": "MacroView Next Open Data API",
                "api_version": "1.0",
                "generated_at": manifest.get("generated_at", ""),
                "indicators_count": len(inds),
                "openapi": "/api/v1/openapi.json",
                "endpoints": {
                    "health": "/api/v1/health",
                    "indicators": "/api/v1/indicators?q=PMI&freq=M&limit=20",
                    "indicator_detail": "/api/v1/indicators/{id}?start=2020-01-01&format=json|csv",
                    "batch": "/api/v1/batch?ids=cn_pmi_mfg,us_cpi_yoy&start=2020-01-01&format=json|csv",
                    "countries": "/api/v1/countries?group=G20&format=json|csv",
                    "country_archive": "/api/v1/countries/{iso3}?format=json|csv",
                    "provinces": "/api/v1/provinces?format=json|csv",
                    "cities_housing": "/api/v1/cities-housing?tier=一线&format=json|csv",
                    "cn_rates": "/api/v1/cn-rates?curve=cgb",
                },
            })

        if path == "/api/v1/openapi.json":
            spec = self._read_json("openapi.json")
            if not spec:
                return self._error(404, "NOT_FOUND", "OpenAPI spec not found")
            return self._json_response(spec)

        if path == "/api/v1/health":
            health = self._read_json("health.json") or {}
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "generated_at": health.get("generated_at", ""),
                "overall_status": health.get("overall_status", "unknown"),
                "summary": health.get("summary") or {},
                "alerts": health.get("alerts") or [],
            })

        if path == "/api/v1/indicators":
            manifest, inds, _ = self._get_manifest_index()
            q = qs.get("q", "").strip().lower()
            grp = qs.get("group", "").strip()
            sgrp = qs.get("sub_group", "").strip()
            reg = qs.get("region", "").strip()
            freq = qs.get("freq", "").strip().upper()
            imp_raw = qs.get("important", "").strip().lower()
            only_imp = imp_raw in ("1", "true", "yes")
            try:
                limit = max(1, min(len(inds) or 747, int(qs.get("limit", "50"))))
                offset = max(0, int(qs.get("offset", "0")))
            except ValueError:
                return self._error(400, "INVALID_PARAM", "limit and offset must be integers")

            filtered = []
            for ind in inds:
                if grp and ind.get("group") != grp:
                    continue
                if sgrp and ind.get("sub_group") != sgrp:
                    continue
                if reg and ind.get("region") != reg:
                    continue
                if freq and str(ind.get("freq", "")).upper() != freq:
                    continue
                if only_imp and not ind.get("important"):
                    continue
                if q:
                    hay = f"{ind.get('name','')} {ind.get('id','')} {ind.get('group','')} {ind.get('sub_group','')} {ind.get('region','')} {ind.get('source','')}".lower()
                    if q not in hay:
                        continue
                filtered.append(ind)

            page = filtered[offset : offset + limit]
            rows = [
                {
                    "id": i.get("id"),
                    "name": i.get("name"),
                    "group": i.get("group"),
                    "sub_group": i.get("sub_group"),
                    "region": i.get("region"),
                    "freq": i.get("freq"),
                    "unit": i.get("unit"),
                    "source": i.get("source"),
                    "important": bool(i.get("important")),
                    "start_date": i.get("start_date"),
                    "latest_date": i.get("latest_date"),
                    "latest_value": i.get("latest_value"),
                    "chg": i.get("chg"),
                    "percentile_5y": i.get("percentile_5y"),
                    "count": i.get("count"),
                    "api_url": f"/api/v1/indicators/{i.get('id')}",
                }
                for i in page
            ]
            if fmt == "csv":
                fields = ["id", "name", "group", "sub_group", "region", "freq", "unit", "source", "latest_date", "latest_value", "chg", "percentile_5y", "count"]
                return self._csv_response(self._csv_bytes(fields, rows), "macroview_indicators.csv")
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "generated_at": manifest.get("generated_at", ""),
                "total": len(filtered),
                "offset": offset,
                "limit": limit,
                "count": len(rows),
                "items": rows,
            })

        if path.startswith("/api/v1/indicators/"):
            ind_id = path[len("/api/v1/indicators/") :]
            if not ID_RE.match(ind_id):
                return self._error(400, "INVALID_ID", "Indicator id must match ^[a-z0-9_]{1,64}$")
            _, _, by_id = self._get_manifest_index()
            meta = by_id.get(ind_id)
            if not meta:
                return self._error(404, "NOT_FOUND", f"Indicator '{ind_id}' not found")
            sdoc = self._read_json(f"series/{ind_id}.json")
            if not sdoc:
                return self._error(404, "NOT_FOUND", f"Series data for '{ind_id}' not found")

            start = qs.get("start", "").strip()
            end = qs.get("end", "").strip()
            if (start and not DATE_RE.match(start)) or (end and not DATE_RE.match(end)):
                return self._error(400, "INVALID_DATE", "start/end must use YYYY-MM-DD format")
            tail = None
            if "tail" in qs:
                try:
                    tail = max(1, int(qs["tail"]))
                except ValueError:
                    return self._error(400, "INVALID_PARAM", "tail must be a positive integer")
            order = qs.get("order", "asc").lower()
            if order not in ("asc", "desc"):
                return self._error(400, "INVALID_PARAM", "order must be 'asc' or 'desc'")

            pts = decode_series_points(sdoc)
            points = self._slice_points(pts, start=start, end=end, tail=tail, order=order)
            if fmt == "csv":
                return self._csv_response(self._csv_bytes(["date", "value"], points), f"{ind_id}.csv")

            kdoc = self._get_knowledge_entry(ind_id, str(meta.get("group") or ""))
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "meta": {k: v for k, v in meta.items() if k != "sparkline"},
                "caliber": kdoc.get("caliber") or {},
                "meaning": {
                    "summary": kdoc.get("summary") or meta.get("desc") or "",
                    "significance": kdoc.get("significance") or "",
                    "formula": kdoc.get("formula") or "",
                    "pitfalls": kdoc.get("pitfalls") or "",
                },
                "official_links": kdoc.get("official_links") or [],
                "query": {"start": start or None, "end": end or None, "tail": tail, "order": order, "count": len(points)},
                "points": points,
            })

        if path == "/api/v1/batch":
            raw_ids = [s.strip() for s in qs.get("ids", "").split(",") if s.strip()]
            if not raw_ids or len(raw_ids) > 20:
                return self._error(400, "INVALID_IDS", "Provide 1 to 20 comma-separated indicator ids via ?ids=")
            _, _, by_id = self._get_manifest_index()
            start = qs.get("start", "").strip()
            end = qs.get("end", "").strip()
            if (start and not DATE_RE.match(start)) or (end and not DATE_RE.match(end)):
                return self._error(400, "INVALID_DATE", "start/end must use YYYY-MM-DD format")
            tail = None
            if "tail" in qs:
                try:
                    tail = max(1, int(qs["tail"]))
                except ValueError:
                    return self._error(400, "INVALID_PARAM", "tail must be a positive integer")

            date_set: set[str] = set()
            maps: dict[str, dict[str, Any]] = {}
            series_meta: dict[str, dict[str, Any]] = {}
            for iid in raw_ids:
                if not ID_RE.match(iid) or iid not in by_id:
                    return self._error(404, "NOT_FOUND", f"Indicator '{iid}' not found")
                sdoc = self._read_json(f"series/{iid}.json")
                if not sdoc:
                    return self._error(404, "NOT_FOUND", f"Series data for '{iid}' not found")
                sliced = self._slice_points(decode_series_points(sdoc), start=start, end=end)
                m = {pt["date"]: pt["value"] for pt in sliced}
                maps[iid] = m
                date_set.update(m.keys())
                meta = by_id[iid]
                series_meta[iid] = {
                    "name": meta.get("name"),
                    "unit": meta.get("unit"),
                    "freq": meta.get("freq"),
                    "source": meta.get("source"),
                }

            dates = sorted(date_set)
            if tail is not None:
                dates = dates[-tail:]
            rows = [{"date": d, **{iid: maps[iid].get(d) for iid in raw_ids}} for d in dates]
            if fmt == "csv":
                return self._csv_response(self._csv_bytes(["date", *raw_ids], rows), "macroview_batch.csv")
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "ids": raw_ids,
                "count": len(dates),
                "series": series_meta,
                "rows": rows,
            })

        if path == "/api/v1/countries":
            gdoc = self._read_json("global_economy.json") or {}
            countries = gdoc.get("countries") or []
            grp = qs.get("group", "").strip().upper()
            reg = qs.get("region", "").strip()
            q = qs.get("q", "").strip().lower()
            out = []
            for c in countries:
                if grp and grp != "ALL" and grp not in [str(x).upper() for x in (c.get("groups") or [])]:
                    continue
                if reg and c.get("region") != reg:
                    continue
                if q and q not in f"{c.get('name_zh','')} {c.get('name_en','')} {c.get('iso3','')}".lower():
                    continue
                flat = {
                    "iso3": c.get("iso3"),
                    "name_zh": c.get("name_zh"),
                    "name_en": c.get("name_en"),
                    "region": c.get("region"),
                    **(c.get("latest") or {}),
                }
                out.append(flat)
            if fmt == "csv":
                fields = ["iso3", "name_zh", "name_en", "region", "gdp_usd_bn", "gdp_growth", "gdp_per_capita", "cpi", "unemp", "debt_gdp", "ca_gdp"]
                return self._csv_response(self._csv_bytes(fields, out), "macroview_countries.csv")
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "latest_year": gdoc.get("latest_year"),
                "count": len(out),
                "items": out,
            })

        if path.startswith("/api/v1/countries/"):
            iso3 = path[len("/api/v1/countries/") :].upper()
            if not ISO3_RE.match(iso3):
                return self._error(400, "INVALID_ISO3", "Country code must be 3-letter ISO3 (e.g. CHN, USA)")
            cdoc = self._read_json(f"countries/{iso3}.json")
            if not cdoc:
                return self._error(404, "NOT_FOUND", f"Country archive '{iso3}' not found")
            metric = qs.get("metric", "").strip()
            series_obj = cdoc.get("series") or {}
            if metric:
                pts = series_obj.get(metric)
                if pts is None:
                    return self._error(404, "NOT_FOUND", f"Metric '{metric}' not found for {iso3}")
                rows = [{"year": y, "value": v} for y, v in pts]
                if fmt == "csv":
                    return self._csv_response(self._csv_bytes(["year", "value"], rows), f"{iso3}_{metric}.csv")
                return self._json_response({"ok": True, "api_version": "1.0", "iso3": iso3, "metric": metric, "points": rows})
            if fmt == "csv":
                years = sorted({y for pts in series_obj.values() for y, _ in pts})
                mkeys = sorted(series_obj.keys())
                mmaps = {k: {y: v for y, v in pts} for k, pts in series_obj.items()}
                rows = [{"year": y, **{k: mmaps[k].get(y) for k in mkeys}} for y in years]
                return self._csv_response(self._csv_bytes(["year", *mkeys], rows), f"{iso3}_archive.csv")
            return self._json_response({"ok": True, "api_version": "1.0", **cdoc})

        if path == "/api/v1/provinces":
            pdoc = self._read_json("cn_provinces.json") or {}
            provs = pdoc.get("provinces") or []
            if fmt == "csv":
                fields = list(provs[0].keys()) if provs else ["name"]
                return self._csv_response(self._csv_bytes(fields, provs), "macroview_cn_provinces.csv")
            return self._json_response({"ok": True, "api_version": "1.0", **pdoc})

        if path == "/api/v1/cities-housing":
            hdoc = self._read_json("cn_cities_house.json") or {}
            cities = hdoc.get("cities") or []
            city_q = qs.get("city", "").strip()
            tier_q = qs.get("tier", "").strip()
            filtered = [
                c for c in cities
                if (not city_q or city_q in str(c.get("city", "")))
                and (not tier_q or str(c.get("tier", "")) == tier_q)
            ]
            if fmt == "csv":
                fields = ["city", "province", "tier", "latest_sec_yoy", "latest_sec_mom", "latest_new_yoy", "latest_new_mom"]
                return self._csv_response(self._csv_bytes(fields, filtered), "macroview_cn_cities_housing.csv")
            return self._json_response({
                "ok": True,
                "api_version": "1.0",
                "latest_date": hdoc.get("latest_date"),
                "count": len(filtered),
                "dates": hdoc.get("dates") or [],
                "cities": filtered,
            })

        if path == "/api/v1/cn-rates":
            rdoc = self._read_json("cn_rates_curves.json") or {}
            curve_q = qs.get("curve", "").strip().lower()
            if curve_q:
                curves = [c for c in (rdoc.get("curves") or []) if str(c.get("key", "")).lower() == curve_q]
                if not curves:
                    return self._error(404, "NOT_FOUND", f"Curve '{curve_q}' not found")
                return self._json_response({
                    "ok": True,
                    "api_version": "1.0",
                    "latest_date": rdoc.get("latest_date"),
                    "tenors": rdoc.get("tenors") or [],
                    "curve": curves[0],
                })
            return self._json_response({"ok": True, "api_version": "1.0", **rdoc})

        return self._error(404, "NOT_FOUND", f"Unknown API route: {path}")


def create_server(host: str = "127.0.0.1", port: int = 8095, root_dir: Path = ROOT) -> ThreadingHTTPServer:
    engine = MacroDataApiEngine(root_dir=root_dir)

    class MacroViewHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root_dir), **kwargs)

        def _send_api(self, method: str) -> None:
            parsed = urlparse(self.path)
            hdrs = {k: v for k, v in self.headers.items()}
            status, ctype, body, extra = engine.handle(parsed.path, parsed.query, hdrs, method=method)
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "X-API-Key, Authorization, Content-Type")
            self.send_header("Cache-Control", "public, max-age=300" if status == 200 else "no-store")
            if status != 204:
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
            for k, v in extra.items():
                self.send_header(k, v)
            self.end_headers()
            if method != "HEAD" and status != 204:
                self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            if urlparse(self.path).path.startswith("/api/v1"):
                self._send_api("OPTIONS")
            else:
                self.send_response(HTTPStatus.NO_CONTENT)
                self.end_headers()

        def do_GET(self) -> None:
            if urlparse(self.path).path.startswith("/api/v1"):
                self._send_api("GET")
                return
            super().do_GET()

        def do_HEAD(self) -> None:
            if urlparse(self.path).path.startswith("/api/v1"):
                self._send_api("HEAD")
                return
            super().do_HEAD()

        def end_headers(self) -> None:
            if not urlparse(self.path).path.startswith("/api/v1"):
                self.send_header("Cache-Control", "no-cache")
            super().end_headers()

        def log_message(self, fmt: str, *args) -> None:
            if os.environ.get("MACROVIEW_QUIET_LOG") == "1":
                return
            super().log_message(fmt, *args)

    return ThreadingHTTPServer((host, port), MacroViewHandler)


def main() -> int:
    ap = argparse.ArgumentParser(description="MacroView Next Static + Open Data API v1 Server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8095)
    args = ap.parse_args()
    srv = create_server(host=args.host, port=args.port)
    print(f"Serving MacroView Next UI + /api/v1 on http://{args.host}:{args.port}/ (API docs: /api/v1)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
