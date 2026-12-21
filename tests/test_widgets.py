"""Automated contract & HTTP tests for Notion / Obsidian / HTML embeddable widgets."""
import re
import sys
import threading
import unittest
from pathlib import Path
from urllib.request import urlopen

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from api_server import create_server

EMOJI_RE = re.compile(r"[\U0001F1E0-\U0001FAFF\u2600-\u27BF]")


class TestEmbeddableWidgets(unittest.TestCase):
    def test_embed_files_zero_cdn_zero_emoji_and_relative_paths(self):
        for rel in ("embed.html", "web/embed.js", "web/widgets.js"):
            p = ROOT_DIR / rel
            self.assertTrue(p.exists(), f"Missing {rel}")
            txt = p.read_text(encoding="utf-8")
            self.assertIsNone(re.search(r"https?://", txt), f"External URL found in {rel}")
            self.assertIsNone(re.search(r'["\'(]/(?:web|data)/', txt), f"Root-absolute path in {rel}")
            self.assertIsNone(EMOJI_RE.search(txt), f"Emoji found in {rel}")

    def test_all_five_widget_types_and_themes_supported(self):
        embed_html = (ROOT_DIR / "embed.html").read_text(encoding="utf-8")
        embed_js = (ROOT_DIR / "web" / "embed.js").read_text(encoding="utf-8")
        widgets_js = (ROOT_DIR / "web" / "widgets.js").read_text(encoding="utf-8")
        index_html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")

        self.assertIn("notion-dark", embed_html)
        self.assertIn('data-embed-bg="transparent"', embed_html)
        for fn in ("mountKpiWidget", "mountChartWidget", "mountTickerWidget", "mountClockWidget", "mountCurveWidget"):
            self.assertIn(fn, embed_js)
        for tok in ('key: "kpi"', 'key: "chart"', 'key: "ticker"', 'key: "clock"', 'key: "curve"'):
            self.assertIn(tok, widgets_js)
        self.assertIn('id="btnOpenWidgets"', index_html)
        self.assertIn('id="widgetDialog"', index_html)

    def test_embed_html_served_without_frame_blocking_headers(self):
        srv = create_server(host="127.0.0.1", port=0, root_dir=ROOT_DIR)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/embed.html?type=kpi&id=cn_pmi_mfg") as resp:
                self.assertEqual(resp.status, 200)
                self.assertIsNone(resp.headers.get("X-Frame-Options"))
                html = resp.read().decode("utf-8")
                self.assertIn('id="embedRoot"', html)
                self.assertIn("./web/embed.js", html)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_launch_seo_headers_version_stamps_and_disclaimer(self):
        index_html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
        embed_html = (ROOT_DIR / "embed.html").read_text(encoding="utf-8")
        headers_txt = (ROOT_DIR / "_headers").read_text(encoding="utf-8")
        robots_txt = (ROOT_DIR / "robots.txt").read_text(encoding="utf-8")
        sitemap_txt = (ROOT_DIR / "sitemap.xml").read_text(encoding="utf-8")

        self.assertTrue((ROOT_DIR / "web" / "og-card.svg").exists())
        self.assertIn('property="og:image" content="./web/og-card.svg"', index_html)
        self.assertIn("./web/styles.css?v=", index_html)
        self.assertIn("./web/app.js?v=", index_html)
        self.assertIn("./web/styles.css?v=", embed_html)
        self.assertIn("./web/embed.js?v=", embed_html)
        self.assertIn("免责与版权声明", index_html)
        self.assertIn("/embed.html\n  X-Content-Type-Options: nosniff", headers_txt)
        self.assertIn("Content-Security-Policy: frame-ancestors *", headers_txt)
        self.assertIn("Sitemap:", robots_txt)
        self.assertIn("<urlset", sitemap_txt)


if __name__ == "__main__":
    unittest.main()
