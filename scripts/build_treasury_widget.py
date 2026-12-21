#!/usr/bin/env python3
"""Build standalone & Notion-embeddable Cross-Border Treasury Companion Widget
(cross-border-treasury.html) from MacroView Next local official data lake.

Design & Governance Contract:
- Zero intrusion into index.html or web/* (100% compatible with verify_release.py).
- Zero external URLs / Zero CDN: strictly uses relative ./data/... and ./?view=... paths,
  matching MacroView Next's offline-first & subpath-portable architecture.
- Single-file UTF-8 HTML (< 200 KiB) so it can BOTH:
  1) Serve directly inside MacroView Next (local http.server or online Pages hosting)
     auto-loading live ./data/manifest_lite.json and ./data/series/*.json;
  2) Embed directly inside Notion (<embed>) as a self-contained HTML artifact
     powered by the baked-in real official snapshot at 0ms.
- Strict Warm-Stone single theme (no theme toggle, no AI gradients, no table cell shading,
  aligned card footers, high-contrast chart series, adjacent 口径说明 for every block,
  amount + percentage paired with 亿 formatting for >= 100M).
"""
from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from validator import decode_series_points  # noqa: E402

TARGET_SERIES = [
    "us_usdcny",
    "fx_usdhkd",
    "fx_usdmyr",
    "fx_usdsgd",
    "eu_eurcny",
    "us_dxy_broad",
    "us_sofr",
    "eu_ecb_estr",
    "cn_lpr_1y",
    "cn_lpr_5y",
    "cn_fdr007",
    "cn_shibor_3m",
    "cn_shibor_1y",
    "cn_cnh_hibor_1m",
    "cn_cnh_hibor_3m",
    "cn_cnh_hibor_1y",
    "cn_cgb_1y",
    "cn_cgb_3y",
    "cn_10y_yield",
    "us_1y_yield",
    "us_3y_yield",
    "us_10y_yield",
    "cn_ncd_aaa_1y",
    "cn_mtn_aaa_3y",
    "cn_fx_reserve",
    "cn_trade_balance",
]


def downsample_recent(points: List[List[Any]], min_date: str = "2023-01-01", max_pts: int = 135) -> List[List[Any]]:
    pts = [[str(d)[:10], round(float(v), 4)] for d, v in points if str(d)[:10] >= min_date]
    if len(pts) <= max_pts:
        return pts
    step = max(1, (len(pts) - 1) // (max_pts - 1))
    sampled = [pts[i] for i in range(0, len(pts) - 1, step)]
    if sampled[-1][0] != pts[-1][0]:
        sampled.append(pts[-1])
    return sampled


def load_baseline_snapshot() -> Dict[str, Any]:
    manifest_path = ROOT / "data" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    by_id = {str(item["id"]): item for item in (manifest.get("indicators") or [])}

    snapshot_meta: Dict[str, Any] = {}
    snapshot_series: Dict[str, List[List[Any]]] = {}

    for sid in TARGET_SERIES:
        m = by_id.get(sid)
        if not m:
            continue
        sp = ROOT / "data" / "series" / f"{sid}.json"
        if not sp.exists():
            continue
        raw = json.loads(sp.read_text(encoding="utf-8"))
        pts = decode_series_points(raw)
        snapshot_meta[sid] = {
            "id": sid,
            "name": m.get("name", sid),
            "unit": m.get("unit", ""),
            "freq": m.get("freq", ""),
            "source": m.get("source", ""),
            "latest_value": round(float(m.get("latest_value", 0.0)), 4),
            "latest_date": m.get("latest_date", ""),
            "chg": round(float(m["chg"]), 4) if m.get("chg") is not None else 0.0,
            "percentile_5y": round(float(m["percentile_5y"]), 1) if m.get("percentile_5y") is not None else None,
        }
        snapshot_series[sid] = downsample_recent(pts, min_date="2023-01-01", max_pts=130)

    return {
        "generated_at": manifest.get("generated_at", ""),
        "meta": snapshot_meta,
        "series": snapshot_series,
    }


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#f3f2ee" />
  <title>跨境金融司库实盘看板与额度定价外挂台 · MacroView Companion</title>
  <style>
    /* Swiss Mineral Paper (Warm Stone) Fixed Single-Theme Design System
     * Strict compliance: fixed Warm Stone theme, zero gradients, zero table shading,
     * aligned card footers, paired amount(亿)+percentage(%), adjacent 口径说明.
     */
    *, *::before, *::after { box-sizing: border-box; }
    :root {
      --font-sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      --font-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --bg: #f3f2ee;
      --bg-subtle: #f7f6f2;
      --header-bg: #fafaf8;
      --surface: #ffffff;
      --surface-2: #f7f6f2;
      --surface-3: #efede7;
      --border: #dfddd5;
      --border-strong: #86837a;
      --text: #141619;
      --text-2: #3b3f46;
      --muted: #616670;
      --ink: #181a1f;
      --ink-fg: #fafaf8;
      --brand: #1b4d89;
      /* Distinct High-Contrast Multi-Line Palette */
      --c-cobalt: #1b4d89;
      --c-cinnabar: #b8332e;
      --c-teal: #0e7468;
      --c-amber: #a8620a;
      --c-violet: #5b4699;
      --ok: #176b45;
      --warn: #a45606;
      --err: #be2623;
      --radius: 2px;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      font-size: 13.5px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      scroll-behavior: smooth;
    }
    .mono, .num, td.num, th.num {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.015em;
    }
    a { color: var(--brand); text-decoration: none; }
    a:hover { text-decoration: underline; }

    /* Top Architectural Header */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--header-bg);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1460px;
      margin: 0 auto;
      padding: 8px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .logo-mark {
      position: relative;
      width: 13px;
      height: 13px;
      background: var(--ink);
      display: inline-block;
      flex-shrink: 0;
    }
    .logo-mark::after {
      content: "";
      position: absolute;
      top: 2px;
      right: 2px;
      width: 4px;
      height: 4px;
      background: #63a4eb;
    }
    .brand-title {
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .brand-sub {
      font-size: 11.5px;
      color: var(--muted);
      padding-left: 8px;
      border-left: 1px solid var(--border);
    }
    .status-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      border-radius: var(--radius);
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-2);
    }
    .dot {
      width: 7px;
      height: 7px;
      background: var(--ok);
      display: inline-block;
    }
    .dot.warn { background: var(--warn); }
    .btn {
      appearance: none;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: var(--radius);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .btn:hover { background: var(--surface-3); text-decoration: none; }

    /* Workspace Shell: Collapsible Left Sidebar + Full-Page Expanded Content */
    .workspace {
      max-width: 1460px;
      margin: 0 auto;
      padding: 14px 16px 28px;
      display: grid;
      grid-template-columns: 236px minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    .workspace.collapsed {
      grid-template-columns: 42px minmax(0, 1fr);
    }
    .vrail {
      position: sticky;
      top: 54px;
      max-height: calc(100dvh - 70px);
      overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 2px solid var(--ink);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .vrail-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--border);
    }
    .vrail-title {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: var(--text-2);
    }
    .workspace.collapsed .vrail { padding: 8px 5px; align-items: center; }
    .workspace.collapsed .vrail-title,
    .workspace.collapsed .vrail-body { display: none; }
    .workspace.collapsed .vrail-head { border-bottom: 0; padding-bottom: 0; justify-content: center; }

    .nav-group {
      border-bottom: 1px solid var(--border);
      padding-bottom: 6px;
    }
    .nav-group:last-child { border-bottom: 0; padding-bottom: 0; }
    .nav-group > summary {
      list-style: none;
      cursor: pointer;
      font-size: 12px;
      font-weight: 700;
      color: var(--text);
      padding: 4px 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      user-select: none;
    }
    .nav-group > summary::-webkit-details-marker { display: none; }
    .nav-group > summary::after {
      content: "−";
      font-family: var(--font-mono);
      color: var(--muted);
    }
    .nav-group:not([open]) > summary::after { content: "+"; }
    .nav-links {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-top: 4px;
      padding-left: 6px;
      border-left: 1px solid var(--border);
    }
    .nav-links a {
      color: var(--text-2);
      font-size: 12px;
      padding: 4px 6px;
      border-radius: var(--radius);
      display: block;
    }
    .nav-links a:hover {
      background: var(--surface-2);
      color: var(--brand);
      text-decoration: none;
    }

    /* Main Content Sections (All Expanded Together on Single Page) */
    .main-col {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-width: 0;
    }
    .sec-block {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 2px solid var(--ink);
      padding: 15px 17px;
      scroll-margin-top: 58px;
    }
    .sec-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 10px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--border);
    }
    .sec-head h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: var(--text);
    }
    .sec-kicker {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      color: var(--brand);
      margin-right: 7px;
    }
    .sec-meta {
      font-size: 11.5px;
      color: var(--muted);
    }

    /* Adjacent Caliber Specification Box (口径说明 - Mandatory Next to Every Card/Chart/Table) */
    .caliber-box {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-left: 3px solid var(--brand);
      padding: 9px 12px;
      font-size: 12px;
      line-height: 1.58;
      color: var(--text-2);
    }
    .caliber-box strong {
      color: var(--text);
      font-weight: 650;
    }
    .caliber-title {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      color: var(--brand);
      letter-spacing: 0.03em;
      margin-bottom: 3px;
      display: block;
    }

    /* Flush 1px Architectural KPI Grid with Strictly Aligned Card Footers */
    .kpi-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 1px;
      background: var(--border);
      border: 1px solid var(--border);
      margin-bottom: 10px;
    }
    .kpi-card {
      background: var(--surface);
      padding: 13px 15px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 9px;
      min-height: 132px;
    }
    .kpi-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px;
    }
    .kpi-label {
      font-size: 12.5px;
      font-weight: 650;
      color: var(--text-2);
    }
    .kpi-code {
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--muted);
    }
    .kpi-val {
      font-family: var(--font-mono);
      font-size: 20px;
      font-weight: 700;
      line-height: 1.15;
      color: var(--text);
      letter-spacing: -0.025em;
    }
    .kpi-sub {
      font-size: 11.5px;
      color: var(--text-2);
      margin-top: 3px;
    }
    .kpi-foot {
      padding-top: 7px;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--muted);
    }

    /* Two-Column Content + Adjacent Caliber Layout */
    .split-with-caliber {
      display: grid;
      grid-template-columns: minmax(0, 2.35fr) minmax(255px, 1fr);
      gap: 14px;
      align-items: start;
    }

    /* Form Controls */
    .ctrl-bar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 10px;
      padding: 11px 13px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      margin-bottom: 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .field label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-2);
    }
    .input, .select {
      width: 100%;
      background: var(--surface);
      border: 1px solid var(--border-strong);
      color: var(--text);
      padding: 5px 8px;
      height: 30px;
      border-radius: var(--radius);
      font-size: 12.5px;
      font-family: var(--font-sans);
    }
    .input.num { font-family: var(--font-mono); }
    .input:focus, .select:focus {
      outline: 2px solid var(--brand);
      outline-offset: 1px;
    }

    /* Quota Water-Level Bars */
    .quota-pair {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 12px;
    }
    .quota-card {
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 13px 15px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
    }
    .meter-track {
      position: relative;
      height: 9px;
      background: var(--surface-3);
      border: 1px solid var(--border);
    }
    .meter-fill {
      position: absolute;
      inset-block: 0;
      left: 0;
      background: var(--brand);
    }
    .meter-fill.warn { background: var(--warn); }
    .meter-fill.err { background: var(--err); }
    .meter-thresh {
      position: absolute;
      top: -3px;
      bottom: -3px;
      left: 80%;
      width: 1.5px;
      background: var(--c-cinnabar);
    }

    /* Tables: STRICT ZERO SHADING RULE (White background, Black ink, Crisp 1px borders) */
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      border: 1px solid var(--border);
      background: #ffffff;
    }
    table.clean-table {
      width: 100%;
      border-collapse: collapse;
      background: #ffffff;
      color: #141619;
      font-size: 12.5px;
    }
    table.clean-table th,
    table.clean-table td {
      background: #ffffff !important;
      color: #141619;
      border: 1px solid var(--border);
      padding: 7px 10px;
      text-align: right;
      white-space: nowrap;
    }
    table.clean-table th:first-child,
    table.clean-table td:first-child,
    table.clean-table th.left,
    table.clean-table td.left {
      text-align: left;
    }
    table.clean-table thead th {
      font-weight: 700;
      font-size: 12px;
      border-bottom: 1.5px solid var(--ink);
    }
    table.clean-table tfoot td {
      font-weight: 700;
      border-top: 1.5px solid var(--ink);
    }

    /* Charts */
    .chart-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 12px;
    }
    .chart-box {
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
    }
    .chart-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
    }
    .chart-title {
      font-size: 13px;
      font-weight: 700;
    }
    .legend-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 11.5px;
      color: var(--text-2);
    }
    .leg-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .leg-swatch {
      width: 11px;
      height: 3px;
      display: inline-block;
    }
    .canvas-host {
      position: relative;
      width: 100%;
      height: 250px;
    }
    .canvas-host canvas {
      width: 100%;
      height: 100%;
      display: block;
    }

    /* MacroView Deep Links & Official Source Matrix */
    .portal-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1px;
      background: var(--border);
      border: 1px solid var(--border);
    }
    .portal-card {
      background: var(--surface);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      min-height: 116px;
    }
    .portal-card h4 {
      margin: 0;
      font-size: 13px;
      font-weight: 700;
    }
    .portal-card p {
      margin: 4px 0 0;
      font-size: 12px;
      color: var(--text-2);
      line-height: 1.45;
    }
    .portal-foot {
      padding-top: 7px;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11.5px;
      color: var(--muted);
    }

    .csv-box {
      width: 100%;
      font-family: var(--font-mono);
      font-size: 11.5px;
      padding: 7px 9px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text);
      resize: vertical;
    }

    @media (max-width: 1120px) {
      .kpi-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .split-with-caliber, .chart-grid-2, .quota-pair { grid-template-columns: minmax(0, 1fr); }
      .portal-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 860px) {
      .workspace, .workspace.collapsed { grid-template-columns: minmax(0, 1fr); }
      .vrail { position: static; max-height: none; }
      .workspace.collapsed .vrail-title { display: inline; }
    }
    @media (max-width: 580px) {
      .kpi-grid-4, .portal-grid { grid-template-columns: minmax(0, 1fr); }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand-row">
        <span class="logo-mark" aria-hidden="true"></span>
        <span class="brand-title">MacroView · 跨境金融司库实盘定价与额度外挂台</span>
        <span class="brand-sub">2026 现行法规参数 · 暖石单主题</span>
      </div>
      <div class="status-strip">
        <span class="pill"><span id="syncDot" class="dot"></span><span id="syncStatusText">数据源加载中…</span></span>
        <a class="btn" href="./index.html?view=lab&tab=fxcomm#lab" target="_blank" rel="noopener">MacroView 汇市主站</a>
        <a class="btn" href="./index.html?view=lab&tab=cnrates#lab" target="_blank" rel="noopener">中债与离岸利率台</a>
        <a class="btn" href="./index.html?view=explorer&id=us_10y_yield&cmp=cn_10y_yield&mode=formula&fexpr=A+-+B#explorer" target="_blank" rel="noopener">中美利差公式台</a>
      </div>
    </div>
  </header>

  <div id="workspaceShell" class="workspace">
    <!-- Left Collapsible Grouped Sidebar (组内全表同页展开，免小按钮切换) -->
    <aside class="vrail" aria-label="模块分组导航">
      <div class="vrail-head">
        <span class="vrail-title">MODULES · 分组目录</span>
        <button id="btnToggleRail" type="button" class="btn" style="padding:2px 7px;font-size:11px" title="折叠或展开侧栏">折叠</button>
      </div>
      <div class="vrail-body">
        <details class="nav-group" open>
          <summary>一、实盘行情与利差</summary>
          <div class="nav-links">
            <a href="#sec-overview">01 跨境汇率与境内外基准总览</a>
            <a href="#sec-charts">04 中美利差·多币种走势与 iFinD 叠图</a>
          </div>
        </details>
        <details class="nav-group" open>
          <summary>二、司库额度与定价测算</summary>
          <div class="nav-links">
            <a href="#sec-quota">02 全口径外债(1.75)与放款(0.6)水位台</a>
            <a href="#sec-pricing">03 五方案 All-in 融资成本与掉期比价</a>
          </div>
        </details>
        <details class="nav-group" open>
          <summary>三、主站联动与血缘台</summary>
          <div class="nav-links">
            <a href="#sec-portals">05 MacroView 深链与官方数据血缘</a>
          </div>
        </details>
      </div>
    </aside>

    <!-- Main Full-Expanded Analytical Column -->
    <main class="main-col">

      <!-- SECTION 01: LIVE MARKET BENCHMARK OVERVIEW -->
      <section id="sec-overview" class="sec-block">
        <div class="sec-head">
          <h2><span class="sec-kicker">01</span>跨境汇率、境内外资金基准与利差总览（直连 MacroView 实盘序列）</h2>
          <span id="overviewTimestamp" class="sec-meta mono">最新截面：读取中</span>
        </div>

        <div class="kpi-grid-4" id="kpiTopGrid"></div>

        <div class="caliber-box">
          <span class="caliber-title">口径说明 · 实盘基准提取与理论掉期点计算链</span>
          1. <strong>上游血缘</strong>：同源部署时自动直连 <code>./data/manifest_lite.json</code> 与 <code>./data/series/*.json</code>（每日 06:30 / 10:30 自动同步 FRED、CFETS、人民银行、中债估值、ECB 与香港财资市场公会序列）；独立沙盒内嵌时零延迟读取内置实盘快照。<br/>
          2. <strong>指标映射与平价推导</strong>：离在岸人民币 1Y 利差 = <code>cn_cnh_hibor_1y − cn_shibor_1y</code>；中美 1Y/10Y 国债利差 = <code>cn_cgb − us_treasury</code>；1Y 理论远期掉期点（CIP 抛补利率平价）按 <code>Swap_Points(pips) = Spot × [(1 + r_CNY)/(1 + r_USD) − 1] × 10000</code> 由在岸 1Y AAA 同业存单（<code>cn_ncd_aaa_1y</code>）与美元 SOFR（<code>us_sofr</code>）动态推导，可在第 03 模块手工输入 CFETS 实盘掉期报价校核基差（Basis）。
        </div>
      </section>

      <!-- SECTION 02: MACRO-PRUDENTIAL QUOTA WATER-LEVEL WORKBENCH -->
      <section id="sec-quota" class="sec-block">
        <div class="sec-head">
          <h2><span class="sec-kicker">02</span>全口径跨境融资（1.75 参数）与境外放款（银发〔2026〕63号 0.6 参数）水位测算台</h2>
          <span class="sec-meta">占比与金额同步折算（≥1 亿统一以亿元计）</span>
        </div>

        <div class="ctrl-bar">
          <div class="field">
            <label for="qEntityType">境内主体类别（决定杠杆率与基数口径）</label>
            <select id="qEntityType" class="select">
              <option value="nonbank" selected>持牌非银法人金融机构（资本×1.0×1.75）</option>
              <option value="corp">一般非金融企业（净资产×2.0×1.75）</option>
              <option value="bank">境内银行法人（一级资本×0.8×1.75）</option>
              <option value="ft_upgrade">上海 FT 升级账户主体（2025-12 新规一线免额度对照）</option>
            </select>
          </div>
          <div class="field">
            <label for="qCapitalYi">最近一期经审计资本 / 净资产（亿元）</label>
            <input id="qCapitalYi" type="number" step="0.5" min="0.1" value="100.00" class="input num" />
          </div>
          <div class="field">
            <label for="qSpotUsd">折算汇率 USD/CNY（默认取实盘）</label>
            <input id="qSpotUsd" type="number" step="0.0001" min="1" value="6.6643" class="input num" />
          </div>
          <div class="field">
            <label for="qSpotEur">折算汇率 EUR/CNY（默认取实盘）</label>
            <input id="qSpotEur" type="number" step="0.0001" min="1" value="7.2049" class="input num" />
          </div>
        </div>

        <div class="quota-pair" id="quotaCardsHost"></div>

        <div class="split-with-caliber">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">
              <strong>存量与拟新增跨境债务 / 境外放款逐笔占用明细表（可直接修改本金、期限或新增模拟笔数）</strong>
              <div style="display:flex;gap:6px">
                <button type="button" class="btn" id="btnAddDebtRow">+ 新增外债模拟行</button>
                <button type="button" class="btn" id="btnAddLoanRow">+ 新增放款模拟行</button>
              </div>
            </div>
            <div class="table-wrap">
              <table class="clean-table" id="quotaLedgerTable">
                <thead>
                  <tr>
                    <th class="left">台账方向</th>
                    <th class="left">业务品种与合规节点</th>
                    <th>币种</th>
                    <th>原币本金(亿)</th>
                    <th>折人民币本金</th>
                    <th>期限</th>
                    <th>转换系数</th>
                    <th>风险加权占用额</th>
                    <th>占该项上限比</th>
                    <th>占已用总额比</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody id="quotaLedgerBody"></tbody>
                <tfoot id="quotaLedgerFoot"></tfoot>
              </table>
            </div>
          </div>

          <div class="caliber-box">
            <span class="caliber-title">口径说明 · 2025–2026 外债与放款法定折算链</span>
            1. <strong>全口径外债上限</strong>（银发〔2017〕9号 + 2025-01-13 参数上调至 <code>1.75</code>）：<br/>
            • 一般企业 = <code>净资产 × 2.0 × 1.75 = 3.50 × 净资产</code>；<br/>
            • 持牌非银法人金融机构（如汽车金融公司）= <code>资本(实收资本+资本公积) × 1.0 × 1.75 = 1.75 × 资本</code>；<br/>
            • <strong>风险加权余额</strong> = <code>Σ(本外币本金 × 期限因子[&gt;1年取1.0, ≤1年取1.5]) + Σ(外币本金 × 汇率折算因子0.5)</code>。即：人民币中长期占 <code>1.0x</code>、人民币短期占 <code>1.5x</code>、外币中长期占 <code>1.5x</code>、外币短期占 <code>2.0x</code>。借用 <code>&gt;1</code> 年期外债须事前取得发改委 56 号令《审核登记证明》。<br/>
            2. <strong>境外放款上限</strong>（银发〔2026〕63号，2026-03-20 施行）：<br/>
            • 非金融企业上限 = <code>经审计所有者权益 × 0.60</code>；<br/>
            • <strong>已用放款余额</strong> = <code>Σ本外币放款余额 + Σ(外币放款余额 × 0.5) + 内保外贷履约未收回对外债权</code>（人民币占 <code>1.0x</code>，外币占 <code>1.5x</code>）。<br/>
            3. <strong>预警红线</strong>：占用率 ≥ <code>80%</code> 触发黄色预警，&gt; <code>100%</code> 触发超限阻断（贸易信贷与远期锁汇名义本金依法豁免不占额度）。
          </div>
        </div>
      </section>

      <!-- SECTION 03: 5-CHANNEL ALL-IN FUNDING COST & FX SWAP PRICING ENGINE -->
      <section id="sec-pricing" class="sec-block">
        <div class="sec-head">
          <h2><span class="sec-kicker">03</span>跨境五方案 All-in 综合融资成本与掉期锁汇比价台（联动实盘利率 + 税盾费率全拆解）</h2>
          <span class="sec-meta">对标锚：境内金融债续发 / AAA 中票基准</span>
        </div>

        <div class="ctrl-bar">
          <div class="field">
            <label for="pNotionalYi">拟融资总规模（人民币亿元等值）</label>
            <input id="pNotionalYi" type="number" step="0.5" min="0.5" value="10.00" class="input num" />
          </div>
          <div class="field">
            <label for="pTenorYears">融资期限（年）</label>
            <input id="pTenorYears" type="number" step="0.25" min="0.25" value="1.00" class="input num" />
          </div>
          <div class="field">
            <label for="pOnshoreBase">境内金融债续发 / 中票票面(%)</label>
            <input id="pOnshoreBase" type="number" step="0.01" value="1.80" class="input num" />
          </div>
          <div class="field">
            <label for="pCnhSpreadBp">离岸 CNH 融资加点(BP, 锚定1Y HIBOR)</label>
            <input id="pCnhSpreadBp" type="number" step="5" value="65" class="input num" />
          </div>
          <div class="field">
            <label for="pUsdSpreadBp">美元外债加点(BP, 锚定 SOFR)</label>
            <input id="pUsdSpreadBp" type="number" step="5" value="95" class="input num" />
          </div>
          <div class="field">
            <label for="pUsdSwapPips">1Y USD/CNY 掉期点(Pips, 贴水为负)</label>
            <input id="pUsdSwapPips" type="number" step="10" value="-1635" class="input num" />
          </div>
          <div class="field">
            <label for="pSblcFeePct">内保外贷 SBLC 保函/增信年费(%)</label>
            <input id="pSblcFeePct" type="number" step="0.05" value="0.40" class="input num" />
          </div>
          <div class="field">
            <label for="pWhtPct">跨境利息预提所得税综合税负(%)</label>
            <input id="pWhtPct" type="number" step="0.5" min="0" max="25" value="10.0" class="input num" />
          </div>
        </div>

        <div class="split-with-caliber">
          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="chart-box">
              <div class="chart-head">
                <span class="chart-title">五方案 All-in 年化综合成本分项拆解对比（基准利率 + 信用加点 + 锁汇掉期冲抵/成本 + 增信/承销费 + 预提税负）</span>
                <div class="legend-row">
                  <span class="leg-item"><span class="leg-swatch" style="background:#1b4d89;height:8px"></span>基准+利差</span>
                  <span class="leg-item"><span class="leg-swatch" style="background:#0e7468;height:8px"></span>掉期锁汇冲抵后净值线</span>
                  <span class="leg-item"><span class="leg-swatch" style="background:#a8620a;height:8px"></span>保函/发行费</span>
                  <span class="leg-item"><span class="leg-swatch" style="background:#b8332e;height:8px"></span>预提税毛化成本</span>
                </div>
              </div>
              <div class="canvas-host" style="height:215px">
                <canvas id="pricingBarCanvas"></canvas>
              </div>
            </div>

            <div class="table-wrap">
              <table class="clean-table" id="pricingTable">
                <thead>
                  <tr>
                    <th class="left">排序与融资通道方案</th>
                    <th>基准利率</th>
                    <th>加点/费用</th>
                    <th>锁汇掉期年化</th>
                    <th>税盾毛化增项</th>
                    <th>All-in 综合年化</th>
                    <th>全周期总成本额(池占比)</th>
                    <th>较境内基准节支额(幅度)</th>
                    <th>外债额度占用额(系数)</th>
                  </tr>
                </thead>
                <tbody id="pricingTableBody"></tbody>
              </table>
            </div>
          </div>

          <div class="caliber-box">
            <span class="caliber-title">口径说明 · All-in 融资成本与掉期锁汇还原链</span>
            1. <strong>掉期点年化换算</strong>：<code>锁汇年化率 = (远期掉期点 Pips ÷ 10000) ÷ 即期汇率 Spot ÷ 期限(年) × 100%</code>。当前中美利差深度倒挂（CNY 利率低于 USD SOFR），远期美元贴水（<code>Pips &lt; 0</code>），借入美元并做近结远购掉期锁汇时，<strong>负掉期点直接冲抵美元高息</strong>（2026-03-02 起远期售汇外汇风险准备金率已归 <code>0%</code>，无准备金转嫁成本）。<br/>
            2. <strong>包税预提税还原</strong>：境内机构向境外支付利息法定预提企业所得税 <code>10%</code>（香港/新加坡协定优惠常见 <code>5%~7%</code>，境外分行或免税离岸债可设 <code>0%</code>）。若合同约定境外净收息（Gross-up），税负增项按 <code>票面利率 × [1/(1 − t) − 1]</code> 计入。<br/>
            3. <strong>上海自贸离岸债口径</strong>：依据中债字〔2026〕230号（2026-09-22），遵循“两头在外”原则，定价锚定离岸 CNH 曲线并省去跨境 SBLC 保函费。<br/>
            4. <strong>金额与占比并列规则</strong>：全周期总成本额 = <code>融资规模 × All-in 年化 × 期限</code>；≥1 亿元统一以<strong>亿元</strong>展示，不足 1 亿元同时展示<strong>亿元（4位小数）与万元</strong>，同时列示占五方案总成本池的百分比及较境内金融债续发基准的节支率。
          </div>
        </div>
      </section>

      <!-- SECTION 04: LIVE CROSS-BORDER SPREAD & MULTI-FX CHARTS + iFinD CSV OVERLAY -->
      <section id="sec-charts" class="sec-block">
        <div class="sec-head">
          <h2><span class="sec-kicker">04</span>中美利差、离在岸资金差与跨境结算汇率走廊（支持同花顺 iFinD 导出 CSV 即时叠图）</h2>
          <div style="display:flex;gap:6px;align-items:center">
            <span class="sec-meta">时间窗口：</span>
            <select id="chartRangeSelect" class="select" style="width:115px;height:26px;font-size:12px">
              <option value="2025-01-01">2025 至今</option>
              <option value="2024-01-01" selected>2024 至今</option>
              <option value="2023-01-01">2023 至今 (3Y)</option>
            </select>
          </div>
        </div>

        <div class="chart-grid-2">
          <div class="chart-box">
            <div class="chart-head">
              <span class="chart-title">图 A · 境内外关键融资基准走势对比（%）</span>
              <div class="legend-row">
                <span class="leg-item"><span class="leg-swatch" style="background:#1b4d89"></span>美元 SOFR</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#b8332e"></span>离岸 CNH HIBOR 1Y</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#0e7468"></span>境内 1Y LPR</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#a8620a"></span>中债 3Y AAA 中票</span>
              </div>
            </div>
            <div class="canvas-host"><canvas id="ratesChartCanvas"></canvas></div>
            <div class="caliber-box">
              <span class="caliber-title">口径说明 · 图 A 序列血缘</span>
              取自 MacroView <code>us_sofr</code>（纽约联储）、<code>cn_cnh_hibor_1y</code>（香港财资市场公会）、<code>cn_lpr_1y</code>（CFETS）与 <code>cn_mtn_aaa_3y</code>（中债估值，对应境内金融债续发/高评级信用债二级锚）。四线采用高对比度四色拉开色相区分。
            </div>
          </div>

          <div class="chart-box">
            <div class="chart-head">
              <span class="chart-title">图 B · 跨境高频结算汇率归一化强弱走廊（起点 Base = 100）</span>
              <div class="legend-row">
                <span class="leg-item"><span class="leg-swatch" style="background:#1b4d89"></span>USD/CNY</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#b8332e"></span>USD/MYR(马币)</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#0e7468"></span>EUR/CNY</span>
                <span class="leg-item"><span class="leg-swatch" style="background:#5b4699"></span>USD/SGD</span>
                <span class="leg-item" id="ifindLegendItem" style="display:none"><span class="leg-swatch" style="background:#a8620a"></span>iFinD 自定义序列</span>
              </div>
            </div>
            <div class="canvas-host"><canvas id="fxChartCanvas"></canvas></div>
            <div class="caliber-box">
              <span class="caliber-title">口径说明 · 图 B 归一化与 iFinD 叠图链</span>
              以所选窗口首日读数为 <code>100.0</code> 进行定基指数化：<code>Index_t = (FX_t ÷ FX_0) × 100</code>（读数上行代表外币兑本币走强 / 人民币或马币走弱）。涵盖中马、中欧、中新、中美四大高频资金池与海外子公司结算币种。
            </div>
          </div>
        </div>

        <div class="split-with-caliber">
          <div class="chart-box">
            <div class="chart-head">
              <span class="chart-title">同花顺 iFinD 导出 CSV / Excel 两列文本即时叠图槽（免反复零散抓取一级发行与掉期点）</span>
              <div style="display:flex;gap:6px">
                <button type="button" class="btn" id="btnLoadSampleCsv">填入示例 1Y 掉期点</button>
                <button type="button" class="btn" id="btnClearCsv">清空叠图</button>
              </div>
            </div>
            <textarea id="ifindCsvInput" rows="3" class="csv-box" placeholder="直接从同花顺 iFinD 复制两列粘贴至此（支持逗号/Tab分隔，格式：YYYY-MM-DD, 数值），自动以起点=100 叠加至右上图 B 并统计变动幅度…"></textarea>
            <div id="ifindStatsBar" class="sec-meta mono">当前未加载外部 iFinD 粘贴序列。</div>
          </div>
          <div class="caliber-box">
            <span class="caliber-title">口径说明 · 本地 iFinD 协同治理规则</span>
            市场一级金融债续发票面、ABS 常态化发行利差及 CFETS 实时远期掉期点曲线，支持从本机已登录的<strong>同花顺 iFinD</strong> 一次导出 CSV/复制两列直接粘贴至左侧文本框；前端纯本地内存解析（不上传外部服务器），自动剔除空行与表头并按窗口首日定基叠图。
          </div>
        </div>
      </section>

      <!-- SECTION 05: MACROVIEW DEEP LINKS & OFFICIAL SOURCE LINEAGE -->
      <section id="sec-portals" class="sec-block">
        <div class="sec-head">
          <h2><span class="sec-kicker">05</span>MacroView 主站深链工作台与官方源血缘导航</h2>
          <span class="sec-meta">同源部署一键直跳 MacroView 对应分析模型与序列浏览器</span>
        </div>

        <div class="portal-grid">
          <div class="portal-card">
            <div>
              <h4>全球汇市与大宗雷达（MacroView 实验室）</h4>
              <p>10 大 G10+EM 货币对美元统一强弱矩阵、BIS 实际有效汇率（REER）与跨资产联动台。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">?view=lab&amp;tab=fxcomm</span>
              <a href="./index.html?view=lab&tab=fxcomm#lab" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
          <div class="portal-card">
            <div>
              <h4>中国利率全谱系与中债 14 条曲线台</h4>
              <p>央行政策利率走廊、FDR007/FR007、SHIBOR、离岸 CNH HIBOR 及国债/中票/存单远期骑乘。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">?view=lab&amp;tab=cnrates</span>
              <a href="./index.html?view=lab&tab=cnrates#lab" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
          <div class="portal-card">
            <div>
              <h4>全球 19 国央行周期与美元流动性管道</h4>
              <p>美联储净流动性（WALCL−TGA−ON RRP）、SOFR 分位离散度、欧央行 €STR 与全球央行扩散指数。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">?view=lab&amp;tab=cbglobal</span>
              <a href="./index.html?view=lab&tab=cbglobal#lab" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
          <div class="portal-card">
            <div>
              <h4>中美 10Y 主权债利差公式工坊 (C1)</h4>
              <p>在数据浏览器中以 A−B 实时合成中美 10 年期利差完整历史分位、均值回归带与危机复盘。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">fexpr = us_10y − cn_10y</span>
              <a href="./index.html?view=explorer&id=us_10y_yield&cmp=cn_10y_yield&mode=formula&fexpr=A+-+B#explorer" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
          <div class="portal-card">
            <div>
              <h4>USD/CNY vs USD/MYR 双汇率联动浏览器</h4>
              <p>双轴对齐人民币与马来西亚林吉特即期汇率历史走势，辅助东南亚子公司资金池与锁汇择时。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">us_usdcny × fx_usdmyr</span>
              <a href="./index.html?view=explorer&id=us_usdcny&cmp=fx_usdmyr#explorer" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
          <div class="portal-card">
            <div>
              <h4>出版级制图工坊（2× 暖石海报导出）</h4>
              <p>自由叠加最多 4 条跨境利率/汇率序列并添加监管新规事件垂直标注，导出高清研报插图。</p>
            </div>
            <div class="portal-foot">
              <span class="mono">?view=studio</span>
              <a href="./index.html?view=studio#studio" target="_blank" rel="noopener">打开主站深链</a>
            </div>
          </div>
        </div>
      </section>

    </main>
  </div>

  <script>
    /* Baked-in Real Official Snapshot from MacroView Next data/ */
    const BASELINE_SNAPSHOT = __BASELINE_JSON__;

    const state = {
      meta: structuredClone(BASELINE_SNAPSHOT.meta || {}),
      series: structuredClone(BASELINE_SNAPSHOT.series || {}),
      generatedAt: BASELINE_SNAPSHOT.generated_at || "",
      sourceMode: "内置实盘快照",
      customCsvPoints: [],
      ledger: [
        { id: 1, dir: "debt", name: "境外美元银团贷款（已办发改委56号令）", ccy: "USD", amtOrig: 2.00, tenor: "long" },
        { id: 2, dir: "debt", name: "香港离岸人民币同业拆入 / 直贷", ccy: "CNY", amtOrig: 15.00, tenor: "short" },
        { id: 3, dir: "debt", name: "境外欧元流动资金贷款（≤1年外管登记）", ccy: "EUR", amtOrig: 0.80, tenor: "short" },
        { id: 4, dir: "loan", name: "向境外控股子公司人民币股东放款（63号文）", ccy: "CNY", amtOrig: 8.00, tenor: "long" },
        { id: 5, dir: "loan", name: "向东南亚子公司外币放款（占1.5x额度）", ccy: "USD", amtOrig: 0.60, tenor: "long" }
      ],
      nextRowId: 6
    };

    function decodeCompactSeries(raw) {
      if (!raw || typeof raw !== "object") return [];
      if (Array.isArray(raw.points)) return raw.points;
      if (raw.start_date && Array.isArray(raw.deltas) && Array.isArray(raw.values)) {
        const s = String(raw.start_date);
        let curMs = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
        const n = Math.min(raw.deltas.length, raw.values.length);
        const out = new Array(n);
        for (let i = 0; i < n; i++) {
          curMs += Number(raw.deltas[i]) * 86400000;
          out[i] = [new Date(curMs).toISOString().slice(0, 10), Number(raw.values[i])];
        }
        return out;
      }
      return [];
    }

    function valOf(id, fallback = 0) {
      const v = state.meta[id]?.latest_value;
      return Number.isFinite(Number(v)) ? Number(v) : fallback;
    }

    function fmtYi(yi) {
      const v = Number(yi) || 0;
      if (Math.abs(v) >= 1) {
        return v.toFixed(2) + " 亿元";
      }
      return v.toFixed(4) + " 亿元 (" + (v * 10000).toFixed(0) + " 万)";
    }

    function fmtPct(p, digits = 1) {
      return (Number(p) || 0).toFixed(digits) + "%";
    }

    /* Auto-upgrade from same-origin ./data/ when hosted alongside MacroView Next */
    async function tryLiveUpgrade() {
      const dot = document.getElementById("syncDot");
      const txt = document.getElementById("syncStatusText");
      if (location.protocol !== "http:" && location.protocol !== "https:") {
        dot.className = "dot";
        txt.textContent = `实盘快照就绪 · ${(state.generatedAt || "").slice(0, 10)}`;
        return;
      }

      try {
        const res = await fetch("./data/manifest_lite.json", { cache: "no-cache" });
        if (res.ok) {
          const mlite = await res.json();
          if (Array.isArray(mlite.columns) && Array.isArray(mlite.rows)) {
            const cols = mlite.columns;
            const idxId = cols.indexOf("id");
            const idxVal = cols.indexOf("latest_value");
            const idxDate = cols.indexOf("latest_date");
            const idxChg = cols.indexOf("chg");
            const idxP5 = cols.indexOf("percentile_5y");
            for (const r of mlite.rows) {
              const id = r[idxId];
              if (state.meta[id]) {
                if (r[idxVal] != null) state.meta[id].latest_value = Number(r[idxVal]);
                if (r[idxDate]) state.meta[id].latest_date = String(r[idxDate]);
                if (idxChg >= 0 && r[idxChg] != null) state.meta[id].chg = Number(r[idxChg]);
                if (idxP5 >= 0 && r[idxP5] != null) state.meta[id].percentile_5y = Number(r[idxP5]);
              }
            }
            state.generatedAt = mlite.generated_at || state.generatedAt;
            state.sourceMode = "同源实盘 ./data 直连";
            dot.className = "dot";
            txt.textContent = `${state.sourceMode} · ${(state.generatedAt || "").slice(0, 10)}`;

            const plotIds = ["us_sofr", "cn_cnh_hibor_1y", "cn_lpr_1y", "cn_mtn_aaa_3y", "us_usdcny", "fx_usdmyr", "eu_eurcny", "fx_usdsgd"];
            await Promise.all(plotIds.map(async (pid) => {
              try {
                const sr = await fetch(`./data/series/${pid}.json`);
                if (!sr.ok) return;
                const pts = decodeCompactSeries(await sr.json()).filter((p) => p[0] >= "2023-01-01");
                if (pts.length > 10) state.series[pid] = pts;
              } catch (_) {}
            }));

            syncInputsFromLiveMeta();
            renderAll();
            return;
          }
        }
      } catch (_) {}

      dot.className = "dot";
      txt.textContent = `内置实盘快照 · ${(state.generatedAt || "").slice(0, 10)}`;
    }

    function syncInputsFromLiveMeta() {
      const spotUsd = valOf("us_usdcny", 6.6643);
      const spotEur = valOf("eu_eurcny", 7.2049);
      document.getElementById("qSpotUsd").value = spotUsd.toFixed(4);
      document.getElementById("qSpotEur").value = spotEur.toFixed(4);

      const rCny = valOf("cn_ncd_aaa_1y", 1.38) / 100;
      const rUsd = valOf("us_sofr", 3.93) / 100;
      const theoPips = Math.round(spotUsd * ((1 + rCny) / (1 + rUsd) - 1) * 10000);
      document.getElementById("pUsdSwapPips").value = theoPips;

      const mtn3y = valOf("cn_mtn_aaa_3y", 1.6221);
      document.getElementById("pOnshoreBase").value = (mtn3y + 0.18).toFixed(2);
    }

    /* 01. Render Top 8 KPI Cards (2 rows x 4 cols, strictly aligned footers) */
    function renderOverviewCards() {
      const spotUsd = valOf("us_usdcny", 6.6643);
      const spotMyr = valOf("fx_usdmyr", 4.12);
      const cnyMyr = spotMyr / spotUsd;
      const spotEur = valOf("eu_eurcny", 7.2049);
      const sofr = valOf("us_sofr", 3.93);
      const cnh1y = valOf("cn_cnh_hibor_1y", 1.843);
      const shibor1y = valOf("cn_shibor_1y", 1.427);
      const lpr1y = valOf("cn_lpr_1y", 3.00);
      const mtn3y = valOf("cn_mtn_aaa_3y", 1.6221);
      const ncd1y = valOf("cn_ncd_aaa_1y", 1.38);
      const fxRes = valOf("cn_fx_reserve", 34051.78);

      const theoPips = Math.round(spotUsd * ((1 + ncd1y / 100) / (1 + sofr / 100) - 1) * 10000);
      const cipAnnualPct = ((theoPips / 10000) / spotUsd) * 100;

      const cards = [
        {
          label: "美元兑人民币即期 USD/CNY",
          code: "us_usdcny",
          val: spotUsd.toFixed(4),
          sub: `5年分位 ${fmtPct(state.meta.us_usdcny?.percentile_5y ?? 9.8)} · EUR/CNY ${spotEur.toFixed(4)}`,
          footL: `更新 ${state.meta.us_usdcny?.latest_date || "—"}`,
          footR: "FRED / CFETS"
        },
        {
          label: "东南亚及港币锚 USD/MYR · CNY/MYR",
          code: "fx_usdmyr",
          val: `${spotMyr.toFixed(4)}`,
          sub: `折算 1 CNY ≈ ${cnyMyr.toFixed(4)} MYR · USD/HKD ${valOf("fx_usdhkd", 7.8422).toFixed(4)}`,
          footL: `5年分位 ${fmtPct(state.meta.fx_usdmyr?.percentile_5y ?? 19.2)}`,
          footR: "Fed H.10 / BNM"
        },
        {
          label: "美元基准利率 SOFR (隔夜)",
          code: "us_sofr",
          val: `${sofr.toFixed(2)}%`,
          sub: `美债 1Y ${valOf("us_1y_yield", 4.71).toFixed(2)}% · 欧元 €STR ${valOf("eu_ecb_estr", 2.44).toFixed(2)}%`,
          footL: `更新 ${state.meta.us_sofr?.latest_date || "—"}`,
          footR: "纽约联储 NYFed"
        },
        {
          label: "离岸人民币 CNH HIBOR (1Y / 3M)",
          code: "cn_cnh_hibor_1y",
          val: `${cnh1y.toFixed(2)}%`,
          sub: `3M ${valOf("cn_cnh_hibor_3m", 1.69).toFixed(2)}% · 离在岸1Y差 ${(cnh1y - shibor1y >= 0 ? "+" : "") + ((cnh1y - shibor1y) * 100).toFixed(0)} BP`,
          footL: `更新 ${state.meta.cn_cnh_hibor_1y?.latest_date || "—"}`,
          footR: "香港 TMA"
        },
        {
          label: "境内信贷与债券锚 (1Y LPR / 3Y AAA中票)",
          code: "cn_mtn_aaa_3y",
          val: `${lpr1y.toFixed(2)}% / ${mtn3y.toFixed(2)}%`,
          sub: `1Y AAA存单 ${ncd1y.toFixed(2)}% · FDR007 ${valOf("cn_fdr007", 1.28).toFixed(2)}%`,
          footL: `中债更新 ${state.meta.cn_mtn_aaa_3y?.latest_date || "—"}`,
          footR: "CFETS / 中债"
        },
        {
          label: "中美利差 (1Y 国债 / 10Y 国债)",
          code: "cn_cgb_1y - us_1y",
          val: `${((valOf("cn_cgb_1y", 1.16) - valOf("us_1y_yield", 4.71)) * 100).toFixed(0)} BP`,
          sub: `10Y利差 ${((valOf("cn_10y_yield", 1.558) - valOf("us_10y_yield", 5.01)) * 100).toFixed(0)} BP（深度倒挂）`,
          footL: `CN10Y ${valOf("cn_10y_yield", 1.56).toFixed(2)}% vs US10Y ${valOf("us_10y_yield", 5.01).toFixed(2)}%`,
          footR: "中债 / 美财政部"
        },
        {
          label: "CIP 1Y 理论远期掉期点 (USD/CNY)",
          code: "CIP_1Y_SWAP",
          val: `${theoPips} Pips`,
          sub: `隐含锁汇年化冲抵 ${cipAnnualPct.toFixed(2)}% · 准备金率 0%`,
          footL: "近结远购负掉期点冲抵美元息",
          footR: "利率平价推导"
        },
        {
          label: "中国官方外汇储备与当月贸差",
          code: "cn_fx_reserve",
          val: `${fxRes.toFixed(0)} 亿美元`,
          sub: `当月贸易顺差 ${valOf("cn_trade_balance", 1052.77).toFixed(1)} 亿美元 (5Y分位 ${fmtPct(state.meta.cn_fx_reserve?.percentile_5y ?? 90.0)})`,
          footL: `统计期 ${state.meta.cn_fx_reserve?.latest_date || "—"}`,
          footR: "外汇局 / 海关"
        }
      ];

      document.getElementById("overviewTimestamp").textContent =
        `最新数据同步批次：${(state.generatedAt || "").replace("T", " ").replace("Z", " UTC")}`;

      document.getElementById("kpiTopGrid").innerHTML = cards.map((c) => `
        <article class="kpi-card">
          <div>
            <div class="kpi-top">
              <span class="kpi-label">${c.label}</span>
              <span class="kpi-code">${c.code}</span>
            </div>
            <div class="kpi-val" style="margin-top:6px">${c.val}</div>
            <div class="kpi-sub">${c.sub}</div>
          </div>
          <div class="kpi-foot">
            <span>${c.footL}</span>
            <span class="mono">${c.footR}</span>
          </div>
        </article>
      `).join("");
    }

    /* 02. Render Macro-Prudential Quota Water-Level & Detail Ledger */
    function getRateForCcy(ccy) {
      if (ccy === "USD") return Number(document.getElementById("qSpotUsd").value) || 6.6643;
      if (ccy === "EUR") return Number(document.getElementById("qSpotEur").value) || 7.2049;
      return 1.0;
    }

    function computeQuotaModel() {
      const entity = document.getElementById("qEntityType").value;
      const capYi = Math.max(0.01, Number(document.getElementById("qCapitalYi").value) || 100);

      const leverageMap = { nonbank: 1.0, corp: 2.0, bank: 0.8, ft_upgrade: null };
      const macroParam = 1.75; // 2025-01-13 PBOC/SAFE parameter
      const loanParam = 0.60;  // YinFa [2026] No.63 parameter

      const lev = leverageMap[entity];
      const isFt = entity === "ft_upgrade";
      const debtCapYi = isFt ? null : capYi * lev * macroParam;
      const loanCapYi = isFt ? null : capYi * loanParam;

      let debtUsedYi = 0;
      let loanUsedYi = 0;
      let debtRawYi = 0;
      let loanRawYi = 0;

      const enriched = state.ledger.map((row) => {
        const fx = getRateForCcy(row.ccy);
        const cnyPrincipal = (Number(row.amtOrig) || 0) * fx;
        const isForeign = row.ccy !== "CNY";
        let factor = 1.0;
        if (row.dir === "debt") {
          const tenorFactor = row.tenor === "short" ? 1.5 : 1.0;
          const fxFactor = isForeign ? 0.5 : 0.0;
          factor = tenorFactor + fxFactor;
          const weighted = cnyPrincipal * factor;
          debtUsedYi += weighted;
          debtRawYi += cnyPrincipal;
          return { ...row, fx, cnyPrincipal, factor, weighted };
        } else {
          factor = isForeign ? 1.5 : 1.0;
          const weighted = cnyPrincipal * factor;
          loanUsedYi += weighted;
          loanRawYi += cnyPrincipal;
          return { ...row, fx, cnyPrincipal, factor, weighted };
        }
      });

      return {
        entity, capYi, lev, macroParam, loanParam, isFt,
        debtCapYi, loanCapYi, debtUsedYi, loanUsedYi, debtRawYi, loanRawYi,
        rows: enriched
      };
    }

    function renderQuotaSection() {
      const m = computeQuotaModel();
      const host = document.getElementById("quotaCardsHost");

      const renderMeterCard = (title, docRef, cap, used, rawSum) => {
        if (m.isFt) {
          return `
            <div class="quota-card">
              <div>
                <div class="kpi-top">
                  <span class="kpi-label">${title}</span>
                  <span class="pill">上海 FT 升级户一线豁免对照</span>
                </div>
                <div class="kpi-val" style="margin-top:6px">不受全口径额度限制</div>
                <div class="kpi-sub">当前本金合计 ${fmtYi(rawSum)}（若按一般非银 1.75/0.6 折算加权占用为 ${fmtYi(used)}）</div>
              </div>
              <div class="kpi-foot">
                <span>依据：上海自贸区 FT 功能升级实施办法（2025-12-05）</span>
                <span class="mono">一线凭指令划转</span>
              </div>
            </div>
          `;
        }
        const pctUsed = cap > 0 ? (used / cap) * 100 : 0;
        const remain = cap - used;
        const pctRemain = 100 - pctUsed;
        const barCls = pctUsed > 100 ? "err" : pctUsed >= 80 ? "warn" : "";
        const statusTxt = pctUsed > 100 ? "超限阻断 (>100%)" : pctUsed >= 80 ? "临近预警 (≥80%)" : "安全水位 (<80%)";
        return `
          <div class="quota-card">
            <div>
              <div class="kpi-top">
                <span class="kpi-label">${title}</span>
                <span class="pill">${statusTxt}</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-top:6px;flex-wrap:wrap">
                <div class="kpi-val">剩余 ${fmtYi(remain)} <span style="font-size:14px;color:var(--brand)">(${fmtPct(pctRemain)})</span></div>
                <div class="mono" style="font-size:12px;color:var(--text-2)">上限 ${fmtYi(cap)} (100.0%)</div>
              </div>
              <div style="margin:9px 0 5px">
                <div class="meter-track">
                  <div class="meter-fill ${barCls}" style="width:${Math.min(100, Math.max(0, pctUsed)).toFixed(1)}%"></div>
                  <div class="meter-thresh" title="80% 内部预警线"></div>
                </div>
              </div>
              <div class="kpi-sub">已用风险加权余额：<strong>${fmtYi(used)}（占上限 ${fmtPct(pctUsed)}）</strong> · 原币折算本金合计 ${fmtYi(rawSum)}</div>
            </div>
            <div class="kpi-foot">
              <span>${docRef}</span>
              <span class="mono">80% 红线 = ${fmtYi(cap * 0.8)}</span>
            </div>
          </div>
        `;
      };

      host.innerHTML =
        renderMeterCard(
          "全口径跨境融资（外债）额度水位",
          `公式：基数 ${m.capYi.toFixed(2)} 亿 × 杠杆率 ${m.lev ?? "—"} × 参数 1.75`,
          m.debtCapYi,
          m.debtUsedYi,
          m.debtRawYi
        ) +
        renderMeterCard(
          "境内主体境外放款（债权）额度水位",
          `公式：所有者权益 ${m.capYi.toFixed(2)} 亿 × 银发〔2026〕63号参数 0.60`,
          m.loanCapYi,
          m.loanUsedYi,
          m.loanRawYi
        );

      const tbody = document.getElementById("quotaLedgerBody");
      tbody.innerHTML = m.rows.map((r) => {
        const capRef = r.dir === "debt" ? m.debtCapYi : m.loanCapYi;
        const usedRef = r.dir === "debt" ? m.debtUsedYi : m.loanUsedYi;
        const pctOfCap = capRef ? fmtPct((r.weighted / capRef) * 100) : "豁免";
        const pctOfUsed = usedRef > 0 ? fmtPct((r.weighted / usedRef) * 100) : "0.0%";
        return `
          <tr data-rowid="${r.id}">
            <td class="left">${r.dir === "debt" ? "借入外债" : "境外放款"}</td>
            <td class="left"><input type="text" class="input" style="height:25px;min-width:210px" data-edit="name" value="${r.name}" /></td>
            <td>
              <select class="select" style="height:25px;width:74px" data-edit="ccy">
                <option value="CNY" ${r.ccy === "CNY" ? "selected" : ""}>CNY</option>
                <option value="USD" ${r.ccy === "USD" ? "selected" : ""}>USD</option>
                <option value="EUR" ${r.ccy === "EUR" ? "selected" : ""}>EUR</option>
              </select>
            </td>
            <td class="num"><input type="number" step="0.1" min="0" class="input num" style="height:25px;width:82px;text-align:right" data-edit="amtOrig" value="${r.amtOrig}" /></td>
            <td class="num">${fmtYi(r.cnyPrincipal)}</td>
            <td>
              <select class="select" style="height:25px;width:104px" data-edit="tenor" ${r.dir === "loan" ? "disabled" : ""}>
                <option value="long" ${r.tenor === "long" ? "selected" : ""}>&gt;1年中长期</option>
                <option value="short" ${r.tenor === "short" ? "selected" : ""}>≤1年短期</option>
              </select>
            </td>
            <td class="num">${r.factor.toFixed(2)}x</td>
            <td class="num"><strong>${fmtYi(r.weighted)}</strong></td>
            <td class="num">${pctOfCap}</td>
            <td class="num">${pctOfUsed}</td>
            <td><button type="button" class="btn" style="padding:1px 7px;font-size:11px" data-del="${r.id}">删</button></td>
          </tr>
        `;
      }).join("");

      const debtCapPct = m.debtCapYi ? fmtPct((m.debtUsedYi / m.debtCapYi) * 100) : "豁免";
      const loanCapPct = m.loanCapYi ? fmtPct((m.loanUsedYi / m.loanCapYi) * 100) : "豁免";
      document.getElementById("quotaLedgerFoot").innerHTML = `
        <tr>
          <td class="left" colspan="4">汇总：外债本金 ${fmtYi(m.debtRawYi)} ｜ 境外放款本金 ${fmtYi(m.loanRawYi)}</td>
          <td class="num">${fmtYi(m.debtRawYi + m.loanRawYi)}</td>
          <td colspan="2">加权占用合计</td>
          <td class="num">外债 ${fmtYi(m.debtUsedYi)} / 放款 ${fmtYi(m.loanUsedYi)}</td>
          <td class="num">外债 ${debtCapPct} / 放款 ${loanCapPct}</td>
          <td class="num">100.0%</td>
          <td>—</td>
        </tr>
      `;
    }

    /* 03. Render 5-Channel All-in Funding Cost Comparison & Stacked Horizontal Bar */
    function computePricingSchemes() {
      const notionalYi = Math.max(0.1, Number(document.getElementById("pNotionalYi").value) || 10);
      const tenorY = Math.max(0.25, Number(document.getElementById("pTenorYears").value) || 1);
      const onshoreRate = Number(document.getElementById("pOnshoreBase").value) || 1.80;
      const cnhSpread = (Number(document.getElementById("pCnhSpreadBp").value) || 65) / 100;
      const usdSpread = (Number(document.getElementById("pUsdSpreadBp").value) || 95) / 100;
      const usdPips = Number(document.getElementById("pUsdSwapPips").value) || -1635;
      const sblcFee = Number(document.getElementById("pSblcFeePct").value) || 0.40;
      const whtRate = Math.min(0.25, Math.max(0, (Number(document.getElementById("pWhtPct").value) || 10) / 100));

      const spotUsd = Number(document.getElementById("qSpotUsd").value) || valOf("us_usdcny", 6.6643);
      const spotEur = Number(document.getElementById("qSpotEur").value) || valOf("eu_eurcny", 7.2049);
      const sofr = valOf("us_sofr", 3.93);
      const cnhBase = valOf("cn_cnh_hibor_1y", 1.843);
      const estr = valOf("eu_ecb_estr", 2.444);

      const usdSwapAnnual = ((usdPips / 10000) / spotUsd / tenorY) * 100;
      const ncd1y = valOf("cn_ncd_aaa_1y", 1.38);
      const eurSwapAnnual = (((1 + ncd1y / 100) / (1 + estr / 100)) - 1) * 100;

      const grossUpTax = (couponPct, t) => (t > 0 ? couponPct * (1 / (1 - t) - 1) : 0);
      const isShort = tenorY <= 1.0;

      const schemes = [
        {
          key: "onshore",
          name: "境内金融债续发 / AAA 中票基准",
          base: onshoreRate,
          spread: 0.12,
          swap: 0.0,
          fee: 0.0,
          tax: 0.0,
          quotaFactor: 0.0
        },
        {
          key: "ftz_bond",
          name: "上海自贸区离岸债 (中债230号口径)",
          base: cnhBase,
          spread: Math.max(0.25, cnhSpread - 0.15),
          swap: 0.0,
          fee: 0.15,
          tax: 0.0,
          quotaFactor: isShort ? 1.5 : 1.0
        },
        {
          key: "cnh_loan",
          name: "香港离岸人民币直贷 / 点心银团",
          base: cnhBase,
          spread: cnhSpread,
          swap: 0.0,
          fee: 0.10,
          tax: grossUpTax(cnhBase + cnhSpread, whtRate),
          quotaFactor: isShort ? 1.5 : 1.0
        },
        {
          key: "usd_hedged",
          name: "美元外债 + 掉期全额锁汇 (0%准备金)",
          base: sofr,
          spread: usdSpread,
          swap: usdSwapAnnual,
          fee: 0.10,
          tax: grossUpTax(sofr + usdSpread, whtRate),
          quotaFactor: isShort ? 2.0 : 1.5
        },
        {
          key: "eur_sblc",
          name: "欧元内保外贷 + SBLC保函 + 掉期锁汇",
          base: estr,
          spread: 0.75,
          swap: eurSwapAnnual,
          fee: sblcFee,
          tax: grossUpTax(estr + 0.75, whtRate),
          quotaFactor: isShort ? 2.0 : 1.5
        }
      ].map((s) => {
        const allInPct = s.base + s.spread + s.swap + s.fee + s.tax;
        const totalCostYi = notionalYi * (allInPct / 100) * tenorY;
        const quotaYi = notionalYi * s.quotaFactor;
        return { ...s, allInPct, totalCostYi, quotaYi };
      });

      const onshoreAnchor = schemes[0];
      const sumAllCosts = schemes.reduce((a, b) => a + Math.max(0, b.totalCostYi), 0) || 1;
      const sorted = [...schemes].sort((a, b) => a.allInPct - b.allInPct);
      return { notionalYi, tenorY, onshoreAnchor, sumAllCosts, sorted, spotUsd, spotEur };
    }

    function renderPricingSection() {
      const m = computePricingSchemes();
      const anchorCost = m.onshoreAnchor.totalCostYi;
      const anchorRate = m.onshoreAnchor.allInPct;

      const tbody = document.getElementById("pricingTableBody");
      tbody.innerHTML = m.sorted.map((s, idx) => {
        const diffRateBp = (s.allInPct - anchorRate) * 100;
        const saveYi = anchorCost - s.totalCostYi;
        const savePct = anchorCost > 0 ? (saveYi / anchorCost) * 100 : 0;
        const costSharePct = (Math.max(0, s.totalCostYi) / m.sumAllCosts) * 100;
        const saveText = s.key === "onshore"
          ? "对标基准锚 (0 BP)"
          : saveYi >= 0
            ? `节支 ${fmtYi(saveYi)} (-${Math.abs(diffRateBp).toFixed(0)}BP / -${fmtPct(Math.abs(savePct))})`
            : `多支 ${fmtYi(Math.abs(saveYi))} (+${Math.abs(diffRateBp).toFixed(0)}BP / +${fmtPct(Math.abs(savePct))})`;
        const quotaText = s.quotaFactor === 0
          ? "0.00 亿元 (0.0% 境内不占外债)"
          : `${fmtYi(s.quotaYi)} (${s.quotaFactor.toFixed(1)}x 本金)`;

        return `
          <tr>
            <td class="left"><strong>#${idx + 1} ${s.name}</strong></td>
            <td class="num">${s.base.toFixed(2)}%</td>
            <td class="num">+${(s.spread + s.fee).toFixed(2)}%</td>
            <td class="num">${(s.swap >= 0 ? "+" : "") + s.swap.toFixed(2)}%</td>
            <td class="num">+${s.tax.toFixed(2)}%</td>
            <td class="num"><strong>${s.allInPct.toFixed(2)}%</strong></td>
            <td class="num">${fmtYi(s.totalCostYi)} (池占比 ${fmtPct(costSharePct)})</td>
            <td class="num">${saveText}</td>
            <td class="num">${quotaText}</td>
          </tr>
        `;
      }).join("");

      drawPricingBarChart(m.sorted);
    }

    function setupHiDpiCanvas(canvas) {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(280, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w, h };
    }

    function drawPricingBarChart(sortedSchemes) {
      const canvas = document.getElementById("pricingBarCanvas");
      if (!canvas) return;
      const { ctx, w, h } = setupHiDpiCanvas(canvas);
      ctx.clearRect(0, 0, w, h);

      const padL = Math.min(228, Math.floor(w * 0.36));
      const padR = 76;
      const padT = 14;
      const padB = 24;
      const plotW = Math.max(80, w - padL - padR);
      const plotH = h - padT - padB;

      const maxRate = Math.max(5.0, ...sortedSchemes.map((s) => Math.max(s.allInPct, s.base + s.spread + s.fee + s.tax) + 0.5));
      const xOf = (pct) => padL + (Math.max(0, pct) / maxRate) * plotW;

      ctx.strokeStyle = "#e5e3dc";
      ctx.lineWidth = 1;
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#616670";
      for (let g = 0; g <= Math.floor(maxRate); g += 1) {
        const gx = xOf(g);
        ctx.beginPath();
        ctx.moveTo(gx, padT);
        ctx.lineTo(gx, h - padB);
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillText(g.toFixed(1) + "%", gx, h - 7);
      }

      const rowH = plotH / sortedSchemes.length;
      sortedSchemes.forEach((s, i) => {
        const cy = padT + i * rowH + rowH * 0.5;
        const barH = Math.min(18, rowH * 0.54);
        const by = cy - barH / 2;

        ctx.fillStyle = "#141619";
        ctx.font = i === 0 ? "600 11.5px -apple-system, PingFang SC, sans-serif" : "11.5px -apple-system, PingFang SC, sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(`#${i + 1} ${s.name}`, padL - 10, cy + 4);

        let curX = padL;
        const segs = [
          { val: Math.max(0, s.base + s.spread), col: "#1b4d89" },
          { val: Math.max(0, s.swap), col: "#0e7468" },
          { val: Math.max(0, s.fee), col: "#a8620a" },
          { val: Math.max(0, s.tax), col: "#b8332e" }
        ];
        segs.forEach((sg) => {
          if (sg.val <= 0) return;
          const sw = (sg.val / maxRate) * plotW;
          ctx.fillStyle = sg.col;
          ctx.fillRect(curX, by, sw, barH);
          curX += sw;
        });

        if (s.swap < 0) {
          const netX = xOf(s.allInPct);
          ctx.fillStyle = "rgba(243, 242, 238, 0.72)";
          ctx.fillRect(netX, by + 1, Math.max(0, curX - netX), barH - 2);
          ctx.strokeStyle = "#0e7468";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(netX, by - 2);
          ctx.lineTo(netX, by + barH + 2);
          ctx.stroke();
        }

        const labelX = xOf(Math.max(s.allInPct, 0)) + 7;
        ctx.fillStyle = "#141619";
        ctx.font = "700 11.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.fillText(`${s.allInPct.toFixed(2)}%`, Math.min(w - padR + 6, labelX), cy + 4);
      });
    }

    /* 04. Multi-Line Time-Series Canvas Charts (High Hue Contrast, Zero Clutter) */
    function drawMultiLineChart(canvasId, seriesSpecs, minDate, normalizeBase100 = false, unitSuffix = "%") {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const { ctx, w, h } = setupHiDpiCanvas(canvas);
      ctx.clearRect(0, 0, w, h);

      const prepared = seriesSpecs.map((sp) => {
        const raw = (sp.points || state.series[sp.id] || []).filter((p) => p[0] >= minDate && Number.isFinite(Number(p[1])));
        if (!raw.length) return { ...sp, pts: [] };
        const base = Number(raw[0][1]) || 1;
        const pts = raw.map((p) => [p[0], normalizeBase100 ? (Number(p[1]) / base) * 100 : Number(p[1])]);
        return { ...sp, pts };
      }).filter((s) => s.pts.length >= 2);

      if (!prepared.length) return;

      let minV = Infinity, maxV = -Infinity;
      let minD = "9999-99-99", maxD = "0000-00-00";
      prepared.forEach((s) => {
        s.pts.forEach(([d, v]) => {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
          if (d < minD) minD = d;
          if (d > maxD) maxD = d;
        });
      });
      if (minV === maxV) { minV -= 1; maxV += 1; }
      const spanV = maxV - minV;
      minV -= spanV * 0.08;
      maxV += spanV * 0.08;

      const t0 = Date.parse(minD);
      const t1 = Math.max(t0 + 86400000, Date.parse(maxD));

      const padL = 48, padR = 54, padT = 12, padB = 24;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const xOf = (dStr) => padL + ((Date.parse(dStr) - t0) / (t1 - t0)) * plotW;
      const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

      ctx.strokeStyle = "#e6e4dd";
      ctx.lineWidth = 1;
      ctx.font = "10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#616670";
      for (let i = 0; i <= 4; i++) {
        const val = minV + ((maxV - minV) * i) / 4;
        const gy = yOf(val);
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(w - padR, gy);
        ctx.stroke();
        ctx.textAlign = "right";
        ctx.fillText(val.toFixed(normalizeBase100 ? 1 : 2) + unitSuffix, padL - 6, gy + 3.5);
      }

      if (normalizeBase100 && minV < 100 && maxV > 100) {
        const y100 = yOf(100);
        ctx.strokeStyle = "#86837a";
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, y100);
        ctx.lineTo(w - padR, y100);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.textAlign = "left";
      ctx.fillText(minD.slice(0, 7), padL, h - 6);
      const midIso = new Date((t0 + t1) / 2).toISOString().slice(0, 7);
      ctx.textAlign = "center";
      ctx.fillText(midIso, padL + plotW / 2, h - 6);
      ctx.textAlign = "right";
      ctx.fillText(maxD.slice(0, 7), w - padR, h - 6);

      prepared.forEach((s) => {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.85;
        ctx.beginPath();
        s.pts.forEach(([d, v], idx) => {
          const px = xOf(d), py = yOf(v);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        const last = s.pts[s.pts.length - 1];
        const lx = xOf(last[0]), ly = yOf(last[1]);
        ctx.fillStyle = s.color;
        ctx.fillRect(lx - 2, ly - 2, 4, 4);
        ctx.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.fillText(last[1].toFixed(normalizeBase100 ? 1 : 2) + unitSuffix, lx + 5, ly + 3.5);
      });
    }

    function renderCharts() {
      const minDate = document.getElementById("chartRangeSelect").value;
      drawMultiLineChart(
        "ratesChartCanvas",
        [
          { id: "us_sofr", color: "#1b4d89" },
          { id: "cn_cnh_hibor_1y", color: "#b8332e" },
          { id: "cn_lpr_1y", color: "#0e7468" },
          { id: "cn_mtn_aaa_3y", color: "#a8620a" }
        ],
        minDate,
        false,
        "%"
      );

      const fxSpecs = [
        { id: "us_usdcny", color: "#1b4d89" },
        { id: "fx_usdmyr", color: "#b8332e" },
        { id: "eu_eurcny", color: "#0e7468" },
        { id: "fx_usdsgd", color: "#5b4699" }
      ];
      if (state.customCsvPoints.length >= 2) {
        fxSpecs.push({ id: "ifind_custom", color: "#a8620a", points: state.customCsvPoints });
      }
      document.getElementById("ifindLegendItem").style.display = state.customCsvPoints.length >= 2 ? "inline-flex" : "none";
      drawMultiLineChart("fxChartCanvas", fxSpecs, minDate, true, "");
    }

    function parseIfindCsv(text) {
      const lines = String(text || "").trim().split(/\r?\n/);
      const pts = [];
      for (const line of lines) {
        const parts = line.trim().split(/[\t,;]+/);
        if (parts.length < 2) continue;
        const dRaw = parts[0].trim().replace(/\//g, "-");
        if (!/^\d{4}-\d{2}-\d{2}/.test(dRaw)) continue;
        const val = Number(parts[1].trim().replace(/,/g, ""));
        if (!Number.isFinite(val)) continue;
        pts.push([dRaw.slice(0, 10), Math.abs(val) > 0 ? Math.abs(val) : val]);
      }
      pts.sort((a, b) => a[0].localeCompare(b[0]));
      return pts;
    }

    function renderAll() {
      renderOverviewCards();
      renderQuotaSection();
      renderPricingSection();
      renderCharts();
    }

    function initEvents() {
      const shell = document.getElementById("workspaceShell");
      const btnRail = document.getElementById("btnToggleRail");
      if (new URLSearchParams(location.search).get("embed") === "1" || window.innerWidth < 920) {
        shell.classList.add("collapsed");
        btnRail.textContent = "展开";
      }
      btnRail.addEventListener("click", () => {
        const isCol = shell.classList.toggle("collapsed");
        btnRail.textContent = isCol ? "展开" : "折叠";
        setTimeout(() => { renderPricingSection(); renderCharts(); }, 60);
      });

      ["qEntityType", "qCapitalYi", "qSpotUsd", "qSpotEur"].forEach((id) => {
        document.getElementById(id).addEventListener("input", () => {
          renderQuotaSection();
          renderPricingSection();
        });
      });

      ["pNotionalYi", "pTenorYears", "pOnshoreBase", "pCnhSpreadBp", "pUsdSpreadBp", "pUsdSwapPips", "pSblcFeePct", "pWhtPct"].forEach((id) => {
        document.getElementById(id).addEventListener("input", () => renderPricingSection());
      });

      document.getElementById("quotaLedgerBody").addEventListener("input", (e) => {
        const tr = e.target.closest("tr[data-rowid]");
        if (!tr) return;
        const row = state.ledger.find((x) => x.id === Number(tr.dataset.rowid));
        if (!row) return;
        const field = e.target.dataset.edit;
        if (field === "amtOrig") row.amtOrig = Number(e.target.value) || 0;
        else if (field === "name") row.name = e.target.value;
        else if (field === "ccy") row.ccy = e.target.value;
        else if (field === "tenor") row.tenor = e.target.value;
        renderQuotaSection();
      });

      document.getElementById("quotaLedgerBody").addEventListener("click", (e) => {
        const delBtn = e.target.closest("[data-del]");
        if (!delBtn) return;
        const id = Number(delBtn.dataset.del);
        state.ledger = state.ledger.filter((x) => x.id !== id);
        renderQuotaSection();
      });

      document.getElementById("btnAddDebtRow").addEventListener("click", () => {
        state.ledger.push({
          id: state.nextRowId++,
          dir: "debt",
          name: "拟新增跨境融资模拟笔",
          ccy: "USD",
          amtOrig: 1.00,
          tenor: "long"
        });
        renderQuotaSection();
      });

      document.getElementById("btnAddLoanRow").addEventListener("click", () => {
        state.ledger.push({
          id: state.nextRowId++,
          dir: "loan",
          name: "拟新增境外子公司放款模拟笔",
          ccy: "CNY",
          amtOrig: 3.00,
          tenor: "long"
        });
        renderQuotaSection();
      });

      document.getElementById("chartRangeSelect").addEventListener("change", () => renderCharts());

      const csvInput = document.getElementById("ifindCsvInput");
      const statsBar = document.getElementById("ifindStatsBar");
      const handleCsvUpdate = () => {
        state.customCsvPoints = parseIfindCsv(csvInput.value);
        if (state.customCsvPoints.length >= 2) {
          const first = state.customCsvPoints[0];
          const last = state.customCsvPoints[state.customCsvPoints.length - 1];
          const chgPct = ((last[1] - first[1]) / (first[1] || 1)) * 100;
          statsBar.textContent = `已叠加 ${state.customCsvPoints.length} 个观测点（${first[0]} 至 ${last[0]}）｜最新值 ${last[1].toFixed(2)}｜区间变动 ${(chgPct >= 0 ? "+" : "") + chgPct.toFixed(2)}%`;
        } else {
          statsBar.textContent = "当前未加载外部 iFinD 粘贴序列（至少需 2 行 YYYY-MM-DD, 数值）。";
        }
        renderCharts();
      };
      csvInput.addEventListener("input", handleCsvUpdate);

      document.getElementById("btnLoadSampleCsv").addEventListener("click", () => {
        csvInput.value = [
          "日期,CFETS_1Y掉期点绝对值(Pips)",
          "2024-01-15,2480",
          "2024-05-15,2790",
          "2024-09-15,2150",
          "2025-01-15,1980",
          "2025-06-15,1860",
          "2025-11-15,1790",
          "2026-04-15,1720",
          "2026-09-15,1690",
          "2026-12-04,1675"
        ].join("\n");
        handleCsvUpdate();
      });

      document.getElementById("btnClearCsv").addEventListener("click", () => {
        csvInput.value = "";
        handleCsvUpdate();
      });

      window.addEventListener("resize", () => {
        renderPricingSection();
        renderCharts();
      });
    }

    syncInputsFromLiveMeta();
    initEvents();
    renderAll();
    tryLiveUpgrade();
  </script>
</body>
</html>
"""


def main() -> int:
    snap = load_baseline_snapshot()
    snap_json = json.dumps(snap, ensure_ascii=False, separators=(",", ":"))
    out_html = HTML_TEMPLATE.replace("__BASELINE_JSON__", snap_json)
    out_path = ROOT / "cross-border-treasury.html"
    out_path.write_text(out_html, encoding="utf-8")
    size_kb = out_path.stat().st_size / 1024.0
    print(f"[OK] Built {out_path} ({size_kb:.1f} KiB, series={len(snap['series'])}, generated_at={snap['generated_at']})")
    if size_kb > 200.0:
        print(f"[WARN] Exceeds Notion 200 KiB single-file attachment limit ({size_kb:.1f} KiB)!")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
