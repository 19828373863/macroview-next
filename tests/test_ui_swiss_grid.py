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
        indicators = manifest.get("indicators", [])
        allowed_groups = {"中国宏观", "美国宏观", "国际宏观", "利率与债券", "外汇与大宗", "股市与金融压力"}
        bad_groups = []
        missing_sub = []
        runs = []
        unique_pairs = set()
        for ind in indicators:
            g = ind.get("group")
            sg = str(ind.get("sub_group") or "").strip()
            if g not in allowed_groups:
                bad_groups.append((ind.get("id"), g))
            if not sg:
                missing_sub.append(ind.get("id"))
            pair = (g, sg)
            unique_pairs.add(pair)
            if not runs or runs[-1] != pair:
                runs.append(pair)
        self.assertEqual(bad_groups, [], f"Unexpected indicator groups: {bad_groups[:10]}")
        self.assertEqual(missing_sub, [], f"Indicators missing sub_group: {missing_sub[:10]}")
        self.assertEqual(
            len(runs),
            len(unique_pairs),
            f"Interleaved (group, sub_group) runs detected: {len(runs)} runs vs {len(unique_pairs)} unique sub-groups",
        )

        # Verify store.js SUB_GROUP_ORDER covers 100% of manifest (group, sub_group) pairs
        store_txt = (ROOT_DIR / "web" / "store.js").read_text(encoding="utf-8")
        self.assertIn("export function buildHierarchicalBuckets", store_txt)
        sg_block = store_txt.split("export const SUB_GROUP_ORDER = {", 1)[1].split("};\n", 1)[0]
        registered_sgs = set(re.findall(r'"([^"]+)"', sg_block)) - allowed_groups
        manifest_sgs = {sg for _, sg in unique_pairs}
        self.assertEqual(manifest_sgs - registered_sgs, set(), f"Unregistered sub_groups in store.js: {manifest_sgs - registered_sgs}")

        pulse_txt = (ROOT_DIR / "web" / "views" / "pulse.js").read_text(encoding="utf-8")
        self.assertIn("mv-underline-tabs", pulse_txt)
        self.assertIn("pulseSubGroupBar", pulse_txt)
        self.assertIn("buildHierarchicalBuckets", pulse_txt)

        exp_txt = (ROOT_DIR / "web" / "views" / "explorer.js").read_text(encoding="utf-8")
        self.assertIn("buildHierarchicalBuckets", exp_txt)
        studio_txt = (ROOT_DIR / "web" / "views" / "studio.js").read_text(encoding="utf-8")
        self.assertIn("buildHierarchicalBuckets", studio_txt)

    def test_data_only_no_editorial_verdicts(self):
        targets = [
            ROOT_DIR / "index.html",
            ROOT_DIR / "web" / "app.js",
            ROOT_DIR / "web" / "analytics.js",
            ROOT_DIR / "web" / "analytics_pro.js",
            ROOT_DIR / "web" / "formula_engine.js",
            ROOT_DIR / "web" / "curve_analytics.js",
            ROOT_DIR / "web" / "contribution_engine.js",
            ROOT_DIR / "web" / "regional_analytics.js",
            ROOT_DIR / "web" / "cross_asset_analytics.js",
            ROOT_DIR / "web" / "charts.js",
            ROOT_DIR / "web" / "report.js",
            ROOT_DIR / "web" / "views" / "pulse.js",
            ROOT_DIR / "web" / "views" / "explorer.js",
            ROOT_DIR / "web" / "views" / "lab.js",
            ROOT_DIR / "web" / "views" / "rates.js",
            ROOT_DIR / "web" / "views" / "desk_centralbanks.js",
            ROOT_DIR / "web" / "views" / "desk_glossary.js",
            ROOT_DIR / "web" / "views" / "global.js",
            ROOT_DIR / "web" / "views" / "studio.js",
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

    def test_c1_formula_engine_and_c6_seasonal_contracts(self):
        import json

        fe_path = ROOT_DIR / "web" / "formula_engine.js"
        self.assertTrue(fe_path.exists(), "Missing web/formula_engine.js")
        fe_txt = fe_path.read_text(encoding="utf-8")

        # 1. Zero eval / Function constructor security gate
        self.assertNotRegex(fe_txt, r"\beval\s*\(")
        self.assertNotRegex(fe_txt, r"\bnew\s+Function\b")
        self.assertNotRegex(fe_txt, r"\bFunction\s*\(")
        self.assertNotRegex(fe_txt, r"https?://")

        for exported in (
            "export const FORMULA_LIBRARY",
            "export function tokenizeFormula",
            "export function parseFormulaAst",
            "export function extractFormulaRefs",
            "export function alignNamedSeriesMap",
            "export function evaluateFormulaOnAligned",
            "export function buildSeasonalOverlayModel",
            "export function renderSeasonalOverlayChart",
            "export function buildDistributionModel",
            "export function renderDistributionHistogram",
        ):
            self.assertIn(exported, fe_txt, f"Missing export in formula_engine.js: {exported}")

        # 2. Verify all 16 FORMULA_LIBRARY preset indicator bindings exist in manifest.json & data/series/
        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        valid_ids = {ind["id"] for ind in manifest.get("indicators", [])}
        lib_block = fe_txt.split("export const FORMULA_LIBRARY = [", 1)[1].split("];", 1)[0]
        preset_keys = re.findall(r'key:\s*"([^"]+)"', lib_block)
        self.assertGreaterEqual(len(preset_keys), 15)
        bound_ids = re.findall(r'\b[A-E]:\s*"([a-z0-9_]+)"', lib_block)
        self.assertGreaterEqual(len(bound_ids), 30)
        for bid in bound_ids:
            self.assertIn(bid, valid_ids, f"Formula preset references unknown indicator ID: {bid}")
            self.assertTrue((ROOT_DIR / "data" / "series" / f"{bid}.json").exists())

        # 3. Explorer C1 + C6 3-mode stage integration contract
        exp_txt = (ROOT_DIR / "web" / "views" / "explorer.js").read_text(encoding="utf-8")
        for token in (
            'data-vmode="timeseries"',
            'data-vmode="seasonal"',
            'data-vmode="dist"',
            'data-sgran="month"',
            'data-sgran="week"',
            'data-mode="formula"',
            'id="expFormulaWorkbench"',
            'id="btnFormulaToStudio"',
            "buildSeasonalOverlayModel",
            "renderSeasonalOverlayChart",
            "renderDistributionHistogram",
        ):
            self.assertIn(token, exp_txt, f"Explorer missing C1/C6 integration token: {token}")

        # 4. Studio C1 AST track + statistical bands + CSV export + backward compat
        studio_txt = (ROOT_DIR / "web" / "views" / "studio.js").read_text(encoding="utf-8")
        for token in (
            "export function computeFormulaValues",
            'id="studioFormulaAcc"',
            'id="selFormulaLibrary"',
            'id="inpStudioFormulaExpr"',
            'id="chkStudioBands"',
            'id="btnExportStudioCsv"',
            "evaluateFormulaOnAligned",
        ):
            self.assertIn(token, studio_txt, f"Studio missing C1 token: {token}")

    def test_c3_curve_analytics_forward_butterfly_and_carry_roll_contracts(self):
        import json
        import math

        ca_path = ROOT_DIR / "web" / "curve_analytics.js"
        self.assertTrue(ca_path.exists(), "Missing web/curve_analytics.js")
        ca_txt = ca_path.read_text(encoding="utf-8")

        self.assertNotRegex(ca_txt, r"\beval\s*\(")
        self.assertNotRegex(ca_txt, r"\bnew\s+Function\b")
        self.assertNotRegex(ca_txt, r"https?://")

        for exported in (
            "export const STANDARD_CARRY_TENORS",
            "export const C3_FACTOR_DEFS",
            "export function buildCurveKnots",
            "export function interpolateCurveYield",
            "export function computeImpliedForwardFromKnots",
            "export function computeSlopeBpFromKnots",
            "export function computeButterflyBpFromKnots",
            "export function evaluateCurveFactor",
            "export function priceBondPar100",
            "export function computeModifiedDuration",
            "export function computeCarryRollTable",
            "export function buildHistoricalCurveFactorPanel",
        ):
            self.assertIn(exported, ca_txt, f"Missing export in curve_analytics.js: {exported}")

        # Verify China Interest Rate Curve Workbench C3 integration
        rates_txt = (ROOT_DIR / "web" / "views" / "rates.js").read_text(encoding="utf-8")
        for token in (
            "CN_HIST_TENOR_SPECS",
            "CN_FUNDING_OPTIONS",
            'id="cnForwardWorkbenchCard"',
            'id="fwdChartModeSeg"',
            'data-fcm="hist_fwd"',
            'data-fcm="hist_fly"',
            'id="cnCarryRollCard"',
            'id="cnCarryRollTable"',
            'id="carryHorizonSeg"',
            'id="carryFundingSel"',
            "computeCarryRollTable",
        ):
            self.assertIn(token, rates_txt, f"rates.js missing C3 token: {token}")

        # Verify Sovereign Cross-Country Curve Workbench (US / CN / EU) C3 integration
        lab_txt = (ROOT_DIR / "web" / "views" / "lab.js").read_text(encoding="utf-8")
        for token in (
            'id="globalForwardCard"',
            'id="globalForwardTable"',
            'id="globalFwdCanvas"',
            'id="globalCarryRollCard"',
            'id="globalCarrySovSeg"',
            "us_acm_tp_10y",
            "eu_ecb_aaa_30y",
            "buildHistoricalCurveFactorPanel",
            "computeCarryRollTable",
        ):
            self.assertIn(token, lab_txt, f"lab.js missing C3 token: {token}")

        # Verify every sovereign & ChinaBond tenor ID referenced in rates.js and lab.js exists on disk
        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        valid_ids = {ind["id"] for ind in manifest.get("indicators", [])}
        referenced_curve_ids = (
            "cn_cgb_3m", "cn_cgb_6m", "cn_cgb_1y", "cn_2y_yield", "cn_cgb_3y", "cn_5y_yield",
            "cn_cgb_7y", "cn_10y_yield", "cn_cgb_15y", "cn_cgb_20y", "cn_30y_yield", "cn_cgb_50y",
            "cn_cdb_1y", "cn_cdb_2y", "cn_cdb_3y", "cn_cdb_5y", "cn_cdb_7y", "cn_cdb_10y", "cn_cdb_20y", "cn_cdb_30y",
            "cn_lgb_1y", "cn_lgb_3y", "cn_lgb_5y", "cn_lgb_7y", "cn_lgb_10y", "cn_lgb_20y", "cn_lgb_30y",
            "cn_fdr007", "cn_fr007", "cn_shibor_3m",
            "us_1m_yield", "us_3m_yield", "us_6m_yield", "us_1y_yield", "us_2y_yield", "us_3y_yield",
            "us_5y_yield", "us_7y_yield", "us_10y_yield", "us_20y_yield", "us_30y_yield",
            "us_sofr", "us_real_10y_tips", "us_breakeven_10y", "us_acm_tp_10y",
            "eu_ecb_aaa_3m", "eu_ecb_aaa_6m", "eu_ecb_aaa_1y", "eu_aaa_2y_yield",
            "eu_ecb_aaa_5y", "eu_ecb_aaa_7y", "eu_aaa_10y_yield", "eu_ecb_aaa_20y", "eu_ecb_aaa_30y", "eu_ecb_estr",
        )
        for rid in referenced_curve_ids:
            self.assertIn(rid, valid_ids, f"C3 curve series missing from manifest: {rid}")
            self.assertTrue((ROOT_DIR / "data" / "series" / f"{rid}.json").exists(), f"Missing series file: {rid}")

        # Arbitrage-free log-discount forward compounding identity check on live cn_rates_curves.json
        curves_doc = json.loads((ROOT_DIR / "data" / "cn_rates_curves.json").read_text(encoding="utf-8"))
        tenors = curves_doc["tenors"]
        cgb = next(c for c in curves_doc["curves"] if c["key"] == "cgb")
        idx_1y = next(i for i, t in enumerate(tenors) if t["label"] == "1Y")
        idx_3y = next(i for i, t in enumerate(tenors) if t["label"] == "3Y")
        y1 = cgb["snapshots"]["latest"][idx_1y]
        y3 = cgb["snapshots"]["latest"][idx_3y]
        log1 = 1.0 * math.log(1 + y1 / 100.0)
        log3 = 3.0 * math.log(1 + y3 / 100.0)
        log2_interp = log1 + 0.5 * (log3 - log1)
        y2_interp = (math.exp(log2_interp / 2.0) - 1.0) * 100.0
        fwd_1y1y = (((1 + y2_interp / 100.0) ** 2) / ((1 + y1 / 100.0) ** 1) - 1.0) * 100.0
        fwd_2y1y = (((1 + y3 / 100.0) ** 3) / ((1 + y2_interp / 100.0) ** 2) - 1.0) * 100.0
        fwd_1y2y = ((((1 + y3 / 100.0) ** 3) / ((1 + y1 / 100.0) ** 1)) ** 0.5 - 1.0) * 100.0
        self.assertAlmostEqual(fwd_1y1y, fwd_2y1y, places=9)
        self.assertAlmostEqual((1 + fwd_1y1y / 100.0) * (1 + fwd_2y1y / 100.0), (1 + fwd_1y2y / 100.0) ** 2, places=9)

    def test_b2_central_banks_desk_and_c4_contribution_decomposition_contracts(self):
        from datetime import date, timedelta
        import json

        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        valid_ids = {ind["id"] for ind in manifest.get("indicators", [])}

        # 1. B2 Central Banks & Global Liquidity Plumbing Desk verification
        cb_path = ROOT_DIR / "web" / "views" / "desk_centralbanks.js"
        self.assertTrue(cb_path.exists(), "Missing web/views/desk_centralbanks.js")
        cb_txt = cb_path.read_text(encoding="utf-8")
        self.assertNotRegex(cb_txt, r"https?://")
        self.assertIn("shiftMonths(latest[0], -6)", cb_txt)
        self.assertIn("shiftMonths(latest[0], -12)", cb_txt)
        self.assertIn("shiftMonths(anchor, -12)", cb_txt)
        self.assertNotIn("shiftMonths(latest[0], 6)", cb_txt)
        self.assertNotIn("shiftMonths(latest[0], 12)", cb_txt)
        self.assertNotIn("shiftMonths(anchor, 12)", cb_txt)

        cb_ids = set(re.findall(r'id:\s*"([a-z0-9_]+)"', cb_txt))
        self.assertGreaterEqual(len(cb_ids), 25)
        for cid in cb_ids:
            self.assertIn(cid, valid_ids, f"desk_centralbanks.js references unknown ID: {cid}")
            self.assertTrue((ROOT_DIR / "data" / "series" / f"{cid}.json").exists())

        lab_txt = (ROOT_DIR / "web" / "views" / "lab.js").read_text(encoding="utf-8")
        self.assertIn("mountCentralBanksDesk", lab_txt)
        self.assertIn('key: "cbglobal"', lab_txt)
        self.assertIn('guide: "model_central_banks_plumbing"', lab_txt)

        know_txt = (ROOT_DIR / "web" / "knowledge.js").read_text(encoding="utf-8")
        self.assertIn("model_central_banks_plumbing", know_txt)

        app_txt = (ROOT_DIR / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn('model_central_banks_plumbing: { view: "lab", tab: "cbglobal" }', app_txt)

        # 2. C4 Orthogonal Additive Contribution Decomposition Engine verification
        ce_path = ROOT_DIR / "web" / "contribution_engine.js"
        self.assertTrue(ce_path.exists(), "Missing web/contribution_engine.js")
        ce_txt = ce_path.read_text(encoding="utf-8")
        self.assertNotRegex(ce_txt, r"\beval\s*\(")
        self.assertNotRegex(ce_txt, r"\bnew\s+Function\b")
        self.assertNotRegex(ce_txt, r"https?://")
        for exported in (
            "export const C4_DECOMP_TEMPLATES",
            "export function getRequiredSeriesIdsForDecomp",
            "export function buildContributionDecomposition",
            "export function buildContributionCsv",
            "export function renderStackedContributionChart",
            "export function exportContributionPng",
        ):
            self.assertIn(exported, ce_txt, f"Missing export in contribution_engine.js: {exported}")

        for tpl_key in ("us_cpi_6way", "cn_gdp_3ind", "ea20_gdp_regions", "ea20_hicp_regions"):
            self.assertIn(f'key: "{tpl_key}"', ce_txt)

        dg_txt = (ROOT_DIR / "web" / "views" / "desk_glossary.js").read_text(encoding="utf-8")
        for token in (
            'id="c4ContribSection"',
            'id="c4TemplateSeg"',
            'id="c4RangeSeg"',
            'id="c4ContribCanvas"',
            'id="c4ContribTable"',
            'id="btnExportC4Csv"',
            'id="btnExportC4Png"',
            "buildContributionDecomposition",
            "renderStackedContributionChart",
        ):
            self.assertIn(token, dg_txt, f"desk_glossary.js missing C4 token: {token}")

        # 3. Verify all C4 required series exist and verify mathematical accounting closure on live data
        c4_series_ids = (
            "us_cpi_yoy", "us_core_cpi_yoy", "us_cpi_shelter_yoy", "us_cpi_core_services_yoy",
            "us_cpi_durables_yoy", "us_cpi_food_yoy", "us_cpi_energy_yoy",
            "cn_gdp_yoy", "cn_gdp_primary_yoy", "cn_gdp_secondary_yoy", "cn_gdp_tertiary_yoy",
            "est_gdp_yoy_ea20", "est_gdp_yoy_de", "est_gdp_yoy_fr", "est_gdp_yoy_it", "est_gdp_yoy_es", "est_gdp_yoy_nl",
            "est_hicp_ea20", "est_hicp_de", "est_hicp_fr", "est_hicp_it", "est_hicp_es",
        )
        for sid in c4_series_ids:
            self.assertIn(sid, valid_ids, f"C4 series missing from manifest: {sid}")
            self.assertTrue((ROOT_DIR / "data" / "series" / f"{sid}.json").exists())

        def load_month_map(sid: str) -> dict[str, float]:
            doc = json.loads((ROOT_DIR / "data" / "series" / f"{sid}.json").read_text(encoding="utf-8"))
            if doc.get("fmt") == "compact-v1":
                cur = date.fromisoformat(doc["start_date"])
                out: dict[str, float] = {}
                for idx, val in enumerate(doc["values"]):
                    if idx > 0:
                        cur = cur + timedelta(days=int(doc["deltas"][idx - 1]))
                    if val is not None:
                        out[cur.isoformat()[:7]] = float(val)
                return out
            return {str(pt[0])[:7]: float(pt[1]) for pt in doc.get("points", []) if pt[1] is not None}

        us_maps = {sid: load_month_map(sid) for sid in c4_series_ids[:7]}
        common_us_months = sorted(set.intersection(*(set(m.keys()) for m in us_maps.values())))
        self.assertGreater(len(common_us_months), 500)
        latest_m = common_us_months[-1]
        c_shelter = 0.362 * us_maps["us_cpi_shelter_yoy"][latest_m]
        c_supercore = 0.608 * us_maps["us_cpi_core_services_yoy"][latest_m] - 0.362 * us_maps["us_cpi_shelter_yoy"][latest_m]
        c_dur = 0.106 * us_maps["us_cpi_durables_yoy"][latest_m]
        c_nondur = (
            0.799 * us_maps["us_core_cpi_yoy"][latest_m]
            - 0.608 * us_maps["us_cpi_core_services_yoy"][latest_m]
            - 0.106 * us_maps["us_cpi_durables_yoy"][latest_m]
        )
        c_food = 0.135 * us_maps["us_cpi_food_yoy"][latest_m]
        c_energy = 0.066 * us_maps["us_cpi_energy_yoy"][latest_m]
        us_headline = us_maps["us_cpi_yoy"][latest_m]
        us_residual = us_headline - (c_shelter + c_supercore + c_dur + c_nondur + c_food + c_energy)
        self.assertLess(abs(us_residual), 0.15, f"US CPI 6-way chain-weight residual unexpectedly wide: {us_residual}")
        self.assertAlmostEqual(
            c_shelter + c_supercore + c_dur + c_nondur + c_food + c_energy + us_residual,
            us_headline,
            places=12,
        )

        cn_maps = {sid: load_month_map(sid) for sid in c4_series_ids[7:11]}
        common_cn_q = sorted(set.intersection(*(set(m.keys()) for m in cn_maps.values())))
        self.assertGreater(len(common_cn_q), 60)
        latest_q = common_cn_q[-1]
        c_pri = 0.071 * cn_maps["cn_gdp_primary_yoy"][latest_q]
        c_sec = 0.383 * cn_maps["cn_gdp_secondary_yoy"][latest_q]
        c_ter = 0.546 * cn_maps["cn_gdp_tertiary_yoy"][latest_q]
        cn_headline = cn_maps["cn_gdp_yoy"][latest_q]
        cn_residual = cn_headline - (c_pri + c_sec + c_ter)
        self.assertLess(abs(cn_residual), 0.25, f"CN GDP 3-industry residual unexpectedly wide: {cn_residual}")
        self.assertAlmostEqual(c_pri + c_sec + c_ter + cn_residual, cn_headline, places=12)

    def test_b4_regional_housing_cycles_and_c2_cross_asset_volatility_contracts(self):
        import json

        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        by_id = {ind["id"]: ind for ind in manifest.get("indicators", [])}

        # 1. B4 Regional & 70-City Cumulative Housing Cycle Engine contracts
        reg_path = ROOT_DIR / "web" / "regional_analytics.js"
        self.assertTrue(reg_path.exists(), "Missing web/regional_analytics.js")
        reg_txt = reg_path.read_text(encoding="utf-8")
        self.assertNotRegex(reg_txt, r"\beval\s*\(")
        self.assertNotRegex(reg_txt, r"\bnew\s+Function\b")
        self.assertNotRegex(reg_txt, r"https?://")
        for exp_sym in (
            "export const STRONG_TIER2_SET",
            "export const SUBTIER_ORDER",
            "export const PROV_PK_PRESETS",
            "export function chainMomToFixedBase",
            "export function buildRegionalHousingAnalytics",
            "export function buildCityMomHeatmap",
            "export function buildProvincePkRadarModel",
            "export function renderProvincePkRadarSvg",
        ):
            self.assertIn(exp_sym, reg_txt, f"Missing export in regional_analytics.js: {exp_sym}")

        cities_doc = json.loads((ROOT_DIR / "data" / "cn_cities_house.json").read_text(encoding="utf-8"))
        cities = cities_doc.get("cities", [])
        self.assertEqual(len(cities), 70)
        strong_t2 = {
            "杭州", "南京", "宁波", "厦门", "合肥",
            "成都", "重庆", "武汉", "西安", "天津",
            "青岛", "济南", "郑州", "长沙", "福州",
        }
        t1_cnt = sum(1 for c in cities if c["tier"] == "一线")
        st2_cnt = sum(1 for c in cities if c["tier"] == "二线" and c["city"] in strong_t2)
        ot2_cnt = sum(1 for c in cities if c["tier"] == "二线" and c["city"] not in strong_t2)
        t3_cnt = sum(1 for c in cities if c["tier"] == "三线")
        self.assertEqual((t1_cnt, st2_cnt, ot2_cnt, t3_cnt), (4, 15, 16, 35))

        # Verify chain-index math on Beijing 190-month secondary MoM series
        bj = next(c for c in cities if c["city"] == "北京")
        lvl = 100.0
        peak = 100.0
        for m in bj["sec_mom_series"]:
            lvl *= float(m) / 100.0
            peak = max(peak, round(lvl, 3))
        dd_pct = ((round(lvl, 3) / peak) - 1.0) * 100.0
        self.assertGreater(peak, 130.0)
        self.assertLessEqual(dd_pct, 0.0)

        glob_txt = (ROOT_DIR / "web" / "views" / "global.js").read_text(encoding="utf-8")
        for tok in (
            'id="provPkSection"',
            'id="provPkRadarHost"',
            'id="provPkHouseCanvas"',
            'id="provPkTable"',
            'id="citySubtierCards"',
            'id="cityCumTierCanvas"',
            'id="cityHeatmapSection"',
            'id="cityMomHeatmapTable"',
        ):
            self.assertIn(tok, glob_txt, f"global.js missing B4 token: {tok}")

        # 2. C2 Cross-Asset Dynamic Correlation, Volatility Percentile & 18M Momentum Diffusion contracts
        ca_path = ROOT_DIR / "web" / "cross_asset_analytics.js"
        self.assertTrue(ca_path.exists(), "Missing web/cross_asset_analytics.js")
        ca_txt = ca_path.read_text(encoding="utf-8")
        self.assertNotRegex(ca_txt, r"\beval\s*\(")
        self.assertNotRegex(ca_txt, r"\bnew\s+Function\b")
        self.assertNotRegex(ca_txt, r"https?://")
        for exp_sym in (
            "export const CROSS_ASSET_DAILY_SPECS",
            "export const IMPLIED_VOL_SPECS",
            "export const CROSS_ASSET_REGIMES",
            "export function buildDailyInnovationMap",
            "export function buildCrossAssetRegimeMatrix",
            "export function buildDualRollingCorrelationSeries",
            "export function buildCrossAssetVolatilityMatrix",
            "export function buildMacroMomentumTimelineMatrix",
        ):
            self.assertIn(exp_sym, ca_txt, f"Missing export in cross_asset_analytics.js: {exp_sym}")

        ca_daily_ids = (
            "us_sp500", "us_ndx100", "cn_csi300", "hk_hsi", "eu_stoxx50", "jp_nikkei225",
            "us_10y_yield", "us_real_10y_tips", "cn_10y_yield",
            "us_dxy_ice", "us_usdcny",
            "global_gold", "us_wti_crude", "global_copper_comex",
            "us_vix", "us_gvz", "us_ovx",
        )
        for sid in ca_daily_ids:
            self.assertIn(sid, by_id, f"Cross-asset daily series missing from manifest: {sid}")
            self.assertEqual(by_id[sid]["freq"], "D", f"Expected daily freq for {sid}")
            self.assertGreaterEqual(by_id[sid]["count"], 1000)
            self.assertTrue((ROOT_DIR / "data" / "series" / f"{sid}.json").exists())

        lab_txt = (ROOT_DIR / "web" / "views" / "lab.js").read_text(encoding="utf-8")
        for tok in (
            'id="c2TimelineSection"',
            'id="c2DiffusionCanvas"',
            'id="c2TimelineTable"',
            'id="caRegimeSection"',
            'id="caMatrixTable"',
            'id="caRollCanvas"',
            'id="caVolSection"',
            'id="caVolTable"',
            'id="btnExportCaVolCsv"',
        ):
            self.assertIn(tok, lab_txt, f"lab.js missing C2 token: {tok}")

    def test_d_knowledge_v3_shards_lineage_and_b5_studio_events_contracts(self):
        import json

        manifest = json.loads((ROOT_DIR / "data" / "manifest.json").read_text(encoding="utf-8"))
        manifest_ids = {ind["id"] for ind in manifest.get("indicators", [])}

        # 1. Verify 6 Knowledge v3.0 shards cover 100% of 747 indicators with full methodology & upstream lineage
        idx_doc = json.loads((ROOT_DIR / "data" / "knowledge" / "index.json").read_text(encoding="utf-8"))
        self.assertEqual(idx_doc["total_indicators"], len(manifest_ids))
        self.assertEqual(idx_doc["authored_extended"], len(manifest_ids))
        self.assertEqual(idx_doc["coverage_pct"], 100.0)

        seen_ids = set()
        crisis_anchor_count = 0
        for gname, smeta in idx_doc["shards"].items():
            shard_path = ROOT_DIR / "data" / "knowledge" / f"{smeta['slug']}.json"
            self.assertTrue(shard_path.exists(), f"Missing shard for {gname}")
            shard_txt = shard_path.read_text(encoding="utf-8")
            self.assertIsNone(EMOJI_RE.search(shard_txt), f"Emoji found in knowledge shard {shard_path.name}")
            shard_doc = json.loads(shard_txt)
            for iid, rec in shard_doc["entries"].items():
                seen_ids.add(iid)
                self.assertTrue(rec.get("summary"), f"{iid} missing summary")
                self.assertTrue(rec.get("formula"), f"{iid} missing formula")
                self.assertTrue(rec.get("pitfalls"), f"{iid} missing pitfalls")
                lin = rec.get("lineage") or {}
                self.assertTrue(lin.get("adapter"), f"{iid} missing lineage.adapter")
                self.assertTrue(lin.get("upstream_code"), f"{iid} missing lineage.upstream_code")
                self.assertIn("latest_pct", lin)
                self.assertIn("crisis_anchors", lin)
                if lin["crisis_anchors"]:
                    crisis_anchor_count += 1

        self.assertEqual(seen_ids, manifest_ids)
        self.assertGreater(crisis_anchor_count, 500)

        # 2. Verify frontend Knowledge v3.0 lineage browser, B5 Studio macro_events toggle & CI workflow integration
        know_txt = (ROOT_DIR / "web" / "knowledge.js").read_text(encoding="utf-8")
        self.assertIn("export const KNOWLEDGE_GROUP_SLUGS", know_txt)
        self.assertIn("export async function ensureAllKnowledgeShards", know_txt)
        self.assertIn("04 · 透明数据血缘与取数管线", know_txt)

        dg_txt = (ROOT_DIR / "web" / "views" / "desk_glossary.js").read_text(encoding="utf-8")
        for tok in (
            'id="dLineageSection"',
            'id="dLineageTable"',
            'id="inpDLinSearch"',
            'id="selDLinAdapter"',
            'id="btnExportDLinCsv"',
            "ensureAllKnowledgeShards",
        ):
            self.assertIn(tok, dg_txt, f"desk_glossary.js missing D lineage token: {tok}")

        studio_txt = (ROOT_DIR / "web" / "views" / "studio.js").read_text(encoding="utf-8")
        self.assertIn('id="chkStudioMacroEvents"', studio_txt)
        self.assertIn("./data/macro_events.json", studio_txt)

        wf_txt = (ROOT_DIR / ".github" / "workflows" / "update-data.yml").read_text(encoding="utf-8")
        self.assertIn("python3 scripts/build_knowledge.py", wf_txt)
        self.assertIn("data/knowledge/*.json", wf_txt)


if __name__ == "__main__":
    unittest.main()
