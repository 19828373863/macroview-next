/**
 * View: China Interest Rate Spectrum & Yield Curve Workbench (Pure Data, Zero Verdicts)
 *
 * 01 政策利率与走廊   — PBOC OMO (O/N & 7D), SLF ceiling, IOER floor, LPR, RRR, Reloan, Mortgage & Monthly Liquidity Table
 * 02 收益率曲线工作台 — 14 Official ChinaBond Curves (CGB, CDB, LGB, NCD, MTN, LGFV, Tier-2) + Multi-Date & 5Y Band Overlay
 * 03 资金面与利差矩阵 — Repo Tiering, Term Spreads, Tax/LGB Spreads, Credit/LGFV/Tier-2 Spreads & CN-US Cross-Border Spreads
 * 04 货币市场与离岸   — CFETS FDR/FR, Full 8-Tenor SHIBOR, CHIBOR, Offshore CNH HIBOR & Benchmark Deposit/Loan History
 */
import { computeRangeCutoff, formatDelta, formatNum, parseIsoDate } from "../analytics.js";
import { cssVar, exportCanvasPng, renderTimeSeriesChart, renderYieldCurveChart } from "../charts.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { store, syncUrlState } from "../store.js";

const SUB_TABS = [
  { key: "policy", label: "01 政策利率与走廊", desc: "央行短期政策利率、利率走廊上下限、LPR/RRR 与月度工具投放" },
  { key: "curves", label: "02 收益率曲线工作台", desc: "中债 14 条官方收益率曲线全期限叠图与历史截面对比" },
  { key: "spreads", label: "03 资金面与利差矩阵", desc: "期限利差、税收利差、信用/城投利差与银行间资金分层" },
  { key: "money", label: "04 货币市场与离岸", desc: "FDR/FR 回购定盘、SHIBOR 全期限、离岸 CNH HIBOR 与存贷基准" },
];

const POLICY_MATRIX_IDS = [
  "cn_omo_on_rate",
  "cn_omo_7d_rate",
  "cn_slf_on_rate",
  "cn_slf_7d_rate",
  "cn_slf_1m_rate",
  "cn_ioer_rate",
  "cn_lpr_1y",
  "cn_lpr_5y",
  "cn_rrr_large",
  "cn_rrr_small",
  "cn_reloan_agri_1y",
  "cn_rediscount_rate",
  "cn_mortgage_rate_avg",
  "cn_mlf_1y_rate",
  "cn_bench_deposit_1y",
  "cn_bench_loan_1y",
];

const CURVE_PALETTE = [
  "#0f172a", "#2563eb", "#0d9488", "#d97706", "#dc2626",
  "#7c3aed", "#0284c7", "#059669", "#ea580c", "#db2777",
  "#4f46e5", "#65a30d", "#b45309", "#475569",
];

const SPREAD_PRESETS = [
  {
    key: "tiering",
    label: "资金分层与回购",
    ids: ["cn_spread_fr007_fdr007"],
    names: ["FR007 − FDR007 (bp)"],
    unit: "bp",
  },
  {
    key: "term",
    label: "国债期限利差",
    ids: ["cn_spread_cgb_10y1y", "cn_spread_cgb_30y10y"],
    names: ["国债 10Y−1Y (bp)", "国债 30Y−10Y (bp)"],
    unit: "bp",
  },
  {
    key: "tax",
    label: "国开与地方债利差",
    ids: ["cn_spread_cdb_cgb_10y", "cn_spread_lgb_cgb_10y"],
    names: ["国开 10Y−国债 10Y (bp)", "地方债 10Y−国债 10Y (bp)"],
    unit: "bp",
  },
  {
    key: "credit",
    label: "中票与城投信用利差",
    ids: ["cn_spread_mtn_aaa_3y", "cn_spread_mtn_aa_3y", "cn_spread_lgfv_aa_3y", "cn_spread_tier2_aaam_5y"],
    names: ["AAA 中票 3Y−国开", "AA 中票 3Y−国开", "AA 城投 3Y−国开", "AAA- 二级资本债 5Y−国开"],
    unit: "bp",
  },
];

const SPREAD_TABLE_IDS = [
  "cn_spread_fr007_fdr007",
  "cn_spread_cgb_10y1y",
  "cn_spread_cgb_30y10y",
  "cn_spread_cdb_cgb_10y",
  "cn_spread_lgb_cgb_10y",
  "cn_spread_mtn_aaa_3y",
  "cn_spread_mtn_aa_3y",
  "cn_spread_lgfv_aa_3y",
  "cn_spread_tier2_aaam_5y",
];

function inlineLegendHtml(items) {
  return `<div class="mv-inline-legend">${items
    .map(
      (it) =>
        `<span><i class="mv-legend-dot" style="background:${it.color.startsWith("--") ? `var(${it.color})` : it.color}"></i>${it.label}</span>`
    )
    .join("")}</div>`;
}

function stepLookupOnDates(points, dates, opts = {}) {
  if (!points?.length) return dates.map(() => null);
  const stopAfterLast = Boolean(opts.stopAfterLast);
  const lastSrcDate = points[points.length - 1][0];
  let idx = -1;
  return dates.map((d) => {
    if (stopAfterLast && d > lastSrcDate) return null;
    while (idx + 1 < points.length && points[idx + 1][0] <= d) idx++;
    return idx >= 0 ? points[idx][1] : null;
  });
}

function exactLookupOnDates(points, dates) {
  const m = new Map((points || []).map(([d, v]) => [d, v]));
  return dates.map((d) => (m.has(d) ? m.get(d) : null));
}

function computeWindowStats(points, years = 5) {
  if (!points?.length) return { d1w: null, d1m: null, d1y: null, min5: null, med5: null, max5: null };
  const lastD = points[points.length - 1][0];
  const lastV = points[points.length - 1][1];
  const shiftDate = (days) => {
    const dt = new Date(parseIsoDate(lastD) - days * 86400000);
    return dt.toISOString().slice(0, 10);
  };
  const valAt = (iso) => {
    let best = null;
    for (const [d, v] of points) {
      if (d <= iso) best = v;
      else break;
    }
    return best;
  };
  const v1w = valAt(shiftDate(7));
  const v1m = valAt(shiftDate(30));
  const v1y = valAt(shiftDate(365));
  const cut = shiftDate(years * 365);
  const wVals = points.filter(([d]) => d >= cut).map(([, v]) => v).sort((a, b) => a - b);
  const med5 = wVals.length ? wVals[Math.floor(wVals.length / 2)] : null;
  return {
    d1w: v1w !== null ? lastV - v1w : null,
    d1m: v1m !== null ? lastV - v1m : null,
    d1y: v1y !== null ? lastV - v1y : null,
    min5: wVals.length ? wVals[0] : null,
    med5,
    max5: wVals.length ? wVals[wVals.length - 1] : null,
  };
}


async function renderPolicyDesk(root, ctx, curvesData, addObserver) {
  const [fdr7, fdr1, omoOn, omo7, slf7, slfOn, ioer] = await Promise.all([
    store.loadSeries("cn_fdr007"),
    store.loadSeries("cn_fdr001"),
    store.loadSeries("cn_omo_on_rate"),
    store.loadSeries("cn_omo_7d_rate"),
    store.loadSeries("cn_slf_7d_rate"),
    store.loadSeries("cn_slf_on_rate"),
    store.loadSeries("cn_ioer_rate"),
  ]);

  const metaOf = (id) => store.getIndicatorMeta(id);
  const kpiCards = [
    {
      label: "隔夜逆回购 OMO (O/N)",
      val: metaOf("cn_omo_on_rate") ? `${formatNum(metaOf("cn_omo_on_rate").latest_value, 2)}%` : "—",
      sub: `最新 ${metaOf("cn_omo_on_rate")?.latest_date || "—"} · 央行日度主操作`,
      id: "cn_omo_on_rate",
    },
    {
      label: "7天逆回购 OMO (7D)",
      val: metaOf("cn_omo_7d_rate") ? `${formatNum(metaOf("cn_omo_7d_rate").latest_value, 2)}%` : "—",
      sub: `最近公告 ${metaOf("cn_omo_7d_rate")?.latest_date || "—"}`,
      id: "cn_omo_7d_rate",
    },
    {
      label: "SLF 上限 (隔夜 / 7天)",
      val: `${formatNum(metaOf("cn_slf_on_rate")?.latest_value, 2)}% / ${formatNum(metaOf("cn_slf_7d_rate")?.latest_value, 2)}%`,
      sub: `执行日 ${metaOf("cn_slf_7d_rate")?.latest_date || "—"} · 利率走廊上限`,
      id: "cn_slf_7d_rate",
    },
    {
      label: "超额准备金下限 (IOER)",
      val: metaOf("cn_ioer_rate") ? `${formatNum(metaOf("cn_ioer_rate").latest_value, 2)}%` : "—",
      sub: `法定 RRR 大/中小 ${formatNum(metaOf("cn_rrr_large")?.latest_value, 2)}% / ${formatNum(metaOf("cn_rrr_small")?.latest_value, 2)}%`,
      id: "cn_ioer_rate",
    },
    {
      label: "LPR (1Y / 5Y+)",
      val: `${formatNum(metaOf("cn_lpr_1y")?.latest_value, 2)}% / ${formatNum(metaOf("cn_lpr_5y")?.latest_value, 2)}%`,
      sub: `最新 ${metaOf("cn_lpr_1y")?.latest_date || "—"} · CFETS 受权发布`,
      id: "cn_lpr_1y",
    },
    {
      label: "新发放个人房贷加权利率",
      val: metaOf("cn_mortgage_rate_avg") ? `${formatNum(metaOf("cn_mortgage_rate_avg").latest_value, 2)}%` : "—",
      sub: `季度 ${metaOf("cn_mortgage_rate_avg")?.latest_date?.slice(0, 7) || "—"} · 央行季报`,
      id: "cn_mortgage_rate_avg",
    },
  ];

  const months = curvesData?.pboc_liquidity_monthly || [];
  let selectedMonth = months[0]?.month || "";
  let range = "3Y";

  root.innerHTML = `
    <div style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-bottom:14px">
      ${kpiCards
        .map(
          (k) => `
        <button type="button" class="mv-card mv-kpi-card" data-jump-exp="${k.id}" style="text-align:left;cursor:pointer;min-width:0">
          <div class="mv-muted" style="font-size:0.74rem">${k.label}</div>
          <div class="num" style="font-size:1.35rem;font-weight:700;margin:4px 0">${k.val}</div>
          <div class="mv-muted num" style="font-size:0.72rem">${k.sub}</div>
        </button>`
        )
        .join("")}
    </div>

    <div class="mv-card" style="margin-bottom:14px;min-width:0">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.96rem">政策利率走廊与银行间回购定盘叠加</h3>
          <p class="mv-muted" style="margin:0">SLF 上限 · 逆回购操作利率 (7D / 隔夜) · FDR007 / FDR001 市场定盘 · 超额准备金率下限 (%)</p>
        </div>
        <div class="mv-btn-group">
          <div class="mv-seg" id="corridorRangeSeg">
            ${["1Y", "3Y", "5Y", "ALL"]
              .map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-cr="${r}">${r}</button>`)
              .join("")}
          </div>
          <button type="button" id="btnExportCorridor" class="mv-btn mv-btn-sm">导出 PNG</button>
        </div>
      </div>
      ${inlineLegendHtml([
        { label: "SLF 7天 (上限)", color: "#dc2626" },
        { label: "OMO 7天逆回购", color: "--mv-ink-strong" },
        { label: "OMO 隔夜逆回购", color: "#7c3aed" },
        { label: "FDR007 定盘", color: "#2563eb" },
        { label: "FDR001 定盘", color: "#0d9488" },
        { label: "超额准备金率 (下限)", color: "#64748b" },
      ])}
      <div class="mv-chart-wrap" style="height:340px">
        <canvas id="corridorCanvas"></canvas>
        <div id="corridorTip" class="mv-tooltip hidden"></div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:14px;align-items:start">
      <div class="mv-card" style="min-width:0">
        <div style="margin-bottom:10px">
          <h3 style="margin:0 0 2px;font-size:0.95rem">中国央行政策利率明细表</h3>
          <p class="mv-muted" style="margin:0">点击任意行可跳转数据浏览器查看完整历史序列</p>
        </div>
        <div class="mv-table-wrap" style="overflow-x:auto">
          <table class="mv-table">
            <thead>
              <tr>
                <th style="text-align:left">政策利率 / 工具</th>
                <th>最新值</th>
                <th>变动</th>
                <th>生效/最新日</th>
                <th>5年分位</th>
              </tr>
            </thead>
            <tbody>
              ${POLICY_MATRIX_IDS.map((id) => {
                const m = metaOf(id);
                if (!m) return "";
                return `<tr data-jump-exp="${id}" style="cursor:pointer">
                  <td style="text-align:left"><strong>${m.name}</strong><div class="mv-muted" style="font-size:0.72rem">${m.source}</div></td>
                  <td class="num" style="white-space:nowrap"><strong>${formatNum(m.latest_value, 2)}${m.unit}</strong></td>
                  <td class="num" style="white-space:nowrap">${formatDelta(m.chg, m.unit)}</td>
                  <td class="num mv-muted" style="white-space:nowrap">${m.latest_date}</td>
                  <td class="num mv-muted" style="white-space:nowrap">${m.percentile_5y !== null && m.percentile_5y !== undefined ? `${m.percentile_5y}%` : "—"}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mv-card" style="min-width:0">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <div>
            <h3 style="margin:0 0 2px;font-size:0.95rem">中央银行各项工具月度流动性投放表</h3>
            <p class="mv-muted" style="margin:0">来源：中国人民银行货币政策司月度官方公告（单位：亿元）</p>
          </div>
          <select id="pbocMonthSel" class="mv-select" aria-label="选择央行月度工具月份">
            ${months.map((m) => `<option value="${m.month}" ${m.month === selectedMonth ? "selected" : ""}>${m.month}</option>`).join("")}
          </select>
        </div>
        <div class="mv-table-wrap" style="overflow-x:auto">
          <table class="mv-table">
            <thead>
              <tr>
                <th style="text-align:left">工具类型</th>
                <th style="text-align:left">工具名称</th>
                <th>投放</th>
                <th>回笼</th>
                <th>净投放</th>
              </tr>
            </thead>
            <tbody id="pbocLiqBody"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const renderLiqRows = () => {
    const rec = months.find((m) => m.month === selectedMonth) || months[0];
    const tbody = root.querySelector("#pbocLiqBody");
    if (!tbody || !rec) return;
    tbody.innerHTML = (rec.rows || [])
      .map((r) => {
        const net = r.net;
        const netStr = net === null || net === undefined ? "—" : `${net > 0 ? "+" : ""}${formatNum(net, 0)}`;
        return `<tr>
          <td style="text-align:left" class="mv-muted">${r.group || "—"}</td>
          <td style="text-align:left"><strong>${r.name}</strong></td>
          <td class="num">${r.inject !== null ? formatNum(r.inject, 0) : "—"}</td>
          <td class="num">${r.drain !== null ? formatNum(r.drain, 0) : "—"}</td>
          <td class="num"><strong>${netStr}</strong></td>
        </tr>`;
      })
      .join("");
  };

  const drawCorridor = () => {
    const baseDates = (fdr7?.points || []).map(([d]) => d);
    if (!baseDates.length) return;
    const cutoff = computeRangeCutoff(baseDates[baseDates.length - 1], range);
    const dates = cutoff ? baseDates.filter((d) => d >= cutoff) : baseDates;
    const ts = dates.map((d) => parseIsoDate(d));
    const canvas = root.querySelector("#corridorCanvas");
    const tip = root.querySelector("#corridorTip");
    if (!canvas) return;
    renderTimeSeriesChart(canvas, tip, {
      dates,
      timestamps: ts,
      series: [
        { name: "SLF 7天 (上限)", values: stepLookupOnDates(slf7?.points, dates), unit: "%", color: "#dc2626", axis: "left", type: "line" },
        { name: "OMO 7天逆回购", values: stepLookupOnDates(omo7?.points, dates, { stopAfterLast: true }), unit: "%", color: cssVar("--mv-ink-strong", "#0f172a"), axis: "left", type: "line" },
        { name: "OMO 隔夜逆回购", values: stepLookupOnDates(omoOn?.points, dates), unit: "%", color: "#7c3aed", axis: "left", type: "line" },
        { name: "FDR007 定盘", values: exactLookupOnDates(fdr7?.points, dates), unit: "%", color: "#2563eb", axis: "left", type: "line" },
        { name: "FDR001 定盘", values: exactLookupOnDates(fdr1?.points, dates), unit: "%", color: "#0d9488", axis: "left", type: "line" },
        { name: "超额准备金率 (下限)", values: stepLookupOnDates(ioer?.points, dates), unit: "%", color: "#64748b", axis: "left", type: "line" },
      ],
    });
  };

  root.querySelector("#corridorRangeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cr]");
    if (!b) return;
    range = b.dataset.cr;
    root.querySelectorAll("#corridorRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    drawCorridor();
  });
  root.querySelector("#pbocMonthSel")?.addEventListener("change", (e) => {
    selectedMonth = e.target.value;
    renderLiqRows();
  });
  root.querySelector("#btnExportCorridor")?.addEventListener("click", () => {
    const c = root.querySelector("#corridorCanvas");
    if (c) exportCanvasPng(c, "cn-policy-rate-corridor.png", "中国央行政策利率走廊与银行间回购定盘");
  });
  root.querySelectorAll("[data-jump-exp]").forEach((el) => {
    el.addEventListener("click", () => ctx.navigate("explorer", { id: el.dataset.jumpExp }));
  });

  renderLiqRows();
  drawCorridor();
  addObserver(root.querySelector("#corridorCanvas"), drawCorridor);
  return drawCorridor;
}


async function renderCurvesDesk(root, ctx, curvesData, addObserver) {
  const tenors = curvesData?.tenors || [];
  const tenorLabels = tenors.map((t) => t.label);
  const curves = curvesData?.curves || [];
  if (!curves.length) {
    root.innerHTML = `<div class="mv-card mv-stage-card"><p class="mv-muted">暂无收益率曲线数据，请先运行 build_cn_rates_curves.py。</p></div>`;
    return () => {};
  }

  let mode = "multi"; // "multi" | "history"
  let snapKey = "latest";
  let primaryKey = "cgb";
  let selectedKeys = new Set(["cgb", "cdb", "ncd_aaa", "mtn_aaa", "lgfv_aa"]);
  let tableMode = "yield"; // "yield" | "chg1m" | "chg1y"

  const SNAP_LABELS = [
    { key: "latest", label: "最新日" },
    { key: "d_1w", label: "1周前" },
    { key: "d_1m", label: "1月前" },
    { key: "d_3m", label: "3月前" },
    { key: "d_1y", label: "1年前" },
    { key: "d_3y", label: "3年前" },
  ];

  root.innerHTML = `
    <div class="mv-card" style="margin-bottom:14px;min-width:0">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.96rem">中债收益率曲线全期限工作台</h3>
          <p class="mv-muted" style="margin:0">数据日期：${curvesData.latest_date} · 来源：中央国债登记结算有限责任公司（14 条官方曲线 × 11 个标准期限）</p>
        </div>
        <div class="mv-btn-group">
          <div class="mv-seg" id="curveModeSeg">
            <button type="button" class="mv-seg-btn active" data-cmode="multi">多品种截面对比</button>
            <button type="button" class="mv-seg-btn" data-cmode="history">单曲线历史演变</button>
          </div>
          <button type="button" id="btnExportCurve" class="mv-btn mv-btn-sm">导出 PNG</button>
        </div>
      </div>

      <div id="curveControlsBar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0"></div>
      <div id="curveLegendWrap"></div>

      <div class="mv-chart-wrap" style="height:360px">
        <canvas id="cnYieldCurveCanvas"></canvas>
        <div id="cnYieldCurveTip" class="mv-tooltip hidden"></div>
      </div>
    </div>

    <div class="mv-card" style="min-width:0">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.95rem">14 条中债收益率曲线全期限矩阵</h3>
          <p class="mv-muted" style="margin:0">支持切换最新到期收益率 (%) 或较 1 个月 / 1 年前变动 (bp)</p>
        </div>
        <div class="mv-seg" id="curveTableModeSeg">
          <button type="button" class="mv-seg-btn active" data-tm="yield">最新收益率 (%)</button>
          <button type="button" class="mv-seg-btn" data-tm="chg1m">较1月前 (bp)</button>
          <button type="button" class="mv-seg-btn" data-tm="chg1y">较1年前 (bp)</button>
        </div>
      </div>
      <div class="mv-table-wrap" style="overflow-x:auto">
        <table class="mv-table">
          <thead>
            <tr>
              <th style="text-align:left;white-space:nowrap">曲线品种</th>
              <th style="text-align:left;white-space:nowrap">分类</th>
              ${tenorLabels.map((t) => `<th>${t}</th>`).join("")}
            </tr>
          </thead>
          <tbody id="curveMatrixBody"></tbody>
        </table>
      </div>
    </div>
  `;

  const colorOf = (idx) => (idx === 0 ? cssVar("--mv-ink-strong", "#0f172a") : CURVE_PALETTE[idx % CURVE_PALETTE.length]);

  const renderControls = () => {
    const bar = root.querySelector("#curveControlsBar");
    if (!bar) return;
    if (mode === "multi") {
      bar.innerHTML = `
        <div class="mv-seg" id="snapSeg">
          ${SNAP_LABELS.map((s) => `<button type="button" class="mv-seg-btn ${s.key === snapKey ? "active" : ""}" data-sk="${s.key}">${s.label}</button>`).join("")}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;width:100%;margin-top:4px" id="curveChipWrap">
          ${curves
            .map(
              (c) =>
                `<button type="button" class="mv-preset-chip ${selectedKeys.has(c.key) ? "active" : ""}" data-ckey="${c.key}">${c.name}</button>`
            )
            .join("")}
        </div>
      `;
      bar.querySelector("#snapSeg")?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-sk]");
        if (!b) return;
        snapKey = b.dataset.sk;
        bar.querySelectorAll("#snapSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        drawCurve();
      });
      bar.querySelector("#curveChipWrap")?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-ckey]");
        if (!b) return;
        const k = b.dataset.ckey;
        if (selectedKeys.has(k) && selectedKeys.size > 1) selectedKeys.delete(k);
        else selectedKeys.add(k);
        b.classList.toggle("active", selectedKeys.has(k));
        drawCurve();
      });
    } else {
      bar.innerHTML = `
        <span class="mv-muted" style="font-size:0.8rem">选择主曲线：</span>
        <select id="primaryCurveSel" class="mv-select">
          ${curves.map((c) => `<option value="${c.key}" ${c.key === primaryKey ? "selected" : ""}>${c.name}（${c.category}）</option>`).join("")}
        </select>
        <span class="mv-muted num" style="font-size:0.78rem">同屏叠加：最新日 · 1月前 · 1年前 · 3年前 · 5年中位数/极值</span>
      `;
      bar.querySelector("#primaryCurveSel")?.addEventListener("change", (e) => {
        primaryKey = e.target.value;
        drawCurve();
      });
    }
  };

  const drawCurve = () => {
    const canvas = root.querySelector("#cnYieldCurveCanvas");
    const tip = root.querySelector("#cnYieldCurveTip");
    const legEl = root.querySelector("#curveLegendWrap");
    if (!canvas) return;
    let plotCurves = [];
    if (mode === "multi") {
      plotCurves = curves
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => selectedKeys.has(c.key))
        .map(({ c, idx }) => {
          const dt = c.snapshot_dates?.[snapKey] || c.latest_date;
          return {
            name: `${c.name} (${dt})`,
            values: c.snapshots?.[snapKey] || [],
            color: colorOf(idx),
          };
        });
    } else {
      const c = curves.find((x) => x.key === primaryKey) || curves[0];
      const sd = c.snapshot_dates || {};
      plotCurves = [
        { name: `最新 (${sd.latest || "—"})`, values: c.snapshots?.latest || [], color: cssVar("--mv-ink-strong", "#0f172a") },
        { name: `1月前 (${sd.d_1m || "—"})`, values: c.snapshots?.d_1m || [], color: "#2563eb", dash: [5, 4] },
        { name: `1年前 (${sd.d_1y || "—"})`, values: c.snapshots?.d_1y || [], color: "#d97706", dash: [5, 4] },
        { name: `3年前 (${sd.d_3y || "—"})`, values: c.snapshots?.d_3y || [], color: "#0d9488", dash: [4, 4] },
        { name: "5年最高", values: c.range_5y?.max || [], color: "#dc2626", dash: [2, 3] },
        { name: "5年最低", values: c.range_5y?.min || [], color: "#64748b", dash: [2, 3] },
      ];
    }
    if (legEl) legEl.innerHTML = inlineLegendHtml(plotCurves.map((p) => ({ label: p.name, color: p.color })));
    renderYieldCurveChart(canvas, tip, { tenors: tenorLabels, curves: plotCurves });
  };

  const renderMatrix = () => {
    const tbody = root.querySelector("#curveMatrixBody");
    if (!tbody) return;
    tbody.innerHTML = curves
      .map((c) => {
        const cur = c.snapshots?.latest || [];
        const base = tableMode === "chg1m" ? c.snapshots?.d_1m || [] : c.snapshots?.d_1y || [];
        const cells = Array.from({ length: tenorLabels.length }, (_, i) => {
          const v = cur[i];
          if (v === null || v === undefined) return `<td class="num mv-muted">—</td>`;
          if (tableMode === "yield") return `<td class="num">${v.toFixed(2)}%</td>`;
          const bv = base[i];
          if (bv === null || bv === undefined) return `<td class="num mv-muted">—</td>`;
          const bp = (v - bv) * 100;
          return `<td class="num">${bp >= 0 ? "+" : ""}${bp.toFixed(1)}</td>`;
        }).join("");
        return `<tr>
          <td style="text-align:left"><strong>${c.name}</strong></td>
          <td style="text-align:left" class="mv-muted">${c.category}</td>
          ${cells}
        </tr>`;
      })
      .join("");
  };

  root.querySelector("#curveModeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cmode]");
    if (!b) return;
    mode = b.dataset.cmode;
    root.querySelectorAll("#curveModeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderControls();
    drawCurve();
  });
  root.querySelector("#curveTableModeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tm]");
    if (!b) return;
    tableMode = b.dataset.tm;
    root.querySelectorAll("#curveTableModeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderMatrix();
  });
  root.querySelector("#btnExportCurve")?.addEventListener("click", () => {
    const c = root.querySelector("#cnYieldCurveCanvas");
    if (c) exportCanvasPng(c, "cn-chinabond-yield-curves.png", "中债官方收益率曲线工作台");
  });

  renderControls();
  renderMatrix();
  drawCurve();
  addObserver(root.querySelector("#cnYieldCurveCanvas"), drawCurve);
  return drawCurve;
}

async function renderSpreadsDesk(root, ctx, addObserver) {
  const loadedEntries = await Promise.all(SPREAD_TABLE_IDS.map((id) => store.loadSeries(id)));
  const seriesById = new Map(SPREAD_TABLE_IDS.map((id, i) => [id, loadedEntries[i]]));
  const [cn10, us10, cn2, us2] = await Promise.all([
    store.loadSeries("cn_10y_yield"),
    store.loadSeries("us_10y_yield"),
    store.loadSeries("cn_2y_yield"),
    store.loadSeries("us_2y_yield"),
  ]);

  let presetKey = "credit";
  let range = "3Y";

  const makeCrossSpread = (a, b) => {
    const mb = new Map((b?.points || []).map(([d, v]) => [d, v]));
    return (a?.points || []).filter(([d]) => mb.has(d)).map(([d, v]) => [d, Number(((v - mb.get(d)) * 100).toFixed(2))]);
  };
  const cnUs10Pts = makeCrossSpread(cn10, us10);
  const cnUs2Pts = makeCrossSpread(cn2, us2);

  root.innerHTML = `
    <div class="mv-card" style="margin-bottom:14px;min-width:0">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.96rem">中国利率核心利差历史走势</h3>
          <p class="mv-muted" style="margin:0">所有利差均按同日官方收益率或定盘利率直接相减计算（单位：bp）</p>
        </div>
        <div class="mv-btn-group">
          <div class="mv-seg" id="spreadRangeSeg">
            ${["1Y", "3Y", "5Y", "ALL"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-sr="${r}">${r}</button>`).join("")}
          </div>
          <button type="button" id="btnExportSpread" class="mv-btn mv-btn-sm">导出 PNG</button>
        </div>
      </div>
      <div class="mv-underline-tabs" id="spreadPresetTabs" style="margin:8px 0">
        ${SPREAD_PRESETS.map((p) => `<button type="button" class="mv-utab ${p.key === presetKey ? "active" : ""}" data-sp="${p.key}">${p.label}</button>`).join("")}
      </div>
      <div id="spreadLegend"></div>
      <div class="mv-chart-wrap" style="height:340px">
        <canvas id="spreadCanvas"></canvas>
        <div id="spreadTip" class="mv-tooltip hidden"></div>
      </div>
    </div>

    <div class="mv-card" style="min-width:0">
      <div style="margin-bottom:10px">
        <h3 style="margin:0 0 2px;font-size:0.95rem">利差定量明细表（含中美利差与 5 年历史区间）</h3>
        <p class="mv-muted" style="margin:0">单位：基点 (bp) · 点击任意官方利差行可进入数据浏览器展开分析</p>
      </div>
      <div class="mv-table-wrap" style="overflow-x:auto">
        <table class="mv-table">
          <thead>
            <tr>
              <th style="text-align:left">利差项目</th>
              <th>最新 (bp)</th>
              <th>1周Δ</th>
              <th>1月Δ</th>
              <th>1年Δ</th>
              <th>5年最低 / 中位 / 最高</th>
              <th>5年分位</th>
            </tr>
          </thead>
          <tbody id="spreadTableBody"></tbody>
        </table>
      </div>
    </div>
  `;

  const rowHtml = (title, id, pts, pct5) => {
    const st = computeWindowStats(pts, 5);
    const cur = pts?.length ? pts[pts.length - 1][1] : null;
    const fmtD = (v) => (v === null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`);
    return `<tr ${id ? `data-jump-exp="${id}" style="cursor:pointer"` : ""}>
      <td style="text-align:left"><strong>${title}</strong>${id ? `<div class="mv-muted" style="font-size:0.72rem">${pts?.[pts.length - 1]?.[0] || "—"}</div>` : ""}</td>
      <td class="num"><strong>${cur !== null ? cur.toFixed(1) : "—"}</strong></td>
      <td class="num">${fmtD(st.d1w)}</td>
      <td class="num">${fmtD(st.d1m)}</td>
      <td class="num">${fmtD(st.d1y)}</td>
      <td class="num mv-muted">${st.min5 !== null ? `${st.min5.toFixed(1)} / ${st.med5.toFixed(1)} / ${st.max5.toFixed(1)}` : "—"}</td>
      <td class="num">${pct5 !== null && pct5 !== undefined ? `${pct5}%` : "—"}</td>
    </tr>`;
  };

  const tbody = root.querySelector("#spreadTableBody");
  if (tbody) {
    const officialRows = SPREAD_TABLE_IDS.map((id) => {
      const m = store.getIndicatorMeta(id);
      const pts = seriesById.get(id)?.points || [];
      return rowHtml(m?.name || id, id, pts, m?.percentile_5y);
    });
    officialRows.push(rowHtml("中美国债 10Y 利差 (中10Y − 美10Y)", "cn_10y_yield", cnUs10Pts, null));
    officialRows.push(rowHtml("中美国债 2Y 利差 (中2Y − 美2Y)", "cn_2y_yield", cnUs2Pts, null));
    tbody.innerHTML = officialRows.join("");
    tbody.querySelectorAll("[data-jump-exp]").forEach((tr) => {
      tr.addEventListener("click", () => ctx.navigate("explorer", { id: tr.dataset.jumpExp }));
    });
  }

  const drawSpread = () => {
    const preset = SPREAD_PRESETS.find((p) => p.key === presetKey) || SPREAD_PRESETS[0];
    const sList = preset.ids.map((id) => seriesById.get(id)?.points || []);
    const allDates = [...new Set(sList.flat().map(([d]) => d))].sort();
    if (!allDates.length) return;
    const cutoff = computeRangeCutoff(allDates[allDates.length - 1], range);
    const dates = cutoff ? allDates.filter((d) => d >= cutoff) : allDates;
    const ts = dates.map((d) => parseIsoDate(d));
    const cols = ["#2563eb", "#d97706", "#dc2626", "#0d9488"];
    const plotSeries = preset.ids.map((id, idx) => ({
      name: preset.names[idx],
      values: exactLookupOnDates(seriesById.get(id)?.points, dates),
      unit: preset.unit,
      color: cols[idx % cols.length],
      axis: "left",
      type: "line",
    }));
    const leg = root.querySelector("#spreadLegend");
    if (leg) leg.innerHTML = inlineLegendHtml(plotSeries.map((s) => ({ label: s.name, color: s.color })));
    renderTimeSeriesChart(root.querySelector("#spreadCanvas"), root.querySelector("#spreadTip"), {
      dates,
      timestamps: ts,
      series: plotSeries,
      refLines: [{ value: 0, label: "零轴 (0 bp)", colorVar: "--mv-text-muted" }],
    });
  };

  root.querySelector("#spreadPresetTabs")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sp]");
    if (!b) return;
    presetKey = b.dataset.sp;
    root.querySelectorAll("#spreadPresetTabs .mv-utab").forEach((x) => x.classList.toggle("active", x === b));
    requestAnimationFrame(() => syncGlidersIn(root));
    drawSpread();
  });
  root.querySelector("#spreadRangeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sr]");
    if (!b) return;
    range = b.dataset.sr;
    root.querySelectorAll("#spreadRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    drawSpread();
  });
  root.querySelector("#btnExportSpread")?.addEventListener("click", () => {
    const c = root.querySelector("#spreadCanvas");
    if (c) exportCanvasPng(c, "cn-interest-rate-spreads.png", "中国利率核心利差历史走势");
  });

  drawSpread();
  addObserver(root.querySelector("#spreadCanvas"), drawSpread);
  return drawSpread;
}


async function renderMoneyDesk(root, ctx, addObserver) {
  const [fdr7, fr7, shib1w, cnh1w, ncd1y, lpr1y, shib1y] = await Promise.all([
    store.loadSeries("cn_fdr007"),
    store.loadSeries("cn_fr007"),
    store.loadSeries("cn_shibor_1w"),
    store.loadSeries("cn_cnh_hibor_1w"),
    store.loadSeries("cn_ncd_aaa_1y"),
    store.loadSeries("cn_lpr_1y"),
    store.loadSeries("cn_shibor_1y"),
  ]);

  let chartTab = "short"; // "short" | "long"
  let range = "3Y";

  const GROUPS = [
    {
      title: "CFETS 银行间回购定盘 (FDR / FR)",
      ids: ["cn_fdr001", "cn_fdr007", "cn_fdr014", "cn_fr001", "cn_fr007", "cn_fr014", "cn_chibor_7d"],
    },
    {
      title: "SHIBOR 上海银行间同业拆放利率 (全 8 期限)",
      ids: ["cn_shibor_on", "cn_shibor_1w", "cn_shibor_2w", "cn_shibor_1m", "cn_shibor_3m", "cn_shibor_6m", "cn_shibor_9m", "cn_shibor_1y"],
    },
    {
      title: "离岸人民币香港银行同业拆息 (CNH HIBOR)",
      ids: ["cn_cnh_hibor_on", "cn_cnh_hibor_1w", "cn_cnh_hibor_1m", "cn_cnh_hibor_3m", "cn_cnh_hibor_6m", "cn_cnh_hibor_1y"],
    },
    {
      title: "同业存单 (NCD) 与利率债短端对照",
      ids: ["cn_ncd_aaa_3m", "cn_ncd_aaa_6m", "cn_ncd_aaa_1y", "cn_ncd_aap_1y", "cn_cgb_3m", "cn_cgb_6m", "cn_cgb_1y"],
    },
  ];

  root.innerHTML = `
    <div class="mv-card" style="margin-bottom:14px;min-width:0">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.96rem">货币市场、同业存单与离岸人民币利率对比</h3>
          <p class="mv-muted" style="margin:0">对比银行间回购、同业拆借、同业存单与香港离岸人民币拆息走势 (%)</p>
        </div>
        <div class="mv-btn-group">
          <div class="mv-seg" id="moneyTabSeg">
            <button type="button" class="mv-seg-btn active" data-mt="short">7天境内外资金对比</button>
            <button type="button" class="mv-seg-btn" data-mt="long">1年期存单 / SHIBOR / LPR</button>
          </div>
          <div class="mv-seg" id="moneyRangeSeg">
            ${["1Y", "3Y", "5Y", "ALL"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-mr="${r}">${r}</button>`).join("")}
          </div>
        </div>
      </div>
      <div id="moneyLegend"></div>
      <div class="mv-chart-wrap" style="height:330px">
        <canvas id="moneyCanvas"></canvas>
        <div id="moneyTip" class="mv-tooltip hidden"></div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:14px;align-items:start">
      ${GROUPS.map(
        (g) => `
        <div class="mv-card" style="min-width:0">
          <div style="margin-bottom:10px"><h3 style="margin:0;font-size:0.95rem">${g.title}</h3></div>
          <div class="mv-table-wrap" style="overflow-x:auto">
            <table class="mv-table">
              <thead>
                <tr>
                  <th style="text-align:left">指标名称</th>
                  <th>最新 (%)</th>
                  <th>较上日</th>
                  <th>5年分位</th>
                  <th>日期</th>
                </tr>
              </thead>
              <tbody>
                ${g.ids
                  .map((id) => {
                    const m = store.getIndicatorMeta(id);
                    if (!m) return "";
                    const shortName = m.name.replace("质押式回购定盘利率 ", "").replace("同业拆借加权利率", "同业拆借");
                    return `<tr data-jump-exp="${id}" style="cursor:pointer">
                      <td style="text-align:left"><strong>${shortName}</strong></td>
                      <td class="num" style="white-space:nowrap"><strong>${formatNum(m.latest_value, 4)}%</strong></td>
                      <td class="num" style="white-space:nowrap">${formatDelta(m.chg, m.unit)}</td>
                      <td class="num mv-muted" style="white-space:nowrap">${m.percentile_5y !== null && m.percentile_5y !== undefined ? `${m.percentile_5y}%` : "—"}</td>
                      <td class="num mv-muted" style="white-space:nowrap">${m.latest_date}</td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>`
      ).join("")}
    </div>
  `;

  const drawMoney = () => {
    const srcList =
      chartTab === "short"
        ? [
            { name: "FDR007 (银银间7天)", pts: fdr7?.points, color: "#2563eb" },
            { name: "FR007 (全市场7天)", pts: fr7?.points, color: "#0d9488" },
            { name: "SHIBOR 1W", pts: shib1w?.points, color: "#d97706" },
            { name: "CNH HIBOR 1W (离岸)", pts: cnh1w?.points, color: "#dc2626" },
          ]
        : [
            { name: "AAA 同业存单 1Y", pts: ncd1y?.points, color: "#2563eb" },
            { name: "SHIBOR 1Y", pts: shib1y?.points, color: "#0d9488" },
            { name: "LPR 1Y", pts: lpr1y?.points, color: cssVar("--mv-ink-strong", "#0f172a"), step: true },
          ];
    const baseDates = (srcList[0].pts || []).map(([d]) => d);
    if (!baseDates.length) return;
    const cutoff = computeRangeCutoff(baseDates[baseDates.length - 1], range);
    const dates = cutoff ? baseDates.filter((d) => d >= cutoff) : baseDates;
    const ts = dates.map((d) => parseIsoDate(d));
    const plotSeries = srcList.map((s) => ({
      name: s.name,
      values: s.step ? stepLookupOnDates(s.pts, dates) : exactLookupOnDates(s.pts, dates),
      unit: "%",
      color: s.color,
      axis: "left",
      type: "line",
    }));
    const leg = root.querySelector("#moneyLegend");
    if (leg) leg.innerHTML = inlineLegendHtml(plotSeries.map((s) => ({ label: s.name, color: s.color })));
    renderTimeSeriesChart(root.querySelector("#moneyCanvas"), root.querySelector("#moneyTip"), {
      dates,
      timestamps: ts,
      series: plotSeries,
    });
  };

  root.querySelector("#moneyTabSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mt]");
    if (!b) return;
    chartTab = b.dataset.mt;
    root.querySelectorAll("#moneyTabSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    drawMoney();
  });
  root.querySelector("#moneyRangeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mr]");
    if (!b) return;
    range = b.dataset.mr;
    root.querySelectorAll("#moneyRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    drawMoney();
  });
  root.querySelectorAll("[data-jump-exp]").forEach((tr) => {
    tr.addEventListener("click", () => ctx.navigate("explorer", { id: tr.dataset.jumpExp }));
  });

  drawMoney();
  addObserver(root.querySelector("#moneyCanvas"), drawMoney);
  return drawMoney;
}

export async function mountRatesView(container, ctx, routeState = {}) {
  const [manifest, curvesData] = await Promise.all([
    store.loadManifest(),
    store.loadCnRatesCurves().catch(() => null),
  ]);
  const cnRateCount = (manifest.indicators || []).filter(
    (i) => i.group === "利率与债券" && i.region === "中国"
  ).length;

  let activeTab = SUB_TABS.some((t) => t.key === routeState.subtab) ? routeState.subtab : "policy";
  let observers = [];
  let currentRedraw = null;

  const clearObservers = () => {
    observers.forEach((o) => o.disconnect());
    observers = [];
  };
  const addObserver = (el, fn) => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => requestAnimationFrame(fn));
    ro.observe(el);
    observers.push(ro);
  };

  container.innerHTML = `
    <div class="mv-workspace-shell" id="ratesShell">
      <aside class="mv-vrail" aria-label="中国利率数据模块目录">
        <div class="mv-rail-head">
          <span class="mv-rail-title">CN RATES · ${cnRateCount}</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body">
          <nav class="mv-vnav" id="ratesNav">
            ${SUB_TABS.map(
              (t) =>
                `<button type="button" class="mv-vnav-btn ${t.key === activeTab ? "active" : ""}" data-rtab="${t.key}"><span>${t.label}</span></button>`
            ).join("")}
          </nav>
          <div class="mv-card" style="margin-top:12px;padding:10px;font-size:0.75rem">
            <div class="mv-muted" style="margin-bottom:4px">官方直连数据源</div>
            <div class="num">· 中国人民银行官网</div>
            <div class="num">· 全国银行间同业拆借中心</div>
            <div class="num">· 中央国债登记结算公司</div>
            <div class="num">· 香港财资市场公会</div>
          </div>
        </div>
      </aside>
      <div style="min-width:0">
        <div class="mv-stage-bar">
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
            <span class="mono mv-muted" style="font-size:0.74rem">中国利率全谱系</span>
            <span class="mv-muted">/</span>
            <strong id="ratesCrumb" style="font-size:0.9rem"></strong>
          </div>
          <div class="mv-btn-group">
            <span class="mv-muted mono mv-hide-xs" style="font-size:0.72rem">${cnRateCount} CN RATE SERIES · 14 CURVES</span>
            <button type="button" id="btnRatesGuide" class="mv-btn mv-btn-sm">数据口径 (?)</button>
          </div>
        </div>
        <div id="ratesRoot" class="mv-fade-in">
          <div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载中国利率全谱系数据…</p></div>
        </div>
      </div>
    </div>
  `;

  const shell = container.querySelector("#ratesShell");
  const root = container.querySelector("#ratesRoot");
  const crumb = container.querySelector("#ratesCrumb");
  bindCollapsibleRail(shell, "rates");

  const renderTab = async () => {
    clearObservers();
    const meta = SUB_TABS.find((t) => t.key === activeTab) || SUB_TABS[0];
    if (crumb) crumb.textContent = meta.label;
    container.querySelectorAll("#ratesNav .mv-vnav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.rtab === activeTab);
    });
    root.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>加载 ${meta.label}…</p></div>`;
    if (activeTab === "policy") {
      currentRedraw = await renderPolicyDesk(root, ctx, curvesData, addObserver);
    } else if (activeTab === "curves") {
      currentRedraw = await renderCurvesDesk(root, ctx, curvesData, addObserver);
    } else if (activeTab === "spreads") {
      currentRedraw = await renderSpreadsDesk(root, ctx, addObserver);
    } else {
      currentRedraw = await renderMoneyDesk(root, ctx, addObserver);
    }
    animateStageSwap(root);
    requestAnimationFrame(() => syncGlidersIn(root));
  };

  container.querySelector("#ratesNav")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rtab]");
    if (!b || b.dataset.rtab === activeTab) return;
    activeTab = b.dataset.rtab;
    syncUrlState({ view: "rates", subtab: activeTab }, true);
    renderTab();
  });
  container.querySelector("#btnRatesGuide")?.addEventListener("click", () => {
    ctx.openKnowledge("cn_rates_workbench");
  });

  const onTheme = () => {
    if (typeof currentRedraw === "function") requestAnimationFrame(currentRedraw);
  };
  window.addEventListener("mv-theme-change", onTheme);

  await renderTab();

  return {
    getKnowledgeKey: () => "cn_rates_workbench",
    destroy: () => {
      clearObservers();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
