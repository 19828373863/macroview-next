/**
 * View 5: Macro Analysis Lab v2.0 — 4 Institutional Research Desks (11 Models)
 *
 * Desk 1 (cycle):       01 周期与脉冲  — China Credit Impulse | CN-US 3-Pillar Momentum | 20Y Empirical Clock Playbook
 * Desk 2 (centralbank): 02 央行与流动性 — Fed WALCL & Taylor Rule | 5 Central Banks & Real Rates | US-CN Yield Curves
 * Desk 3 (stress):      03 衰退与压力  — Sahm Rule & Recession Radar | 6-Factor Global Financial Stress | China 3 Scissors
 * Desk 4 (quant):       04 量化与情景  — Macro Shock Simulator (OLS) | Historical Analogs | Lead-Lag | 12x12 Matrix
 */
import {
  alignSeriesWindow,
  computeCorrelationMatrix,
  computeDerivedSeries,
  computeFinancialStressIndex,
  computeHistoricalAnalogs,
  computeLeadLagScan,
  computePearson,
  computeRangeCutoff,
  computeSahmRule,
  formatNum,
  parseIsoDate,
  resampleToMonthly,
} from "../analytics.js";
import {
  computeChinaCreditImpulse,
  computeCnPropertyTradeCycle,
  computeEmpiricalClockPlaybook,
  computeFedLiquidityEngine,
  computeFxCommodityRadar,
  computeMacroMomentumComposite,
  computeMacroShockModel,
} from "../analytics_pro.js";
import {
  cssVar,
  renderAnalogPathsChart,
  renderLeadLagBarChart,
  renderTimeSeriesChart,
  renderYieldCurveChart,
} from "../charts.js";
import { renderModelGuideCard } from "../knowledge.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { store, syncUrlState } from "../store.js";
import { mountCnRatesSection } from "./rates.js";

const DESKS = [
  {
    key: "cycle",
    label: "01 信用与跨资产",
    subs: [
      { key: "credit", label: "中国信贷脉冲", guide: "model_credit_impulse" },
      { key: "momentum", label: "中美三支柱 Z-Score", guide: "cycle_clock" },
      { key: "clock", label: "20年象限分组统计", guide: "model_empirical_clock" },
      { key: "fxcomm", label: "全球汇市与大宗商品", guide: "model_fx_commodity_radar" },
    ],
  },
  {
    key: "centralbank",
    label: "02 央行与流动性",
    subs: [
      { key: "fed", label: "联储 WALCL 与泰勒公式", guide: "model_fed_liquidity" },
      { key: "realrate", label: "五大央行与实际利率", guide: "real_rate" },
      { key: "yieldcurve", label: "美中收益率曲线", guide: "stress_curve" },
      { key: "cnrates", label: "中国利率全谱系", guide: "cn_rates_workbench" },
    ],
  },
  {
    key: "stress",
    label: "03 风险指标与差值",
    subs: [
      { key: "recession", label: "萨姆规则与期限利差", guide: "recession_radar" },
      { key: "fstress", label: "6因子综合分值", guide: "stress_curve" },
      { key: "scissors", label: "中国三组核心差值", guide: "cn_scissors" },
      { key: "cnprop", label: "一线房价与进出口数据", guide: "model_cn_property_trade" },
    ],
  },
  {
    key: "quant",
    label: "04 统计与情景",
    subs: [
      { key: "shock", label: "OLS 情景测算器", guide: "model_shock_simulator" },
      { key: "analog", label: "历史相似周期", guide: "historical_analog" },
      { key: "leadlag", label: "领先-滞后扫描", guide: "lead_lag" },
      { key: "matrix", label: "12×12 相关性矩阵", guide: "corr_matrix" },
    ],
  },
];

// Backward-compatible deep-link resolver (supports all Milestone 4/5/7/8/11 tab params)
function resolveDeskAndSub(tabParam) {
  const map = {
    cycle: ["cycle", "credit"],
    credit: ["cycle", "credit"],
    momentum: ["cycle", "momentum"],
    clock: ["cycle", "clock"],
    fxcomm: ["cycle", "fxcomm"],
    centralbank: ["centralbank", "fed"],
    fed: ["centralbank", "fed"],
    realrate: ["centralbank", "realrate"],
    yieldcurve: ["centralbank", "yieldcurve"],
    cnrates: ["centralbank", "cnrates"],
    rates: ["centralbank", "cnrates"],
    stress: ["stress", "fstress"],
    fstress: ["stress", "fstress"],
    recession: ["stress", "recession"],
    scissors: ["stress", "scissors"],
    cnprop: ["stress", "cnprop"],
    quant: ["quant", "shock"],
    shock: ["quant", "shock"],
    analog: ["quant", "analog"],
    leadlag: ["quant", "leadlag"],
    matrix: ["quant", "matrix"],
  };
  return map[tabParam] || ["cycle", "credit"];
}

const LEADLAG_PRESETS = [
  { label: "中国 M1 → 中国 PPI", a: "cn_m1_yoy", b: "cn_ppi_yoy" },
  { label: "制造业 PMI → 工业增加值", a: "cn_pmi_mfg", b: "cn_ind_yoy" },
  { label: "美联储利率 → 美国失业率", a: "us_fed_funds", b: "us_unrate" },
  { label: "WTI 原油 → 美国 CPI", a: "us_wti_crude", b: "us_cpi_yoy" },
];

const MATRIX_IDS = [
  "cn_pmi_mfg", "cn_cpi_yoy", "cn_ppi_yoy", "cn_m1_yoy", "cn_10y_yield", "us_usdcny",
  "us_cpi_yoy", "us_unrate", "us_fed_funds", "us_10y_yield", "us_10y2y_spread", "us_wti_crude",
];

const SHORT_NAMES = {
  cn_pmi_mfg: "中PMI", cn_cpi_yoy: "中CPI", cn_ppi_yoy: "中PPI", cn_m1_yoy: "中M1",
  cn_10y_yield: "中10Y", us_usdcny: "美元人民币", us_cpi_yoy: "美CPI", us_unrate: "美失业率",
  us_fed_funds: "联储利率", us_10y_yield: "美10Y", us_10y2y_spread: "美10Y-2Y", us_wti_crude: "WTI油价",
};

const ANALOG_PROFILES = {
  cn: {
    label: "中国宏观指纹 (5维)",
    dims: ["cn_pmi_mfg", "cn_cpi_yoy", "cn_ppi_yoy", "cn_m2_yoy", "cn_10y_yield"],
    dimNames: { cn_pmi_mfg: "制造业PMI", cn_cpi_yoy: "中国CPI", cn_ppi_yoy: "中国PPI", cn_m2_yoy: "中国M2", cn_10y_yield: "中债10Y" },
    defaultTarget: "cn_10y_yield",
  },
  us: {
    label: "美国宏观指纹 (5维)",
    dims: ["us_cpi_yoy", "us_unrate", "us_fed_funds", "us_10y2y_spread", "us_vix"],
    dimNames: { us_cpi_yoy: "美国CPI", us_unrate: "美国失业率", us_fed_funds: "联储利率", us_10y2y_spread: "美10Y-2Y", us_vix: "CBOE VIX" },
    defaultTarget: "us_sp500",
  },
};

const ANALOG_TARGETS = [
  { id: "us_sp500", label: "标普 500", unit: "%" },
  { id: "cn_csi300", label: "沪深 300", unit: "%" },
  { id: "hk_hsi", label: "恒生指数", unit: "%" },
  { id: "global_gold", label: "伦敦黄金", unit: "%" },
  { id: "us_10y_yield", label: "美债 10Y", unit: "pct" },
  { id: "cn_10y_yield", label: "中债 10Y", unit: "pct" },
  { id: "us_usdcny", label: "美元兑人民币", unit: "%" },
  { id: "us_wti_crude", label: "WTI 原油", unit: "%" },
  { id: "global_copper", label: "全球铜价", unit: "%" },
  { id: "cn_cpi_yoy", label: "中国 CPI", unit: "pct" },
];

const SHOCK_SCENARIOS = [
  { key: "hawkish_oil", label: "参数组 A：利率 +150bp / 油价 +35%", fedBp: 150, oilPct: 35, creditSigma: -0.5, vixPts: 10 },
  { key: "cn_easing", label: "参数组 B：信贷 +1.5σ / 利率 −25bp", fedBp: -25, oilPct: 10, creditSigma: 1.5, vixPts: -4 },
  { key: "risk_off", label: "参数组 C：VIX +18 / 油价 −20%", fedBp: -50, oilPct: -20, creditSigma: 0.0, vixPts: 18 },
  { key: "soft_cut", label: "参数组 D：利率 −100bp / 信贷 +0.5σ", fedBp: -100, oilPct: -5, creditSigma: 0.5, vixPts: -5 },
];

function shiftYm(ym, delta) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1;
  const tot = y * 12 + m + delta;
  const ny = Math.floor(tot / 12);
  const nm = (((tot % 12) + 12) % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

function inlineLegendHtml(items) {
  return `<div class="mv-inline-legend">${items
    .map(
      (it) =>
        `<span><i class="mv-legend-dot" style="background:${it.color.startsWith("--") ? `var(${it.color})` : it.color}"></i>${it.label}</span>`
    )
    .join("")}</div>`;
}

function getValueAtOrBefore(series, targetDate) {
  const pts = series?.points || [];
  if (!pts.length) return null;
  if (!targetDate) return pts[pts.length - 1][1];
  let best = null;
  for (const [d, v] of pts) {
    if (d <= targetDate && Number.isFinite(v)) best = v;
    else if (d > targetDate) break;
  }
  return best;
}

function diagnoseCurveShape(onVal, y2Val, y10Val) {
  if (y2Val === null || y10Val === null) return { label: "数据不足", cls: "" };
  const s10_2 = y10Val - y2Val;
  return { label: `10Y−2Y = ${s10_2 >= 0 ? "+" : ""}${s10_2.toFixed(2)}%`, cls: "mv-badge-brand" };
}

export async function mountLabView(container, ctx, routeState) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];

  const [initDesk, initSub] = resolveDeskAndSub(routeState.tab);
  let activeDesk = initDesk;
  let activeSub = initSub;
  let leadA = store.getIndicatorMeta(routeState.a) ? routeState.a : "cn_m1_yoy";
  let leadB = store.getIndicatorMeta(routeState.b) ? routeState.b : "cn_ppi_yoy";
  let cnRatesSubtab = routeState.subtab || "policy";
  let activeObservers = [];
  let activeSubHandle = null;

  const clearObservers = () => {
    activeObservers.forEach((o) => o.disconnect());
    activeObservers = [];
    if (activeSubHandle && typeof activeSubHandle.destroy === "function") {
      activeSubHandle.destroy();
    }
    activeSubHandle = null;
  };

  container.innerHTML = `
    <div class="mv-workspace-shell" id="labShell">
      <aside class="mv-vrail" aria-label="机构分析模型目录">
        <div class="mv-rail-head">
          <span class="mv-rail-title">MODELS · ${DESKS.reduce((acc, d) => acc + d.subs.length, 0)}</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body" id="labRailNav">
          ${DESKS.map(
            (d) => `
            <details class="mv-rail-acc" name="lab-desk-acc" data-desk-group="${d.key}" ${d.key === activeDesk ? "open" : ""}>
              <summary>
                <span>${d.label}</span>
                <span class="mono mv-muted" style="font-size:0.7rem">${d.subs.length} <span class="mv-drawer-caret">▾</span></span>
              </summary>
              <nav class="mv-vnav" style="margin-top:4px">
                ${d.subs
                  .map(
                    (s) =>
                      `<button type="button" class="mv-vnav-btn ${d.key === activeDesk && s.key === activeSub ? "active" : ""}" data-desk="${d.key}" data-sub="${s.key}"><span>${s.label}</span></button>`
                  )
                  .join("")}
              </nav>
            </details>`
          ).join("")}
        </div>
      </aside>
      <div style="min-width:0">
        <div class="mv-stage-bar">
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
            <span id="labCrumbDesk" class="mono mv-muted" style="font-size:0.74rem"></span>
            <span class="mv-muted">/</span>
            <strong id="labCrumbSub" style="font-size:0.9rem"></strong>
          </div>
          <div class="mv-btn-group">
            <span class="mv-muted mono mv-hide-xs" style="font-size:0.72rem">${indicators.length} OFFICIAL SERIES</span>
            <button type="button" id="btnLabGuide" class="mv-btn mv-btn-sm">当前模型原理 (?)</button>
          </div>
        </div>
        <div id="labRoot" class="mv-fade-in">
          <div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载宏观统计模型…</p></div>
        </div>
      </div>
    </div>
  `;

  const labShell = container.querySelector("#labShell");
  const labRailNav = container.querySelector("#labRailNav");
  const labRoot = container.querySelector("#labRoot");
  bindCollapsibleRail(labShell, "lab");

  const getCurrentGuideKey = () => {
    const desk = DESKS.find((d) => d.key === activeDesk);
    const sub = desk?.subs.find((s) => s.key === activeSub);
    return sub?.guide || "model_credit_impulse";
  };

  const syncLabRailUi = () => {
    const desk = DESKS.find((d) => d.key === activeDesk) || DESKS[0];
    if (!desk.subs.some((s) => s.key === activeSub)) activeSub = desk.subs[0].key;
    const sub = desk.subs.find((s) => s.key === activeSub) || desk.subs[0];
    container.querySelector("#labCrumbDesk").textContent = desk.label;
    container.querySelector("#labCrumbSub").textContent = sub.label;
    labRailNav.querySelectorAll("details[data-desk-group]").forEach((det) => {
      if (det.dataset.deskGroup === activeDesk && !det.open) det.open = true;
    });
    labRailNav.querySelectorAll(".mv-vnav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.desk === activeDesk && b.dataset.sub === activeSub);
    });
    requestAnimationFrame(() => syncGlidersIn(labShell));
  };

  // ==================== DESK 1.1: CHINA CREDIT IMPULSE ====================
  const renderCreditImpulseModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在计算中国 12M 滚动信贷脉冲与领先平移相关…</p></div>`;
    const targets = [
      { id: "global_copper", label: "全球铜价同比 (%)", transform: "yoy", unitOverride: "%" },
      { id: "cn_csi300", label: "沪深 300 同比 (%)", transform: "yoy", unitOverride: "%" },
      { id: "hk_hsi", label: "恒生指数同比 (%)", transform: "yoy", unitOverride: "%" },
      { id: "cn_ind_yoy", label: "中国工业增加值同比", transform: "raw" },
      { id: "cn_ppi_yoy", label: "中国 PPI 同比", transform: "raw" },
      { id: "cn_pmi_mfg", label: "中国制造业 PMI", transform: "raw" },
      { id: "cn_house_sh", label: "上海二手房价同比", transform: "raw" },
    ];
    const [loanS, ...tgtSeries] = await Promise.all([
      store.loadSeries("cn_rmb_loan"),
      ...targets.map((t) => store.loadSeries(t.id)),
    ]);
    const tgtMap = new Map(targets.map((t, i) => [t.id, tgtSeries[i]]));

    let leadMonths = 6;
    let targetId = "global_copper";
    let range = "10Y";

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-4">
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">中国信贷脉冲 (Z-Score)</span>
            <span id="ciStatusBadge" class="mv-badge">—</span>
          </div>
          <div id="ciZVal" class="mv-kpi-val num" style="margin:6px 0 4px">—</div>
          <div id="ciDateMeta" class="mv-muted num">—</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">12M 滚动新增贷款总量</span>
          <div id="ciL12Val" class="mv-kpi-val num" style="margin:6px 0 4px">—</div>
          <div id="ciYoyMeta" class="mv-muted num">—</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">12M 信用加速度 (ΔYoY)</span>
          <div id="ciAccelVal" class="mv-kpi-val num" style="margin:6px 0 4px">—</div>
          <div class="mv-muted">滚动 12M 同比的 12 个月差值</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">领先平移实时相关</span>
          <div id="ciCorrVal" class="mv-kpi-val num" style="margin:6px 0 4px">—</div>
          <div id="ciCorrMeta" class="mv-muted num">—</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>中国信贷脉冲（平移）vs 目标序列对比</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_credit_impulse">原理</button>
            </div>
            <div id="ciLegend"></div>
          </div>
          <div class="mv-btn-group">
            <select id="selCiTarget" class="mv-select" aria-label="右轴验证目标">
              ${targets.map((t) => `<option value="${t.id}" ${t.id === targetId ? "selected" : ""}>右轴：${t.label}</option>`).join("")}
            </select>
            <div class="mv-seg" id="ciLeadSeg">
              ${[0, 6, 9, 12]
                .map((m) => `<button type="button" class="mv-seg-btn ${m === leadMonths ? "active" : ""}" data-lead="${m}">${m === 0 ? "同期 0M" : `+${m}M`}</button>`)
                .join("")}
            </div>
            <div class="mv-seg" id="ciRangeSeg">
              ${["5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-cir="${r}">${r}</button>`).join("")}
            </div>
          </div>
        </div>
        <div class="mv-chart-wrap" id="ciWrap" style="height:320px">
          <canvas id="ciCanvas"></canvas>
          <div id="ciTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("model_credit_impulse")}
    `;

    const draw = () => {
      const tSpec = targets.find((t) => t.id === targetId) || targets[0];
      const tMeta = store.getIndicatorMeta(targetId);
      const tName = tSpec.transform === "yoy" ? `${tMeta?.name || targetId}同比` : (tMeta?.name || targetId);
      const tUnit = tSpec.unitOverride || tMeta?.unit || "";
      const res = computeChinaCreditImpulse(loanS, tgtMap.get(targetId), leadMonths, { targetTransform: tSpec.transform });
      const lat = res.latest;
      if (lat) {
        const b = labRoot.querySelector("#ciStatusBadge");
        b.textContent = lat.status.label;
        b.className = `mv-badge ${lat.status.cls}`;
        labRoot.querySelector("#ciZVal").textContent = `${lat.zScore !== null ? (lat.zScore > 0 ? `+${lat.zScore.toFixed(2)}σ` : `${lat.zScore.toFixed(2)}σ`) : "—"}`;
        labRoot.querySelector("#ciDateMeta").textContent = `最新期 ${lat.date.slice(0, 7)} · 环比 ${lat.zDelta !== null ? `${lat.zDelta > 0 ? "+" : ""}${lat.zDelta}σ` : "—"}`;
        labRoot.querySelector("#ciL12Val").innerHTML = `${formatNum(lat.l12Trillion, 2)}<span class="mv-card-unit">万亿元</span>`;
        labRoot.querySelector("#ciYoyMeta").textContent = `12M 滚动同比 ${lat.yoy > 0 ? "+" : ""}${formatNum(lat.yoy, 1)}%`;
        labRoot.querySelector("#ciAccelVal").innerHTML = `${lat.accel > 0 ? "+" : ""}${formatNum(lat.accel, 1)}<span class="mv-card-unit">pct</span>`;
      }
      const rVal = res.corr.r;
      labRoot.querySelector("#ciCorrVal").textContent = rVal !== null ? `r = ${rVal > 0 ? `+${rVal.toFixed(3)}` : rVal.toFixed(3)}` : "—";
      labRoot.querySelector("#ciCorrMeta").textContent = `平移 +${leadMonths}M · 重叠样本 N = ${res.corr.n} 月`;

      const cut = computeRangeCutoff(res.dates[res.dates.length - 1], range);
      const fD = [], fT = [], fImp = [], fTgt = [];
      for (let i = 0; i < res.dates.length; i++) {
        if (!cut || res.dates[i] >= cut) {
          fD.push(res.dates[i]); fT.push(res.timestamps[i]); fImp.push(res.impulseZ[i]); fTgt.push(res.target[i]);
        }
      }
      const impName = `中国信贷脉冲 Z (${leadMonths > 0 ? `领先+${leadMonths}M` : "同期"})`;
      labRoot.querySelector("#ciLegend").innerHTML = inlineLegendHtml([
        { color: "--mv-series-1", label: `${impName} (左轴 σ)` },
        { color: "--mv-series-2", label: `${tName} (右轴 ${tUnit})` },
      ]);

      renderTimeSeriesChart(labRoot.querySelector("#ciCanvas"), labRoot.querySelector("#ciTip"), {
        dates: fD,
        timestamps: fT,
        series: [
          { name: impName, values: fImp, unit: "σ", colorVar: "--mv-series-1", axis: "left", type: "area" },
          { name: tName, values: fTgt, unit: tUnit, colorVar: "--mv-series-2", axis: "right", type: "line" },
        ],
        refLines: [{ value: 0, label: "脉冲零轴 (0σ)", colorVar: "--mv-text-muted" }],
      });
    };

    labRoot.querySelector("#ciLeadSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lead]");
      if (!b) return;
      leadMonths = Number(b.dataset.lead);
      labRoot.querySelectorAll("#ciLeadSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      draw();
    });
    labRoot.querySelector("#ciRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cir]");
      if (!b) return;
      range = b.dataset.cir;
      labRoot.querySelectorAll("#ciRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      draw();
    });
    labRoot.querySelector("#selCiTarget").addEventListener("change", (e) => {
      targetId = e.target.value;
      draw();
    });

    draw();
    const obs = new ResizeObserver(() => draw());
    obs.observe(labRoot.querySelector("#ciWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 1.2: CN-US 3-PILLAR MACRO MOMENTUM COMPOSITE ====================
  const renderMomentumCompositeModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在并行加载中美 18 项三支柱景气指标…</p></div>`;
    const ids = [
      "cn_pmi_mfg", "cn_ind_yoy", "cn_export_yoy", "cn_retail_yoy",
      "cn_m1_yoy", "cn_m2_yoy", "cn_rmb_loan", "cn_ppi_yoy", "cn_cpi_yoy",
      "us_indpro_yoy", "us_retail_yoy", "us_payems_chg", "us_initial_claims",
      "us_nfci", "us_baa_spread", "us_m2_yoy", "us_core_pce_yoy", "us_core_cpi_yoy",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));
    const res = computeMacroMomentumComposite(sMap);
    let range = "10Y";

    const pillarCardHtml = (regionName, colorVar, list) => `
      <div class="mv-card">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0;font-size:15px"><i class="mv-legend-dot" style="background:var(${colorVar})"></i>${regionName}三支柱最新 Z-Score 拆解</h3>
          <span class="mv-muted">10Y 滚动标准化</span>
        </div>
        <div class="mv-pillar-grid">
          ${list
            .map((p) => {
              const cls = p.z >= 0.4 ? "mv-lamp-safe" : p.z <= -0.4 ? "mv-lamp-alert" : "mv-lamp-watch";
              const sign = p.z > 0 ? "+" : "";
              return `
                <div class="mv-pillar-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                    <strong style="font-size:12.5px">${p.name}</strong>
                    <span class="mv-badge ${cls} num">${p.z !== null ? `${sign}${p.z.toFixed(2)}σ` : "—"}</span>
                  </div>
                  <div class="mv-muted num" style="margin-top:6px">最新 ${p.latestYm} · 环比 ${p.delta !== null ? `${p.delta > 0 ? "+" : ""}${p.delta}σ` : "—"}</div>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>
    `;

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-3">
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">中国综合宏观动量 (Z-Score)</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px;color:var(--mv-series-1)">${res.latest.cnZ !== null ? `${res.latest.cnZ > 0 ? "+" : ""}${res.latest.cnZ.toFixed(2)}σ` : "—"}</div>
          <div class="mv-muted num">基准月 ${res.latest.cnYm} · 增长 / 信用 / 价格等权合成</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">美国综合宏观动量 (Z-Score)</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px;color:var(--mv-series-2)">${res.latest.usZ !== null ? `${res.latest.usZ > 0 ? "+" : ""}${res.latest.usZ.toFixed(2)}σ` : "—"}</div>
          <div class="mv-muted num">基准月 ${res.latest.usYm} · 增长 / 金融信用 / 通胀等权合成</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">中美 Z-Score 差值 (中 − 美)</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${res.latest.gap !== null ? `${res.latest.gap > 0 ? "+" : ""}${res.latest.gap.toFixed(2)}σ` : "—"}</div>
          <div class="mv-muted">中国综合 Z-Score 减去美国综合 Z-Score</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>中美三支柱宏观景气合成指数（10Y 滚动 Z-Score）</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="cycle_clock">原理</button>
            </div>
            ${inlineLegendHtml([
              { color: "--mv-series-1", label: "中国宏观景气合成 (σ)" },
              { color: "--mv-series-2", label: "美国宏观景气合成 (σ)" },
              { color: "--mv-recession", label: "NBER 衰退期" },
            ])}
          </div>
          <div class="mv-seg" id="mmRangeSeg">
            ${["5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-mmr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="mmWrap" style="height:310px">
          <canvas id="mmCanvas"></canvas>
          <div id="mmTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <div class="mv-scissors-grid" style="margin-bottom:14px">
        ${pillarCardHtml("中国", "--mv-series-1", res.pillars.cn)}
        ${pillarCardHtml("美国", "--mv-series-2", res.pillars.us)}
      </div>

      ${renderModelGuideCard("cycle_clock")}
    `;

    const draw = () => {
      const cut = computeRangeCutoff(res.dates[res.dates.length - 1], range);
      const fD = [], fT = [], fCn = [], fUs = [];
      for (let i = 0; i < res.dates.length; i++) {
        if (!cut || res.dates[i] >= cut) {
          fD.push(res.dates[i]); fT.push(res.timestamps[i]); fCn.push(res.cnSeries[i]); fUs.push(res.usSeries[i]);
        }
      }
      renderTimeSeriesChart(labRoot.querySelector("#mmCanvas"), labRoot.querySelector("#mmTip"), {
        dates: fD,
        timestamps: fT,
        series: [
          { name: "中国宏观景气合成", values: fCn, unit: "σ", colorVar: "--mv-series-1", axis: "left", type: "line" },
          { name: "美国宏观景气合成", values: fUs, unit: "σ", colorVar: "--mv-series-2", axis: "left", type: "line" },
        ],
        recessions: manifest.recessions_us || [],
        showRecessions: true,
        refLines: [{ value: 0, label: "10年历史均值 (0σ)", colorVar: "--mv-text-muted" }],
      });
    };

    labRoot.querySelector("#mmRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mmr]");
      if (!b) return;
      range = b.dataset.mmr;
      labRoot.querySelectorAll("#mmRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      draw();
    });
    draw();
    const obs = new ResizeObserver(() => draw());
    obs.observe(labRoot.querySelector("#mmWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 1.3: 20-YEAR EMPIRICAL MERRILL LYNCH CLOCK PLAYBOOK ====================
  const renderEmpiricalClockModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在统计近 20 年 11 项资产在四象限中的分组历史分布…</p></div>`;
    const ids = [
      "us_indpro_yoy", "us_cpi_yoy", "cn_pmi_mfg", "cn_cpi_yoy",
      "us_sp500", "us_nasdaq", "cn_csi300", "hk_hsi", "global_gold",
      "us_wti_crude", "global_brent",
      "global_copper", "us_dxy_broad", "us_10y_yield", "cn_10y_yield",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));

    let region = "US";

    const renderTable = () => {
      const pb = computeEmpiricalClockPlaybook(sMap, region);
      const curQObj = pb.quads.find((q) => q.id === pb.currentQuad);

      labRoot.innerHTML = `
        <section class="mv-card" style="margin-bottom:14px">
          <div class="mv-clock-head">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h2>20 年增长/通胀象限分组统计（${pb.totalMonths} 个月历史样本）</h2>
                <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_empirical_clock">原理</button>
              </div>
              <span class="mv-muted">最新基准月 <strong class="num">${pb.currentYm}</strong> 所属分组 <span class="mv-badge mv-badge-brand">${curQObj?.label || pb.currentQuad}</span>（高亮列）</span>
            </div>
            <div class="mv-seg" id="ecRegSeg">
              <button type="button" class="mv-seg-btn ${region === "US" ? "active" : ""}" data-ecreg="US">US · 美国周期视角</button>
              <button type="button" class="mv-seg-btn ${region === "CN" ? "active" : ""}" data-ecreg="CN">CN · 中国周期视角</button>
            </div>
          </div>

          <div class="mv-table-scroll">
            <table class="mv-table">
              <thead>
                <tr>
                  <th style="text-align:left">大类资产</th>
                  ${pb.quads
                    .map(
                      (q) =>
                        `<th class="mv-clock-matrix-cell ${q.id === pb.currentQuad ? "mv-clock-matrix-active" : ""}">` +
                        `<div>${q.label}${q.id === pb.currentQuad ? " [当前]" : ""}</div>` +
                        `<div class="mv-muted" style="font-size:10.5px;font-weight:500">${q.desc} (N=${pb.quadCounts[q.id]})</div>` +
                        `</th>`
                    )
                    .join("")}
                </tr>
              </thead>
              <tbody>
                ${pb.rows
                  .map(
                    (row) => `
                  <tr>
                    <td style="text-align:left"><strong>${row.name}</strong></td>
                    ${pb.quads
                      .map((q) => {
                        const cell = row.byQuad[q.id];
                        const isCur = q.id === pb.currentQuad;
                        if (cell.annRet === null) {
                          return `<td class="mv-clock-matrix-cell mv-muted ${isCur ? "mv-clock-matrix-active" : ""}">—</td>`;
                        }
                        const retCls = cell.annRet > 2 ? "mv-cell-pos" : cell.annRet < -2 ? "mv-cell-neg" : "";
                        return `
                          <td class="mv-clock-matrix-cell ${isCur ? "mv-clock-matrix-active" : ""}">
                            <div class="num ${retCls}" style="font-size:13.5px;font-weight:700">${cell.annRet > 0 ? "+" : ""}${cell.annRet.toFixed(1)}%</div>
                            <div class="mv-muted num" style="font-size:11px">正收益月占比 ${cell.winRate}% · 最小单月 ${cell.worstMonth.toFixed(1)}% · n=${cell.n}</div>
                          </td>
                        `;
                      })
                      .join("")}
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
          <p class="mv-muted" style="margin:10px 0 0;line-height:1.55">
            口径说明：表中年化均值为该象限月份月均涨跌幅 ×12，「正收益月占比」为该象限内月度收益 &gt;0 的比例，「最小单月」为该象限历史单月最低涨跌幅。美债 10Y 与中债 10Y 采用久期近似总回报公式（<code>−Δy × 8.5 + y/12</code> 与 <code>−Δy × 8.0 + y/12</code>）。
          </p>
        </section>

        ${renderModelGuideCard("model_empirical_clock")}
      `;

      labRoot.querySelector("#ecRegSeg").addEventListener("click", (e) => {
        const b = e.target.closest("[data-ecreg]");
        if (!b) return;
        region = b.dataset.ecreg;
        renderTable();
      });
    };

    renderTable();
  };

  // ==================== DESK 2.1: FED NET LIQUIDITY (WALCL - TGA - RRP) & TAYLOR RULE ====================
  const renderFedLiquidityModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载美联储资产负债表 (WALCL)、TGA、ON RRP 与泰勒规则引擎…</p></div>`;
    const coreIds = [
      "us_fed_assets", "us_core_pce_yoy", "us_unrate", "us_fed_funds",
      "us_initial_claims", "us_mortgage_30y", "us_nfci", "us_baa_spread",
      "us_10y3m_spread", "us_sp500", "us_nasdaq",
    ];
    const extraIds = ["us_tga", "us_on_rrp", "us_bank_reserves", "us_sofr", "us_5y5y_infl", "us_jolts_openings", "us_cc_delinq"];
    const [coreLoaded, extraLoaded] = await Promise.all([
      Promise.all(coreIds.map((id) => store.loadSeries(id))),
      Promise.all(extraIds.map((id) => store.loadSeries(id).catch(() => null))),
    ]);
    const sMap = new Map([
      ...coreIds.map((id, i) => [id, coreLoaded[i]]),
      ...extraIds.map((id, i) => [id, extraLoaded[i]]),
    ]);
    const eng = computeFedLiquidityEngine(sMap);

    let liqMode = eng.netLiquidity.available ? "netliq" : "walcl"; // netliq | walcl | reserves
    let eqTarget = "us_nasdaq";
    let range = "5Y";

    const nl = eng.netLiquidity;
    const rv = eng.reserves;

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-4">
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">美联储净流动性 (WALCL−TGA−RRP)</span>
            <span class="mv-badge ${eng.walcl.regime.cls}">${nl.available ? "实时计算" : eng.walcl.regime.label}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${nl.available ? formatNum(nl.latestTrillion, 2) : formatNum(eng.walcl.latestTrillion, 2)}<span class="mv-card-unit">万亿美元</span></div>
          <div class="mv-muted num">${nl.available ? `13周 ${nl.chg13w > 0 ? "+" : ""}${formatNum(nl.chg13w, 3)}T · 52周 ${nl.chg52w > 0 ? "+" : ""}${formatNum(nl.chg52w, 3)}T · TGA ${formatNum(nl.tgaLatest, 2)}T · RRP ${formatNum(nl.rrpLatest, 2)}T` : `WALCL 13周 ${eng.walcl.chg13w > 0 ? "+" : ""}${formatNum(eng.walcl.chg13w, 3)}T · 52周 ${eng.walcl.chg52w > 0 ? "+" : ""}${formatNum(eng.walcl.chg52w, 3)}T`}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">商业银行准备金 vs $3.0T 参考线</span>
            <span class="mv-badge ${rv.status.cls}">${rv.status.label}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${rv.available ? formatNum(rv.latestTrillion, 2) : "—"}<span class="mv-card-unit">万亿美元</span></div>
          <div class="mv-muted num">${rv.available ? `距 $3.0T ${rv.bufferTrillion >= 0 ? "+" : ""}${formatNum(rv.bufferTrillion, 2)}T · SOFR−EFFR ${eng.gauges.sofrEffrBp !== null ? `${eng.gauges.sofrEffrBp > 0 ? "+" : ""}${eng.gauges.sofrEffrBp}bp` : "—"}` : "待数据同步"}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">泰勒规则公式值 & 5Y5Y 预期</span>
            <span class="mv-badge mv-badge-brand num">${eng.taylor.stance}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(eng.taylor.latestTaylor, 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">EFFR ${formatNum(eng.taylor.latestFed, 2)}% · 5Y5Y 预期 ${eng.gauges.infl5y5y.value !== null ? `${formatNum(eng.gauges.infl5y5y.value, 2)}%` : "—"}</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">房贷 / JOLTS / 信用卡违约</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(eng.gauges.mortgage30y.value, 2)}<span class="mv-card-unit">% 房贷</span></div>
          <div class="mv-muted num">初请 ${formatNum(eng.gauges.initialClaims.avg4w, 1)}k · JOLTS ${eng.gauges.jolts.value !== null ? `${formatNum(eng.gauges.jolts.value / 1000, 2)}M` : "—"} · 违约 ${eng.gauges.ccDelinq.value !== null ? `${formatNum(eng.gauges.ccDelinq.value, 2)}%` : "—"}</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>美联储真实净流动性 vs 风险资产（标普 500 / 纳指）</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_fed_liquidity">原理</button>
            </div>
            <div id="fedEqLegend"></div>
          </div>
          <div class="mv-btn-group">
            <select id="selFedEq" class="mv-select" aria-label="右轴风险资产">
              <option value="us_nasdaq" selected>右轴：纳斯达克</option>
              <option value="us_sp500">右轴：标普 500</option>
            </select>
            <div class="mv-seg" id="fedRangeSeg">
              ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-fr="${r}">${r}</button>`).join("")}
            </div>
          </div>
        </div>
        <div class="mv-underline-tabs" id="fedLiqSeg" style="margin-bottom:10px">
          <button type="button" class="mv-utab ${liqMode === "netliq" ? "active" : ""}" data-fliq="netliq" ${nl.available ? "" : "disabled"}>真实净流动性 (WALCL−TGA−RRP)</button>
          <button type="button" class="mv-utab ${liqMode === "walcl" ? "active" : ""}" data-fliq="walcl">美联储总资产 WALCL</button>
          <button type="button" class="mv-utab ${liqMode === "reserves" ? "active" : ""}" data-fliq="reserves" ${rv.available ? "" : "disabled"}>商业银行准备金</button>
        </div>
        <div class="mv-chart-wrap" id="fedWalclWrap" style="height:295px">
          <canvas id="fedWalclCanvas"></canvas>
          <div id="fedWalclTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>透明泰勒规则理论利率 vs 实际联邦基金利率 (EFFR)</h2>
            ${inlineLegendHtml([
              { color: "--mv-series-2", label: "实际联邦基金利率 EFFR (%)" },
              { color: "--mv-series-1", label: "泰勒规则理论利率 (%)" },
            ])}
          </div>
          <span class="mv-muted num">公式：2.0 + CorePCE + 0.5×(CorePCE−2) − 1.0×(Unrate−4)</span>
        </div>
        <div class="mv-chart-wrap" id="fedTaylorWrap" style="height:260px">
          <canvas id="fedTaylorCanvas"></canvas>
          <div id="fedTaylorTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("model_fed_liquidity")}
    `;

    const drawAll = () => {
      const eqName = eqTarget === "us_nasdaq" ? "纳斯达克综合指数" : "标普 500 指数";
      let leftSeries = sMap.get("us_fed_assets");
      let leftLabel = "美联储总资产 WALCL";
      let refLines = [];
      if (liqMode === "netliq" && nl.available) {
        leftSeries = nl.series;
        leftLabel = "美联储净流动性 (WALCL−TGA−RRP)";
      } else if (liqMode === "reserves" && rv.available) {
        leftSeries = sMap.get("us_bank_reserves");
        leftLabel = "商业银行准备金 (WRBWFRBL)";
        refLines = [{ value: 3.0, label: "参考线 ($3.0T)", colorVar: "--mv-warn" }];
      }

      const aligned = alignSeriesWindow(leftSeries, sMap.get(eqTarget), range);
      labRoot.querySelector("#fedEqLegend").innerHTML = inlineLegendHtml([
        { color: "--mv-series-2", label: `${leftLabel} (左轴 万亿美元)` },
        { color: "--mv-series-1", label: `${eqName} (右轴 点)` },
      ]);
      renderTimeSeriesChart(labRoot.querySelector("#fedWalclCanvas"), labRoot.querySelector("#fedWalclTip"), {
        dates: aligned.dates,
        timestamps: aligned.timestamps,
        series: [
          { name: leftLabel, values: aligned.primary, unit: "万亿美元", colorVar: "--mv-series-2", axis: "left", type: "area" },
          { name: eqName, values: aligned.compare, unit: "点", colorVar: "--mv-series-1", axis: "right", type: "line" },
        ],
        recessions: manifest.recessions_us || [],
        showRecessions: true,
        refLines,
      });

      const cut = computeRangeCutoff(eng.taylor.latestDate, range === "3Y" ? "5Y" : range);
      const tD = [], tT = [], tFed = [], tTay = [];
      for (let i = 0; i < eng.taylor.dates.length; i++) {
        if (!cut || eng.taylor.dates[i] >= cut) {
          tD.push(eng.taylor.dates[i]); tT.push(eng.taylor.timestamps[i]);
          tFed.push(eng.taylor.fedVals[i]); tTay.push(eng.taylor.taylorVals[i]);
        }
      }
      renderTimeSeriesChart(labRoot.querySelector("#fedTaylorCanvas"), labRoot.querySelector("#fedTaylorTip"), {
        dates: tD,
        timestamps: tT,
        series: [
          { name: "实际 EFFR", values: tFed, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" },
          { name: "泰勒规则理论利率", values: tTay, unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
        ],
        recessions: manifest.recessions_us || [],
        showRecessions: true,
      });
    };

    labRoot.querySelector("#fedLiqSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fliq]");
      if (!b || b.disabled) return;
      liqMode = b.dataset.fliq;
      labRoot.querySelectorAll("#fedLiqSeg .mv-utab").forEach((x) => x.classList.toggle("active", x === b));
      requestAnimationFrame(() => syncGlidersIn(labRoot));
      drawAll();
    });
    labRoot.querySelector("#selFedEq").addEventListener("change", (e) => {
      eqTarget = e.target.value;
      drawAll();
    });
    labRoot.querySelector("#fedRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fr]");
      if (!b) return;
      range = b.dataset.fr;
      labRoot.querySelectorAll("#fedRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#fedWalclWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 2.2: FIVE CENTRAL BANKS & REAL RATES ====================
  const renderRealRateModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载五大央行政策利率与通胀序列…</p></div>`;
    const [effrS, usCoreS, usCpiS, cnLprS, cnCpiS, ecbS, boeS, bojS, wtiS] = await Promise.all([
      store.loadSeries("us_fed_funds"), store.loadSeries("us_core_cpi_yoy"),
      store.loadSeries("us_cpi_yoy"), store.loadSeries("cn_lpr_1y"),
      store.loadSeries("cn_cpi_yoy"), store.loadSeries("eu_ecb_rate"),
      store.loadSeries("uk_boe_rate"), store.loadSeries("jp_policy_rate"),
      store.loadSeries("us_wti_crude"),
    ]);

    const effrLast = store.getIndicatorMeta("us_fed_funds")?.latest_value;
    const usCoreLast = store.getIndicatorMeta("us_core_cpi_yoy")?.latest_value;
    const usCpiLast = store.getIndicatorMeta("us_cpi_yoy")?.latest_value;
    const cnLprLast = store.getIndicatorMeta("cn_lpr_1y")?.latest_value;
    const cnCpiLast = store.getIndicatorMeta("cn_cpi_yoy")?.latest_value;

    const usReal = effrLast - usCoreLast;
    const cnReal = cnLprLast - cnCpiLast;
    const stickyGap = usCoreLast - usCpiLast;
    const policySpread = effrLast - cnLprLast;

    let range = "10Y";
    let lowerMode = "cb";

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-4">
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">美国实际政策利率</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${usReal > 0 ? "+" : ""}${formatNum(usReal, 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">EFFR ${formatNum(effrLast)}% − 核心CPI ${formatNum(usCoreLast)}%</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">中国实际政策利率</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${cnReal > 0 ? "+" : ""}${formatNum(cnReal, 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">1Y LPR ${formatNum(cnLprLast)}% − 中国CPI ${formatNum(cnCpiLast)}%</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">美国通胀粘性差</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${stickyGap > 0 ? "+" : ""}${formatNum(stickyGap, 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">核心CPI − 整体CPI</div>
        </article>
        <article class="mv-card">
          <span class="mv-muted" style="font-weight:600">中美政策利差</span>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${policySpread > 0 ? "+" : ""}${formatNum(policySpread, 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">美国 EFFR − 中国 1Y LPR</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>中美实际政策利率走势对比（0% 零轴分界）</h2>
            ${inlineLegendHtml([{ color: "--mv-series-2", label: "美国实际政策利率 (%)" }, { color: "--mv-series-1", label: "中国实际政策利率 (%)" }])}
          </div>
          <div class="mv-seg" id="rrRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-rrr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="rrTopWrap" style="height:270px">
          <canvas id="rrTopCanvas"></canvas>
          <div id="rrTopTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2 id="rrLowerTitle">美 / 中 / 欧 / 英 / 日 五大央行名义政策利率周期</h2>
            <div id="rrLowerLegend"></div>
          </div>
          <div class="mv-seg" id="rrLowerSeg">
            <button type="button" class="mv-seg-btn active" data-lmode="cb">五大央行利率</button>
            <button type="button" class="mv-seg-btn" data-lmode="inflation">美国 CPI · 核心 · 油价</button>
          </div>
        </div>
        <div class="mv-chart-wrap" id="rrBotWrap" style="height:280px">
          <canvas id="rrBotCanvas"></canvas>
          <div id="rrBotTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("real_rate")}
    `;

    const buildMonthlyDiff = (sA, sB) => {
      const mA = new Map(resampleToMonthly(sA, { ffill: true }).map((x) => [x.ym, x.value]));
      const mB = new Map(resampleToMonthly(sB, { ffill: false }).map((x) => [x.ym, x.value]));
      const pts = [];
      for (const [ym, va] of [...mA.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
        if (mB.has(ym)) pts.push([`${ym}-01`, Number((va - mB.get(ym)).toFixed(3))]);
      }
      return { freq: "M", points: pts };
    };

    const usRealSeries = buildMonthlyDiff(effrS, usCoreS);
    const cnRealSeries = buildMonthlyDiff(cnLprS, cnCpiS);

    const drawAll = () => {
      const aTop = alignSeriesWindow(usRealSeries, cnRealSeries, range);
      renderTimeSeriesChart(labRoot.querySelector("#rrTopCanvas"), labRoot.querySelector("#rrTopTip"), {
        dates: aTop.dates, timestamps: aTop.timestamps,
        series: [
          { name: "美国实际政策利率", values: aTop.primary, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" },
          { name: "中国实际政策利率", values: aTop.compare, unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
        ],
        refLines: [{ value: 0, label: "实际利率零轴 (0%)", colorVar: "--mv-text-muted" }],
      });

      if (lowerMode === "cb") {
        labRoot.querySelector("#rrLowerTitle").textContent = "美 / 中 / 欧 / 英 / 日 五大央行名义政策利率周期";
        labRoot.querySelector("#rrLowerLegend").innerHTML = inlineLegendHtml([
          { color: "--mv-series-2", label: "美联储 EFFR" },
          { color: "--mv-series-1", label: "中国 1Y LPR" },
          { color: "--mv-series-4", label: "欧元区 ECB" },
          { color: "--mv-series-3", label: "英国 BOE" },
          { color: "#64748b", label: "日本 BOJ" },
        ]);
        const mUs = new Map(resampleToMonthly(effrS, { ffill: true }).map((x) => [x.ym, x.value]));
        const mCn = new Map(resampleToMonthly(cnLprS, { ffill: true }).map((x) => [x.ym, x.value]));
        const mEu = new Map(resampleToMonthly(ecbS, { ffill: true }).map((x) => [x.ym, x.value]));
        const mUk = new Map(resampleToMonthly(boeS, { ffill: true }).map((x) => [x.ym, x.value]));
        const mJp = new Map(resampleToMonthly(bojS, { ffill: true }).map((x) => [x.ym, x.value]));
        const allYms = [...new Set([...mUs.keys(), ...mCn.keys(), ...mEu.keys(), ...mUk.keys(), ...mJp.keys()])].sort();
        const cut = computeRangeCutoff(`${allYms[allYms.length - 1]}-01`, range);
        const fYms = allYms.filter((ym) => !cut || `${ym}-01` >= cut);
        const dates = fYms.map((ym) => `${ym}-01`);
        renderTimeSeriesChart(labRoot.querySelector("#rrBotCanvas"), labRoot.querySelector("#rrBotTip"), {
          dates, timestamps: dates.map(parseIsoDate),
          series: [
            { name: "美联储 EFFR", values: fYms.map((y) => mUs.get(y) ?? null), unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" },
            { name: "中国 1Y LPR", values: fYms.map((y) => mCn.get(y) ?? null), unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
            { name: "欧元区 ECB", values: fYms.map((y) => mEu.get(y) ?? null), unit: "%", colorVar: "--mv-series-4", axis: "left", type: "line" },
            { name: "英国 BOE", values: fYms.map((y) => mUk.get(y) ?? null), unit: "%", colorVar: "--mv-series-3", axis: "left", type: "line" },
            { name: "日本 BOJ", values: fYms.map((y) => mJp.get(y) ?? null), unit: "%", color: "#64748b", axis: "left", type: "line" },
          ],
          refLines: [{ value: 0, label: "零利率线 (0%)", colorVar: "--mv-text-muted" }],
        });
      } else {
        labRoot.querySelector("#rrLowerTitle").textContent = "美国整体 CPI · 核心 CPI 与 WTI 原油传导";
        labRoot.querySelector("#rrLowerLegend").innerHTML = inlineLegendHtml([
          { color: "--mv-series-1", label: "美国 CPI 同比 (左轴 %)" },
          { color: "--mv-series-2", label: "美国核心 CPI (左轴 %)" },
          { color: "--mv-series-3", label: "WTI 原油 (右轴 美元/桶)" },
        ]);
        const mCpi = new Map(resampleToMonthly(usCpiS).map((x) => [x.ym, x.value]));
        const mCore = new Map(resampleToMonthly(usCoreS).map((x) => [x.ym, x.value]));
        const mWti = new Map(resampleToMonthly(wtiS).map((x) => [x.ym, x.value]));
        const allYms = [...new Set([...mCpi.keys(), ...mCore.keys(), ...mWti.keys()])].sort();
        const cut = computeRangeCutoff(`${allYms[allYms.length - 1]}-01`, range);
        const fYms = allYms.filter((ym) => !cut || `${ym}-01` >= cut);
        const dates = fYms.map((ym) => `${ym}-01`);
        renderTimeSeriesChart(labRoot.querySelector("#rrBotCanvas"), labRoot.querySelector("#rrBotTip"), {
          dates, timestamps: dates.map(parseIsoDate),
          series: [
            { name: "美国 CPI 同比", values: fYms.map((y) => mCpi.get(y) ?? null), unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
            { name: "美国核心 CPI", values: fYms.map((y) => mCore.get(y) ?? null), unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" },
            { name: "WTI 原油", values: fYms.map((y) => mWti.get(y) ?? null), unit: "美元/桶", colorVar: "--mv-series-3", axis: "right", type: "area" },
          ],
          refLines: [{ value: 2.0, label: "美联储目标 (2.0%)", colorVar: "--mv-text-muted" }],
        });
      }
    };

    labRoot.querySelector("#rrRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-rrr]");
      if (!b) return;
      range = b.dataset.rrr;
      labRoot.querySelectorAll("#rrRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.querySelector("#rrLowerSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lmode]");
      if (!b) return;
      lowerMode = b.dataset.lmode;
      labRoot.querySelectorAll("#rrLowerSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#rrTopWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 2.3: US & CHINA YIELD CURVE & TIPS ANATOMY ====================
  const renderYieldCurveModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载美中收益率曲线与 10Y-3M / TIPS 真实利率…</p></div>`;
    const ids = [
      "us_fed_funds", "us_2y_yield", "us_10y_yield", "us_30y_yield",
      "cn_shibor_on", "cn_2y_yield", "cn_10y_yield", "cn_30y_yield",
      "us_10y3m_spread", "us_real_10y_tips", "us_breakeven_10y",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));

    const latestDateUs = store.getIndicatorMeta("us_10y_yield")?.latest_date || "2026-12-01";
    const date1yAgo = computeRangeCutoff(latestDateUs, "1Y");
    const date3yAgo = computeRangeCutoff(latestDateUs, "3Y");

    const usNow = [getValueAtOrBefore(sMap.get("us_fed_funds")), getValueAtOrBefore(sMap.get("us_2y_yield")), getValueAtOrBefore(sMap.get("us_10y_yield")), getValueAtOrBefore(sMap.get("us_30y_yield"))];
    const us1y = [getValueAtOrBefore(sMap.get("us_fed_funds"), date1yAgo), getValueAtOrBefore(sMap.get("us_2y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("us_10y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("us_30y_yield"), date1yAgo)];
    const us3y = [getValueAtOrBefore(sMap.get("us_fed_funds"), date3yAgo), getValueAtOrBefore(sMap.get("us_2y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("us_10y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("us_30y_yield"), date3yAgo)];

    const cnNow = [getValueAtOrBefore(sMap.get("cn_shibor_on")), getValueAtOrBefore(sMap.get("cn_2y_yield")), getValueAtOrBefore(sMap.get("cn_10y_yield")), getValueAtOrBefore(sMap.get("cn_30y_yield"))];
    const cn1y = [getValueAtOrBefore(sMap.get("cn_shibor_on"), date1yAgo), getValueAtOrBefore(sMap.get("cn_2y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("cn_10y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("cn_30y_yield"), date1yAgo)];
    const cn3y = [getValueAtOrBefore(sMap.get("cn_shibor_on"), date3yAgo), getValueAtOrBefore(sMap.get("cn_2y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("cn_10y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("cn_30y_yield"), date3yAgo)];

    const usDiag = diagnoseCurveShape(usNow[0], usNow[1], usNow[2]);
    const cnDiag = diagnoseCurveShape(cnNow[0], cnNow[1], cnNow[2]);

    let show1y = true;
    let show3y = false;
    let tipsRange = "5Y";

    labRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>美中完整国债收益率曲线快照（O/N · 2Y · 10Y · 30Y）</h2>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px">
              <span class="mv-badge ${usDiag.cls}">美债利差：${usDiag.label}</span>
              <span class="mv-badge ${cnDiag.cls}">中债利差：${cnDiag.label}</span>
              <div id="ycLegend"></div>
            </div>
          </div>
          <div class="mv-btn-group">
            <label class="mv-btn mv-btn-sm" style="cursor:pointer"><input id="chkYc1y" type="checkbox" checked style="margin:0" /> 叠加 1 年前</label>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer"><input id="chkYc3y" type="checkbox" style="margin:0" /> 叠加 3 年前</label>
          </div>
        </div>
        <div class="mv-chart-wrap" id="ycWrap" style="height:290px">
          <canvas id="ycCanvas"></canvas>
          <div id="ycTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>美债 10Y 利率解剖：TIPS 实际利率 vs 盈亏平衡通胀预期</h2>
            ${inlineLegendHtml([
              { color: "--mv-series-2", label: "10Y TIPS 实际利率 (%)" },
              { color: "--mv-series-1", label: "10Y 盈亏平衡通胀预期 (%)" },
            ])}
          </div>
          <div class="mv-seg" id="tipsRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === tipsRange ? "active" : ""}" data-tr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="tipsWrap" style="height:260px">
          <canvas id="tipsCanvas"></canvas>
          <div id="tipsTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("stress_curve")}
    `;

    const drawYieldCurve = () => {
      const usCol = cssVar("--mv-series-2", "#1d4ed8");
      const cnCol = cssVar("--mv-series-1", "#c2410c");
      const curves = [
        { name: "美国最新曲线", values: usNow, color: usCol, dash: null },
        { name: "中国最新曲线", values: cnNow, color: cnCol, dash: null },
      ];
      if (show1y) {
        curves.push({ name: `美国 1 年前 (${date1yAgo.slice(0, 7)})`, values: us1y, color: usCol, dash: [6, 4] });
        curves.push({ name: `中国 1 年前 (${date1yAgo.slice(0, 7)})`, values: cn1y, color: cnCol, dash: [6, 4] });
      }
      if (show3y) {
        curves.push({ name: `美国 3 年前 (${date3yAgo.slice(0, 7)})`, values: us3y, color: usCol, dash: [2, 3] });
        curves.push({ name: `中国 3 年前 (${date3yAgo.slice(0, 7)})`, values: cn3y, color: cnCol, dash: [2, 3] });
      }
      labRoot.querySelector("#ycLegend").innerHTML = inlineLegendHtml([
        { color: "--mv-series-2", label: "美债曲线" },
        { color: "--mv-series-1", label: "中债曲线" },
      ]);
      renderYieldCurveChart(labRoot.querySelector("#ycCanvas"), labRoot.querySelector("#ycTip"), {
        tenors: ["隔夜利率", "2年期", "10年期", "30年期"],
        curves,
      });
    };

    const drawTips = () => {
      const aligned = alignSeriesWindow(sMap.get("us_real_10y_tips"), sMap.get("us_breakeven_10y"), tipsRange);
      renderTimeSeriesChart(labRoot.querySelector("#tipsCanvas"), labRoot.querySelector("#tipsTip"), {
        dates: aligned.dates,
        timestamps: aligned.timestamps,
        series: [
          { name: "10Y TIPS 实际利率", values: aligned.primary, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "area" },
          { name: "10Y 盈亏平衡通胀预期", values: aligned.compare, unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
        ],
        refLines: [{ value: 2.0, label: "通胀目标锚 (2.0%)", colorVar: "--mv-text-muted" }],
      });
    };

    labRoot.querySelector("#chkYc1y").addEventListener("change", (e) => { show1y = e.target.checked; drawYieldCurve(); });
    labRoot.querySelector("#chkYc3y").addEventListener("change", (e) => { show3y = e.target.checked; drawYieldCurve(); });
    labRoot.querySelector("#tipsRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tr]");
      if (!b) return;
      tipsRange = b.dataset.tr;
      labRoot.querySelectorAll("#tipsRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawTips();
    });

    drawYieldCurve();
    drawTips();
    const obs = new ResizeObserver(() => { drawYieldCurve(); drawTips(); });
    obs.observe(labRoot.querySelector("#ycWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 3.1: RECESSION RADAR ====================
  const renderRecessionModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在计算萨姆规则与美债期限利差…</p></div>`;
    const [unrateS, spreadS, payemsS] = await Promise.all([
      store.loadSeries("us_unrate"),
      store.loadSeries("us_10y2y_spread"),
      store.loadSeries("us_payems_chg"),
    ]);

    const sahm = computeSahmRule(unrateS);
    const spreadPts = spreadS.points || [];
    const latestSpread = spreadPts.length ? spreadPts[spreadPts.length - 1] : ["—", null];
    const recent3yCutoff = computeRangeCutoff(latestSpread[0], "3Y");
    const min24mSpread = Math.min(...spreadPts.filter(([d]) => !recent3yCutoff || d >= recent3yCutoff).map(([, v]) => v));

    const payPts = payemsS.points || [];
    const latestPay = payPts.length ? payPts[payPts.length - 1] : ["—", null];
    const pay3mAvg =
      payPts.length >= 3
        ? (payPts[payPts.length - 1][1] + payPts[payPts.length - 2][1] + payPts[payPts.length - 3][1]) / 3
        : latestPay[1];

    const sLatest = sahm.latest || { sahm: 0, unrate: 0, date: "—", status: "safe" };
    const stText = sLatest.sahm >= 0.5 ? "≥ 0.50%" : "< 0.50%";
    const dist = Number((sLatest.sahm - 0.5).toFixed(2));
    let range = "20Y";

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-3">
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">萨姆规则指标 (Sahm Rule)</span>
            <span class="mv-badge mv-badge-brand">${stText}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(sLatest.sahm, 2)}<span class="mv-card-unit">pct</span></div>
          <div class="mv-muted num">最新失业率 ${formatNum(sLatest.unrate)}% (${sLatest.date}) · 与 0.50% 差值 ${dist >= 0 ? `+${dist.toFixed(2)}` : dist.toFixed(2)}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">美债 10Y−2Y 期限利差</span>
            <span class="mv-badge mv-badge-brand">${latestSpread[1] < 0 ? "< 0%" : "≥ 0%"}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(latestSpread[1], 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">截止 ${latestSpread[0]} · 近 3 年最低 ${Number.isFinite(min24mSpread) ? `${formatNum(min24mSpread, 2)}%` : "—"}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">美国非农就业（3 月均值）</span>
            <span class="mv-badge">${pay3mAvg < 100 ? "< 100k" : "≥ 100k"}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(pay3mAvg, 1)}<span class="mv-card-unit">千人/月</span></div>
          <div class="mv-muted num">最新单月 ${formatNum(latestPay[1], 1)} 千人 (${latestPay[0]})</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>萨姆规则数值序列与 NBER 衰退区间标注</h2>
            ${inlineLegendHtml([{ color: "--mv-series-1", label: "萨姆规则指标 (pct)" }, { color: "--mv-recession", label: "NBER 衰退期" }])}
          </div>
          <div class="mv-seg" id="recRangeSeg">
            ${["5Y", "10Y", "20Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-rr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="sahmWrap" style="height:260px">
          <canvas id="sahmCanvas"></canvas>
          <div id="sahmTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>美债 10Y−2Y 期限利差走势（0% 零轴）</h2>
            ${inlineLegendHtml([{ color: "--mv-series-2", label: "美债 10Y-2Y 利差 (%)" }, { color: "--mv-recession", label: "NBER 衰退期" }])}
          </div>
          <button type="button" class="mv-btn mv-btn-sm" id="btnRecToExp">去数据浏览器细看 →</button>
        </div>
        <div class="mv-chart-wrap" id="spreadWrap" style="height:250px">
          <canvas id="spreadCanvas"></canvas>
          <div id="spreadTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("recession_radar")}
    `;

    const drawCharts = () => {
      const cutS = computeRangeCutoff(sLatest.date, range);
      const sDates = [], sTs = [], sVals = [];
      for (let i = 0; i < sahm.dates.length; i++) {
        if (!cutS || sahm.dates[i] >= cutS) {
          sDates.push(sahm.dates[i]); sTs.push(sahm.timestamps[i]); sVals.push(sahm.sahm[i]);
        }
      }
      renderTimeSeriesChart(labRoot.querySelector("#sahmCanvas"), labRoot.querySelector("#sahmTip"), {
        dates: sDates, timestamps: sTs,
        series: [{ name: "萨姆规则指标", values: sVals, unit: "pct", colorVar: "--mv-series-1", axis: "left", type: "area" }],
        recessions: manifest.recessions_us || [], showRecessions: true,
        refLines: [{ value: 0.5, label: "参考阈值 (0.50%)", colorVar: "--mv-up" }],
      });

      const alignedSp = alignSeriesWindow(spreadS, null, range);
      renderTimeSeriesChart(labRoot.querySelector("#spreadCanvas"), labRoot.querySelector("#spreadTip"), {
        dates: alignedSp.dates, timestamps: alignedSp.timestamps,
        series: [{ name: "美债 10Y-2Y 利差", values: alignedSp.primary, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" }],
        recessions: manifest.recessions_us || [], showRecessions: true,
        refLines: [{ value: 0, label: "零轴 (0.0%)", colorVar: "--mv-warn" }],
      });
    };

    labRoot.querySelector("#recRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-rr]");
      if (!b) return;
      range = b.dataset.rr;
      labRoot.querySelectorAll("#recRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawCharts();
    });
    labRoot.querySelector("#btnRecToExp").addEventListener("click", () =>
      ctx.navigate("explorer", { id: "us_10y2y_spread", cmp: "us_unrate", mode: "dual", range: "10Y" })
    );

    drawCharts();
    const obs = new ResizeObserver(() => drawCharts());
    obs.observe(labRoot.querySelector("#sahmWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 3.2: 6-FACTOR GLOBAL FINANCIAL STRESS ====================
  const renderFinancialStressModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载 6 维全球金融压力因子（含 NFCI 与 73 年 Baa 利差）…</p></div>`;
    const ids = ["us_vix", "us_hy_oas", "us_dxy_broad", "us_real_10y_tips", "us_nfci", "us_baa_spread"];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));

    const stress = computeFinancialStressIndex(sMap);
    const stLatest = stress.latest || { score: 50, date: "—", factorCount: 6, regime: { label: "35–60 区间", cls: "mv-badge-brand" } };
    let stressRange = "10Y";

    labRoot.innerHTML = `
      <div class="mv-stress-top-grid">
        <article class="mv-card" style="display:flex;flex-direction:column;justify-content:center">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">6 因子综合分值 (0–100)</span>
            <span class="mv-badge ${stLatest.regime.cls}">${stLatest.regime.label}</span>
          </div>
          <div class="mv-kpi-val num" style="font-size:38px;margin:8px 0 4px">${stLatest.score}<span class="mv-card-unit">/ 100</span></div>
          <div class="mv-pct-track" style="margin:6px 0"><span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, stLatest.score))}%"></span></div>
          <div class="mv-muted num">截止 ${stLatest.date} · 当前基于 ${stLatest.factorCount} 维风险因子等权合成</div>
          <div class="mv-muted" style="margin-top:6px;line-height:1.5;color:var(--mv-text-2)">${stress.driverSummary}</div>
        </article>

        <div class="mv-lab-kpi-grid mv-lab-kpi-3 mv-stress-factors" style="margin-bottom:0">
          ${stress.factors
            .map(
              (f) => `
            <article class="mv-card" style="padding:12px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                <strong style="font-size:12.5px">${f.name}</strong>
                <span class="mv-badge num">${f.scoreBadge}</span>
              </div>
              <div class="mv-card-val num" style="font-size:19px;margin:5px 0">${formatNum(f.latestValue)}<span class="mv-card-unit">${f.unit}</span></div>
              <div class="mv-pct-track"><span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, f.score ?? 50))}%"></span></div>
              <div class="mv-muted num" style="margin-top:4px">权重 ${f.weight}% · ${f.scaleNote}</div>
            </article>`
            )
            .join("")}
        </div>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>6 因子全球金融压力指数历史演变（0–100）</h2>
            ${inlineLegendHtml([{ color: "--mv-series-1", label: "6 维综合金融压力指数 (0-100)" }, { color: "--mv-recession", label: "NBER 衰退期" }])}
          </div>
          <div class="mv-seg" id="stRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === stressRange ? "active" : ""}" data-str="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="stWrap" style="height:280px">
          <canvas id="stCanvas"></canvas>
          <div id="stTip" class="mv-tooltip hidden"></div>
        </div>
        <p class="mv-muted" style="margin:8px 0 0">口径说明：高收益债利差（HY OAS）采用 30 年长期信用绝对刻度（4.5%→50 分），芝加哥联储 NFCI 采用官方均值刻度（0.0→50 分），其余 4 因子（含 73 年穆迪 Baa 企业债利差）采用全历史百分位，6 因子等权合成。</p>
      </section>

      ${renderModelGuideCard("stress_curve")}
    `;

    const drawStressHistory = () => {
      const cut = computeRangeCutoff(stLatest.date, stressRange);
      const sD = [], sT = [], sV = [];
      for (let i = 0; i < stress.dates.length; i++) {
        if (!cut || stress.dates[i] >= cut) {
          sD.push(stress.dates[i]); sT.push(stress.timestamps[i]); sV.push(stress.values[i]);
        }
      }
      renderTimeSeriesChart(labRoot.querySelector("#stCanvas"), labRoot.querySelector("#stTip"), {
        dates: sD, timestamps: sT,
        series: [{ name: "6因子金融压力指数", values: sV, unit: "分", colorVar: "--mv-series-1", axis: "left", type: "area" }],
        recessions: manifest.recessions_us || [], showRecessions: true,
        refLines: [
          { value: 60, label: "参考线 (60)", colorVar: "--mv-warn" },
          { value: 80, label: "参考线 (80)", colorVar: "--mv-up" },
        ],
      });
    };

    labRoot.querySelector("#stRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-str]");
      if (!b) return;
      stressRange = b.dataset.str;
      labRoot.querySelectorAll("#stRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawStressHistory();
    });

    drawStressHistory();
    const obs = new ResizeObserver(() => drawStressHistory());
    obs.observe(labRoot.querySelector("#stWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 3.3: CHINA 3 SCISSORS ====================
  const renderScissorsModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载中国三大宏观剪刀差序列…</p></div>`;
    const [m1S, m2S, cpiS, ppiS, cn10S, cn2S, us10S, fxS] = await Promise.all([
      store.loadSeries("cn_m1_yoy"), store.loadSeries("cn_m2_yoy"),
      store.loadSeries("cn_cpi_yoy"), store.loadSeries("cn_ppi_yoy"),
      store.loadSeries("cn_10y_yield"), store.loadSeries("cn_2y_yield"),
      store.loadSeries("us_10y_yield"), store.loadSeries("us_usdcny"),
    ]);

    let range = "5Y";

    labRoot.innerHTML = `
      <div class="mv-radar-toolbar">
        <div>
          <h2 style="margin:0;font-size:17px">中国三组核心差值数据面板</h2>
          <span class="mv-muted">并列展示 M1−M2、CPI−PPI 及中美 10Y 利差与美元兑人民币的时间序列</span>
        </div>
        <div class="mv-seg" id="scRangeSeg">
          ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-sr="${r}">${r}</button>`).join("")}
        </div>
      </div>

      <div class="mv-scissors-grid">
        <section class="mv-card">
          <div class="mv-clock-head">
            <div>
              <h2>1. M1 − M2 同比差值</h2>
              <span id="sc1Meta" class="mv-muted num">—</span>
            </div>
            <div class="mv-btn-group">
              <span id="sc1Badge" class="mv-badge">—</span>
              <button type="button" class="mv-btn mv-btn-sm" data-scjump="m1m2">细看 →</button>
            </div>
          </div>
          <div class="mv-chart-wrap" id="sc1Wrap" style="height:240px">
            <canvas id="sc1Canvas"></canvas>
            <div id="sc1Tip" class="mv-tooltip hidden"></div>
          </div>
        </section>

        <section class="mv-card">
          <div class="mv-clock-head">
            <div>
              <h2>2. CPI − PPI 同比差值</h2>
              <span id="sc2Meta" class="mv-muted num">—</span>
            </div>
            <div class="mv-btn-group">
              <span id="sc2Badge" class="mv-badge">—</span>
              <button type="button" class="mv-btn mv-btn-sm" data-scjump="cpippi">细看 →</button>
            </div>
          </div>
          <div class="mv-chart-wrap" id="sc2Wrap" style="height:240px">
            <canvas id="sc2Canvas"></canvas>
            <div id="sc2Tip" class="mv-tooltip hidden"></div>
          </div>
        </section>

        <section class="mv-card" style="grid-column:1 / -1">
          <div class="mv-clock-head">
            <div>
              <h2>3. 中美 10Y 利差（左轴）vs 美元兑人民币汇率（右轴）</h2>
              <span id="sc3Meta" class="mv-muted num">—</span>
              ${inlineLegendHtml([{ color: "--mv-series-2", label: "中美 10Y 利差 (左轴 %)" }, { color: "--mv-series-1", label: "美元兑人民币 (右轴 CNY/USD)" }])}
            </div>
            <div class="mv-btn-group">
              <span id="sc3Badge" class="mv-badge mv-badge-brand num">—</span>
              <button type="button" class="mv-btn mv-btn-sm" data-scjump="cnus">细看 →</button>
            </div>
          </div>
          <div class="mv-chart-wrap" id="sc3Wrap" style="height:270px">
            <canvas id="sc3Canvas"></canvas>
            <div id="sc3Tip" class="mv-tooltip hidden"></div>
          </div>
        </section>
      </div>

      ${renderModelGuideCard("cn_scissors")}
    `;

    const drawAll = () => {
      const a1 = alignSeriesWindow(m1S, m2S, range);
      const d1 = computeDerivedSeries(a1, "spread");
      const valid1 = d1.filter((v) => v !== null);
      const last1 = valid1.length ? valid1[valid1.length - 1] : null;
      labRoot.querySelector("#sc1Meta").textContent = `最新差值 ${formatNum(last1)}% · M1 ${formatNum(store.getIndicatorMeta("cn_m1_yoy")?.latest_value)}% / M2 ${formatNum(store.getIndicatorMeta("cn_m2_yoy")?.latest_value)}%`;
      const b1 = labRoot.querySelector("#sc1Badge");
      b1.textContent = last1 >= 0 ? "差值 ≥ 0" : "差值 < 0";
      b1.className = "mv-badge mv-badge-brand";
      renderTimeSeriesChart(labRoot.querySelector("#sc1Canvas"), labRoot.querySelector("#sc1Tip"), {
        dates: a1.dates, timestamps: a1.timestamps,
        series: [{ name: "M1 − M2 差值", values: d1, unit: "%", colorVar: "--mv-series-1", axis: "left", type: "area" }],
        refLines: [{ value: 0, label: "零轴 (0%)", colorVar: "--mv-text-muted" }],
      });

      const a2 = alignSeriesWindow(cpiS, ppiS, range);
      const d2 = computeDerivedSeries(a2, "spread");
      const valid2 = d2.filter((v) => v !== null);
      const last2 = valid2.length ? valid2[valid2.length - 1] : null;
      labRoot.querySelector("#sc2Meta").textContent = `最新差值 ${formatNum(last2)}% · CPI ${formatNum(store.getIndicatorMeta("cn_cpi_yoy")?.latest_value)}% / PPI ${formatNum(store.getIndicatorMeta("cn_ppi_yoy")?.latest_value)}%`;
      const b2 = labRoot.querySelector("#sc2Badge");
      b2.textContent = last2 >= 0 ? "差值 ≥ 0" : "差值 < 0";
      b2.className = "mv-badge mv-badge-brand";
      renderTimeSeriesChart(labRoot.querySelector("#sc2Canvas"), labRoot.querySelector("#sc2Tip"), {
        dates: a2.dates, timestamps: a2.timestamps,
        series: [{ name: "CPI − PPI 差值", values: d2, unit: "%", colorVar: "--mv-series-3", axis: "left", type: "area" }],
        refLines: [{ value: 0, label: "零轴 (0%)", colorVar: "--mv-text-muted" }],
      });

      const aSpread = alignSeriesWindow(cn10S, us10S, range);
      const spreadVals = computeDerivedSeries(aSpread, "spread");
      const spreadSeries = { freq: "D", points: aSpread.dates.map((d, i) => [d, spreadVals[i]]).filter((p) => p[1] !== null) };
      const a3 = alignSeriesWindow(spreadSeries, fxS, range);
      const corr = computePearson(a3.primary, a3.compare);
      const lastSp = spreadSeries.points.length ? spreadSeries.points[spreadSeries.points.length - 1][1] : null;
      const cn10Last = store.getIndicatorMeta("cn_10y_yield")?.latest_value;
      const cn2Last = store.getIndicatorMeta("cn_2y_yield")?.latest_value;
      const cnTerm = cn10Last !== undefined && cn2Last !== undefined ? cn10Last - cn2Last : null;
      labRoot.querySelector("#sc3Meta").textContent = `中美 10Y 利差 ${formatNum(lastSp)}% · 中国 10Y−2Y 期限利差 ${formatNum(cnTerm)}%`;
      labRoot.querySelector("#sc3Badge").textContent = corr.r !== null ? `窗口相关 r = ${corr.r}` : "样本不足";

      renderTimeSeriesChart(labRoot.querySelector("#sc3Canvas"), labRoot.querySelector("#sc3Tip"), {
        dates: a3.dates, timestamps: a3.timestamps,
        series: [
          { name: "中美 10Y 利差", values: a3.primary, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" },
          { name: "美元兑人民币", values: a3.compare, unit: "CNY/USD", colorVar: "--mv-series-1", axis: "right", type: "line" },
        ],
        refLines: [{ value: 0, label: "平价零轴 (0%)", colorVar: "--mv-text-muted" }],
      });
    };

    labRoot.querySelector("#scRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sr]");
      if (!b) return;
      range = b.dataset.sr;
      labRoot.querySelectorAll("#scRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.querySelectorAll("[data-scjump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.scjump;
        if (k === "m1m2") ctx.navigate("explorer", { id: "cn_m1_yoy", cmp: "cn_m2_yoy", mode: "spread", range });
        else if (k === "cpippi") ctx.navigate("explorer", { id: "cn_cpi_yoy", cmp: "cn_ppi_yoy", mode: "spread", range });
        else ctx.navigate("explorer", { id: "cn_10y_yield", cmp: "us_10y_yield", mode: "spread", range });
      });
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#sc3Wrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 4.1: INTERACTIVE MACRO SHOCK SIMULATOR (OLS) ====================
  const renderShockSimulatorModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在对近 20 年月度序列运行多因子 OLS 滞后回归…</p></div>`;
    const ids = [
      "us_fed_funds", "us_wti_crude", "cn_rmb_loan", "us_vix",
      "us_sp500", "us_nasdaq", "global_copper", "us_10y_yield", "us_usdcny", "us_cpi_yoy",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));

    const shocks = { fedBp: 100, oilPct: 25, creditSigma: 0.0, vixPts: 8 };

    labRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>交互式宏观冲击传导与情景模拟器（20Y 实证 OLS）</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_shock_simulator">原理</button>
            </div>
            <span class="mv-muted">自动择优滞后阶 L∈[0,6] 月 · 拖动滑块或点击经典情景实时测算 6 大资产 ±1 SE 响应</span>
          </div>
          <button type="button" id="btnShockReset" class="mv-btn mv-btn-sm">↺ 归零重置</button>
        </div>

        <div class="mv-preset-bar" id="shockScenarioBar" style="margin-bottom:14px">
          <span class="mv-muted" style="font-weight:600">预设参数组合：</span>
          ${SHOCK_SCENARIOS.map((s) => `<button type="button" class="mv-preset-chip" data-scn="${s.key}">${s.label}</button>`).join("")}
        </div>

        <div class="mv-shock-layout">
          <div style="display:flex;flex-direction:column;gap:9px">
            <div class="mv-slider-row">
              <div style="display:flex;justify-content:space-between;font-size:12.5px">
                <strong>① 美联储政策利率变动</strong>
                <strong id="lblFedBp" class="num">+100 bp</strong>
              </div>
              <input id="slFedBp" type="range" min="-200" max="200" step="25" value="${shocks.fedBp}" />
              <div class="mv-muted" style="font-size:11px">范围：−200bp ← 0 → +200bp</div>
            </div>
            <div class="mv-slider-row">
              <div style="display:flex;justify-content:space-between;font-size:12.5px">
                <strong>② WTI 原油价格变动</strong>
                <strong id="lblOilPct" class="num">+25%</strong>
              </div>
              <input id="slOilPct" type="range" min="-40" max="60" step="5" value="${shocks.oilPct}" />
              <div class="mv-muted" style="font-size:11px">范围：−40% ← 0 → +60%</div>
            </div>
            <div class="mv-slider-row">
              <div style="display:flex;justify-content:space-between;font-size:12.5px">
                <strong>③ 中国信贷脉冲变动</strong>
                <strong id="lblCredit" class="num">0.0σ</strong>
              </div>
              <input id="slCredit" type="range" min="-2.0" max="2.0" step="0.25" value="${shocks.creditSigma}" />
              <div class="mv-muted" style="font-size:11px">范围：−2.0σ ← 0 → +2.0σ</div>
            </div>
            <div class="mv-slider-row">
              <div style="display:flex;justify-content:space-between;font-size:12.5px">
                <strong>④ CBOE VIX 变动</strong>
                <strong id="lblVix" class="num">+8 点</strong>
              </div>
              <input id="slVix" type="range" min="-15" max="25" step="1" value="${shocks.vixPts}" />
              <div class="mv-muted" style="font-size:11px">范围：−15 点 ← 0 → +25 点</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="mv-quad-box" style="padding:12px 14px">
              <strong style="margin-bottom:8px">线性 OLS 估计值与 ±1 SE 区间</strong>
              <div id="shockBars" class="mv-shock-bars"></div>
            </div>
            <div class="mv-dag-wrap" id="shockDagWrap"></div>
          </div>
        </div>

        <div class="mv-banner mv-banner-warn" style="border-radius:10px;font-size:12px">
          <strong>统计口径说明：</strong>以上数值基于近 20 年月度序列的单变量 OLS 滞后回归（L∈[0,6] 取 R² 最大阶）线性叠加，不含非线性冲击或因子间高阶交互项。
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <h3 style="margin:0 0 8px;font-size:15px">实证 OLS 传导边明细（高解释力边 Top 12）</h3>
        <div class="mv-table-scroll">
          <table class="mv-table">
            <thead><tr><th style="text-align:left">冲击因子 → 目标资产</th><th>实证 Beta</th><th>最优滞后 L</th><th>R²</th><th>样本 N</th><th>当前贡献</th></tr></thead>
            <tbody id="shockEdgeBody"></tbody>
          </table>
        </div>
      </section>

      ${renderModelGuideCard("model_shock_simulator")}
    `;

    const buildDagSvg = (res) => {
      const leftY = [46, 108, 170, 232];
      const rightY = [26, 72, 118, 164, 210, 254];
      const shockPos = Object.fromEntries(res.shocks.map((s, i) => [s.key, { x: 138, y: leftY[i], ...s }]));
      const tgtPos = Object.fromEntries(res.targets.map((t, i) => [t.key, { x: 408, y: rightY[i], ...t }]));

      const lines = res.edges
        .filter((e) => Math.abs(e.impact || 0) > 0.05 || e.r2 >= 0.05)
        .map((e) => {
          const p1 = shockPos[e.from];
          const p2 = tgtPos[e.to];
          if (!p1 || !p2) return "";
          const active = Math.abs(e.impact || 0) > 0.05;
          const col = !active
            ? "var(--mv-border-strong)"
            : e.impact > 0
            ? "var(--mv-series-1)"
            : "var(--mv-series-3)";
          const sw = active ? Math.min(4.2, 1.2 + Math.sqrt(Math.abs(e.impact)) * 0.7) : 0.9;
          const op = active ? 0.78 : 0.25;
          return `<path d="M ${p1.x} ${p1.y} C 248 ${p1.y}, 300 ${p2.y}, ${p2.x} ${p2.y}" fill="none" stroke="${col}" stroke-width="${sw.toFixed(1)}" opacity="${op}" />`;
        })
        .join("");

      const leftNodes = res.shocks
        .map((s, i) => {
          const y = leftY[i];
          const valStr = `${s.inputVal > 0 ? "+" : ""}${s.inputVal}${s.unit}`;
          return `
            <g>
              <rect x="8" y="${y - 17}" width="130" height="34" rx="8" fill="var(--mv-surface)" stroke="var(--mv-border-strong)" stroke-width="1.2" />
              <text x="16" y="${y - 2}" fill="var(--mv-text)" font-size="11" font-weight="700">${s.label}</text>
              <text x="16" y="${y + 11}" fill="var(--mv-accent-gold)" font-size="10.5" font-weight="700" class="num">${valStr}</text>
            </g>`;
        })
        .join("");

      const rightNodes = res.targets
        .map((t, i) => {
          const y = rightY[i];
          const sign = t.predicted > 0 ? "+" : "";
          const col = t.predicted > 0 ? "var(--mv-up)" : t.predicted < 0 ? "var(--mv-down)" : "var(--mv-text-muted)";
          return `
            <g>
              <rect x="408" y="${y - 16}" width="166" height="32" rx="8" fill="var(--mv-surface)" stroke="var(--mv-border-strong)" stroke-width="1.2" />
              <text x="418" y="${y + 4}" fill="var(--mv-text)" font-size="11" font-weight="700">${t.label}</text>
              <text x="565" y="${y + 4}" text-anchor="end" fill="${col}" font-size="11" font-weight="800" class="num">${sign}${formatNum(t.predicted, 1)}${t.unit}</text>
            </g>`;
        })
        .join("");

      return `<svg class="mv-dag-svg" viewBox="0 0 582 276" aria-label="宏观冲击因果传导有向图">${lines}${leftNodes}${rightNodes}</svg>`;
    };

    const updateSim = () => {
      labRoot.querySelector("#lblFedBp").textContent = `${shocks.fedBp > 0 ? "+" : ""}${shocks.fedBp} bp`;
      labRoot.querySelector("#lblOilPct").textContent = `${shocks.oilPct > 0 ? "+" : ""}${shocks.oilPct}%`;
      labRoot.querySelector("#lblCredit").textContent = `${shocks.creditSigma > 0 ? "+" : ""}${shocks.creditSigma.toFixed(2)}σ`;
      labRoot.querySelector("#lblVix").textContent = `${shocks.vixPts > 0 ? "+" : ""}${shocks.vixPts} 点`;

      const res = computeMacroShockModel(sMap, shocks);

      // Render ±1 SE bars
      labRoot.querySelector("#shockBars").innerHTML = res.targets
        .map((t) => {
          const scaleMax = t.unit === "bp" ? 120 : t.unit === "pct" ? 3.0 : 20;
          const pctCenter = Math.max(-48, Math.min(48, (t.predicted / scaleMax) * 50));
          const left = pctCenter >= 0 ? 50 : 50 + pctCenter;
          const width = Math.max(1.5, Math.abs(pctCenter));
          const seLow = Math.max(2, Math.min(98, 50 + (t.low / scaleMax) * 50));
          const seHigh = Math.max(2, Math.min(98, 50 + (t.high / scaleMax) * 50));
          const col = t.predicted >= 0 ? "var(--mv-series-1)" : "var(--mv-series-3)";
          const sign = t.predicted > 0 ? "+" : "";
          return `
            <div class="mv-shock-bar-item">
              <strong>${t.label}</strong>
              <div class="mv-shock-track" title="预测区间 [${t.low}, ${t.high}] ${t.unit}">
                <div class="mv-shock-zero"></div>
                <div class="mv-shock-fill" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;background:${col}"></div>
                <div class="mv-shock-se" style="left:${seLow.toFixed(1)}%;width:${Math.max(1, seHigh - seLow).toFixed(1)}%"></div>
              </div>
              <span class="num" style="text-align:right;font-weight:700">${sign}${formatNum(t.predicted, 1)} <span class="mv-muted" style="font-weight:500">±${formatNum(t.se, 1)} ${t.unit}</span></span>
            </div>
          `;
        })
        .join("");

      labRoot.querySelector("#shockDagWrap").innerHTML = buildDagSvg(res);

      const topEdges = [...res.edges].sort((a, b) => b.r2 - a.r2).slice(0, 12);
      labRoot.querySelector("#shockEdgeBody").innerHTML = topEdges
        .map(
          (e) => `
          <tr>
            <td style="text-align:left"><strong>${e.fromLabel}</strong> → ${e.toLabel}</td>
            <td class="num">${e.beta > 0 ? "+" : ""}${e.beta}</td>
            <td class="num">+${e.lag}M</td>
            <td class="num">${(e.r2 * 100).toFixed(1)}%</td>
            <td class="num">${e.n}</td>
            <td class="num ${e.impact > 0 ? "mv-cell-pos" : e.impact < 0 ? "mv-cell-neg" : ""}">${e.impact > 0 ? "+" : ""}${formatNum(e.impact, 2)} ${e.unit}</td>
          </tr>`
        )
        .join("");
    };

    const syncSliders = () => {
      labRoot.querySelector("#slFedBp").value = shocks.fedBp;
      labRoot.querySelector("#slOilPct").value = shocks.oilPct;
      labRoot.querySelector("#slCredit").value = shocks.creditSigma;
      labRoot.querySelector("#slVix").value = shocks.vixPts;
      updateSim();
    };

    labRoot.querySelector("#slFedBp").addEventListener("input", (e) => { shocks.fedBp = Number(e.target.value); updateSim(); });
    labRoot.querySelector("#slOilPct").addEventListener("input", (e) => { shocks.oilPct = Number(e.target.value); updateSim(); });
    labRoot.querySelector("#slCredit").addEventListener("input", (e) => { shocks.creditSigma = Number(e.target.value); updateSim(); });
    labRoot.querySelector("#slVix").addEventListener("input", (e) => { shocks.vixPts = Number(e.target.value); updateSim(); });
    labRoot.querySelector("#btnShockReset").addEventListener("click", () => {
      shocks.fedBp = 0; shocks.oilPct = 0; shocks.creditSigma = 0; shocks.vixPts = 0;
      syncSliders();
    });
    labRoot.querySelector("#shockScenarioBar").addEventListener("click", (e) => {
      const b = e.target.closest("[data-scn]");
      if (!b) return;
      const scn = SHOCK_SCENARIOS.find((x) => x.key === b.dataset.scn);
      if (!scn) return;
      shocks.fedBp = scn.fedBp; shocks.oilPct = scn.oilPct;
      shocks.creditSigma = scn.creditSigma; shocks.vixPts = scn.vixPts;
      syncSliders();
    });

    updateSim();
  };

  // ==================== DESK 4.2: HISTORICAL ANALOG MATCHER ====================
  const renderAnalogModel = async () => {
    clearObservers();
    let regionKey = "us";
    let targetId = ANALOG_PROFILES[regionKey].defaultTarget;
    let analogRes = null;

    labRoot.innerHTML = `
      <div class="mv-radar-toolbar">
        <div class="mv-seg" id="anRegionSeg">
          <button type="button" class="mv-seg-btn active" data-areg="us">US · 美国宏观指纹 (5维)</button>
          <button type="button" class="mv-seg-btn" data-areg="cn">CN · 中国宏观指纹 (5维)</button>
        </div>
        <span id="anAnchorInfo" class="mv-muted num">正在扫描全历史 Z-Score 相似度…</span>
      </div>

      <div id="anTopCards" class="mv-lab-kpi-grid mv-lab-kpi-3"></div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>历史相似期后 12 个月真实资产演变回放（T+0 → T+12M）</h2>
            <div id="anPathLegend"></div>
          </div>
          <select id="selAnTarget" class="mv-select" aria-label="回放资产目标">
            ${ANALOG_TARGETS.map((t) => `<option value="${t.id}" ${t.id === targetId ? "selected" : ""}>资产回放：${t.label}</option>`).join("")}
          </select>
        </div>
        <div id="anOutcomeSummary" class="mv-guide-summary-banner" style="margin-bottom:10px">—</div>
        <div class="mv-chart-wrap" id="anCanvasWrap" style="height:310px">
          <canvas id="anCanvas"></canvas>
          <div id="anTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("historical_analog")}
    `;

    const ANALOG_COLORS = ["#2563eb", "#d94848", "#0d9488"];

    const drawReplay = () => {
      if (!analogRes) return;
      const tInfo = ANALOG_TARGETS.find((t) => t.id === targetId) || ANALOG_TARGETS[0];
      const unitLbl = analogRes.isPctReturn ? "%" : "pct";
      const meanCol = cssVar("--mv-text", "#0f172a");

      const paths = [
        ...analogRes.analogs.map((a, idx) => ({
          name: `${a.ym} (相似度 ${a.score}%)`,
          values: a.path,
          color: ANALOG_COLORS[idx % ANALOG_COLORS.length],
          dashed: false,
        })),
        { name: "历史 Top 3 均值路径", values: analogRes.meanPath, color: meanCol, dashed: true },
      ];

      labRoot.querySelector("#anPathLegend").innerHTML = inlineLegendHtml(
        paths.map((p) => ({ color: p.color, label: p.name }))
      );

      const endMean = analogRes.meanPath[analogRes.horizon];
      const endValid = analogRes.analogs.map((a) => a.endChange).filter((v) => v !== null && Number.isFinite(v));
      const upCnt = endValid.filter((v) => v > 0).length;
      labRoot.querySelector("#anOutcomeSummary").innerHTML =
        `追踪目标：<strong>${tInfo.label}</strong>（${analogRes.isPctReturn ? "相对锚点累计涨跌幅 %" : "相对锚点绝对变动 pct"}） · ` +
        `3 个历史相似期后 12 个月均值变动 <strong class="num">${endMean !== null ? `${endMean > 0 ? "+" : ""}${formatNum(endMean, 2)} ${unitLbl}` : "—"}</strong>` +
        `（${endValid.length ? `${upCnt}/${endValid.length} 次录得上行` : "部分历史锚点目标序列未覆盖"}）。`;

      renderAnalogPathsChart(labRoot.querySelector("#anCanvas"), labRoot.querySelector("#anTip"), {
        horizon: analogRes.horizon,
        paths,
        unit: unitLbl,
      });
    };

    const runAnalog = async () => {
      const prof = ANALOG_PROFILES[regionKey];
      const allIds = [...new Set([...prof.dims, targetId])];
      const loaded = await Promise.all(allIds.map((id) => store.loadSeries(id)));
      const sMap = new Map(allIds.map((id, i) => [id, loaded[i]]));

      analogRes = computeHistoricalAnalogs(sMap, prof.dims, sMap.get(targetId), { targetId, topK: 3, minGapMonths: 18, horizon: 12 });
      labRoot.querySelector("#anAnchorInfo").textContent = `今日指纹基准月：${analogRes.nowYm || "—"} · 历史锚点彼此间隔 ≥18 个月`;

      labRoot.querySelector("#anTopCards").innerHTML = analogRes.analogs
        .map((a, idx) => {
          const rows = prof.dims
            .map((did) => `<tr><td>${prof.dimNames[did]}</td><td class="num">${formatNum(a.raw[did], 2)}</td><td class="num">${formatNum(analogRes.nowRaw[did], 2)}</td></tr>`)
            .join("");
          return `
            <article class="mv-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                <strong><i class="mv-legend-dot" style="background:${ANALOG_COLORS[idx]}"></i>#${idx + 1} 相似期：${a.ym}</strong>
                <span class="mv-badge mv-badge-brand num">相似度 ${a.score}%</span>
              </div>
              <table class="mv-mini-table">
                <thead><tr><th>宏观维度</th><th>当年 (${a.ym})</th><th>今日 (${analogRes.nowYm})</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </article>
          `;
        })
        .join("");

      drawReplay();
    };

    labRoot.querySelector("#anRegionSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-areg]");
      if (!b) return;
      regionKey = b.dataset.areg;
      targetId = ANALOG_PROFILES[regionKey].defaultTarget;
      labRoot.querySelectorAll("#anRegionSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      const selAn = labRoot.querySelector("#selAnTarget");
      if (selAn) selAn.value = targetId;
      runAnalog();
    });
    labRoot.querySelector("#selAnTarget").addEventListener("change", (e) => {
      targetId = e.target.value;
      runAnalog();
    });

    await runAnalog();
    const obs = new ResizeObserver(() => drawReplay());
    obs.observe(labRoot.querySelector("#anCanvasWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 4.3: LEAD-LAG SCANNER ====================
  const renderLeadLagModel = async () => {
    clearObservers();
    let windowYears = 10;
    let selectedLag = 0;
    let applyShift = true;
    let scanRes = null;

    labRoot.innerHTML = `
      <div class="mv-preset-bar" id="llPresets" style="margin-bottom:12px">
        <span class="mv-muted" style="font-weight:600">经典传导预设：</span>
        ${LEADLAG_PRESETS.map((p, i) => `<button type="button" class="mv-preset-chip" data-llp="${i}">${p.label}</button>`).join("")}
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-controls-row" style="border-top:0;padding-top:0;margin-top:0">
          <div class="mv-control-cluster">
            <label class="mv-muted" for="selLlA">指标 A：</label>
            <select id="selLlA" class="mv-select">${indicators.map((i) => `<option value="${i.id}" ${i.id === leadA ? "selected" : ""}>${i.name}</option>`).join("")}</select>
            <button type="button" id="btnLlSwap" class="mv-btn mv-btn-sm" title="交换 A 与 B">⇄</button>
            <label class="mv-muted" for="selLlB">指标 B：</label>
            <select id="selLlB" class="mv-select">${indicators.map((i) => `<option value="${i.id}" ${i.id === leadB ? "selected" : ""}>${i.name}</option>`).join("")}</select>
          </div>
          <div class="mv-seg" id="llWinSeg">
            <button type="button" class="mv-seg-btn" data-wy="5">5Y</button>
            <button type="button" class="mv-seg-btn active" data-wy="10">10Y</button>
            <button type="button" class="mv-seg-btn" data-wy="0">MAX</button>
          </div>
        </div>

        <div id="llSummaryBanner" class="mv-guide-summary-banner" style="margin-top:12px">正在计算 −12M 至 +12M 交叉相关…</div>

        <div style="margin-top:12px">
          <div class="mv-muted" style="margin-bottom:6px">滞后相关系数分布（正值 +kM 表示 A 领先 B k 个月；点击任意柱子平移下方曲线）</div>
          <div class="mv-chart-wrap" id="llBarWrap" style="height:240px">
            <canvas id="llBarCanvas"></canvas>
            <div id="llBarTip" class="mv-tooltip hidden"></div>
          </div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>平移对齐双轴验证图</h2>
            <span id="llShiftDesc" class="mv-muted">对比指标 A 与指标 B 的形态贴合度</span>
            <div id="llLineLegend"></div>
          </div>
          <label class="mv-btn mv-btn-sm" style="cursor:pointer">
            <input id="chkLlShift" type="checkbox" checked style="margin:0" /> <span id="llShiftLabel">按最优滞后平移指标 A</span>
          </label>
        </div>
        <div class="mv-chart-wrap" id="llLineWrap" style="height:280px">
          <canvas id="llLineCanvas"></canvas>
          <div id="llLineTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("lead_lag")}
    `;

    const drawShiftedOverlay = () => {
      if (!scanRes) return;
      const metaA = store.getIndicatorMeta(leadA);
      const metaB = store.getIndicatorMeta(leadB);
      const shiftK = applyShift ? selectedLag : 0;

      const mapA = new Map();
      for (const item of scanRes.monthlyA) mapA.set(shiftYm(item.ym, shiftK), item.value);
      const mapB = new Map(scanRes.monthlyB.map((x) => [x.ym, x.value]));
      const allYms = [...new Set([...mapA.keys(), ...mapB.keys()])].sort();
      const dates = allYms.map((ym) => `${ym}-01`);
      const timestamps = dates.map(parseIsoDate);

      const lagLbl = selectedLag > 0 ? `+${selectedLag} 月` : `${selectedLag} 月`;
      const nameA = `${metaA?.name}${applyShift && shiftK !== 0 ? ` (平移${lagLbl})` : ""}`;
      labRoot.querySelector("#llShiftLabel").textContent = `按选定滞后 (${lagLbl}) 平移对齐指标 A`;
      labRoot.querySelector("#llShiftDesc").textContent = applyShift
        ? `当前已将「${metaA?.name}」向右平移 ${lagLbl}，便于肉眼验证与「${metaB?.name}」的同步贴合度`
        : `当前展示未平移的原始同期走势`;
      labRoot.querySelector("#llLineLegend").innerHTML = inlineLegendHtml([
        { color: "--mv-series-1", label: `${nameA} (左轴)` },
        { color: "--mv-series-2", label: `${metaB?.name || leadB} (右轴)` },
      ]);

      renderTimeSeriesChart(labRoot.querySelector("#llLineCanvas"), labRoot.querySelector("#llLineTip"), {
        dates, timestamps,
        series: [
          { name: nameA, values: allYms.map((ym) => (mapA.has(ym) ? mapA.get(ym) : null)), unit: metaA?.unit || "", colorVar: "--mv-series-1", axis: "left", type: "line" },
          { name: metaB?.name || leadB, values: allYms.map((ym) => (mapB.has(ym) ? mapB.get(ym) : null)), unit: metaB?.unit || "", colorVar: "--mv-series-2", axis: "right", type: "line" },
        ],
      });
    };

    const drawBar = () => {
      if (!scanRes) return;
      renderLeadLagBarChart(labRoot.querySelector("#llBarCanvas"), labRoot.querySelector("#llBarTip"), scanRes, selectedLag, (lag) => {
        selectedLag = lag;
        drawBar();
        drawShiftedOverlay();
      });
    };

    const runScan = async () => {
      syncUrlState({ view: "lab", tab: "leadlag", a: leadA, b: leadB });
      const [sA, sB] = await Promise.all([store.loadSeries(leadA), store.loadSeries(leadB)]);
      scanRes = computeLeadLagScan(sA, sB, 12, windowYears);
      selectedLag = scanRes.best.r !== null ? scanRes.best.lag : 0;

      const metaA = store.getIndicatorMeta(leadA);
      const metaB = store.getIndicatorMeta(leadB);
      const winText = windowYears > 0 ? `过去 ${windowYears} 年` : "全历史周期";
      const best = scanRes.best;
      const zero = scanRes.zeroLag;

      if (best.r === null) {
        labRoot.querySelector("#llSummaryBanner").innerHTML = `在${winText}内，两个指标的重叠月数不足 18 个月，请尝试切换更长窗口（如 MAX）。`;
      } else {
        const rel =
          best.lag > 0
            ? `<strong>${metaA?.name}</strong> 领先 <strong>${metaB?.name}</strong> <strong>${best.lag} 个月</strong>`
            : best.lag < 0
            ? `<strong>${metaB?.name}</strong> 领先 <strong>${metaA?.name}</strong> <strong>${Math.abs(best.lag)} 个月</strong>`
            : `<strong>${metaA?.name}</strong> 与 <strong>${metaB?.name}</strong> <strong>同期同步</strong>`;
        const zStr = zero.r !== null ? (zero.r > 0 ? `+${zero.r.toFixed(3)}` : zero.r.toFixed(3)) : "—";
        const bStr = best.r > 0 ? `+${best.r.toFixed(3)}` : best.r.toFixed(3);
        labRoot.querySelector("#llSummaryBanner").innerHTML =
          `在${winText}样本中，${rel}时相关性达到峰值 <strong class="num">r = ${bStr}</strong>（同期 lag=0 为 <span class="num">${zStr}</span>，有效样本 <span class="num">n = ${best.n}</span> 月${scanRes.ffilled ? " · 季频已做季度内前向月化" : ""}）。`;
      }
      drawBar();
      drawShiftedOverlay();
    };

    labRoot.querySelector("#llPresets").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-llp]");
      if (!btn) return;
      const p = LEADLAG_PRESETS[Number(btn.dataset.llp)];
      leadA = p.a; leadB = p.b;
      labRoot.querySelector("#selLlA").value = leadA;
      labRoot.querySelector("#selLlB").value = leadB;
      runScan();
    });
    labRoot.querySelector("#selLlA").addEventListener("change", (e) => { leadA = e.target.value; runScan(); });
    labRoot.querySelector("#selLlB").addEventListener("change", (e) => { leadB = e.target.value; runScan(); });
    labRoot.querySelector("#btnLlSwap").addEventListener("click", () => {
      const tmp = leadA; leadA = leadB; leadB = tmp;
      labRoot.querySelector("#selLlA").value = leadA;
      labRoot.querySelector("#selLlB").value = leadB;
      runScan();
    });
    labRoot.querySelector("#llWinSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-wy]");
      if (!btn) return;
      windowYears = Number(btn.dataset.wy);
      labRoot.querySelectorAll("#llWinSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      runScan();
    });
    labRoot.querySelector("#chkLlShift").addEventListener("change", (e) => { applyShift = e.target.checked; drawShiftedOverlay(); });

    await runScan();
    const obs = new ResizeObserver(() => { drawBar(); drawShiftedOverlay(); });
    obs.observe(labRoot.querySelector("#llBarWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 4.4: 12x12 CORRELATION MATRIX ====================
  const renderMatrixModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在并行加载 12 大中美核心指标计算相关性矩阵…</p></div>`;
    const loaded = await Promise.all(MATRIX_IDS.map((id) => store.loadSeries(id)));
    const seriesMap = new Map(MATRIX_IDS.map((id, idx) => [id, loaded[idx]]));

    let windowYears = 5;
    let selectedPair = null;

    labRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>12×12 中美跨国跨资产宏观相关性热力矩阵</h2>
            <span class="mv-muted">点击任意非对角格子查看配对解读，或一键跳转双轴浏览器 / 领先-滞后扫描仪</span>
          </div>
          <div class="mv-seg" id="mxWinSeg">
            <button type="button" class="mv-seg-btn" data-mwy="3">3Y</button>
            <button type="button" class="mv-seg-btn active" data-mwy="5">5Y</button>
            <button type="button" class="mv-seg-btn" data-mwy="10">10Y</button>
            <button type="button" class="mv-seg-btn" data-mwy="0">MAX</button>
          </div>
        </div>
        <div id="mxHighlights" class="mv-alert-pills" style="margin-bottom:12px"></div>
        <div id="mxPairBar" class="mv-pair-bar hidden"></div>
        <div class="mv-table-scroll"><table class="mv-matrix-table" id="mxTable"></table></div>
      </section>
      ${renderModelGuideCard("corr_matrix")}
    `;

    const cellBg = (r) => {
      if (r === null) return "transparent";
      const a = Math.min(0.82, Math.abs(r) * 0.72 + 0.06);
      return r >= 0 ? `rgba(37, 99, 235, ${a.toFixed(2)})` : `rgba(217, 72, 72, ${a.toFixed(2)})`;
    };

    const renderPairBar = (pair) => {
      const bar = labRoot.querySelector("#mxPairBar");
      if (!pair) { bar.classList.add("hidden"); return; }
      const mA = store.getIndicatorMeta(pair.idA);
      const mB = store.getIndicatorMeta(pair.idB);
      const r2Pct = (pair.r * pair.r * 100).toFixed(1);
      bar.innerHTML = `
        <div>
          <strong>${mA?.name} × ${mB?.name}</strong>
          <span class="mv-badge mv-badge-brand num" style="margin-left:6px">r = ${pair.r > 0 ? `+${pair.r.toFixed(2)}` : pair.r.toFixed(2)} (n=${pair.n}月)</span>
          <div class="mv-muted num" style="margin-top:3px">同期 Pearson r = ${pair.r > 0 ? `+${pair.r.toFixed(3)}` : pair.r.toFixed(3)}，R² = ${r2Pct}%，重叠样本 n = ${pair.n} 月。</div>
        </div>
        <div class="mv-btn-group">
          <button type="button" class="mv-btn mv-btn-sm" id="btnMxExp">数据浏览器双轴对比 →</button>
          <button type="button" class="mv-btn mv-btn-sm mv-btn-primary" id="btnMxLL">测领先-滞后时滞</button>
        </div>
      `;
      bar.classList.remove("hidden");
      bar.querySelector("#btnMxExp").onclick = () =>
        ctx.navigate("explorer", { id: pair.idA, cmp: pair.idB, mode: "dual", range: windowYears > 0 ? `${windowYears}Y` : "MAX" });
      bar.querySelector("#btnMxLL").onclick = () => {
        leadA = pair.idA; leadB = pair.idB;
        activeDesk = "quant"; activeSub = "leadlag";
        renderActive();
      };
    };

    const drawMatrix = () => {
      const res = computeCorrelationMatrix(seriesMap, MATRIX_IDS, windowYears);
      labRoot.querySelector("#mxHighlights").innerHTML = [
        ...res.topPositive.map((p) => `<button type="button" class="mv-alert-pill mv-alert-high" data-pair="${p.idA}|${p.idB}|${p.r}|${p.n}">▲ ${SHORT_NAMES[p.idA]}×${SHORT_NAMES[p.idB]} <span class="num">+${p.r.toFixed(2)}</span></button>`),
        ...res.topNegative.map((p) => `<button type="button" class="mv-alert-pill mv-alert-low" data-pair="${p.idA}|${p.idB}|${p.r}|${p.n}">▼ ${SHORT_NAMES[p.idA]}×${SHORT_NAMES[p.idB]} <span class="num">${p.r.toFixed(2)}</span></button>`),
      ].join("");

      const head = `<thead><tr><th>指标</th>${MATRIX_IDS.map((id) => `<th title="${store.getIndicatorMeta(id)?.name}">${SHORT_NAMES[id]}</th>`).join("")}</tr></thead>`;
      const body = `<tbody>${MATRIX_IDS.map((idRow, i) => {
        const tds = MATRIX_IDS.map((idCol, j) => {
          const r = res.matrix[i][j];
          const n = res.counts[i][j];
          if (i === j) return `<td class="mv-mx-diag num">1.00</td>`;
          const textCol = r !== null && Math.abs(r) > 0.48 ? "#ffffff" : "var(--mv-text)";
          const sel = selectedPair && ((selectedPair.idA === idRow && selectedPair.idB === idCol) || (selectedPair.idA === idCol && selectedPair.idB === idRow));
          return `<td class="mv-mx-cell num ${sel ? "selected" : ""}" style="background:${cellBg(r)};color:${textCol}" data-mx="${idRow}|${idCol}|${r}|${n}">${r !== null ? r.toFixed(2) : "—"}</td>`;
        }).join("");
        return `<tr><th class="mv-mx-rowhead">${SHORT_NAMES[idRow]}</th>${tds}</tr>`;
      }).join("")}</tbody>`;
      labRoot.querySelector("#mxTable").innerHTML = head + body;
      if (!selectedPair && res.topPositive.length) selectedPair = res.topPositive[0];
      renderPairBar(selectedPair);
    };

    labRoot.querySelector("#mxWinSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mwy]");
      if (!b) return;
      windowYears = Number(b.dataset.mwy);
      selectedPair = null;
      labRoot.querySelectorAll("#mxWinSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawMatrix();
    });
    const handlePair = (raw) => {
      if (!raw) return;
      const [idA, idB, rStr, nStr] = raw.split("|");
      const r = Number(rStr);
      if (!Number.isFinite(r)) return;
      selectedPair = { idA, idB, r, n: Number(nStr) };
      renderPairBar(selectedPair);
    };
    labRoot.querySelector("#mxHighlights").addEventListener("click", (e) => { const b = e.target.closest("[data-pair]"); if (b) handlePair(b.dataset.pair); });
    labRoot.querySelector("#mxTable").addEventListener("click", (e) => { const td = e.target.closest("[data-mx]"); if (td) handlePair(td.dataset.mx); });
    drawMatrix();
  };

  // ==================== DESK 1.4: MODEL #12 GLOBAL FX & COMMODITY RADAR ====================
  const renderFxCommodityRadarModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在并行加载全球 10 大币种与 8 大宗商品跨资产矩阵…</p></div>`;
    const fxIds = [
      "us_usdcny", "eu_eurusd", "us_usdjpy", "fx_gbpusd", "fx_audusd",
      "fx_usdcad", "fx_usdkrw", "fx_usdinr", "fx_usdmxn", "fx_usdbrl",
    ];
    const commIds = [
      "global_copper", "global_iron_ore", "global_aluminum", "global_nickel",
      "us_wti_crude", "global_brent", "global_natgas", "global_wheat",
    ];
    const extraIds = ["us_gvz", "us_real_10y_tips"];
    const allIds = [...fxIds, ...commIds, ...extraIds];
    const loaded = await Promise.all(allIds.map((id) => store.loadSeries(id).catch(() => null)));
    const sMap = new Map(allIds.map((id, i) => [id, loaded[i]]));

    let commRange = "3Y";
    let linkMode = "aud_iron"; // aud_iron | brent_wti | gvz_tips

    const renderFxTableHtml = (rows) =>
      rows
        .map((r) => {
          const fmtPct = (v) =>
            v === null ? "—" : `<span class="${v > 0 ? "mv-cell-pos" : v < 0 ? "mv-cell-neg" : ""}">${v > 0 ? "+" : ""}${v.toFixed(2)}%</span>`;
          const barVal = Math.max(-12, Math.min(12, r.chg3m ?? 0));
          const left = barVal >= 0 ? 50 : 50 + (barVal / 12) * 50;
          const width = Math.max(2, (Math.abs(barVal) / 12) * 50);
          const col = barVal >= 0 ? "var(--mv-series-1)" : "var(--mv-series-3)";
          return `
            <tr class="mv-clickable-row" data-fxjump="${r.id}">
              <td style="text-align:left"><strong>${r.code} ${r.name}</strong> <span class="mv-muted" style="font-size:11px">${r.group}</span></td>
              <td class="num">${r.latest !== null ? formatNum(r.latest, r.latest >= 50 ? 2 : 4) : "—"} <span class="mv-muted" style="font-size:10.5px">${r.quote}</span></td>
              <td class="num">${fmtPct(r.chg1m)}</td>
              <td class="num">${fmtPct(r.chg3m)}</td>
              <td class="num">${fmtPct(r.chg1y)}</td>
              <td class="num">${r.pct5y !== null ? `${r.pct5y.toFixed(0)}%` : "—"}</td>
              <td>
                <div class="mv-fx-bar-track" title="3M 对美元涨跌 ${r.chg3m ?? "—"}%">
                  <div class="mv-fx-bar-zero"></div>
                  <div class="mv-fx-bar-fill" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;background:${col}"></div>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");

    labRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>全球 10 大 G10+EM 币种对美元强弱矩阵（统一口径）</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_fx_commodity_radar">原理</button>
            </div>
            <span class="mv-muted">已全部换算为相对美元涨跌幅：正值（暖红）= 该货币升值，负值（青绿）= 贬值 · 点击任意行直达数据浏览器</span>
          </div>
          <span class="mv-badge mv-badge-brand">按 3M 强弱排序</span>
        </div>
        <div class="mv-table-scroll">
          <table class="mv-table">
            <thead>
              <tr>
                <th style="text-align:left">币种 / 分组</th>
                <th>最新报价</th>
                <th>1M 对美元</th>
                <th>3M 对美元</th>
                <th>1Y 对美元</th>
                <th>5Y 强弱分位</th>
                <th>3M 强弱条</th>
              </tr>
            </thead>
            <tbody id="fxMatrixBody"></tbody>
          </table>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>8 大宗商品基期=100 指数对比（工业金属篮子 vs 能源粮食篮子）</h2>
            ${inlineLegendHtml([
              { color: "--mv-series-1", label: "工业金属篮子 (铜+铁矿+铝+镍, Base=100)" },
              { color: "--mv-series-2", label: "能源粮食篮子 (WTI+布伦特+天然气+小麦, Base=100)" },
            ])}
          </div>
          <div class="mv-seg" id="commRangeSeg">
            ${["1Y", "3Y", "5Y"].map((r) => `<button type="button" class="mv-seg-btn ${r === commRange ? "active" : ""}" data-cr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="commWrap" style="height:275px">
          <canvas id="commCanvas"></canvas>
          <div id="commTip" class="mv-tooltip hidden"></div>
        </div>
        <div id="commCardsGrid" class="mv-comm-grid"></div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2 id="linkTitle">经典跨资产联动：澳元 (AUD/USD) vs 全球铁矿石</h2>
            <div id="linkLegend"></div>
          </div>
          <div class="mv-seg" id="linkModeSeg">
            <button type="button" class="mv-seg-btn active" data-lm="aud_iron">澳元 vs 铁矿石</button>
            <button type="button" class="mv-seg-btn" data-lm="brent_wti">布伦特−WTI 裂解价差</button>
            <button type="button" class="mv-seg-btn" data-lm="gvz_tips">GVZ 黄金波动率 vs 10Y TIPS</button>
          </div>
        </div>
        <div class="mv-chart-wrap" id="linkWrap" style="height:265px">
          <canvas id="linkCanvas"></canvas>
          <div id="linkTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("model_fx_commodity_radar")}
    `;

    const drawAll = () => {
      const radar = computeFxCommodityRadar(sMap, commRange);
      labRoot.querySelector("#fxMatrixBody").innerHTML = renderFxTableHtml(radar.fxRows);

      renderTimeSeriesChart(labRoot.querySelector("#commCanvas"), labRoot.querySelector("#commTip"), {
        dates: radar.commChart.dates,
        timestamps: radar.commChart.timestamps,
        series: [
          { name: "工业金属/建筑篮子", values: radar.commChart.industrialBasket, unit: "", colorVar: "--mv-series-1", axis: "left", type: "line" },
          { name: "能源与粮食篮子", values: radar.commChart.energyAgriBasket, unit: "", colorVar: "--mv-series-2", axis: "left", type: "line", fill: false },
        ],
        refLines: [{ value: 100, label: "基期起点 (100)", colorVar: "--mv-text-muted" }],
      });

      labRoot.querySelector("#commCardsGrid").innerHTML = radar.commCards
        .map((c) => {
          const retCls = c.windowRet > 0 ? "mv-badge-up" : c.windowRet < 0 ? "mv-badge-down" : "";
          const tag = c.bucket === "industrial" ? "工业金属" : "能源粮食";
          return `
            <article class="mv-quad-box mv-clickable-row" data-fxjump="${c.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                <strong style="margin:0;font-size:12.5px">${c.name}</strong>
                <span class="mv-badge ${retCls} num">${c.windowRet !== null ? `${c.windowRet > 0 ? "+" : ""}${c.windowRet}%` : "—"}</span>
              </div>
              <div class="num" style="font-size:16px;font-weight:700;margin:5px 0 2px">${formatNum(c.latest, c.latest >= 100 ? 1 : 2)} <span class="mv-muted" style="font-size:11px;font-weight:500">${c.unit}</span></div>
              <span class="mv-muted num">${tag} · ${commRange}基期指数 ${formatNum(c.base100Latest, 1)}</span>
            </article>
          `;
        })
        .join("");

      const linkCanvas = labRoot.querySelector("#linkCanvas");
      const linkTip = labRoot.querySelector("#linkTip");
      if (linkMode === "aud_iron") {
        labRoot.querySelector("#linkTitle").textContent = "经典跨资产联动：澳元 (AUD/USD) vs 全球铁矿石";
        labRoot.querySelector("#linkLegend").innerHTML = inlineLegendHtml([
          { color: "--mv-series-2", label: "澳元兑美元 AUD/USD (左轴)" },
          { color: "--mv-series-1", label: "全球铁矿石现货价 (右轴 美元/干吨)" },
        ]);
        const al = alignSeriesWindow(sMap.get("fx_audusd"), sMap.get("global_iron_ore"), "5Y");
        renderTimeSeriesChart(linkCanvas, linkTip, {
          dates: al.dates,
          timestamps: al.timestamps,
          series: [
            { name: "澳元 AUD/USD", values: al.primary, unit: "", colorVar: "--mv-series-2", axis: "left", type: "line" },
            { name: "全球铁矿石", values: al.compare, unit: "美元/吨", colorVar: "--mv-series-1", axis: "right", type: "line" },
          ],
        });
      } else if (linkMode === "brent_wti") {
        labRoot.querySelector("#linkTitle").textContent = "跨资产对比：布伦特 − WTI 原油价差";
        labRoot.querySelector("#linkLegend").innerHTML = inlineLegendHtml([
          { color: "--mv-series-3", label: "布伦特 − WTI 价差 (美元/桶)" },
        ]);
        const al = alignSeriesWindow(sMap.get("global_brent"), sMap.get("us_wti_crude"), "5Y");
        const diff = computeDerivedSeries(al, "spread");
        renderTimeSeriesChart(linkCanvas, linkTip, {
          dates: al.dates,
          timestamps: al.timestamps,
          series: [{ name: "布伦特 − WTI 价差", values: diff, unit: "美元/桶", colorVar: "--mv-series-3", axis: "left", type: "area" }],
          refLines: [{ value: 0, label: "平价零轴 (0)", colorVar: "--mv-text-muted" }],
        });
      } else {
        labRoot.querySelector("#linkTitle").textContent = "经典跨资产联动：黄金波动率 (GVZ) vs 10Y TIPS 实际利率";
        labRoot.querySelector("#linkLegend").innerHTML = inlineLegendHtml([
          { color: "--mv-accent-gold", label: "CBOE 黄金波动率 GVZ (左轴)" },
          { color: "--mv-series-2", label: "美债 10Y TIPS 实际利率 (右轴 %)" },
        ]);
        const al = alignSeriesWindow(sMap.get("us_gvz"), sMap.get("us_real_10y_tips"), "5Y");
        renderTimeSeriesChart(linkCanvas, linkTip, {
          dates: al.dates,
          timestamps: al.timestamps,
          series: [
            { name: "黄金波动率 GVZ", values: al.primary, unit: "", colorVar: "--mv-accent-gold", axis: "left", type: "area" },
            { name: "10Y TIPS 实际利率", values: al.compare, unit: "%", colorVar: "--mv-series-2", axis: "right", type: "line" },
          ],
        });
      }
    };

    labRoot.querySelector("#commRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cr]");
      if (!b) return;
      commRange = b.dataset.cr;
      labRoot.querySelectorAll("#commRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.querySelector("#linkModeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lm]");
      if (!b) return;
      linkMode = b.dataset.lm;
      labRoot.querySelectorAll("#linkModeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.addEventListener("click", (e) => {
      const jump = e.target.closest("[data-fxjump]");
      if (jump) ctx.navigate("explorer", { id: jump.dataset.fxjump });
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#commWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK 3.4: MODEL #13 CHINA TIER-1 PROPERTY & TRADE DUAL-CIRCULATION ====================
  const renderCnPropertyTradeModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载北上广深四城二手房与外贸双循环序列…</p></div>`;
    const ids = [
      "cn_house_bj", "cn_house_sh", "cn_house_gz", "cn_house_sz",
      "cn_lpr_5y", "cn_m1_yoy",
      "cn_export_yoy", "cn_import_yoy", "cn_trade_balance",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id).catch(() => null)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));
    const res = computeCnPropertyTradeCycle(sMap);

    let propRange = "5Y";
    let tradeRange = "5Y";

    const prop = res.property;
    const tr = res.trade;

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-4">
        ${prop.cityCards
          .map((c) => {
            const cls = c.latest >= 100 ? "mv-badge-brand" : "";
            const yoySign = c.yoyPct > 0 ? "+" : "";
            const momSign = c.momDelta > 0 ? "+" : "";
            return `
              <article class="mv-card mv-clickable-row" data-propjump="${c.id}">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span class="mv-muted" style="font-weight:600"><i class="mv-legend-dot" style="background:var(${c.colorVar})"></i>${c.name}二手房同比</span>
                  <span class="mv-badge ${cls} num">${c.yoyPct !== null ? `${yoySign}${c.yoyPct}%` : "—"}</span>
                </div>
                <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(c.latest, 1)}<span class="mv-card-unit">指数</span></div>
                <div class="mv-muted num">${c.latestDate} · 较上月 ${c.momDelta !== null ? `${momSign}${c.momDelta}` : "—"}</div>
              </article>
            `;
          })
          .join("")}
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>北上广深一线四城二手房价格同比指数（基准 100）</h2>
              <button type="button" class="mv-btn mv-btn-sm" data-open-guide="model_cn_property_trade">原理</button>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px">
              <span class="mv-badge num">一线四城均值 ${formatNum(prop.avgLatest, 1)}</span>
              <span class="mv-badge mv-badge-brand num">5Y LPR ${formatNum(prop.lpr5Latest.value, 2)}%</span>
              <span class="mv-badge num">M1 同比 ${formatNum(prop.m1Latest.value, 1)}%</span>
              ${inlineLegendHtml([
                { color: "--mv-series-1", label: "北京" },
                { color: "--mv-series-2", label: "上海" },
                { color: "--mv-series-3", label: "广州" },
                { color: "--mv-series-4", label: "深圳" },
              ])}
            </div>
          </div>
          <div class="mv-seg" id="propRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === propRange ? "active" : ""}" data-pr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="propWrap" style="height:290px">
          <canvas id="propCanvas"></canvas>
          <div id="propTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>中国进出口同比与贸易差额</h2>
              <span class="mv-badge ${tr.regime.cls}">${tr.regime.label}</span>
            </div>
            <div class="mv-muted num" style="margin-top:3px">出口同比 ${formatNum(tr.expLast.value, 1)}% · 进口同比 ${formatNum(tr.impLast.value, 1)}% · 贸易差额 ${formatNum(tr.balLast.value, 1)} 亿美元</div>
            ${inlineLegendHtml([
              { color: "--mv-series-1", label: "出口同比 (左轴 %)" },
              { color: "--mv-series-2", label: "进口同比 (左轴 %)" },
              { color: "--mv-series-3", label: "贸易差额 (右轴 亿美元)" },
            ])}
          </div>
          <div class="mv-seg" id="tradeRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === tradeRange ? "active" : ""}" data-trr="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="tradeWrap" style="height:275px">
          <canvas id="tradeCanvas"></canvas>
          <div id="tradeTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("model_cn_property_trade")}
    `;

    const drawAll = () => {
      const cutP = computeRangeCutoff(prop.dates[prop.dates.length - 1], propRange);
      const pD = [], pT = [];
      const pVals = prop.citySeries.map(() => []);
      for (let i = 0; i < prop.dates.length; i++) {
        if (!cutP || prop.dates[i] >= cutP) {
          pD.push(prop.dates[i]);
          pT.push(prop.timestamps[i]);
          prop.citySeries.forEach((c, idx) => pVals[idx].push(c.values[i]));
        }
      }
      renderTimeSeriesChart(labRoot.querySelector("#propCanvas"), labRoot.querySelector("#propTip"), {
        dates: pD,
        timestamps: pT,
        series: prop.citySeries.map((c, idx) => ({
          name: `${c.name}二手房`,
          values: pVals[idx],
          unit: "",
          colorVar: c.colorVar,
          axis: "left",
          type: "line",
          fill: false,
        })),
        refLines: [{ value: 100, label: "同比持平基准线 (100)", colorVar: "--mv-warn" }],
      });

      const expM = new Map(resampleToMonthly(sMap.get("cn_export_yoy")).map((x) => [x.ym, x.value]));
      const impM = new Map(resampleToMonthly(sMap.get("cn_import_yoy")).map((x) => [x.ym, x.value]));
      const balM = new Map(resampleToMonthly(sMap.get("cn_trade_balance")).map((x) => [x.ym, x.value]));
      const allYms = [...new Set([...expM.keys(), ...impM.keys(), ...balM.keys()])].sort();
      const cutT = computeRangeCutoff(`${allYms[allYms.length - 1]}-01`, tradeRange);
      const fYms = allYms.filter((ym) => !cutT || `${ym}-01` >= cutT);
      const tDates = fYms.map((ym) => `${ym}-01`);

      renderTimeSeriesChart(labRoot.querySelector("#tradeCanvas"), labRoot.querySelector("#tradeTip"), {
        dates: tDates,
        timestamps: tDates.map(parseIsoDate),
        series: [
          { name: "中国出口同比", values: fYms.map((y) => expM.get(y) ?? null), unit: "%", colorVar: "--mv-series-1", axis: "left", type: "line" },
          { name: "中国进口同比", values: fYms.map((y) => impM.get(y) ?? null), unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line", fill: false },
          { name: "贸易差额", values: fYms.map((y) => balM.get(y) ?? null), unit: "亿美元", colorVar: "--mv-series-3", axis: "right", type: "bar" },
        ],
        refLines: [{ value: 0, label: "零增长线 (0%)", colorVar: "--mv-text-muted" }],
      });
    };

    labRoot.querySelector("#propRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pr]");
      if (!b) return;
      propRange = b.dataset.pr;
      labRoot.querySelectorAll("#propRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.querySelector("#tradeRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-trr]");
      if (!b) return;
      tradeRange = b.dataset.trr;
      labRoot.querySelectorAll("#tradeRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawAll();
    });
    labRoot.querySelectorAll("[data-propjump]").forEach((el) => {
      el.addEventListener("click", () => ctx.navigate("explorer", { id: el.dataset.propjump }));
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#propWrap"));
    activeObservers.push(obs);
  };

  // ==================== DESK & SUB-MODEL ROUTER ====================
  const renderActive = async (animate = false) => {
    syncLabRailUi();
    syncUrlState({
      view: "lab",
      tab: activeSub,
      subtab: activeSub === "cnrates" ? cnRatesSubtab : "",
      a: activeSub === "leadlag" ? leadA : "",
      b: activeSub === "leadlag" ? leadB : "",
    });

    if (activeSub === "credit") await renderCreditImpulseModel();
    else if (activeSub === "momentum") await renderMomentumCompositeModel();
    else if (activeSub === "clock") await renderEmpiricalClockModel();
    else if (activeSub === "fxcomm") await renderFxCommodityRadarModel();
    else if (activeSub === "fed") await renderFedLiquidityModel();
    else if (activeSub === "realrate") await renderRealRateModel();
    else if (activeSub === "yieldcurve") await renderYieldCurveModel();
    else if (activeSub === "cnrates") {
      clearObservers();
      activeSubHandle = await mountCnRatesSection(labRoot, ctx, {
        subtab: cnRatesSubtab,
        onSubtabChange: (nextSub) => {
          cnRatesSubtab = nextSub;
          syncUrlState({ view: "lab", tab: "cnrates", subtab: nextSub }, true);
        },
      });
    } else if (activeSub === "recession") await renderRecessionModel();
    else if (activeSub === "fstress") await renderFinancialStressModel();
    else if (activeSub === "scissors") await renderScissorsModel();
    else if (activeSub === "cnprop") await renderCnPropertyTradeModel();
    else if (activeSub === "shock") await renderShockSimulatorModel();
    else if (activeSub === "analog") await renderAnalogModel();
    else if (activeSub === "leadlag") await renderLeadLagModel();
    else if (activeSub === "matrix") await renderMatrixModel();

    requestAnimationFrame(() => syncGlidersIn(labRoot));
    if (animate) animateStageSwap(labRoot);
  };

  labRailNav.addEventListener("toggle", () => {
    requestAnimationFrame(() => syncGlidersIn(labShell));
  }, true);

  labRailNav.addEventListener("click", (e) => {
    const btn = e.target.closest(".mv-vnav-btn");
    if (!btn) return;
    if (btn.dataset.desk === activeDesk && btn.dataset.sub === activeSub) return;
    activeDesk = btn.dataset.desk;
    activeSub = btn.dataset.sub;
    renderActive(true);
  });

  labRoot.addEventListener("click", (e) => {
    const gbtn = e.target.closest("[data-open-guide]");
    if (gbtn) ctx.openKnowledge(gbtn.dataset.openGuide);
    if (e.target.closest(".mv-seg-btn")) {
      requestAnimationFrame(() => syncGlidersIn(labRoot));
    }
  });

  container.querySelector("#btnLabGuide").addEventListener("click", () => ctx.openKnowledge(getCurrentGuideKey()));

  const onTheme = () => {
    if (activeSubHandle && typeof activeSubHandle.redraw === "function") {
      activeSubHandle.redraw();
    } else {
      renderActive();
    }
  };
  window.addEventListener("mv-theme-change", onTheme);

  await renderActive();

  return {
    getKnowledgeKey: getCurrentGuideKey,
    destroy: () => {
      clearObservers();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
