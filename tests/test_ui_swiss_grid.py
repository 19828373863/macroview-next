"""Automated UI contract tests for Swiss Quantitative Grid redesign & Modern Web Guidance."""
import re
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
EMOJI_RE = re.compile(r"[\U0001F1E0-\U0001FAFF\u2600-\u27BF]")


class TestSwissGridUiContract(unittest.TestCase):
    def test_zero_emoji_symbols_across_frontend(self):
        files = [ROOT_DIR / "index.html"] + sorted((ROOT_DIR / "web").rglob("*.js")) + sorted((ROOT_DIR / "web").rglob("*.css"))
        offenders = {}
        for f in files:
            hits = sorted(set(EMOJI_RE.findall(f.read_text(encoding="utf-8"))))
            if hits:
                offenders[str(f.relative_to(ROOT_DIR))] = hits
        self.assertEqual(offenders, {}, f"Found leftover emoji/dingbat characters: {offenders}")

    def test_index_html_color_scheme_and_fouc_guard(self):
        html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn('<meta name="color-scheme" content="light dark"', html)
        self.assertIn("mv_theme_v1", html.split("</head>")[0])
        self.assertIn('id="btnThemeToggle"', html)
        self.assertNotIn('class="mv-brand-sub">Next', html)

    def test_styles_css_swiss_tokens_and_modern_web_primitives(self):
        css = (ROOT_DIR / "web" / "styles.css").read_text(encoding="utf-8")
        for required in (
            "--mv-ink-strong:",
            "--mv-font-mono:",
            "scrollbar-color:",
            "scrollbar-gutter: stable",
            ":focus-visible",
            "@starting-style",
            "dialog:modal",
            "overscroll-behavior: contain",
            "text-wrap: balance",
            ".mv-ruler-track",
        ):
            self.assertIn(required, css, f"Missing required CSS primitive: {required}")
        self.assertNotIn("translateY(-2px)", css)
        self.assertNotIn("#0f766e 0%, #d97706 50%, #c2410c 100%", css)

    def test_icons_module_and_swiss_views(self):
        icons_path = ROOT_DIR / "web" / "icons.js"
        self.assertTrue(icons_path.exists(), "Missing web/icons.js")
        icons_txt = icons_path.read_text(encoding="utf-8")
        self.assertNotRegex(icons_txt, r"https?://")

        pulse_txt = (ROOT_DIR / "web" / "views" / "pulse.js").read_text(encoding="utf-8")
        self.assertIn("mv-regime-bar", pulse_txt)
        self.assertIn("renderSwissRulerHtml", pulse_txt)
        self.assertNotIn("renderArcGaugeSvg", pulse_txt)
        self.assertNotIn("mv-glass-btn-gold", pulse_txt)

        lab_txt = (ROOT_DIR / "web" / "views" / "lab.js").read_text(encoding="utf-8")
        for num in ("01 ", "02 ", "03 ", "04 "):
            self.assertIn(num, lab_txt)

    def test_pattern3_collapsible_vertical_rails_and_gliders(self):
        motion_path = ROOT_DIR / "web" / "motion.js"
        self.assertTrue(motion_path.exists(), "Missing web/motion.js")
        motion_txt = motion_path.read_text(encoding="utf-8")
        self.assertNotRegex(motion_txt, r"https?://")
        for fn in ("initNavGlider", "syncGlidersIn", "bindCollapsibleRail", "animateStageSwap"):
            self.assertIn(fn, motion_txt)

        for view_file in ("lab.js", "explorer.js", "global.js", "studio.js"):
            txt = (ROOT_DIR / "web" / "views" / view_file).read_text(encoding="utf-8")
            self.assertIn("mv-workspace-shell", txt, f"{view_file} missing mv-workspace-shell")
            self.assertIn("bindCollapsibleRail", txt, f"{view_file} missing bindCollapsibleRail")

        html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('data-nav="academy"', html)
        self.assertNotIn('data-nav="rates"', html)
        self.assertFalse((ROOT_DIR / "web" / "views" / "academy.js").exists())
        lab_txt = (ROOT_DIR / "web" / "views" / "lab.js").read_text(encoding="utf-8")
        self.assertIn('key: "cnrates"', lab_txt)
        app_txt = (ROOT_DIR / "web" / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("courseItems", app_txt)
        self.assertNotIn("ACADEMY_COURSES_INDEX", app_txt)

        exp_txt = (ROOT_DIR / "web" / "views" / "explorer.js").read_text(encoding="utf-8")
        self.assertIn("mv-toolbar-drawer", exp_txt)
        self.assertIn("mv-rail-acc", exp_txt)
        self.assertIn("mv-sub-acc", exp_txt)
        self.assertIn("mv-flyout-details", exp_txt)
        self.assertNotIn("检索 310 项指标", exp_txt)

    def test_manifest_taxonomy_complete_two_level_groups(self):
        import json

        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        allowed_groups = {"中国宏观", "美国宏观", "国际宏观", "利率与债券", "外汇与大宗", "股市与金融压力"}
        bad_groups = []
        missing_sub = []
        for ind in manifest.get("indicators", []):
            if ind.get("group") not in allowed_groups:
                bad_groups.append((ind.get("id"), ind.get("group")))
            if not str(ind.get("sub_group") or "").strip():
                missing_sub.append(ind.get("id"))
        self.assertEqual(bad_groups, [], f"Unexpected indicator groups: {bad_groups[:10]}")
        self.assertEqual(missing_sub, [], f"Indicators missing sub_group: {missing_sub[:10]}")

        pulse_txt = (ROOT_DIR / "web" / "views" / "pulse.js").read_text(encoding="utf-8")
        self.assertIn("mv-underline-tabs", pulse_txt)

    def test_data_only_no_editorial_verdicts(self):
        targets = [
            ROOT_DIR / "index.html",
            ROOT_DIR / "web" / "app.js",
            ROOT_DIR / "web" / "analytics.js",
            ROOT_DIR / "web" / "analytics_pro.js",
            ROOT_DIR / "web" / "charts.js",
            ROOT_DIR / "web" / "report.js",
            ROOT_DIR / "web" / "views" / "pulse.js",
            ROOT_DIR / "web" / "views" / "explorer.js",
            ROOT_DIR / "web" / "views" / "lab.js",
            ROOT_DIR / "web" / "views" / "rates.js",
            ROOT_DIR / "web" / "views" / "global.js",
        ]
        banned_phrases = (
            "相对占优",
            "具备高赔率",
            "需关注政策收敛",
            "衰退式顺差",
            "安全扩张",
            "衰退预警",
            "周期错位",
            "条件偏松",
            "条件偏紧",
            "大类资产参考",
            "高债高通胀脆弱区",
            "绿灯 · 安全区",
            "红灯 · 衰退触发",
            "投研简报",
            "投研提示词",
            "资金高度活化",
            "下游成本占优",
            "逼近 $3T 警戒",
            "信用脉冲中性磨底",
            " · 领先",
        )
        violations = {}
        for path in targets:
            txt = path.read_text(encoding="utf-8")
            hits = [p for p in banned_phrases if p in txt]
            if hits:
                violations[str(path.relative_to(ROOT_DIR))] = hits
        self.assertEqual(violations, {}, f"Found banned editorial/verdict copy: {violations}")


if __name__ == "__main__":
    unittest.main()
