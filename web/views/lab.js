/**
 * View 5: Macro Analysis Lab — 7 Institutional Macro Models
 * 1. recession: Sahm Rule + US 10Y-2Y Spread + US Nonfarm Payrolls
 * 2. scissors:  China 3 Scissors (M1-M2, CPI-PPI, CN-US 10Y vs USDCNY)
 * 3. leadlag:   -12M ~ +12M Lead-Lag Cross-Correlation Scanner + Shifted Overlay
 * 4. realrate:  Real Policy Rates (US/CN) + Five Central Banks (ffill) & Inflation Pass-through
 * 5. matrix:    12x12 Core Macro Correlation Heatmap with Explorer & Lead-Lag deep links
 * 6. analog:    Historical Analog Matcher (5D Z-Score CN/US + T+12M Multi-Asset Replay)
 * 7. stress:    US & China Yield Curve Comparator + 0-100 Global Financial Stress Thermometer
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
  cssVar,
  renderAnalogPathsChart,
  renderLeadLagBarChart,
  renderTimeSeriesChart,
  renderYieldCurveChart,
} from "../charts.js";
import { renderModelGuideCard } from "../knowledge.js";
import { store, syncUrlState } from "../store.js";

const LAB_TABS = [
  { key: "recession", label: "🚨 衰退预警仪", guide: "recession_radar" },
  { key: "scissors", label: "✂️ 中国三剪刀差", guide: "cn_scissors" },
  { key: "leadlag", label: "⏱ 领先-滞后", guide: "lead_lag" },
  { key: "realrate", label: "🏦 五大央行与实际利率", guide: "real_rate" },
  { key: "matrix", label: "🔥 相关性矩阵", guide: "corr_matrix" },
  { key: "analog", label: "🧭 历史相似周期", guide: "historical_analog" },
  { key: "stress", label: "⚡ 金融压力与曲线", guide: "stress_curve" },
];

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
  { id: "us_10y_yield", label: "美债 10Y", unit: "pct" },
  { id: "cn_10y_yield", label: "中债 10Y", unit: "pct" },
  { id: "us_usdcny", label: "美元兑人民币", unit: "%" },
  { id: "us_wti_crude", label: "WTI 原油", unit: "%" },
  { id: "global_copper", label: "全球铜价", unit: "%" },
  { id: "cn_cpi_yoy", label: "中国 CPI", unit: "pct" },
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
  if (s10_2 < -0.3) return { label: "深度倒挂", cls: "mv-lamp-alert" };
  if (s10_2 < 0 || (onVal !== null && y10Val < onVal)) return { label: "局部倒挂", cls: "mv-lamp-watch" };
  if (s10_2 < 0.35) return { label: "平坦化", cls: "mv-badge-brand" };
  return { label: "正常陡峭", cls: "mv-lamp-safe" };
}

export async function mountLabView(container, ctx, routeState) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const validTabKeys = new Set(LAB_TABS.map((t) => t.key));

  let activeTab = validTabKeys.has(routeState.tab) ? routeState.tab : "recession";
  let leadA = store.getIndicatorMeta(routeState.a) ? routeState.a : "cn_m1_yoy";
  let leadB = store.getIndicatorMeta(routeState.b) ? routeState.b : "cn_ppi_yoy";
  let activeObservers = [];

  const clearObservers = () => {
    activeObservers.forEach((o) => o.disconnect());
    activeObservers = [];
  };

  container.innerHTML = `
    <div class="mv-subtabs-bar">
      <div class="mv-seg" id="labTabSeg">
        ${LAB_TABS.map((t) => `<button type="button" class="mv-seg-btn ${t.key === activeTab ? "active" : ""}" data-ltab="${t.key}">${t.label}</button>`).join("")}
      </div>
      <button type="button" id="btnLabGuide" class="mv-btn mv-btn-sm">📖 当前模型百科 (?)</button>
    </div>
    <div id="labRoot">
      <div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载机构级宏观模型…</p></div>
    </div>
  `;

  const labRoot = container.querySelector("#labRoot");

  // ==================== MODEL 1: RECESSION RADAR ====================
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
    const statusMap = {
      safe: { text: "绿灯 · 安全区", cls: "mv-lamp-safe" },
      watch: { text: "黄灯 · 警戒观察", cls: "mv-lamp-watch" },
      alert: { text: "红灯 · 衰退触发", cls: "mv-lamp-alert" },
    };
    const st = statusMap[sLatest.status] || statusMap.safe;
    const dist = Number((0.5 - sLatest.sahm).toFixed(2));
    let range = "20Y";

    labRoot.innerHTML = `
      <div class="mv-lab-kpi-grid mv-lab-kpi-3">
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">萨姆规则指标 (Sahm Rule)</span>
            <span class="mv-badge ${st.cls}">${st.text}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(sLatest.sahm, 2)}<span class="mv-card-unit">pct</span></div>
          <div class="mv-muted num">最新失业率 ${formatNum(sLatest.unrate)}% (${sLatest.date}) · ${dist > 0 ? `距 0.50% 警戒线尚余 +${dist.toFixed(2)}` : `已突破 0.50% 阈值`}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">美债 10Y−2Y 期限利差</span>
            <span class="mv-badge ${latestSpread[1] < 0 ? "mv-lamp-alert" : "mv-lamp-safe"}">${latestSpread[1] < 0 ? "倒挂中" : "正斜率"}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(latestSpread[1], 2)}<span class="mv-card-unit">%</span></div>
          <div class="mv-muted num">截止 ${latestSpread[0]} · 近阶段最深倒挂 ${Number.isFinite(min24mSpread) ? `${formatNum(min24mSpread, 2)}%` : "—"}</div>
        </article>
        <article class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="mv-muted" style="font-weight:600">美国非农就业（3 月均值）</span>
            <span class="mv-badge ${pay3mAvg < 100 ? "mv-lamp-watch" : "mv-lamp-safe"}">${pay3mAvg < 100 ? "就业降温" : "温和扩张"}</span>
          </div>
          <div class="mv-kpi-val num" style="margin:6px 0 4px">${formatNum(pay3mAvg, 1)}<span class="mv-card-unit">千人/月</span></div>
          <div class="mv-muted num">最新单月 ${formatNum(latestPay[1], 1)} 千人 (${latestPay[0]})</div>
        </article>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>萨姆规则衰退走势 vs NBER 衰退历史回测</h2>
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
            <h2>美债 10Y−2Y 期限利差走势（0% 倒挂分界）</h2>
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
        refLines: [{ value: 0.5, label: "衰退触发线 (0.50%)", colorVar: "--mv-up" }],
      });

      const alignedSp = alignSeriesWindow(spreadS, null, range);
      renderTimeSeriesChart(labRoot.querySelector("#spreadCanvas"), labRoot.querySelector("#spreadTip"), {
        dates: alignedSp.dates, timestamps: alignedSp.timestamps,
        series: [{ name: "美债 10Y-2Y 利差", values: alignedSp.primary, unit: "%", colorVar: "--mv-series-2", axis: "left", type: "line" }],
        recessions: manifest.recessions_us || [], showRecessions: true,
        refLines: [{ value: 0, label: "倒挂分界 (0.0%)", colorVar: "--mv-warn" }],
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

  // ==================== MODEL 2: CHINA 3 SCISSORS ====================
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
          <h2 style="margin:0;font-size:17px">中国核心「剪刀差」三联仪表盘</h2>
          <span class="mv-muted">穿透资金活化（M1−M2）、企业毛利（CPI−PPI）与跨境汇率压力（中美利差 vs 人民币）</span>
        </div>
        <div class="mv-seg" id="scRangeSeg">
          ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === range ? "active" : ""}" data-sr="${r}">${r}</button>`).join("")}
        </div>
      </div>

      <div class="mv-scissors-grid">
        <section class="mv-card">
          <div class="mv-clock-head">
            <div>
              <h2>1. M1 − M2 资金活化剪刀差</h2>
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
              <h2>2. CPI − PPI 利润分配剪刀差</h2>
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
      b1.textContent = last1 >= 0 ? "资金高度活化" : "定期沉淀偏强";
      b1.className = `mv-badge ${last1 >= 0 ? "mv-lamp-safe" : "mv-lamp-watch"}`;
      renderTimeSeriesChart(labRoot.querySelector("#sc1Canvas"), labRoot.querySelector("#sc1Tip"), {
        dates: a1.dates, timestamps: a1.timestamps,
        series: [{ name: "M1 − M2 剪刀差", values: d1, unit: "%", colorVar: "--mv-series-1", axis: "left", type: "area" }],
        refLines: [{ value: 0, label: "零轴 (0%)", colorVar: "--mv-text-muted" }],
      });

      const a2 = alignSeriesWindow(cpiS, ppiS, range);
      const d2 = computeDerivedSeries(a2, "spread");
      const valid2 = d2.filter((v) => v !== null);
      const last2 = valid2.length ? valid2[valid2.length - 1] : null;
      labRoot.querySelector("#sc2Meta").textContent = `最新差值 ${formatNum(last2)}% · CPI ${formatNum(store.getIndicatorMeta("cn_cpi_yoy")?.latest_value)}% / PPI ${formatNum(store.getIndicatorMeta("cn_ppi_yoy")?.latest_value)}%`;
      const b2 = labRoot.querySelector("#sc2Badge");
      b2.textContent = last2 >= 0 ? "下游成本占优" : "上游涨价挤压";
      b2.className = `mv-badge ${last2 >= 0 ? "mv-lamp-safe" : "mv-lamp-watch"}`;
      renderTimeSeriesChart(labRoot.querySelector("#sc2Canvas"), labRoot.querySelector("#sc2Tip"), {
        dates: a2.dates, timestamps: a2.timestamps,
        series: [{ name: "CPI − PPI 剪刀差", values: d2, unit: "%", colorVar: "--mv-series-3", axis: "left", type: "area" }],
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

  // ==================== MODEL 3: LEAD-LAG SCANNER ====================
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

  // ==================== MODEL 4: REAL POLICY RATE & FIVE CENTRAL BANKS ====================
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
    let lowerMode = "cb"; // cb | inflation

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
          <div class="mv-muted num">核心CPI − 整体CPI (${stickyGap > 0 ? "服务粘性偏强" : "能源拉动偏强"})</div>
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
          { color: "#f59e0b", label: "日本 BOJ" },
        ]);
        // Use ffill: true so step-wise policy rates (ECB, LPR, BOE, BOJ) never have gaps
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
            { name: "日本 BOJ", values: fYms.map((y) => mJp.get(y) ?? null), unit: "%", color: "#f59e0b", axis: "left", type: "line" },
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

  // ==================== MODEL 5: 12x12 CORRELATION MATRIX ====================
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
      const a = Math.min(0.85, Math.abs(r) * 0.78 + 0.06);
      return r >= 0 ? `rgba(228, 88, 62, ${a.toFixed(2)})` : `rgba(22, 119, 255, ${a.toFixed(2)})`;
    };

    const renderPairBar = (pair) => {
      const bar = labRoot.querySelector("#mxPairBar");
      if (!pair) { bar.classList.add("hidden"); return; }
      const mA = store.getIndicatorMeta(pair.idA);
      const mB = store.getIndicatorMeta(pair.idB);
      const absR = Math.abs(pair.r);
      const str = absR >= 0.7 ? "强" : absR >= 0.4 ? "中等" : "弱";
      const dir = pair.r >= 0 ? "正相关（同向共振）" : "负相关（反向对冲）";
      bar.innerHTML = `
        <div>
          <strong>${mA?.name} × ${mB?.name}</strong>
          <span class="mv-badge mv-badge-brand num" style="margin-left:6px">r = ${pair.r > 0 ? `+${pair.r.toFixed(2)}` : pair.r.toFixed(2)} (n=${pair.n}月)</span>
          <div class="mv-muted" style="margin-top:3px">呈现${str}${dir}；若存在数月传导时滞，建议点击右侧测领先-滞后关系。</div>
        </div>
        <div class="mv-btn-group">
          <button type="button" class="mv-btn mv-btn-sm" id="btnMxExp">📊 去数据浏览器双轴对比</button>
          <button type="button" class="mv-btn mv-btn-sm mv-btn-primary" id="btnMxLL">⏱ 测领先-滞后时滞</button>
        </div>
      `;
      bar.classList.remove("hidden");
      bar.querySelector("#btnMxExp").onclick = () =>
        ctx.navigate("explorer", { id: pair.idA, cmp: pair.idB, mode: "dual", range: windowYears > 0 ? `${windowYears}Y` : "MAX" });
      bar.querySelector("#btnMxLL").onclick = () => { leadA = pair.idA; leadB = pair.idB; activeTab = "leadlag"; renderActiveTab(); };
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

  // ==================== MODEL 6: HISTORICAL ANALOG MATCHER ====================
  const renderAnalogModel = async () => {
    clearObservers();
    let regionKey = "us"; // us | cn
    let targetId = ANALOG_PROFILES[regionKey].defaultTarget;
    let analogRes = null;

    labRoot.innerHTML = `
      <div class="mv-radar-toolbar">
        <div class="mv-seg" id="anRegionSeg">
          <button type="button" class="mv-seg-btn active" data-areg="us">🇺🇸 美国宏观指纹 (5维)</button>
          <button type="button" class="mv-seg-btn" data-areg="cn">🇨🇳 中国宏观指纹 (5维)</button>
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
          <div class="mv-seg" id="anTargetSeg">
            ${ANALOG_TARGETS.map((t) => `<button type="button" class="mv-seg-btn ${t.id === targetId ? "active" : ""}" data-atgt="${t.id}">${t.label}</button>`).join("")}
          </div>
        </div>
        <div id="anOutcomeSummary" class="mv-guide-summary-banner" style="margin-bottom:10px">—</div>
        <div class="mv-chart-wrap" id="anCanvasWrap" style="height:310px">
          <canvas id="anCanvas"></canvas>
          <div id="anTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      ${renderModelGuideCard("historical_analog")}
    `;

    const ANALOG_COLORS = ["#e4583e", "#1677ff", "#10b981"];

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
      labRoot.querySelectorAll("#anTargetSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x.dataset.atgt === targetId));
      runAnalog();
    });
    labRoot.querySelector("#anTargetSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-atgt]");
      if (!b) return;
      targetId = b.dataset.atgt;
      labRoot.querySelectorAll("#anTargetSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      runAnalog();
    });

    await runAnalog();
    const obs = new ResizeObserver(() => drawReplay());
    obs.observe(labRoot.querySelector("#anCanvasWrap"));
    activeObservers.push(obs);
  };

  // ==================== MODEL 7: FINANCIAL STRESS & YIELD CURVE ====================
  const renderStressModel = async () => {
    clearObservers();
    labRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载美中收益率曲线与四维金融压力因子…</p></div>`;

    const ids = [
      "us_fed_funds", "us_2y_yield", "us_10y_yield", "us_30y_yield",
      "cn_shibor_on", "cn_2y_yield", "cn_10y_yield",
      "us_vix", "us_hy_oas", "us_dxy_broad", "us_real_10y_tips",
    ];
    const loaded = await Promise.all(ids.map((id) => store.loadSeries(id)));
    const sMap = new Map(ids.map((id, i) => [id, loaded[i]]));

    const latestDateUs = store.getIndicatorMeta("us_10y_yield")?.latest_date || "2026-12-01";
    const date1yAgo = computeRangeCutoff(latestDateUs, "1Y");
    const date3yAgo = computeRangeCutoff(latestDateUs, "3Y");

    const usNow = [getValueAtOrBefore(sMap.get("us_fed_funds")), getValueAtOrBefore(sMap.get("us_2y_yield")), getValueAtOrBefore(sMap.get("us_10y_yield")), getValueAtOrBefore(sMap.get("us_30y_yield"))];
    const us1y = [getValueAtOrBefore(sMap.get("us_fed_funds"), date1yAgo), getValueAtOrBefore(sMap.get("us_2y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("us_10y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("us_30y_yield"), date1yAgo)];
    const us3y = [getValueAtOrBefore(sMap.get("us_fed_funds"), date3yAgo), getValueAtOrBefore(sMap.get("us_2y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("us_10y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("us_30y_yield"), date3yAgo)];

    const cnNow = [getValueAtOrBefore(sMap.get("cn_shibor_on")), getValueAtOrBefore(sMap.get("cn_2y_yield")), getValueAtOrBefore(sMap.get("cn_10y_yield")), null];
    const cn1y = [getValueAtOrBefore(sMap.get("cn_shibor_on"), date1yAgo), getValueAtOrBefore(sMap.get("cn_2y_yield"), date1yAgo), getValueAtOrBefore(sMap.get("cn_10y_yield"), date1yAgo), null];
    const cn3y = [getValueAtOrBefore(sMap.get("cn_shibor_on"), date3yAgo), getValueAtOrBefore(sMap.get("cn_2y_yield"), date3yAgo), getValueAtOrBefore(sMap.get("cn_10y_yield"), date3yAgo), null];

    const usDiag = diagnoseCurveShape(usNow[0], usNow[1], usNow[2]);
    const cnDiag = diagnoseCurveShape(cnNow[0], cnNow[1], cnNow[2]);
    const stress = computeFinancialStressIndex(sMap);
    const stLatest = stress.latest || { score: 50, date: "—", factorCount: 4, regime: { label: "中性常态", cls: "mv-badge-brand" } };

    let show1y = true;
    let show3y = false;
    let stressRange = "10Y";

    labRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>美中完整国债收益率曲线快照（O/N · 2Y · 10Y · 30Y）</h2>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px">
              <span class="mv-badge ${usDiag.cls}">美债形态：${usDiag.label}</span>
              <span class="mv-badge ${cnDiag.cls}">中债形态：${cnDiag.label}</span>
              <div id="ycLegend"></div>
            </div>
          </div>
          <div class="mv-btn-group">
            <label class="mv-btn mv-btn-sm" style="cursor:pointer"><input id="chkYc1y" type="checkbox" checked style="margin:0" /> 叠加 1 年前</label>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer"><input id="chkYc3y" type="checkbox" style="margin:0" /> 叠加 3 年前</label>
          </div>
        </div>
        <div class="mv-chart-wrap" id="ycWrap" style="height:280px">
          <canvas id="ycCanvas"></canvas>
          <div id="ycTip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <div class="mv-stress-top-grid">
        <article class="mv-card" style="display:flex;flex-direction:column;justify-content:center">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="mv-muted" style="font-weight:600">全球金融压力综合温度计</span>
            <span class="mv-badge ${stLatest.regime.cls}">${stLatest.regime.label}</span>
          </div>
          <div class="mv-kpi-val num" style="font-size:36px;margin:8px 0 4px">${stLatest.score}<span class="mv-card-unit">/ 100</span></div>
          <div class="mv-pct-track" style="margin:6px 0"><span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, stLatest.score))}%"></span></div>
          <div class="mv-muted num">截止 ${stLatest.date} · 当前基于 ${stLatest.factorCount} 维风险因子等权合成</div>
          <div class="mv-muted" style="margin-top:6px;line-height:1.5;color:var(--mv-text-2)">${stress.driverSummary}</div>
        </article>

        <div class="mv-lab-kpi-grid mv-lab-kpi-2 mv-stress-factors" style="margin-bottom:0">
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
              <div class="mv-muted num" style="margin-top:4px">${f.scaleNote} · 最新 ${f.latestDate}</div>
            </article>`
            )
            .join("")}
        </div>
      </div>

      <section class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <h2>全球金融压力指数历史演变（0–100）</h2>
            ${inlineLegendHtml([{ color: "--mv-series-1", label: "综合金融压力指数 (0-100)" }, { color: "--mv-recession", label: "NBER 衰退期" }])}
          </div>
          <div class="mv-seg" id="stRangeSeg">
            ${["3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === stressRange ? "active" : ""}" data-str="${r}">${r}</button>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="stWrap" style="height:260px">
          <canvas id="stCanvas"></canvas>
          <div id="stTip" class="mv-tooltip hidden"></div>
        </div>
        <p class="mv-muted" style="margin:8px 0 0">口径说明：高收益债信用利差（HY OAS）采用 ICE BofA 1997–2026 长期信用周期绝对刻度（2.5%→10 分，3.5%→28 分，4.5%→50 分，6.0%→75 分，8.5%→95 分），其余 3 因子采用全历史分位；月初过渡期相差 ≤1 个月的日频因子自动前向衔接 1 期以确保当前综合分覆盖完整 4 维。</p>
      </section>

      ${renderModelGuideCard("stress_curve")}
    `;

    const drawYieldCurve = () => {
      const usCol = cssVar("--mv-series-2", "#1677ff");
      const cnCol = cssVar("--mv-series-1", "#e4583e");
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
        series: [{ name: "金融压力指数", values: sV, unit: "分", colorVar: "--mv-series-1", axis: "left", type: "area" }],
        recessions: manifest.recessions_us || [], showRecessions: true,
        refLines: [
          { value: 60, label: "警戒线 (60)", colorVar: "--mv-warn" },
          { value: 80, label: "危机高压 (80)", colorVar: "--mv-up" },
        ],
      });
    };

    const drawAll = () => {
      drawYieldCurve();
      drawStressHistory();
    };

    labRoot.querySelector("#chkYc1y").addEventListener("change", (e) => { show1y = e.target.checked; drawYieldCurve(); });
    labRoot.querySelector("#chkYc3y").addEventListener("change", (e) => { show3y = e.target.checked; drawYieldCurve(); });
    labRoot.querySelector("#stRangeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-str]");
      if (!b) return;
      stressRange = b.dataset.str;
      labRoot.querySelectorAll("#stRangeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawStressHistory();
    });

    drawAll();
    const obs = new ResizeObserver(() => drawAll());
    obs.observe(labRoot.querySelector("#ycWrap"));
    activeObservers.push(obs);
  };

  const renderActiveTab = async () => {
    syncUrlState({
      view: "lab",
      tab: activeTab,
      a: activeTab === "leadlag" ? leadA : "",
      b: activeTab === "leadlag" ? leadB : "",
    });
    container.querySelectorAll("#labTabSeg .mv-seg-btn").forEach((b) =>
      b.classList.toggle("active", b.dataset.ltab === activeTab)
    );
    if (activeTab === "recession") await renderRecessionModel();
    else if (activeTab === "scissors") await renderScissorsModel();
    else if (activeTab === "leadlag") await renderLeadLagModel();
    else if (activeTab === "realrate") await renderRealRateModel();
    else if (activeTab === "matrix") await renderMatrixModel();
    else if (activeTab === "analog") await renderAnalogModel();
    else if (activeTab === "stress") await renderStressModel();
  };

  container.querySelector("#labTabSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ltab]");
    if (!btn) return;
    activeTab = btn.dataset.ltab;
    renderActiveTab();
  });

  const getCurrentGuideKey = () => LAB_TABS.find((t) => t.key === activeTab)?.guide || "recession_radar";
  container.querySelector("#btnLabGuide").addEventListener("click", () => ctx.openKnowledge(getCurrentGuideKey()));

  const onTheme = () => renderActiveTab();
  window.addEventListener("mv-theme-change", onTheme);

  await renderActiveTab();

  return {
    getKnowledgeKey: getCurrentGuideKey,
    destroy: () => {
      clearObservers();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
