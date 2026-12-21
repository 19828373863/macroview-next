"""Automated contract & HTTP integration tests for MacroView Open Data API v1
(Python stdlib engine + live ThreadingHTTPServer + EdgeOne/Cloudflare Edge Function + Knowledge official links)."""
import csv
import io
import json
import re
import sys
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from api_server import MacroDataApiEngine, create_server


class TestMacroDataApiV1(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = MacroDataApiEngine(root_dir=ROOT_DIR, api_keys=set())

    def test_discovery_openapi_and_health(self):
        st, ctype, body, _ = self.engine.handle("/api/v1")
        self.assertEqual(st, 200)
        self.assertIn("application/json", ctype)
        doc = json.loads(body.decode("utf-8"))
        self.assertTrue(doc["ok"])
        self.assertGreaterEqual(doc["indicators_count"], 700)
        self.assertIn("batch", doc["endpoints"])

        st, _, body, _ = self.engine.handle("/api/v1/openapi.json")
        self.assertEqual(st, 200)
        spec = json.loads(body.decode("utf-8"))
        self.assertEqual(spec.get("openapi"), "3.1.0")
        self.assertIn("/indicators/{id}", spec.get("paths", {}))

        st, _, body, _ = self.engine.handle("/api/v1/health")
        self.assertEqual(st, 200)
        h = json.loads(body.decode("utf-8"))
        self.assertTrue(h["ok"])
        self.assertIn("summary", h)

    def test_indicators_list_filter_and_csv(self):
        st, _, body, _ = self.engine.handle("/api/v1/indicators", "q=PMI&freq=M&limit=10")
        self.assertEqual(st, 200)
        doc = json.loads(body.decode("utf-8"))
        self.assertGreater(doc["total"], 0)
        self.assertLessEqual(doc["count"], 10)
        self.assertTrue(any(it["id"] == "cn_pmi_mfg" for it in doc["items"]))

        st, ctype, body, _ = self.engine.handle("/api/v1/indicators", "group=中国宏观&limit=5&format=csv")
        self.assertEqual(st, 200)
        self.assertIn("text/csv", ctype)
        rows = list(csv.DictReader(io.StringIO(body.decode("utf-8"))))
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0]["group"], "中国宏观")

    def test_indicator_detail_caliber_meaning_links_slicing_and_csv(self):
        st, _, body, _ = self.engine.handle("/api/v1/indicators/us_cpi_yoy", "start=2024-01-01&tail=6&order=desc")
        self.assertEqual(st, 200)
        doc = json.loads(body.decode("utf-8"))
        self.assertTrue(doc["ok"])
        self.assertEqual(doc["meta"]["id"], "us_cpi_yoy")
        self.assertTrue(doc["caliber"].get("agency"))
        self.assertTrue(doc["meaning"].get("summary"))
        self.assertTrue(doc["meaning"].get("significance"))
        self.assertTrue(doc["official_links"])
        self.assertTrue(any("fred.stlouisfed.org/series/" in lk["url"] for lk in doc["official_links"]))
        self.assertEqual(len(doc["points"]), 6)
        self.assertGreater(doc["points"][0]["date"], doc["points"][-1]["date"])

        st, ctype, body, _ = self.engine.handle("/api/v1/indicators/cn_pmi_mfg", "tail=3&format=csv")
        self.assertEqual(st, 200)
        self.assertIn("text/csv", ctype)
        rows = list(csv.DictReader(io.StringIO(body.decode("utf-8"))))
        self.assertEqual(len(rows), 3)
        self.assertIn("date", rows[0])
        self.assertIn("value", rows[0])

    def test_batch_wide_alignment_json_and_csv(self):
        st, _, body, _ = self.engine.handle("/api/v1/batch", "ids=cn_pmi_mfg,us_cpi_yoy&start=2025-01-01&tail=6")
        self.assertEqual(st, 200)
        doc = json.loads(body.decode("utf-8"))
        self.assertEqual(doc["ids"], ["cn_pmi_mfg", "us_cpi_yoy"])
        self.assertEqual(len(doc["rows"]), 6)
        self.assertIn("cn_pmi_mfg", doc["series"])

        st, ctype, body, _ = self.engine.handle("/api/v1/batch", "ids=cn_pmi_mfg,us_cpi_yoy&tail=4&format=csv")
        self.assertEqual(st, 200)
        self.assertIn("text/csv", ctype)
        rows = list(csv.DictReader(io.StringIO(body.decode("utf-8"))))
        self.assertEqual(len(rows), 4)
        self.assertEqual(list(rows[0].keys()), ["date", "cn_pmi_mfg", "us_cpi_yoy"])

    def test_spatial_and_rates_endpoints(self):
        for path, qs in (
            ("/api/v1/countries", "group=G20"),
            ("/api/v1/countries/CHN", "metric=gdp_growth&format=csv"),
            ("/api/v1/provinces", "format=csv"),
            ("/api/v1/cities-housing", "tier=一线"),
            ("/api/v1/cn-rates", "curve=cgb"),
        ):
            st, _, body, _ = self.engine.handle(path, qs)
            self.assertEqual(st, 200, f"Failed {path}?{qs}")
            self.assertGreater(len(body), 20)

    def test_security_validation_and_optional_api_key(self):
        st, _, _, _ = self.engine.handle("/api/v1/indicators/../manifest")
        self.assertEqual(st, 400)
        st, _, _, _ = self.engine.handle("/api/v1/indicators/does_not_exist_999")
        self.assertEqual(st, 404)
        st, _, _, _ = self.engine.handle("/api/v1/indicators/cn_pmi_mfg", "start=bad-date")
        self.assertEqual(st, 400)

        guarded = MacroDataApiEngine(root_dir=ROOT_DIR, api_keys={"mv_secret_test_key"})
        st, _, _, _ = guarded.handle("/api/v1/health")
        self.assertEqual(st, 401)
        st, _, _, _ = guarded.handle("/api/v1/health", headers={"X-API-Key": "mv_secret_test_key"})
        self.assertEqual(st, 200)
        st, _, _, _ = guarded.handle("/api/v1/health", headers={"Authorization": "Bearer mv_secret_test_key"})
        self.assertEqual(st, 200)

    def test_live_http_server_roundtrip(self):
        srv = create_server(host="127.0.0.1", port=0, root_dir=ROOT_DIR)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/v1/indicators/cn_pmi_mfg?tail=3") as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(resp.headers.get("Access-Control-Allow-Origin"), "*")
                doc = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(doc["points"]), 3)
            with self.assertRaises(HTTPError) as ctx:
                urlopen(Request(f"http://127.0.0.1:{port}/api/v1/indicators/nonexistent_xyz"))
            self.assertEqual(ctx.exception.code, 404)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_edge_function_parity_and_knowledge_official_links_coverage(self):
        edge_path = ROOT_DIR / "edge-functions" / "api" / "v1" / "[[path]].js"
        self.assertTrue(edge_path.exists())
        src = edge_path.read_text(encoding="utf-8")
        for tok in (
            "export async function onRequest",
            "export default onRequest",
            "export function decodeCompactSeries",
            "/api/v1/indicators",
            "/api/v1/batch",
            "/api/v1/countries",
            "/api/v1/provinces",
            "/api/v1/cities-housing",
            "/api/v1/cn-rates",
            "MACROVIEW_API_KEYS",
        ):
            self.assertIn(tok, src)

        idx = json.loads((ROOT_DIR / "data" / "knowledge" / "index.json").read_text(encoding="utf-8"))
        total = 0
        for smeta in idx["shards"].values():
            shard = json.loads((ROOT_DIR / "data" / "knowledge" / f"{smeta['slug']}.json").read_text(encoding="utf-8"))
            for iid, rec in shard["entries"].items():
                total += 1
                self.assertTrue(rec.get("significance"), f"{iid} missing significance")
                self.assertTrue((rec.get("caliber") or {}).get("agency"), f"{iid} missing caliber.agency")
                links = rec.get("official_links") or []
                self.assertTrue(links, f"{iid} missing official_links")
                self.assertTrue(
                    all(re.match(r"^https?://", str(lk.get("url") or "")) for lk in links),
                    f"{iid} has invalid official link url",
                )
        self.assertEqual(total, idx["total_indicators"])


if __name__ == "__main__":
    unittest.main()
