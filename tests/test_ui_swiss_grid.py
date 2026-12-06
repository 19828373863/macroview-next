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

        for view_file in ("lab.js", "explorer.js", "global.js", "academy.js", "studio.js"):
            txt = (ROOT_DIR / "web" / "views" / view_file).read_text(encoding="utf-8")
            self.assertIn("mv-workspace-shell", txt, f"{view_file} missing mv-workspace-shell")
            self.assertIn("bindCollapsibleRail", txt, f"{view_file} missing bindCollapsibleRail")

        exp_txt = (ROOT_DIR / "web" / "views" / "explorer.js").read_text(encoding="utf-8")
        self.assertIn("mv-toolbar-drawer", exp_txt)
        self.assertIn("mv-rail-acc", exp_txt)
        self.assertIn("mv-flyout-details", exp_txt)

        pulse_txt = (ROOT_DIR / "web" / "views" / "pulse.js").read_text(encoding="utf-8")
        self.assertIn("mv-underline-tabs", pulse_txt)


if __name__ == "__main__":
    unittest.main()
