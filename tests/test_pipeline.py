"""Unit tests for MacroView Next data pipeline (Python stdlib unittest only)."""
import json
import math
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = ROOT_DIR / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from adapters import eastmoney, fred
from adapters.eastmoney_kline import parse_eastmoney_kline_response
from adapters.fred import _apply_mom_diff, _apply_yoy_pct, merge_usrec_recessions
from adapters.imf import parse_imf_weo_response
from adapters.worldbank import parse_wb_countries_response, parse_wb_indicator_response
from build_global_economy import build_global_economy_payload
from config_loader import load_indicators_config
from fetch_all import run_pipeline
from validator import (
    atomic_write_json,
    clean_and_validate_points,
    compute_change,
    compute_percentile_5y,
    compute_sparkline,
    evaluate_freshness,
    normalize_date,
)


class TestDateNormalizationAndCleaning(unittest.TestCase):
    def test_normalize_date_daily_weekly_monthly_quarterly_yearly(self):
        self.assertEqual(normalize_date("2026-12-04 00:00:00", "D"), "2026-12-04")
        self.assertEqual(normalize_date("2026-11-28", "W"), "2026-11-28")
        self.assertEqual(normalize_date("2026-10-15", "M"), "2026-10-01")
        self.assertEqual(normalize_date("2026-10", "M"), "2026-10-01")
        self.assertEqual(normalize_date("2026Q3", "Q"), "2026-09-01")
        self.assertEqual(normalize_date("2026-Q1", "Q"), "2026-03-01")
        self.assertEqual(normalize_date("2025", "Y"), "2025-01-01")
        self.assertEqual(normalize_date("2025-09-30", "Y"), "2025-01-01")
        self.assertIsNone(normalize_date("2026-02-30", "D"))
        self.assertIsNone(normalize_date("", "M"))
        self.assertIsNone(normalize_date(None, "D"))

    def test_evaluate_freshness_sla(self):
        today = date(2026, 12, 5)
        self.assertEqual(evaluate_freshness("2026-12-01", "D", today), (4, "fresh"))
        self.assertEqual(evaluate_freshness("2026-11-15", "D", today), (20, "warn"))
        self.assertEqual(evaluate_freshness("2026-10-01", "D", today), (65, "stale"))
        self.assertEqual(evaluate_freshness("2026-11-20", "W", today), (15, "fresh"))
        self.assertEqual(evaluate_freshness("2025-01-01", "Y", today)[1], "warn")
        self.assertEqual(evaluate_freshness("2024-01-01", "Y", today)[1], "stale")
        self.assertEqual(evaluate_freshness("2026-01-01", "Y", today)[1], "fresh")
        # Custom policy-rate SLA overrides (e.g. LPR 45/90, ECB 180/365)
        self.assertEqual(evaluate_freshness("2026-10-25", "D", today, warn_days=45, stale_days=90)[1], "fresh")
        self.assertEqual(evaluate_freshness("2026-09-20", "D", today, warn_days=45, stale_days=90)[1], "warn")
        self.assertEqual(evaluate_freshness("2026-08-01", "D", today, warn_days=45, stale_days=90)[1], "stale")
        self.assertEqual(evaluate_freshness("2026-07-01", "D", today, warn_days=180, stale_days=365)[1], "fresh")

    def test_clean_filters_nan_inf_and_sorts_dedups(self):
        raw = [
            ("2026-03-01", "4.5"),
            ("2026-01-01", 4.1),
            ("2026-02-01", float("nan")),
            ("2026-02-15", float("inf")),
            ("2026-02-20", "-inf"),
            ("2026-02-01", "4.2"),
            ("2026-03-01", 4.6),
            ("bad-date", 9.9),
            ("2026-04-01", None),
        ]
        pts = clean_and_validate_points(raw, freq="M")
        self.assertEqual(pts, [["2026-01-01", 4.1], ["2026-02-01", 4.2], ["2026-03-01", 4.6]])
        for _, v in pts:
            self.assertTrue(math.isfinite(v))

    def test_drop_ratio_circuit_breaker(self):
        raw = [(f"2026-0{i}-01", float(i)) for i in range(1, 8)]
        with self.assertRaises(ValueError):
            clean_and_validate_points(raw, freq="M", existing_count=10)
        pts = clean_and_validate_points(raw, freq="M", existing_count=8)
        self.assertEqual(len(pts), 7)


class TestAtomicWriteAndPrecomputedStats(unittest.TestCase):
    def test_atomic_write_leaves_no_tmp_files(self):
        with tempfile.TemporaryDirectory() as td:
            target = Path(td) / "sub" / "manifest.json"
            payload = {"ok": True, "name": "宏观测试"}
            atomic_write_json(target, payload)
            self.assertTrue(target.exists())
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), payload)
            self.assertEqual(list(target.parent.glob("*.tmp*")), [])

    def test_change_percentile_5y_and_sparkline(self):
        pts = [
            ["2019-01-01", 999.0],
            ["2021-01-01", 10.0],
            ["2022-01-01", 20.0],
            ["2023-01-01", 30.0],
            ["2024-01-01", 40.0],
            ["2025-01-01", 50.0],
            ["2026-01-01", 60.0],
        ]
        self.assertEqual(compute_change(pts), 10.0)
        self.assertIsNone(compute_change([["2026-01-01", 1.0]]))
        self.assertEqual(compute_percentile_5y(pts), 100.0)

        long_pts = [[f"2020-01-{i+1:02d}", float(i)] for i in range(28)] + [
            [f"2020-02-{i+1:02d}", float(28 + i)] for i in range(22)
        ]
        spark = compute_sparkline(long_pts, max_points=24)
        self.assertEqual(len(spark), 24)
        self.assertEqual(spark[0], 0.0)
        self.assertEqual(spark[-1], 49.0)


class TestFredTransformsScaleAndUsrec(unittest.TestCase):
    def test_yoy_pct(self):
        raw = [
            ("2024-01-01", 100.0),
            ("2024-02-01", 100.0),
            ("2025-01-01", 103.5),
            ("2025-02-01", 105.0),
        ]
        yoy = _apply_yoy_pct(raw)
        self.assertEqual(len(yoy), 2)
        self.assertAlmostEqual(yoy[0][1], 3.5, places=6)
        self.assertAlmostEqual(yoy[1][1], 5.0, places=6)

    def test_mom_diff(self):
        raw = [
            ("2025-03-01", 159200.0),
            ("2025-01-01", 158800.0),
            ("2025-02-01", 159050.0),
        ]
        self.assertEqual(_apply_mom_diff(raw), [("2025-02-01", 250.0), ("2025-03-01", 150.0)])

    def test_fred_scale_support(self):
        with mock.patch.object(
            fred,
            "_fetch_fred_raw",
            return_value=[("2026-11-20", 7050000.0), ("2026-11-27", 7010000.0)],
        ):
            pts = fred.fetch_fred({"series_id": "WALCL", "scale": 1e-6})
            self.assertAlmostEqual(pts[0][1], 7.05, places=6)
            self.assertAlmostEqual(pts[1][1], 7.01, places=6)

    def test_merge_usrec_recessions(self):
        raw = [
            ("1980-01-01", 1.0),
            ("2007-11-01", 0.0),
            ("2007-12-01", 1.0),
            ("2008-01-01", 1.0),
            ("2009-06-01", 1.0),
            ("2009-07-01", 0.0),
            ("2020-02-01", 1.0),
            ("2020-04-01", 1.0),
            ("2020-05-01", 0.0),
        ]
        spans = merge_usrec_recessions(raw, min_year=1990)
        self.assertEqual(
            spans,
            [
                {"start": "2007-12-01", "end": "2009-06-01", "label": "2008 金融危机"},
                {"start": "2020-02-01", "end": "2020-04-01", "label": "2020 疫情衰退"},
            ],
        )


class TestEastmoneyAdapterAndConfig(unittest.TestCase):
    def setUp(self):
        eastmoney._REPORT_CACHE.clear()

    def test_eastmoney_diff_col_scale_and_filter_cache_isolation(self):
        calls = []

        def fake_get_json(url, params=None, timeout=20, curl_fallback=False):
            calls.append(dict(params or {}))
            filt = (params or {}).get("filter", "")
            if filt:
                return {
                    "success": True,
                    "result": {
                        "pages": 1,
                        "data": [{"REPORT_DATE": "2026-12-04", "IR_RATE": 1.255}],
                    },
                }
            return {
                "success": True,
                "result": {
                    "pages": 1,
                    "data": [
                        {
                            "REPORT_DATE": "2026-10-01",
                            "EXIT_BASE": 30000000.0,
                            "IMPORT_BASE": 20000000.0,
                            "IR_RATE": 9.99,
                        }
                    ],
                },
            }

        with mock.patch.object(eastmoney, "get_json", side_effect=fake_get_json):
            pts_trade = eastmoney.fetch_eastmoney(
                {
                    "report": "RPT_ECONOMY_CUSTOMS",
                    "date_col": "REPORT_DATE",
                    "value_col": "EXIT_BASE",
                    "diff_col": "IMPORT_BASE",
                    "scale": 1e-5,
                }
            )
            self.assertAlmostEqual(pts_trade[0][1], 100.0, places=6)

            pts_unfiltered = eastmoney.fetch_eastmoney(
                {"report": "RPT_IMP_INTRESTRATEN", "date_col": "REPORT_DATE", "value_col": "IR_RATE"}
            )
            pts_filtered = eastmoney.fetch_eastmoney(
                {
                    "report": "RPT_IMP_INTRESTRATEN",
                    "date_col": "REPORT_DATE",
                    "value_col": "IR_RATE",
                    "filter": '(MARKET_CODE="001")(INDICATOR_ID="001")',
                }
            )
            self.assertAlmostEqual(pts_unfiltered[0][1], 9.99, places=6)
            self.assertAlmostEqual(pts_filtered[0][1], 1.255, places=6)
            self.assertEqual(len(calls), 3)

    def test_parse_eastmoney_kline_response(self):
        payload = {
            "data": {
                "name": "沪深300",
                "klines": [
                    "2004-12-31,1000.0,990.0,1005.0,985.0",
                    "2026-12-03,4010.0,4050.5,4060.0,4000.0",
                    "2026-12-04,4085.97,4005.79,4085.97,3992.69",
                    "bad-row",
                ],
            }
        }
        pts = parse_eastmoney_kline_response(payload, min_date="2005-01-01")
        self.assertEqual(pts, [("2026-12-03", 4050.5), ("2026-12-04", 4005.79)])
        scaled = parse_eastmoney_kline_response(payload, value_index=2, scale=0.1, min_date="2026-12-04")
        self.assertAlmostEqual(scaled[0][1], 400.579, places=4)

    def test_project_indicators_yaml_has_300plus_complete_unique_entries(self):
        cfg_path = ROOT_DIR / "config" / "indicators.yaml"
        specs = load_indicators_config(cfg_path)
        self.assertGreaterEqual(len(specs), 300)
        ids = [s["id"] for s in specs]
        self.assertEqual(len(ids), len(set(ids)), "Duplicate indicator IDs found")

        required_top = ("id", "group", "region", "name", "freq", "unit", "source", "upstream")
        for spec in specs:
            for key in required_top:
                self.assertIn(key, spec, f"Missing {key} in {spec.get('id')}")
                self.assertTrue(spec[key], f"Empty {key} in {spec.get('id')}")
            self.assertIn(spec["freq"], ("D", "W", "M", "Q", "Y"))
            self.assertIn(
                spec["upstream"].get("adapter"),
                ("eastmoney", "eastmoney_kline", "dbnomics", "us_treasury", "fred", "bis", "imf", "pboc", "cfets", "chinabond"),
            )

        by_id = {s["id"]: s for s in specs}
        self.assertIsInstance(by_id["us_10y_yield"].get("fallback_upstreams"), list)
        self.assertEqual(by_id["us_10y_yield"]["fallback_upstreams"][0]["series_id"], "DGS10")
        self.assertAlmostEqual(float(by_id["us_fed_assets"]["upstream"]["scale"]), 1e-6)
        self.assertEqual(by_id["cn_lpr_5y"].get("sla_warn_days"), 45)
        self.assertEqual(by_id["cn_lpr_1y"].get("sla_stale_days"), 90)
        self.assertEqual(by_id["eu_ecb_rate"].get("sla_warn_days"), 180)
        self.assertEqual(by_id["eu_ecb_rate"].get("sla_stale_days"), 365)


class TestWorldBankAndGlobalEconomy(unittest.TestCase):
    def test_parse_wb_sample_filters_aggregates_and_reads_gdp(self):
        sample_path = ROOT_DIR / "tests" / "fixtures" / "wb_sample.json"
        sample = json.loads(sample_path.read_text(encoding="utf-8"))
        meta_c, countries = parse_wb_countries_response(sample["countries"])
        self.assertEqual(meta_c["total"], 296)
        iso3s = [c["iso3"] for c in countries]
        self.assertIn("ABW", iso3s)
        self.assertNotIn("AFE", iso3s)

        meta_g, obs = parse_wb_indicator_response(sample["gdp"])
        self.assertEqual(meta_g["total"], 8)
        self.assertEqual(obs[0]["iso3"], "CHN")

    def test_build_global_economy_payload_and_race(self):
        countries_meta = {
            "USA": {"iso3": "USA", "iso2": "US", "name_en": "United States", "region_id": "NAC", "region": "North America"},
            "CHN": {"iso3": "CHN", "iso2": "CN", "name_en": "China", "region_id": "EAS", "region": "East Asia & Pacific"},
            "JPN": {"iso3": "JPN", "iso2": "JP", "name_en": "Japan", "region_id": "EAS", "region": "East Asia & Pacific"},
        }
        indicator_data = {
            "gdp_usd_bn": {
                "USA": {1980: 2.86e12, 2024: 2.91e13, 2025: 3.05e13},
                "CHN": {1980: 1.91e11, 2024: 1.87e13, 2025: 1.95e13},
                "JPN": {1980: 1.12e12, 2024: 4.02e12, 2025: 4.18e12},
            },
            "gdp_growth": {"USA": {2025: 2.2}, "CHN": {2025: 5.0}, "JPN": {2025: 1.1}},
            "gdp_per_capita": {"USA": {2025: 89000.0}, "CHN": {2025: 13800.0}, "JPN": {2025: 33500.0}},
            "cpi": {"USA": {2025: 2.7}},
            "unemp": {"USA": {2025: 4.1}},
            "trade_gdp": {"CHN": {2025: 37.5}},
            "debt_gdp": {"USA": {2024: 120.5}},
        }
        payload = build_global_economy_payload(
            countries_meta=countries_meta,
            indicator_data=indicator_data,
            updated_at="2026-12-05T15:00:00Z",
            start_year=1980,
            top_n=80,
            race_top_k=2,
        )
        self.assertEqual(payload["latest_year"], 2025)
        self.assertEqual([c["iso3"] for c in payload["countries"]], ["USA", "CHN", "JPN"])

    def test_parse_imf_weo_response_and_debt_backfill(self):
        raw = {
            "series": {
                "num_found": 2,
                "docs": [
                    {
                        "series_code": "CHN.GGXWDG_NGDP.pcent_gdp",
                        "period": ["2024", "2025", "2029"],
                        "value": [88.327, 96.306, 118.5],
                    },
                    {
                        "series_code": "JPN.GGXWDG_NGDP.pcent_gdp",
                        "period": ["2024", "2025", "2028"],
                        "value": [236.66, "NA", 230.0],
                    },
                ],
            }
        }
        num_found, imf_debt = parse_imf_weo_response(raw, start_year=1980)
        self.assertEqual(num_found, 2)
        self.assertAlmostEqual(imf_debt["CHN"][2025], 96.306, places=3)
        self.assertNotIn(2025, imf_debt["JPN"])

        countries_meta = {
            "USA": {"iso3": "USA", "iso2": "US", "name_en": "United States", "region_id": "NAC", "region": "North America"},
            "CHN": {"iso3": "CHN", "iso2": "CN", "name_en": "China", "region_id": "EAS", "region": "East Asia & Pacific"},
            "JPN": {"iso3": "JPN", "iso2": "JP", "name_en": "Japan", "region_id": "EAS", "region": "East Asia & Pacific"},
        }
        indicator_data = {
            "gdp_usd_bn": {"USA": {2025: 3.05e13}, "CHN": {2025: 1.95e13}, "JPN": {2025: 4.18e12}},
            "debt_gdp": {"USA": {2024: 115.8}},
        }
        payload = build_global_economy_payload(
            countries_meta=countries_meta,
            indicator_data=indicator_data,
            updated_at="2026-12-06T02:00:00Z",
            imf_debt_data=imf_debt,
            imf_vintage="WEO:2025-04",
        )
        by_iso = {c["iso3"]: c["latest"] for c in payload["countries"]}
        # CHN uses IMF WEO capped at <= latest_year (2025), NOT 2029 forecast
        self.assertAlmostEqual(by_iso["CHN"]["debt_gdp"], 96.3, places=1)
        self.assertEqual(by_iso["CHN"]["year_debt_gdp"], 2025)
        self.assertEqual(by_iso["CHN"]["debt_source"], "IMF WEO")
        # JPN uses IMF WEO latest valid <= 2025 (2024, skipping NA 2025 & 2028)
        self.assertAlmostEqual(by_iso["JPN"]["debt_gdp"], 236.7, places=1)
        self.assertEqual(by_iso["JPN"]["year_debt_gdp"], 2024)
        # USA absent in mock IMF falls back cleanly to World Bank
        self.assertAlmostEqual(by_iso["USA"]["debt_gdp"], 115.8, places=1)
        self.assertEqual(by_iso["USA"]["debt_source"], "World Bank")
        self.assertIn("IMF WEO:2025-04", payload["source"])


class TestCnProvincesOutput(unittest.TestCase):
    def test_cn_provinces_json_integrity(self):
        out_path = ROOT_DIR / "data" / "cn_provinces.json"
        self.assertTrue(out_path.exists())
        data = json.loads(out_path.read_text(encoding="utf-8"))
        provinces = data["provinces"]
        self.assertEqual(len(provinces), 31)
        self.assertEqual([p["name"] for p in provinces[:3]], ["广东", "江苏", "山东"])


class TestPipelineFallbackAndHealth(unittest.TestCase):
    def test_fallback_upstream_and_health_consecutive_failures(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            cfg = root / "indicators.yaml"
            cfg.write_text(
                "\n".join(
                    [
                        "indicators:",
                        "  - id: fb_ind",
                        "    group: Test",
                        "    region: US",
                        "    name: Fallback Indicator",
                        "    freq: D",
                        "    unit: \"%\"",
                        "    source: TestSrc",
                        "    important: true",
                        "    upstream:",
                        "      adapter: eastmoney",
                        "    fallback_upstreams:",
                        "      - adapter: fred",
                        "        series_id: DGS10",
                        "  - id: flaky_ind",
                        "    group: Test",
                        "    region: CN",
                        "    name: Flaky Indicator",
                        "    freq: M",
                        "    unit: \"%\"",
                        "    source: TestSrc",
                        "    important: false",
                        "    upstream:",
                        "      adapter: eastmoney",
                    ]
                ),
                encoding="utf-8",
            )
            out_dir = root / "data"

            def fail_em(upstream, timeout=20):
                raise RuntimeError("primary down")

            def ok_fred(upstream, timeout=20):
                return [("2026-12-01", 4.1), ("2026-12-02", 4.2), ("2026-12-03", 4.3)]

            def ok_em(upstream, timeout=20):
                return [("2026-10-01", 1.1), ("2026-11-01", 1.2), ("2026-12-01", 1.3)]

            with mock.patch("fetch_all.fetch_us_recessions", return_value=[]):
                # Run 1: eastmoney fails -> fb_ind auto-falls back to fred; flaky_ind fails (consec=1)
                with mock.patch.dict("fetch_all.ADAPTERS", {"eastmoney": fail_em, "fred": ok_fred}):
                    rc1 = run_pipeline(cfg, out_dir, only_ids=set(), skip_adapters=set(), timeout=5)
                self.assertEqual(rc1, 0)
                h1 = json.loads((out_dir / "health.json").read_text(encoding="utf-8"))
                by_h1 = {x["id"]: x for x in h1["indicators"]}
                self.assertTrue(by_h1["fb_ind"]["used_fallback"])
                self.assertEqual(by_h1["fb_ind"]["active_adapter"], "fred")
                self.assertEqual(by_h1["fb_ind"]["consecutive_failures"], 0)
                self.assertEqual(by_h1["flaky_ind"]["consecutive_failures"], 1)

                # Run 2: flaky_ind fails again -> consec=2
                with mock.patch.dict("fetch_all.ADAPTERS", {"eastmoney": fail_em, "fred": ok_fred}):
                    run_pipeline(cfg, out_dir, only_ids=set(), skip_adapters=set(), timeout=5)
                h2 = json.loads((out_dir / "health.json").read_text(encoding="utf-8"))
                by_h2 = {x["id"]: x for x in h2["indicators"]}
                self.assertEqual(by_h2["flaky_ind"]["consecutive_failures"], 2)

                # Run 3: eastmoney recovers -> consec resets to 0
                with mock.patch.dict("fetch_all.ADAPTERS", {"eastmoney": ok_em, "fred": ok_fred}):
                    run_pipeline(cfg, out_dir, only_ids=set(), skip_adapters=set(), timeout=5)
                h3 = json.loads((out_dir / "health.json").read_text(encoding="utf-8"))
                by_h3 = {x["id"]: x for x in h3["indicators"]}
                self.assertEqual(by_h3["flaky_ind"]["consecutive_failures"], 0)
                self.assertFalse(by_h3["fb_ind"]["used_fallback"])


class TestOpsNotifyDigest(unittest.TestCase):
    def test_build_ops_digest_and_webhook_formatters(self):
        from notify_ops import build_ops_digest, format_webhook_payload

        health = {
            "overall_status": "healthy",
            "summary": {"total": 100, "fresh": 96, "warn": 4, "stale": 0, "failed": 0, "total_observations": 350000},
            "alerts": [],
        }
        manifest = {
            "indicators": [
                {"id": "a", "name": "极高指标", "latest_value": 9.5, "unit": "%", "latest_date": "2026-12-04", "percentile_5y": 98.5},
                {"id": "b", "name": "极低指标", "latest_value": 0.2, "unit": "%", "latest_date": "2026-12-04", "percentile_5y": 2.1},
                {"id": "c", "name": "常态指标", "latest_value": 3.0, "unit": "%", "latest_date": "2026-12-04", "percentile_5y": 50.0},
            ]
        }
        digest = build_ops_digest(health, manifest, now_iso="2026-12-05T18:00:00Z")
        self.assertEqual(digest["overall_status"], "healthy")
        self.assertEqual(len(digest["extreme_highs"]), 1)
        self.assertEqual(len(digest["extreme_lows"]), 1)
        self.assertIn("极高指标", digest["digest_text"])

        ch_f, pl_f = format_webhook_payload(digest, "https://open.feishu.cn/open-apis/bot/v2/hook/test")
        self.assertEqual(ch_f, "feishu")
        self.assertEqual(pl_f["msg_type"], "text")

        ch_d, pl_d = format_webhook_payload(digest, "https://oapi.dingtalk.com/robot/send?access_token=test")
        self.assertEqual(ch_d, "dingtalk")
        self.assertEqual(pl_d["msgtype"], "text")

        ch_s, pl_s = format_webhook_payload(digest, "https://hooks.slack.com/services/T/B/X")
        self.assertEqual(ch_s, "slack")
        self.assertIn("text", pl_s)


class TestExpandedDataLakeAdaptersAndBuilders(unittest.TestCase):
    def test_bis_sdmx_batch_cache_and_yoy_transform(self):
        from adapters import bis

        bis._BATCH_CACHE.clear()
        sample_csv = (
            "REF_AREA,UNIT_MEASURE,TIME_PERIOD,OBS_VALUE\n"
            "JP,628,2025-01,100.0\n"
            "JP,628,2026-01,102.5\n"
            "KR,628,2026-01,110.0\n"
        )
        with mock.patch.object(bis, "get_text", return_value=sample_csv) as m_get:
            pts_level = bis.fetch_bis({
                "dataset": "WS_LONG_CPI",
                "batch_key": "M.JP+KR.628",
                "ref_area": "KR",
                "unit_measure": "628",
                "start_period": "2025-01",
            })
            pts_yoy = bis.fetch_bis({
                "dataset": "WS_LONG_CPI",
                "batch_key": "M.JP+KR.628",
                "ref_area": "JP",
                "unit_measure": "628",
                "start_period": "2025-01",
                "transform": "yoy_pct",
            })
            self.assertEqual(m_get.call_count, 1)
            self.assertEqual(pts_level, [("2026-01", 110.0)])
            self.assertEqual(len(pts_yoy), 1)
            self.assertAlmostEqual(pts_yoy[0][1], 2.5, places=6)

    def test_imf_datamapper_parser(self):
        from adapters.imf import parse_imf_datamapper_response

        payload = {
            "values": {
                "GGXWDG_NGDP": {
                    "USA": {"1979": 30.0, "2024": 120.8, "2025": "122.4", "2029": 135.0},
                    "INVALID1": {"2024": 99.0},
                }
            }
        }
        parsed = parse_imf_datamapper_response(payload, "GGXWDG_NGDP", start_year=1980, end_year=2026)
        self.assertEqual(list(parsed.keys()), ["USA"])
        self.assertEqual(parsed["USA"], {2024: 120.8, 2025: 122.4})

    def test_build_cn_cities_payload_and_country_archives(self):
        from build_cn_cities_house import build_cn_cities_payload
        from build_global_economy import write_country_archives

        rows = [
            {"CITY": "北京", "REPORT_DATE": "2026-09-01 00:00:00", "FIRST_COMHOUSE_SAME": 97.3, "FIRST_COMHOUSE_SEQUENTIAL": 99.8, "SECOND_HOUSE_SAME": 97.5, "SECOND_HOUSE_SEQUENTIAL": 100.1},
            {"CITY": "北京", "REPORT_DATE": "2026-10-01 00:00:00", "FIRST_COMHOUSE_SAME": 97.4, "FIRST_COMHOUSE_SEQUENTIAL": 99.9, "SECOND_HOUSE_SAME": 98.5, "SECOND_HOUSE_SEQUENTIAL": 100.0},
            {"CITY": "杭州", "REPORT_DATE": "2026-10-01 00:00:00", "FIRST_COMHOUSE_SAME": 101.9, "FIRST_COMHOUSE_SEQUENTIAL": 100.2, "SECOND_HOUSE_SAME": 96.9, "SECOND_HOUSE_SEQUENTIAL": 99.7},
        ]
        ch = build_cn_cities_payload(rows, updated_at="2026-12-07T00:00:00Z")
        self.assertEqual(ch["city_count"], 2)
        self.assertEqual(ch["latest_date"], "2026-10-01")
        self.assertEqual(ch["cities"][0]["tier"], "一线")
        self.assertEqual(ch["cities"][1]["province"], "浙江")

        with tempfile.TemporaryDirectory() as tmp:
            arch_dir = Path(tmp) / "countries"
            written = write_country_archives(
                countries=[{"iso3": "CHN", "name_zh": "中国", "name_en": "China", "region": "亚洲"}],
                indicator_data={"gdp_usd_bn": {"CHN": {1980: 1.91e11, 2025: 1.95e13}}},
                imf_extra_data={"debt_gdp": {"CHN": {2025: 88.3}}},
                out_dir=arch_dir,
                updated_at="2026-12-07T00:00:00Z",
            )
            self.assertEqual(written, 1)
            chn = json.loads((arch_dir / "CHN.json").read_text(encoding="utf-8"))
            self.assertEqual(chn["series"]["gdp_usd_bn"][0], [1980, 191.0])
            self.assertEqual(chn["series"]["debt_gdp"], [[2025, 88.3]])

    def test_cn_rates_adapters_cfets_chinabond_and_pboc_parsers(self):
        import io
        import zipfile
        from adapters.cfets import parse_frr_records
        from adapters.chinabond import parse_chinabond_xlsx
        from adapters.pboc import (
            parse_liquidity_table_html,
            parse_mortgage_notice_html,
            parse_omo_notice_html,
            parse_reloan_table_html,
            parse_slf_table_html,
        )
        from build_cn_rates_curves import build_curve_entry

        # CFETS FrrHis nested frValueMap + bp spread math
        frr = [
            {"frValueMap": {"date": "2026-12-03", "FDR007": "1.2800", "FR007": "1.3200"}},
            {"frValueMap": {"date": "2026-12-04", "FDR007": "1.2700", "FR007": "1.3000"}},
        ]
        self.assertEqual(parse_frr_records(frr, "FDR007"), [("2026-12-03", 1.28), ("2026-12-04", 1.27)])
        sp = parse_frr_records(frr, "FR007", diff_field="FDR007", scale=100)
        self.assertAlmostEqual(sp[0][1], 4.0, places=4)
        self.assertAlmostEqual(sp[1][1], 3.0, places=4)

        # ChinaBond inlineStr .xlsx parser + curve snapshot builder
        sheet_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            '<row r="1"><c t="inlineStr"><is><t>日期</t></is></c><c t="inlineStr"><is><t>期限</t></is></c>'
            '<c t="inlineStr"><is><t>年</t></is></c><c t="inlineStr"><is><t>收益率</t></is></c></row>'
            '<row r="2"><c t="inlineStr"><is><t>2026/12/04</t></is></c><c t="inlineStr"><is><t>1.0y</t></is></c>'
            '<c><v>1.0</v></c><c><v>1.1552</v></c></row>'
            '<row r="3"><c t="inlineStr"><is><t>2026/12/04</t></is></c><c t="inlineStr"><is><t>10.0y</t></is></c>'
            '<c><v>10.0</v></c><c><v>1.5580</v></c></row>'
            "</sheetData></worksheet>"
        )
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
        parsed_cb = parse_chinabond_xlsx(buf.getvalue())
        self.assertEqual(parsed_cb["2026-12-04"][1.0], 1.1552)
        self.assertEqual(parsed_cb["2026-12-04"][10.0], 1.558)
        entry = build_curve_entry({"key": "cgb", "name": "中债国债", "category": "利率债"}, parsed_cb)
        self.assertEqual(entry["latest_date"], "2026-12-04")
        self.assertEqual(entry["snapshots"]["latest"][3], 1.1552)

        # PBOC parsers (OMO with broken Word spaces, SLF, Reloan, Mortgage, Monthly Liquidity)
        omo_html = "<p>2026年12月4日中国人民银行开展了2230亿元隔夜逆回购操作 隔夜 1. 25 % 2230亿元</p>"
        self.assertEqual(parse_omo_notice_html(omo_html), {"date": "2026-12-04", "隔夜": 1.25})
        slf_html = "<p>常备借贷便利利率表 自2025年5月8日起执行 隔夜 2.25% 7 天 2.40% 1 个月 2.75%</p>"
        self.assertEqual(parse_slf_table_html(slf_html), {"date": "2025-05-08", "隔夜": 2.25, "7天": 2.4, "1个月": 2.75})
        rel_html = "<p>中国人民银行再贷款、再贴现利率表 自2025年5月7日起执行 3个月 1.20% 6个月 1.40% 1年 1.50% 再贴现 1.75%</p>"
        self.assertEqual(parse_reloan_table_html(rel_html)["支农支小1年"], 1.5)
        self.assertEqual(parse_reloan_table_html(rel_html)["再贴现"], 1.75)
        self.assertEqual(
            parse_mortgage_notice_html("<p>2026年第三季度全国新发放商业性个人住房贷款加权平均利率为3.05%。</p>"),
            ("2026-09-01", 3.05),
        )
        liq_html = (
            "<table><tr><td>信息公开</td><td>新闻发布</td><td>法律法规</td><td>货币政策</td></tr></table>"
            "<p>2026年11月中央银行各项工具流动性投放情况</p><table>"
            "<tr><td>工具类型</td><td>工具名称</td><td>投放</td><td>回笼</td><td>净投放</td></tr>"
            "<tr><td>中央银行贷款</td><td>中期借贷便利（MLF）</td><td>8000</td><td>10000</td><td>-2000</td></tr>"
            "<tr><td>公开市场业务</td><td>公开市场国债买卖</td><td>1500</td><td>0</td><td>1500</td></tr>"
            "</table>"
        )
        liq = parse_liquidity_table_html(liq_html)
        self.assertEqual(liq["month"], "2026-11")
        self.assertEqual(len(liq["rows"]), 2)
        self.assertEqual(liq["rows"][0]["net"], -2000.0)
        self.assertEqual(liq["rows"][1]["net"], 1500.0)


if __name__ == "__main__":
    unittest.main()
