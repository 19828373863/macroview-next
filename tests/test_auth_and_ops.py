"""Contract tests for zero-CDN Supabase Auth, RLS schema, and automated ops workflow."""
import json
import re
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent


class TestAuthAndAutomatedOpsContract(unittest.TestCase):
    def test_auth_config_json_schema(self):
        cfg_path = ROOT_DIR / "data" / "auth_config.json"
        self.assertTrue(cfg_path.exists())
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        self.assertEqual(cfg.get("provider"), "supabase")
        self.assertIn("supabase_url", cfg)
        self.assertIn("supabase_anon_key", cfg)

    def test_supabase_schema_enforces_strict_rls(self):
        sql_path = ROOT_DIR / "supabase" / "schema.sql"
        self.assertTrue(sql_path.exists())
        sql = sql_path.read_text(encoding="utf-8").lower()
        self.assertIn("create table if not exists public.user_states", sql)
        self.assertIn("enable row level security", sql)
        for op in ("for select", "for insert", "for update", "for delete"):
            self.assertIn(op, sql, f"Missing RLS policy {op}")
        self.assertGreaterEqual(sql.count("(select auth.uid()) = user_id"), 4)
        self.assertIn("set search_path = ''", sql)

    def test_auth_frontend_zero_external_urls_and_modern_form_contract(self):
        auth_js = (ROOT_DIR / "web" / "auth.js").read_text(encoding="utf-8")
        auth_ui_js = (ROOT_DIR / "web" / "auth_ui.js").read_text(encoding="utf-8")
        styles_css = (ROOT_DIR / "web" / "styles.css").read_text(encoding="utf-8")
        index_html = (ROOT_DIR / "index.html").read_text(encoding="utf-8")

        for name, txt in (("web/auth.js", auth_js), ("web/auth_ui.js", auth_ui_js)):
            self.assertIsNone(
                re.search(r"https?://", txt),
                f"{name} must not contain external URL literals",
            )

        self.assertIn('id="authDialog"', index_html)
        self.assertIn('id="btnAuthAccount"', index_html)
        for attr in (
            'autocomplete="username"',
            'autocomplete="current-password"',
            'autocomplete="new-password"',
            'spellcheck="false"',
            'data-pw-toggle',
            'aria-invalid',
            'aria-describedby',
        ):
            self.assertIn(attr, auth_ui_js, f"Missing Modern Web Guidance attr {attr}")
        self.assertIn(":user-invalid", styles_css)
        self.assertIn(":user-valid", styles_css)

    def test_github_actions_ops_workflow_contract(self):
        wf_path = ROOT_DIR / ".github" / "workflows" / "update-data.yml"
        wf = wf_path.read_text(encoding="utf-8")
        self.assertIn("scripts/fetch_all.py", wf)
        self.assertIn("scripts/build_global_economy.py", wf)
        self.assertIn("scripts/build_cn_cities_house.py", wf)
        self.assertIn("data/countries/*.json", wf)
        self.assertIn("data/cn_cities_house.json", wf)
        self.assertIn("scripts/verify_release.py", wf)
        self.assertIn("scripts/notify_ops.py", wf)
        self.assertIn("/rest/v1/user_states", wf)
        self.assertNotRegex(wf, r"^\s*if:.*secrets\.", "Do not use secrets.* in step-level if:")

    def test_edgeone_supabase_proxy_contract(self):
        fn_path = ROOT_DIR / "edge-functions" / "api" / "sb" / "[[path]].js"
        self.assertTrue(fn_path.exists())
        src = fn_path.read_text(encoding="utf-8")
        self.assertIn("export async function onRequest", src)
        self.assertIn("export default onRequest", src)
        self.assertIn('"Cache-Control": "no-store"', src)
        for allowed in ("/auth/v1/health", "/auth/v1/token", "/auth/v1/signup", "/rest/v1/user_states"):
            self.assertIn(allowed, src)
        self.assertNotIn("service_role", src)
        self.assertNotIn("sb_secret_", src)


if __name__ == "__main__":
    unittest.main()
