/**
 * View: China Interest Rate Spectrum & Yield Curve Workbench (Pure Data, Zero Verdicts)
 *
 * 01 政策利率与走廊   — PBOC OMO (O/N & 7D), SLF ceiling, IOER floor, LPR, RRR, Reloan, Mortgage & Monthly Liquidity Table
 * 02 收益率曲线工作台 — 14 Official ChinaBond Curves (CGB, CDB, LGB, NCD, MTN, LGFV, Tier-2) + Multi-Date & 5Y Band Overlay
 * 03 资金面与利差矩阵 — Repo Tiering, Term Spreads, Tax/LGB Spreads, Credit/LGFV/Tier-2 Spreads & CN-US Cross-Border Spreads
 * 04 货币市场与离岸   — CFETS FDR/FR, Full 8-Tenor SHIBOR, CHIBOR, Offshore CNH HIBOR & Benchmark Deposit/Loan History
 */
import { computeRangeCutoff, formatDelta, formatNum, parseIsoDate } from "../analytics.js";
import {
  cssVar,
  exportCanvasPng,
  getSeriesPalette,
  getYieldCurvePalette,
  renderTimeSeriesChart,
  renderYieldCurveChart,
} from "../charts.js";
import {
  C3_FACTOR_DEFS,
  buildCurveKnots,
  buildHistoricalCurveFactorPanel,
  computeCarryRollTable,
  evaluateCurveFactor,
} from "../curve_analytics.js";
import { animateStageSwap, syncGlidersIn } from "../motion.js";
import { store } from "../store.js";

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

function deltaCls(v) {
  if (v === null || v === undefined || !Number.isFinite(v) || Math.abs(v) < 1e-9) return "";
  return v > 0 ? "mv-cell-pos" : "mv-cell-neg";
}

/**
 * Annualized implied forward rate (%) between two standard tenors using annual
 * compounding. Returns null when either yield or either tenor is unusable.
 */
function calcImpliedForward(y1Pct, t1, y2Pct, t2) {
  if (!Number.isFinite(y1Pct) || !Number.isFinite(y2Pct)) return null;
  if (!Number.isFinite(t1) || !Number.isFinite(t2) || t2 <= t1) return null;
  const base1 = 1 + y1Pct / 100;
  const base2 = 1 + y2Pct / 100;
  if (base1 <= 0 || base2 <= 0) return null;
  return (((base2 ** t2) / (base1 ** t1)) ** (1 / (t2 - t1))) * 100 - 100;
}

/** Butterfly spread in bp: 2 × mid − short − long. */
function calcButterflyBp(yShort, yMid, yLong) {
  if (![yShort, yMid, yLong].every((v) => Number.isFinite(v))) return null;
  return (2 * yMid - yShort - yLong) * 100;
}

/**
 * Adjacent-tenor implied forward segments aligned to the spot tenor grid.
 * The first segment is null because no earlier tenor exists.
 */
function buildForwardSegments(values, tenors) {
  if (!Array.isArray(values) || !Array.isArray(tenors)) return [];
  return tenors.map((tenor, idx) => {
    if (idx === 0) return null;
    const prev = tenors[idx - 1];
    return calcImpliedForward(
      values[idx - 1],
      Number(prev?.years),
      values[idx],
      Number(tenor?.years)
    );
  });
}

const CN_HIST_TENOR_SPECS = {
  cgb: [
    { label: "3M", years: 0.25, id: "cn_cgb_3m" },
    { label: "6M", years: 0.5, id: "cn_cgb_6m" },
    { label: "1Y", years: 1.0, id: "cn_cgb_1y" },
    { label: "2Y", years: 2.0, id: "cn_2y_yield" },
    { label: "3Y", years: 3.0, id: "cn_cgb_3y" },
    { label: "5Y", years: 5.0, id: "cn_5y_yield" },
    { label: "7Y", years: 7.0, id: "cn_cgb_7y" },
    { label: "10Y", years: 10.0, id: "cn_10y_yield" },
    { label: "15Y", years: 15.0, id: "cn_cgb_15y" },
    { label: "20Y", years: 20.0, id: "cn_cgb_20y" },
    { label: "30Y", years: 30.0, id: "cn_30y_yield" },
    { label: "50Y", years: 50.0, id: "cn_cgb_50y" },
  ],
  cdb: [
    { label: "1Y", years: 1.0, id: "cn_cdb_1y" },
    { label: "2Y", years: 2.0, id: "cn_cdb_2y" },
    { label: "3Y", years: 3.0, id: "cn_cdb_3y" },
    { label: "5Y", years: 5.0, id: "cn_cdb_5y" },
    { label: "7Y", years: 7.0, id: "cn_cdb_7y" },
    { label: "10Y", years: 10.0, id: "cn_cdb_10y" },
    { label: "20Y", years: 20.0, id: "cn_cdb_20y" },
    { label: "30Y", years: 30.0, id: "cn_cdb_30y" },
  ],
  lgb: [
    { label: "1Y", years: 1.0, id: "cn_lgb_1y" },
    { label: "3Y", years: 3.0, id: "cn_lgb_3y" },
    { label: "5Y", years: 5.0, id: "cn_lgb_5y" },
    { label: "7Y", years: 7.0, id: "cn_lgb_7y" },
    { label: "10Y", years: 10.0, id: "cn_lgb_10y" },
    { label: "20Y", years: 20.0, id: "cn_lgb_20y" },
    { label: "30Y", years: 30.0, id: "cn_lgb_30y" },
  ],
};

const CN_FUNDING_OPTIONS = [
  { key: "none", label: "无杠杆票息 (0%)", id: null },
  { key: "fdr007", label: "FDR007 银银间7天", id: "cn_fdr007" },
  { key: "fr007", label: "FR007 全市场7天", id: "cn_fr007" },
  { key: "shibor3m", label: "SHIBOR 3M 拆借", id: "cn_shibor_3m" },
];

const FORWARD_KPI_SPECS = C3_FACTOR_DEFS.filter((f) =>
  ["fwd_1y1y", "fwd_2y1y", "fwd_5y5y", "slope_10y2y", "fly_2s5s10s", "fly_5s10s30s"].includes(f.key)
);

const FORWARD_MATRIX_COLUMNS = [
  { label: "1Y1Y", factorKey: "fwd_1y1y", unit: "%" },
  { label: "2Y1Y", factorKey: "fwd_2y1y", unit: "%" },
  { label: "3Y2Y", factorKey: "fwd_3y2y", unit: "%" },
  { label: "5Y5Y", factorKey: "fwd_5y5y", unit: "%" },
  { label: "10Y−2Y 斜率 (bp)", factorKey: "slope_10y2y", unit: "bp" },
  { label: "2s5s10s 蝶式 (bp)", factorKey: "fly_2s5s10s", unit: "bp" },
  { label: "5s10s30s 蝶式 (bp)", factorKey: "fly_5s10s30s", unit: "bp" },
];

function formatForwardValue(v, unit) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (unit === "%") return `${v.toFixed(2)}%`;
  return `${v >= 0 ? "+" : ""}${v.toFixed(1)} bp`;
}

function formatBpDelta(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;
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
  const [fdr7, fdr1, omoOn, omo7, slf7, , ioer] = await Promise.all([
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
    <div class="mv-lab-kpi-grid mv-lab-kpi-3" style="margin-bottom:14px">
      ${kpiCards
        .map(
          (k) => `
        <button type="button" class="mv-card mv-kpi-card" data-jump-exp="${k.id}" style="text-align:left;cursor:pointer;min-width:0">
          <div class="mv-muted" style="font-size:0.74rem;font-weight:600">${k.label}</div>
          <div class="num" style="font-size:1.35rem;font-weight:700;margin:4px 0;color:var(--mv-text)">${k.val}</div>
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
      <div id="corridorLegend"></div>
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
        <div class="mv-table-scroll">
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
                return `<tr class="mv-clickable-row" data-jump-exp="${id}">
                  <td style="text-align:left"><strong>${m.name}</strong><div class="mv-muted" style="font-size:0.72rem">${m.source}</div></td>
                  <td class="num" style="white-space:nowrap"><strong>${formatNum(m.latest_value, 2)}${m.unit}</strong></td>
                  <td class="num ${deltaCls(m.chg)}" style="white-space:nowrap">${formatDelta(m.chg, m.unit)}</td>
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
        <div class="mv-table-scroll">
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
          <td class="num ${deltaCls(net)}"><strong>${netStr}</strong></td>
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
    const legEl = root.querySelector("#corridorLegend");
    if (!canvas) return;

    const pal = getSeriesPalette();
    const inkCol = cssVar("--mv-ink-strong", "#181a1f");
    const floorCol = cssVar("--mv-text-muted", "#616670");

    const series = [
      { name: "SLF 7天 (上限)", values: stepLookupOnDates(slf7?.points, dates), unit: "%", color: pal[1], axis: "left", type: "line" },
      { name: "OMO 7天逆回购", values: stepLookupOnDates(omo7?.points, dates, { stopAfterLast: true }), unit: "%", color: inkCol, axis: "left", type: "line" },
      { name: "OMO 隔夜逆回购", values: stepLookupOnDates(omoOn?.points, dates), unit: "%", color: pal[3], axis: "left", type: "line" },
      { name: "FDR007 定盘", values: exactLookupOnDates(fdr7?.points, dates), unit: "%", color: pal[0], axis: "left", type: "line" },
      { name: "FDR001 定盘", values: exactLookupOnDates(fdr1?.points, dates), unit: "%", color: pal[2], axis: "left", type: "line" },
      { name: "超额准备金率 (下限)", values: stepLookupOnDates(ioer?.points, dates), unit: "%", color: floorCol, axis: "left", type: "line" },
    ];
    if (legEl) {
      legEl.innerHTML = inlineLegendHtml(series.map((s) => ({ label: s.name, color: s.color })));
    }
    renderTimeSeriesChart(canvas, tip, { dates, timestamps: ts, series });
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
    root.innerHTML = `<div class="mv-card"><p class="mv-muted">暂无收益率曲线数据，请先运行 build_cn_rates_curves.py。</p></div>`;
    return () => {};
  }

  const histTenorIds = [...new Set(Object.values(CN_HIST_TENOR_SPECS).flat().map((s) => s.id))];
  const histLoaded = await Promise.all(histTenorIds.map((id) => store.loadSeries(id).catch(() => null)));
  const histSeriesMap = new Map(histTenorIds.map((id, i) => [id, histLoaded[i]]));
  const histPanels = {
    cgb: buildHistoricalCurveFactorPanel(CN_HIST_TENOR_SPECS.cgb, histSeriesMap, { windowYears: 5 }),
    cdb: buildHistoricalCurveFactorPanel(CN_HIST_TENOR_SPECS.cdb, histSeriesMap, { windowYears: 5 }),
    lgb: buildHistoricalCurveFactorPanel(CN_HIST_TENOR_SPECS.lgb, histSeriesMap, { windowYears: 5 }),
  };

  let mode = "multi"; // "multi" | "history"
  let snapKey = "latest";
  let primaryKey = "cgb";
  let selectedKeys = new Set(["cgb", "cdb", "ncd_aaa", "mtn_aaa", "lgfv_aa"]);
  let tableMode = "yield"; // "yield" | "chg1m" | "chg1y"
  let fwdCurveKey = "cgb";
  let fwdBaseKey = "d_1m"; // "d_1m" | "d_1y"
  let fwdChartMode = "snapshot"; // "snapshot" | "hist_fwd" | "hist_fly"
  let fwdHistRange = "5Y";
  let carryHorizon = 1.0; // 1.0 (12M) | 0.5 (6M)
  let carryFundingKey = "fdr007";

  const factorDefByKey = new Map(C3_FACTOR_DEFS.map((f) => [f.key, f]));
  const buildKnotsForCurveSnap = (curve, sk = "latest") => {
    const vals = curve?.snapshots?.[sk] || [];
    const knots = buildCurveKnots(tenors, vals);
    if (sk === "latest" && curve?.key === "cgb") {
      const y2 = store.getIndicatorMeta("cn_2y_yield")?.latest_value;
      if (Number.isFinite(Number(y2))) {
        knots.push({ t: 2.0, y: Number(y2) });
        knots.sort((a, b) => a.t - b.t);
      }
    } else if (sk === "latest" && curve?.key === "cdb") {
      const y2 = store.getIndicatorMeta("cn_cdb_2y")?.latest_value;
      if (Number.isFinite(Number(y2))) {
        knots.push({ t: 2.0, y: Number(y2) });
        knots.sort((a, b) => a.t - b.t);
      }
    }
    return knots;
  };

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
      <div class="mv-table-scroll">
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

    <div class="mv-card" style="margin-top:14px;min-width:0" id="cnForwardWorkbenchCard">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.95rem">C3 · 隐含远期利率（1Y1Y / 2Y1Y / 5Y5Y）与蝶式曲率量化分析</h3>
          <p class="mv-muted" style="margin:0">采用零套利分段对数贴现插值计算 1Y1Y、2Y1Y、5Y5Y 隐含远期及 2s5s10s / 5s10s30s 蝶式曲率（bp）；国债、国开债与地方债同步展示近 5 年历史分位数与 Z-Score。</p>
        </div>
        <div class="mv-btn-group" style="align-items:center;flex-wrap:wrap">
          <select id="fwdCurveSel" class="mv-select" aria-label="选择隐含远期分析曲线">
            ${curves.map((c) => `<option value="${c.key}" ${c.key === fwdCurveKey ? "selected" : ""}>${c.name}（${c.category}）</option>`).join("")}
          </select>
          <div class="mv-seg" id="fwdBaseSeg" aria-label="选择历史对比基准">
            <button type="button" class="mv-seg-btn ${fwdBaseKey === "d_1m" ? "active" : ""}" data-fb="d_1m">较1月前 d_1m</button>
            <button type="button" class="mv-seg-btn ${fwdBaseKey === "d_1y" ? "active" : ""}" data-fb="d_1y">较1年前 d_1y</button>
          </div>
          <button type="button" id="btnExportForward" class="mv-btn mv-btn-sm">导出 PNG</button>
        </div>
      </div>

      <div id="fwdKpiGrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:8px;margin:10px 0"></div>

      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:8px 0 6px">
        <div id="fwdMetaNote" class="mv-muted num" style="font-size:0.74rem"></div>
        <div class="mv-btn-group" style="align-items:center;flex-wrap:wrap">
          <div class="mv-seg" id="fwdChartModeSeg">
            <button type="button" class="mv-seg-btn active" data-fcm="snapshot">截面即期 vs 远期</button>
            <button type="button" class="mv-seg-btn" data-fcm="hist_fwd">5Y 远期历史走势</button>
            <button type="button" class="mv-seg-btn" data-fcm="hist_fly">5Y 蝶式与斜率走势</button>
          </div>
          <div class="mv-seg hidden" id="fwdHistRangeSeg">
            ${["1Y", "3Y", "5Y", "10Y"].map((r) => `<button type="button" class="mv-seg-btn ${r === fwdHistRange ? "active" : ""}" data-fhr="${r}">${r}</button>`).join("")}
          </div>
        </div>
      </div>
      <div id="fwdLegendWrap"></div>
      <div class="mv-chart-wrap" style="height:295px">
        <canvas id="cnForwardCurveCanvas"></canvas>
        <div id="cnForwardCurveTip" class="mv-tooltip hidden"></div>
      </div>

      <div style="margin-top:14px">
        <h3 style="margin:0 0 2px;font-size:0.92rem">全品种隐含远期与蝶式曲率对比矩阵（14 条中债曲线）</h3>
        <p class="mv-muted" style="margin:0 0 8px">远期利率列单位 %，斜率与蝶式列单位 bp；非标准期限节点经零套利对数贴现插值求解，超出该品种最长挂牌期限则显示 —</p>
        <div class="mv-table-scroll">
          <table class="mv-table">
            <thead>
              <tr>
                <th style="text-align:left;white-space:nowrap">曲线品种</th>
                <th style="text-align:left;white-space:nowrap">分类</th>
                ${FORWARD_MATRIX_COLUMNS.map((col) => `<th style="white-space:nowrap">${col.label}</th>`).join("")}
              </tr>
            </thead>
            <tbody id="fwdMatrixBody"></tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="mv-card" style="margin-top:14px;min-width:0" id="cnCarryRollCard">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div>
          <h3 style="margin:0 0 2px;font-size:0.95rem">C3 · 静态持有骑乘与盈亏平衡保护垫计算台（Static Carry + Roll-down）</h3>
          <p class="mv-muted" style="margin:0">假定持有期内收益率曲线形态不变：静态总回报 = 持有净息差 (Carry) + 沿曲线下滑资本利得 (Roll-down)；盈亏平衡保护垫 = 静态总回报 ÷ 期末修正久期（即抵御平行上行的最大 bp 缓冲）。</p>
        </div>
        <div class="mv-btn-group" style="align-items:center;flex-wrap:wrap">
          <div class="mv-seg" id="carryHorizonSeg" aria-label="选择静态持有期">
            <button type="button" class="mv-seg-btn active" data-ch="1">持有 12M (1Y)</button>
            <button type="button" class="mv-seg-btn" data-ch="0.5">持有 6M (0.5Y)</button>
          </div>
          <select id="carryFundingSel" class="mv-select" aria-label="选择融资成本基准">
            ${CN_FUNDING_OPTIONS.map((opt) => {
              const rVal = opt.id ? store.getIndicatorMeta(opt.id)?.latest_value : 0;
              const suffix = opt.id && Number.isFinite(Number(rVal)) ? ` (${Number(rVal).toFixed(2)}%)` : "";
              return `<option value="${opt.key}" ${opt.key === carryFundingKey ? "selected" : ""}>融资基准：${opt.label}${suffix}</option>`;
            }).join("")}
          </select>
        </div>
      </div>
      <div id="carrySummaryMeta" class="mv-muted num" style="font-size:0.75rem;margin-bottom:8px"></div>
      <div class="mv-table-scroll">
        <table class="mv-table" id="cnCarryRollTable">
          <thead>
            <tr>
              <th style="text-align:left">买入期限 T</th>
              <th>即期收益率 y(T)</th>
              <th>期末下滑收益率 y(T−h)</th>
              <th>骑乘下滑 Δy (bp)</th>
              <th>期末修正久期</th>
              <th id="thCarryCol">净持有 Carry (bp)</th>
              <th>骑乘资本利得 Roll (bp)</th>
              <th>静态总回报 (bp)</th>
              <th>盈亏平衡保护垫 (bp)</th>
            </tr>
          </thead>
          <tbody id="cnCarryRollBody"></tbody>
        </table>
      </div>
    </div>
  `;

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
      requestAnimationFrame(() => syncGlidersIn(bar));
      bar.querySelector("#snapSeg")?.addEventListener("click", (e) => {
        const b = e.target.closest("[data-sk]");
        if (!b) return;
        snapKey = b.dataset.sk;
        bar.querySelectorAll("#snapSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        requestAnimationFrame(() => syncGlidersIn(bar));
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
        <span class="mv-muted num" style="font-size:0.78rem">同屏叠加：最新日 · 1月前 · 1年前 · 3年前 · 5年极值边界</span>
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
    const curvePal = getYieldCurvePalette();
    const serPal = getSeriesPalette();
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
            color: curvePal[idx % curvePal.length],
            primary: idx === 0,
          };
        });
    } else {
      const c = curves.find((x) => x.key === primaryKey) || curves[0];
      const sd = c.snapshot_dates || {};
      plotCurves = [
        { name: `最新 (${sd.latest || "—"})`, values: c.snapshots?.latest || [], color: curvePal[0], primary: true },
        { name: `1月前 (${sd.d_1m || "—"})`, values: c.snapshots?.d_1m || [], color: serPal[0], dash: [5, 4] },
        { name: `1年前 (${sd.d_1y || "—"})`, values: c.snapshots?.d_1y || [], color: serPal[4], dash: [5, 4] },
        { name: `3年前 (${sd.d_3y || "—"})`, values: c.snapshots?.d_3y || [], color: serPal[2], dash: [4, 4] },
        { name: "5年最高", values: c.range_5y?.max || [], color: serPal[1], dash: [2, 3] },
        { name: "5年最低", values: c.range_5y?.min || [], color: cssVar("--mv-text-muted", "#616670"), dash: [2, 3] },
      ];
    }
    if (legEl) legEl.innerHTML = inlineLegendHtml(plotCurves.map((p) => ({ label: p.name, color: p.color })));
    renderYieldCurveChart(canvas, tip, { tenors: tenorLabels, curves: plotCurves });
  };

  const renderMatrix = () => {
    const tbody = root.querySelector("#curveMatrixBody");
    if (!tbody) return;
    const curvePal = getYieldCurvePalette();
    tbody.innerHTML = curves
      .map((c, idx) => {
        const cur = c.snapshots?.latest || [];
        const base = tableMode === "chg1m" ? c.snapshots?.d_1m || [] : c.snapshots?.d_1y || [];
        const cells = Array.from({ length: tenorLabels.length }, (_, i) => {
          const v = cur[i];
          if (v === null || v === undefined) return `<td class="num mv-muted">—</td>`;
          if (tableMode === "yield") return `<td class="num">${v.toFixed(2)}%</td>`;
          const bv = base[i];
          if (bv === null || bv === undefined) return `<td class="num mv-muted">—</td>`;
          const bp = (v - bv) * 100;
          return `<td class="num ${deltaCls(bp)}">${bp >= 0 ? "+" : ""}${bp.toFixed(1)}</td>`;
        }).join("");
        const dotCol = curvePal[idx % curvePal.length];
        return `<tr>
          <td style="text-align:left"><i class="mv-legend-dot" style="background:${dotCol}"></i><strong>${c.name}</strong></td>
          <td style="text-align:left" class="mv-muted">${c.category}</td>
          ${cells}
        </tr>`;
      })
      .join("");
  };

  const getForwardCurve = () => curves.find((c) => c.key === fwdCurveKey) || curves[0];

  const syncForwardModeAvailability = () => {
    const hasHist = Boolean(histPanels[fwdCurveKey]?.ok);
    if (!hasHist && fwdChartMode !== "snapshot") {
      fwdChartMode = "snapshot";
    }
    root.querySelectorAll("#fwdChartModeSeg [data-fcm]").forEach((btn) => {
      const m = btn.dataset.fcm;
      if (m !== "snapshot") btn.disabled = !hasHist;
      btn.classList.toggle("active", m === fwdChartMode);
    });
    const rangeSeg = root.querySelector("#fwdHistRangeSeg");
    if (rangeSeg) rangeSeg.classList.toggle("hidden", fwdChartMode === "snapshot" || !hasHist);
  };

  const renderForwardKpis = () => {
    const grid = root.querySelector("#fwdKpiGrid");
    if (!grid) return;
    const curve = getForwardCurve();
    const latestKnots = buildKnotsForCurveSnap(curve, "latest");
    const baseKnots = buildKnotsForCurveSnap(curve, fwdBaseKey);
    const baseLabel = fwdBaseKey === "d_1y" ? "较1年前" : "较1月前";
    const histPanel = histPanels[curve.key]?.ok ? histPanels[curve.key] : null;

    grid.innerHTML = FORWARD_KPI_SPECS.map((spec) => {
      const latestVal = evaluateCurveFactor(latestKnots, spec);
      const baseVal = evaluateCurveFactor(baseKnots, spec);
      const diffBp =
        latestVal !== null && baseVal !== null
          ? spec.unit === "%"
            ? (latestVal - baseVal) * 100
            : latestVal - baseVal
          : null;
      const histStat = histPanel?.byKey?.[spec.key] || null;
      const pctBadge =
        histStat && histStat.pct5y !== null
          ? `<span class="mv-badge num" title="近5年实证分位 (${histStat.sampleCount5y} 个交易日样本)">5Y分位 ${histStat.pct5y.toFixed(0)}%</span>`
          : "";
      const zNote =
        histStat && histStat.z5y !== null
          ? ` · Z ${histStat.z5y >= 0 ? "+" : ""}${histStat.z5y.toFixed(2)}σ`
          : "";
      return `<div class="mv-card" style="min-width:0;padding:10px 12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:4px">
          <div class="mv-muted" style="font-size:0.72rem;font-weight:600;line-height:1.35">${spec.label}</div>
          ${pctBadge}
        </div>
        <div class="num" style="font-size:1.16rem;font-weight:700;margin:4px 0;color:var(--mv-text)">${formatForwardValue(latestVal, spec.unit)}</div>
        <div class="num ${deltaCls(diffBp)}" style="font-size:0.72rem">${diffBp === null ? "—" : `${baseLabel} ${formatBpDelta(diffBp)} bp`}<span class="mv-muted">${zNote}</span></div>
      </div>`;
    }).join("");

    const note = root.querySelector("#fwdMetaNote");
    if (note) {
      const histHint = histPanel
        ? ` · 已关联日频历史序列（支持切换 5Y 远期与蝶式走势）`
        : ` · 截面快照品种（切换国债 / 国开债 / 地方政府债可查看 5Y 日频历史分位与序列图）`;
      note.textContent = `${curve.name} · 最新日 ${curve.snapshot_dates?.latest || curve.latest_date || "—"} · 基准期 ${curve.snapshot_dates?.[fwdBaseKey] || "—"}${histHint}`;
    }
  };

  const drawForwardCurve = () => {
    const canvas = root.querySelector("#cnForwardCurveCanvas");
    const tip = root.querySelector("#cnForwardCurveTip");
    const legEl = root.querySelector("#fwdLegendWrap");
    if (!canvas) return;
    const curve = getForwardCurve();
    const curvePal = getYieldCurvePalette();
    const serPal = getSeriesPalette();
    const histPanel = histPanels[curve.key]?.ok ? histPanels[curve.key] : null;

    if (fwdChartMode !== "snapshot" && histPanel) {
      const cutoff = computeRangeCutoff(histPanel.latestDate, fwdHistRange);
      const idxs = [];
      for (let i = 0; i < histPanel.dates.length; i++) {
        if (!cutoff || histPanel.dates[i] >= cutoff) idxs.push(i);
      }
      const dates = idxs.map((i) => histPanel.dates[i]);
      const timestamps = idxs.map((i) => histPanel.timestamps[i]);

      if (fwdChartMode === "hist_fwd") {
        const keys = [
          { k: "fwd_1y1y", name: "1Y1Y 隐含远期", col: serPal[0] },
          { k: "fwd_2y1y", name: "2Y1Y 隐含远期", col: serPal[2] },
          { k: "fwd_5y5y", name: "5Y5Y 隐含远期", col: serPal[1] },
        ];
        const series = keys.map((item) => ({
          name: item.name,
          values: idxs.map((i) => histPanel.byKey[item.k]?.values?.[i] ?? null),
          unit: "%",
          color: item.col,
          axis: "left",
          type: "line",
        }));
        if (legEl) legEl.innerHTML = inlineLegendHtml(series.map((s) => ({ label: `${s.name} (%)`, color: s.color })));
        renderTimeSeriesChart(canvas, tip, { dates, timestamps, series });
        return;
      }

      const flyKeys = [
        { k: "fly_2s5s10s", name: "2s5s10s 蝶式曲率", col: serPal[1] },
        { k: "fly_5s10s30s", name: "5s10s30s 超长蝶式", col: serPal[4] },
        { k: "slope_10y2y", name: "10Y−2Y 期限斜率", col: serPal[0] },
      ];
      const series = flyKeys.map((item) => ({
        name: item.name,
        values: idxs.map((i) => histPanel.byKey[item.k]?.values?.[i] ?? null),
        unit: "bp",
        color: item.col,
        axis: "left",
        type: "line",
      }));
      if (legEl) legEl.innerHTML = inlineLegendHtml(series.map((s) => ({ label: `${s.name} (bp)`, color: s.color })));
      renderTimeSeriesChart(canvas, tip, {
        dates,
        timestamps,
        series,
        refLines: [{ value: 0, label: "零轴 (0 bp)", colorVar: "--mv-text-muted" }],
      });
      return;
    }

    const curveIdx = Math.max(0, curves.indexOf(curve));
    const latestValues = curve.snapshots?.latest || [];
    const baseValues = curve.snapshots?.[fwdBaseKey] || [];
    const latestDate = curve.snapshot_dates?.latest || curve.latest_date || "—";
    const baseDate = curve.snapshot_dates?.[fwdBaseKey] || "—";
    const plotCurves = [
      {
        name: `即期 (${latestDate})`,
        values: latestValues,
        color: curvePal[curveIdx % curvePal.length],
        primary: true,
      },
      {
        name: `相邻隐含远期 (${latestDate})`,
        values: buildForwardSegments(latestValues, tenors),
        color: serPal[1],
      },
      {
        name: `基准隐含远期 (${baseDate})`,
        values: buildForwardSegments(baseValues, tenors),
        color: serPal[2],
        dash: [5, 4],
      },
    ];
    if (legEl) legEl.innerHTML = inlineLegendHtml(plotCurves.map((p) => ({ label: p.name, color: p.color })));
    renderYieldCurveChart(canvas, tip, { tenors: tenorLabels, curves: plotCurves });
  };

  const renderForwardMatrix = () => {
    const tbody = root.querySelector("#fwdMatrixBody");
    if (!tbody) return;
    const curvePal = getYieldCurvePalette();
    tbody.innerHTML = curves
      .map((curve, idx) => {
        const knots = buildKnotsForCurveSnap(curve, "latest");
        const cells = FORWARD_MATRIX_COLUMNS.map((col) => {
          const fDef = factorDefByKey.get(col.factorKey);
          const v = evaluateCurveFactor(knots, fDef);
          if (v === null || v === undefined || !Number.isFinite(v)) return `<td class="num mv-muted">—</td>`;
          const cls = col.unit === "bp" ? deltaCls(v) : "";
          const text = col.unit === "%" ? `${v.toFixed(2)}%` : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;
          return `<td class="num ${cls}">${text}</td>`;
        }).join("");
        const dotCol = curvePal[idx % curvePal.length];
        const isActive = curve.key === fwdCurveKey;
        return `<tr class="mv-clickable-row" data-pick-fcurve="${curve.key}" style="${isActive ? "background:var(--mv-surface-2)" : ""}">
          <td style="text-align:left"><i class="mv-legend-dot" style="background:${dotCol}"></i><strong>${curve.name}</strong></td>
          <td style="text-align:left" class="mv-muted">${curve.category}</td>
          ${cells}
        </tr>`;
      })
      .join("");
  };

  const renderCarryRoll = () => {
    const tbody = root.querySelector("#cnCarryRollBody");
    const metaEl = root.querySelector("#carrySummaryMeta");
    const thCarry = root.querySelector("#thCarryCol");
    if (!tbody) return;

    const curve = getForwardCurve();
    const knots = buildKnotsForCurveSnap(curve, "latest");
    const fOpt = CN_FUNDING_OPTIONS.find((x) => x.key === carryFundingKey) || CN_FUNDING_OPTIONS[0];
    const rawFunding = fOpt.id ? store.getIndicatorMeta(fOpt.id)?.latest_value : null;
    const fundingRatePct = fOpt.id && Number.isFinite(Number(rawFunding)) ? Number(rawFunding) : null;
    if (thCarry) {
      thCarry.textContent = fundingRatePct !== null ? `净息差 Carry (vs ${fOpt.key.toUpperCase()}, bp)` : "票息收入 Carry (bp)";
    }

    const rows = computeCarryRollTable(knots, {
      horizonYears: carryHorizon,
      fundingRatePct,
    });

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="mv-muted">当前曲线可用期限节点不足以计算静态持有骑乘。</td></tr>`;
      return;
    }

    let bestRow = rows[0];
    for (const r of rows) {
      if (r.totalReturnBp > bestRow.totalReturnBp) bestRow = r;
    }

    if (metaEl) {
      const hLbl = carryHorizon === 1 ? "12 个月 (1.0Y)" : "6 个月 (0.5Y)";
      const fLbl = fundingRatePct !== null ? `${fOpt.label} (${fundingRatePct.toFixed(2)}%)` : "无杠杆全额持有 (0%)";
      metaEl.textContent =
        `当前曲线：${curve.name} · 持有期 ${hLbl} · 融资成本 ${fLbl} · ` +
        `静态总回报峰值期限：${bestRow.label}（${bestRow.totalReturnBp >= 0 ? "+" : ""}${bestRow.totalReturnBp.toFixed(1)} bp` +
        `${bestRow.breakevenCushionBp !== null ? `，盈亏平衡保护垫 ${bestRow.breakevenCushionBp >= 0 ? "+" : ""}${bestRow.breakevenCushionBp.toFixed(1)} bp` : ""}）`;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const isPeak = r.label === bestRow.label;
        const fmtBp = (v) => (v === null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}`);
        return `<tr style="${isPeak ? "background:var(--mv-surface-2)" : ""}">
          <td style="text-align:left"><strong>${r.label}</strong>${isPeak ? ` <span class="mv-badge mv-badge-brand">峰值</span>` : ""}<span class="mv-muted num" style="font-size:0.72rem;margin-left:4px">→ ${r.remYears.toFixed(r.remYears % 1 === 0 ? 0 : 1)}Y</span></td>
          <td class="num">${r.spotYield.toFixed(2)}%</td>
          <td class="num">${r.remYears > 0 ? `${r.rolledYield.toFixed(2)}%` : "到期兑付"}</td>
          <td class="num ${deltaCls(r.rollSlideBp)}">${fmtBp(r.rollSlideBp)}</td>
          <td class="num mv-muted">${r.modDurationEnd > 0 ? `${r.modDurationEnd.toFixed(2)}Y` : "0.00Y"}</td>
          <td class="num ${deltaCls(r.activeCarryBp)}">${fmtBp(r.activeCarryBp)}</td>
          <td class="num ${deltaCls(r.rollReturnBp)}">${fmtBp(r.rollReturnBp)}</td>
          <td class="num ${deltaCls(r.totalReturnBp)}"><strong>${fmtBp(r.totalReturnBp)}</strong></td>
          <td class="num ${deltaCls(r.breakevenCushionBp)}">${r.breakevenCushionBp !== null ? `${fmtBp(r.breakevenCushionBp)} bp` : "到期无久期暴露"}</td>
        </tr>`;
      })
      .join("");
  };

  const redrawAll = () => {
    drawCurve();
    renderMatrix();
    syncForwardModeAvailability();
    renderForwardKpis();
    drawForwardCurve();
    renderForwardMatrix();
    renderCarryRoll();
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
  root.querySelector("#fwdCurveSel")?.addEventListener("change", (e) => {
    fwdCurveKey = e.target.value;
    syncForwardModeAvailability();
    requestAnimationFrame(() => syncGlidersIn(root));
    renderForwardKpis();
    drawForwardCurve();
    renderForwardMatrix();
    renderCarryRoll();
  });
  root.querySelector("#fwdMatrixBody")?.addEventListener("click", (e) => {
    const tr = e.target.closest("[data-pick-fcurve]");
    if (!tr) return;
    fwdCurveKey = tr.dataset.pickFcurve;
    const sel = root.querySelector("#fwdCurveSel");
    if (sel) sel.value = fwdCurveKey;
    syncForwardModeAvailability();
    requestAnimationFrame(() => syncGlidersIn(root));
    renderForwardKpis();
    drawForwardCurve();
    renderForwardMatrix();
    renderCarryRoll();
  });
  root.querySelector("#fwdBaseSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fb]");
    if (!b) return;
    fwdBaseKey = b.dataset.fb;
    root.querySelectorAll("#fwdBaseSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderForwardKpis();
    drawForwardCurve();
  });
  root.querySelector("#fwdChartModeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fcm]");
    if (!b || b.disabled) return;
    fwdChartMode = b.dataset.fcm;
    syncForwardModeAvailability();
    requestAnimationFrame(() => syncGlidersIn(root));
    drawForwardCurve();
  });
  root.querySelector("#fwdHistRangeSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fhr]");
    if (!b) return;
    fwdHistRange = b.dataset.fhr;
    root.querySelectorAll("#fwdHistRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    drawForwardCurve();
  });
  root.querySelector("#carryHorizonSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ch]");
    if (!b) return;
    carryHorizon = Number(b.dataset.ch);
    root.querySelectorAll("#carryHorizonSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderCarryRoll();
  });
  root.querySelector("#carryFundingSel")?.addEventListener("change", (e) => {
    carryFundingKey = e.target.value;
    renderCarryRoll();
  });
  root.querySelector("#btnExportForward")?.addEventListener("click", () => {
    const c = root.querySelector("#cnForwardCurveCanvas");
    if (c) exportCanvasPng(c, "cn-implied-forward-butterfly.png", "隐含远期利率与蝶式曲率量化分析");
  });

  const onThemeChange = () => {
    drawCurve();
    drawForwardCurve();
  };
  const themeEvents = ["mv-theme-change", "mv:themechange"];
  themeEvents.forEach((ev) => window.addEventListener(ev, onThemeChange));
  redrawAll.teardown = () => {
    themeEvents.forEach((ev) => window.removeEventListener(ev, onThemeChange));
  };

  renderControls();
  renderMatrix();
  drawCurve();
  syncForwardModeAvailability();
  renderForwardKpis();
  renderForwardMatrix();
  renderCarryRoll();
  drawForwardCurve();
  addObserver(root.querySelector("#cnYieldCurveCanvas"), drawCurve);
  addObserver(root.querySelector("#cnForwardCurveCanvas"), drawForwardCurve);
  return redrawAll;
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
      <div class="mv-table-scroll">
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
    return `<tr ${id ? `class="mv-clickable-row" data-jump-exp="${id}"` : ""}>
      <td style="text-align:left"><strong>${title}</strong>${id ? `<div class="mv-muted" style="font-size:0.72rem">${pts?.[pts.length - 1]?.[0] || "—"}</div>` : ""}</td>
      <td class="num"><strong>${cur !== null ? cur.toFixed(1) : "—"}</strong></td>
      <td class="num ${deltaCls(st.d1w)}">${fmtD(st.d1w)}</td>
      <td class="num ${deltaCls(st.d1m)}">${fmtD(st.d1m)}</td>
      <td class="num ${deltaCls(st.d1y)}">${fmtD(st.d1y)}</td>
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
    const pal = getSeriesPalette();
    const cols = [pal[0], pal[4], pal[1], pal[2]];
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
          <div class="mv-table-scroll">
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
                    return `<tr class="mv-clickable-row" data-jump-exp="${id}">
                      <td style="text-align:left"><strong>${shortName}</strong></td>
                      <td class="num" style="white-space:nowrap"><strong>${formatNum(m.latest_value, 4)}%</strong></td>
                      <td class="num ${deltaCls(m.chg)}" style="white-space:nowrap">${formatDelta(m.chg, m.unit)}</td>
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
    const pal = getSeriesPalette();
    const srcList =
      chartTab === "short"
        ? [
            { name: "FDR007 (银银间7天)", pts: fdr7?.points, color: pal[0] },
            { name: "FR007 (全市场7天)", pts: fr7?.points, color: pal[2] },
            { name: "SHIBOR 1W", pts: shib1w?.points, color: pal[4] },
            { name: "CNH HIBOR 1W (离岸)", pts: cnh1w?.points, color: pal[1] },
          ]
        : [
            { name: "AAA 同业存单 1Y", pts: ncd1y?.points, color: pal[0] },
            { name: "SHIBOR 1Y", pts: shib1y?.points, color: pal[2] },
            { name: "LPR 1Y", pts: lpr1y?.points, color: cssVar("--mv-ink-strong", "#181a1f"), step: true },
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

export async function mountCnRatesSection(container, ctx, opts = {}) {
  const [manifest, curvesData] = await Promise.all([
    store.loadManifest(),
    store.loadCnRatesCurves().catch(() => null),
  ]);
  const cnRateCount = (manifest.indicators || []).filter(
    (i) => i.group === "利率与债券" && i.region === "中国"
  ).length;

  let activeTab = SUB_TABS.some((t) => t.key === opts.subtab) ? opts.subtab : "policy";
  let observers = [];
  let currentRedraw = null;

  const clearObservers = () => {
    observers.forEach((o) => o.disconnect());
    observers = [];
  };
  const teardownCurrent = () => {
    if (typeof currentRedraw?.teardown === "function") currentRedraw.teardown();
    currentRedraw = null;
  };
  const addObserver = (el, fn) => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => requestAnimationFrame(fn));
    ro.observe(el);
    observers.push(ro);
  };

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;border-bottom:1px solid var(--mv-border);padding-bottom:6px">
      <div class="mv-underline-tabs" id="cnRatesSubTabs" style="border-bottom:0;margin:0">
        ${SUB_TABS.map(
          (t) =>
            `<button type="button" class="mv-utab ${t.key === activeTab ? "active" : ""}" data-rtab="${t.key}">${t.label}</button>`
        ).join("")}
      </div>
      <span class="mv-muted mono mv-hide-xs" style="font-size:0.72rem">${cnRateCount} CN RATE SERIES · 14 CURVES · PBOC / CFETS / CHINABOND</span>
    </div>
    <div id="ratesRoot" class="mv-fade-in">
      <div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载中国利率全谱系数据…</p></div>
    </div>
  `;

  const root = container.querySelector("#ratesRoot");

  const renderTab = async () => {
    clearObservers();
    teardownCurrent();
    const meta = SUB_TABS.find((t) => t.key === activeTab) || SUB_TABS[0];
    container.querySelectorAll("#cnRatesSubTabs .mv-utab").forEach((b) => {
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
    requestAnimationFrame(() => syncGlidersIn(container));
  };

  container.querySelector("#cnRatesSubTabs")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rtab]");
    if (!b || b.dataset.rtab === activeTab) return;
    activeTab = b.dataset.rtab;
    opts.onSubtabChange?.(activeTab);
    renderTab();
  });

  await renderTab();

  return {
    redraw: () => {
      if (typeof currentRedraw === "function") requestAnimationFrame(currentRedraw);
    },
    destroy: () => {
      clearObservers();
      teardownCurrent();
    },
  };
}
