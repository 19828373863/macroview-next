/**
 * View 2: Data Explorer Pro
 * - Primary 3-mode stage switcher: [时间序列 | 季节性叠合 (C6) | 历史分布]
 * - C1 Multi-Series AST Formula & Factor Synthesizer (2-5 variables A..E + direct indicator IDs, zero eval)
 * - C6 5-Year Seasonal Overlay (5Y Min-Max shaded band + 5Y Median dashed line + Monthly/Weekly/Quarterly)
 * - Statistical Overlays (MA, ±1σ/2σ bands, Base=100, NBER recessions, Historical Events, Brush Zoom)
 */
import {
  alignSeriesWindow,
  buildAiPrompt,
  computeDerivedSeries,
  computeInstantInsights,
  computeMovingAverage,
  computeStatsBands,
  formatDelta,
  formatNum,
  freqLabel,
  normalizeBase100,
} from "../analytics.js";
import {
  exportCanvasPng,
  renderTimeSeriesChart,
} from "../charts.js";
import {
  FORMULA_FUNCTIONS_DOC,
  FORMULA_LIBRARY,
  VAR_SLOTS,
  alignNamedSeriesMap,
  buildDistributionModel,
  buildSeasonalOverlayModel,
  describeFormulaExpression,
  evaluateFormulaOnAligned,
  extractFormulaRefs,
  parseFormulaAst,
  renderDistributionHistogram,
  renderSeasonalOverlayChart,
} from "../formula_engine.js";
import { icon } from "../icons.js";
import { ensureKnowledgeShard, renderIndicatorGuideHtml } from "../knowledge.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { buildHierarchicalBuckets, sortSubGroups, store, syncUrlState } from "../store.js";

const MACRO_PRESETS = [
  { key: "cn_us_10y", label: "中美 10Y 利差", id: "cn_10y_yield", cmp: "us_10y_yield", mode: "spread", range: "5Y" },
  { key: "cpi_ppi", label: "中国 CPI − PPI 差值", id: "cn_cpi_yoy", cmp: "cn_ppi_yoy", mode: "spread", range: "5Y" },
  { key: "m1_m2", label: "中国 M1 − M2 差值", id: "cn_m1_yoy", cmp: "cn_m2_yoy", mode: "spread", range: "5Y" },
  { key: "cn_stock_bond", label: "沪深 300 vs 中债 10Y", id: "cn_csi300", cmp: "cn_10y_yield", mode: "dual", range: "5Y" },
  { key: "gold_tips", label: "现货黄金 vs 美债 10Y TIPS", id: "global_gold", cmp: "us_real_10y_tips", mode: "dual", range: "10Y" },
  { key: "copper_gold", label: "铜金比 (铜 / 黄金)", id: "global_copper", cmp: "global_gold", mode: "ratio", range: "10Y" },
  { key: "hsi_tips", label: "恒生指数 vs 美债 10Y TIPS", id: "hk_hsi", cmp: "us_real_10y_tips", mode: "dual", range: "5Y" },
  { key: "us_real_10y", label: "美国 10Y 收益率 − CPI", id: "us_10y_yield", cmp: "us_cpi_yoy", mode: "spread", range: "5Y" },
  { key: "pce_fed", label: "核心 PCE vs 联储利率", id: "us_core_pce_yoy", cmp: "us_fed_funds", mode: "dual", range: "10Y" },
  { key: "walcl_ndx", label: "美联储总资产 (WALCL) vs 纳指", id: "us_fed_assets", cmp: "us_nasdaq", mode: "dual", range: "5Y" },
  { key: "t10y3m_nfci", label: "美债 10Y-3M vs 芝加哥 NFCI", id: "us_10y3m_spread", cmp: "us_nfci", mode: "dual", range: "10Y" },
  { key: "tips_sp500", label: "美债 TIPS 实际利率 vs 标普 500", id: "us_real_10y_tips", cmp: "us_sp500", mode: "dual", range: "5Y" },
  { key: "g2_m2", label: "中美 M2 同比对比", id: "cn_m2_yoy", cmp: "us_m2_yoy", mode: "dual", range: "10Y" },
];

const AUTO_MA_PERIOD = { D: 20, W: 12, M: 6, Q: 4, Y: 3 };

const CRISIS_PRESETS = [
  {
    key: "dotcom_2000",
    label: "1999–2003 科网周期",
    from: "1999-01-01",
    to: "2003-06-30",
    summary: "1999–2003 年观测窗口：涵盖 2000 年纳斯达克回撤、2001 年 NBER 衰退区间及美联储联邦基金利率下调期。",
  },
  {
    key: "gfc_2008",
    label: "2007–2010 金融危机",
    from: "2007-01-01",
    to: "2010-12-31",
    summary: "2007–2010 年观测窗口：涵盖 2008 年美国次贷事件、美联储降息至 0–0.25% 并启动首轮购债，以及中国 2009 年信贷扩张期。",
  },
  {
    key: "cn_2015",
    label: "2014–2017 区间",
    from: "2014-06-01",
    to: "2017-12-31",
    summary: "2014–2017 年观测窗口：涵盖 2015 年人民币汇改、中国 PPI 由负转正及美联储 2015 年底启动加息。",
  },
  {
    key: "covid_2020",
    label: "2019–2021 疫情期",
    from: "2019-10-01",
    to: "2021-12-31",
    summary: "2019–2021 年观测窗口：涵盖 2020 年新冠疫情冲击、美联储降息至零并扩表，以及 2021 年全球通胀回升。",
  },
  {
    key: "hike_2022",
    label: "2022–2024 加息期",
    from: "2022-01-01",
    to: "2024-12-31",
    summary: "2022–2024 年观测窗口：涵盖美联储累计加息 525bp、资产负债表缩减与主要经济体收益率上行阶段。",
  },
  {
    key: "now_2025",
    label: "2024–至今 近期窗口",
    from: "2024-06-01",
    to: "",
    summary: "2024 年 6 月至今的近期官方观测窗口，用于横向核对各项宏观指标最新读数与变动。",
  },
];

const MAX_EVENT_MARKERS = 8;

let macroEventsCache = null;
let macroEventsPromise = null;

async function loadMacroEvents() {
  if (macroEventsCache !== null) return macroEventsCache;
  if (macroEventsPromise) return macroEventsPromise;

  macroEventsPromise = (async () => {
    try {
      const res = await fetch("./data/macro_events.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list = (json && (json.events || [])) || [];
      macroEventsCache = list.filter(
        (ev) => ev && typeof ev.start === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(ev.start)
      );
    } catch {
      macroEventsCache = [];
    } finally {
      macroEventsPromise = null;
    }
    return macroEventsCache;
  })();

  return macroEventsPromise;
}

function normalizeEventDate(start) {
  const s = String(start || "");
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function pickEvenlySpaced(items, limit) {
  if (!items.length || limit <= 0) return [];
  if (items.length <= limit) return items.slice();
  if (limit === 1) return [items[0]];
  const out = [];
  const step = (items.length - 1) / (limit - 1);
  for (let i = 0; i < limit; i++) {
    const item = items[Math.round(i * step)];
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

function selectEventsForRange(events, primaryMeta, dates) {
  if (!Array.isArray(events) || !events.length || !dates.length) return [];
  const startDate = String(dates[0] || "");
  const endDate = String(dates[dates.length - 1] || "");
  if (!startDate || !endDate) return [];

  const inRange = events
    .map((ev) => ({ ...ev, _date: normalizeEventDate(ev.start) }))
    .filter((ev) => ev._date && ev._date >= startDate && ev._date <= endDate)
    .sort((a, b) => a._date.localeCompare(b._date));
  if (!inRange.length) return [];

  const region = primaryMeta?.region || "";
  const preferred = inRange.filter((ev) => ev.region === region || ev.region === "全球");
  const others = inRange.filter((ev) => ev.region !== region && ev.region !== "全球");

  let picked;
  if (preferred.length >= MAX_EVENT_MARKERS) {
    picked = pickEvenlySpaced(preferred, MAX_EVENT_MARKERS);
  } else {
    picked = [
      ...preferred,
      ...pickEvenlySpaced(others, MAX_EVENT_MARKERS - preferred.length),
    ].sort((a, b) => a._date.localeCompare(b._date));
  }

  return picked.slice(0, MAX_EVENT_MARKERS).map((ev) => ({
    date: ev.start.length === 7 ? `${ev.start}-01` : ev.start,
    label: ev.short_label || (ev.title || "").slice(0, 8),
  }));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function encodeFormulaForStudio(title, unit, range, expr, bindings, showBands) {
  const payload = {
    t: title,
    s: `自定义公式合成：${expr}${unit ? ` (${unit})` : ""}`,
    r: ["1Y", "3Y", "5Y", "10Y", "MAX"].includes(range) ? range : "5Y",
    p: "ft",
    rec: 1,
    sb: showBands ? 1 : 0,
    it: [],
    f: [
      {
        e: expr,
        b: bindings,
        n: title.slice(0, 48),
        a: "left",
        t: "line",
        v: 1,
        u: unit || "",
      },
    ],
    ev: [],
  };
  return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}

function buildFormulaInsights(formulaTitle, expr, unit, stats) {
  if (!stats || !stats.count) {
    return [
      {
        kicker: "FORMULA · 合成序列状态",
        body: "当前时间窗口内有效重叠观测不足，请检查公式变量频率跨度或切换至更长窗口（如 10Y / MAX）。",
      },
    ];
  }
  const u = unit ? ` ${escapeHtml(unit)}` : "";
  const zStr =
    stats.zScoreLatest !== null
      ? `${stats.zScoreLatest > 0 ? "+" : ""}${stats.zScoreLatest.toFixed(2)}σ`
      : "—";
  const dStr =
    stats.delta !== null ? `${stats.delta > 0 ? "+" : ""}${formatNum(stats.delta)}${u}` : "—";
  return [
    {
      kicker: "LATEST & Z-SCORE · 最新合成读数",
      body: `截至 <strong class="num">${stats.latestDate}</strong>，<code>${escapeHtml(expr)}</code> 录得 <strong class="num">${formatNum(stats.latest)}${u}</strong>，较上期变动 <strong class="num">${dStr}</strong>，窗口 Z-Score 为 <strong class="num">${zStr}</strong>。`,
    },
    {
      kicker: "QUANTILES · 窗口分位数结构",
      body: `当前读数处于所选窗口 <strong class="num">${stats.percentileWindow ?? "—"}%</strong> 分位；P10 / 中位数(P50) / P90 分别为 <strong class="num">${formatNum(stats.p10)}</strong> / <strong class="num">${formatNum(stats.median)}</strong> / <strong class="num">${formatNum(stats.p90)}${u}</strong>。`,
    },
    {
      kicker: "MEAN & DISPERSION · 均值与标准差",
      body: `窗口有效样本 <strong class="num">N = ${stats.count}</strong> 期，算术均值 <strong class="num">${formatNum(stats.mean)}${u}</strong>，样本标准差 <strong class="num">${formatNum(stats.std)}${u}</strong>。`,
    },
    {
      kicker: "EXTREMA · 窗口历史极值锚点",
      body: `窗口最高值 <strong class="num">${formatNum(stats.max)}${u}</strong>（${stats.maxDate}），窗口最低值 <strong class="num">${formatNum(stats.min)}${u}</strong>（${stats.minDate}），全幅极差 <strong class="num">${formatNum(stats.max - stats.min)}${u}</strong>。`,
    },
  ];
}

export async function mountExplorerView(container, ctx, routeState) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();

  const defaultId = store.getIndicatorMeta(routeState.id) ? routeState.id : (indicators[0]?.id || "cn_gdp_yoy");
  const initCmp =
    store.getIndicatorMeta(routeState.cmp) && routeState.cmp !== defaultId ? routeState.cmp : "";
  const state = {
    id: defaultId,
    cmp: initCmp,
    varC: store.getIndicatorMeta(routeState.c) ? routeState.c : "",
    varD: store.getIndicatorMeta(routeState.d) ? routeState.d : "",
    varE: store.getIndicatorMeta(routeState.e) ? routeState.e : "",
    mode: ["dual", "spread", "ratio", "formula"].includes(routeState.mode) ? routeState.mode : "dual",
    viewMode: ["timeseries", "seasonal", "dist"].includes(routeState.vmode) ? routeState.vmode : "timeseries",
    seasonGran: ["auto", "month", "week", "quarter"].includes(routeState.sgran) ? routeState.sgran : "auto",
    seasonShowYears: true,
    formulaExpr: routeState.fexpr || (initCmp ? "A - B" : "zscore(A, 36)"),
    formulaUnit: routeState.funit || "",
    showExtraVars: Boolean(routeState.c || routeState.d || routeState.e),
    range: ["1Y", "3Y", "5Y", "10Y", "MAX"].includes(routeState.range) ? routeState.range : "5Y",
    ctype: routeState.ctype || "",
    from: routeState.from || "",
    to: routeState.to || "",
    activeCrisis: "",
    showRecessions: true,
    showEvents: false,
    showMa: false,
    showBands: false,
    showExtrema: true,
    base100: false,
    sidebarQuery: "",
    sidebarRegion: "ALL",
    onlyImportant: false,
    onlyFavorites: false,
    tableMode: "aligned",
    tableDesc: true,
    page: 1,
    pageSize: 25,
  };

  let lastData = null;
  let seasonModel = null;
  let distModel = null;
  let resizeObs = null;

  const buildGroupedIndicatorOptions = (selectedId, emptyLabel = "未绑定（可选）", excludeId = "") => {
    const pool = excludeId ? indicators.filter((i) => i.id !== excludeId) : indicators;
    const optGroups = buildHierarchicalBuckets(pool)
      .flatMap((gb) =>
        gb.subBuckets.map((sb) => {
          const opts = sb.items
            .map(
              (i) =>
                `<option value="${i.id}" ${i.id === selectedId ? "selected" : ""}>${escapeHtml(i.name)} (${escapeHtml(i.unit)})</option>`
            )
            .join("");
          return `<optgroup label="${escapeHtml(`${gb.groupNum} ${gb.group} · ${sb.code} ${sb.subGroup} (${sb.items.length})`)}">${opts}</optgroup>`;
        })
      )
      .join("");
    return `<option value="">${escapeHtml(emptyLabel)}</option>${optGroups}`;
  };

  container.innerHTML = `
    <div class="mv-workspace-shell mv-workspace-wide mv-fade-in" id="expShell">
      <aside class="mv-vrail mv-sidebar-desktop" aria-label="指标与情景目录">
        <div class="mv-rail-head">
          <span class="mv-rail-title">EXPLORER · ${indicators.length}</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body" id="desktopSidebar"></div>
      </aside>

      <div class="mv-explorer-main">
        <!-- Main KPI & Chart Card -->
        <section class="mv-card" id="expStageCard">
          <div class="mv-kpi-header">
            <div>
              <div class="mv-kpi-title-row">
                <h1 id="expTitle">加载中…</h1>
                <span id="expBadges" class="mv-meta-strip"></span>
              </div>
              <div class="mv-kpi-metrics">
                <span id="expLatestVal" class="mv-kpi-val">—</span>
                <span id="expDelta" class="mv-badge">—</span>
                <span id="expPctBadge" class="mv-badge mv-badge-brand">—</span>
              </div>
              <p id="expDesc" class="mv-muted" style="margin:6px 0 0;max-width:760px;line-height:1.5"></p>
            </div>
            <div class="mv-btn-group">
              <button id="btnFavCurrent" type="button" class="mv-btn mv-btn-sm">${icon("star", 13)} 收藏</button>
              <button id="btnOpenAi" type="button" class="mv-btn mv-btn-sm">${icon("terminal", 13)} 数据摘要</button>
              <details class="mv-flyout-details" id="expMoreMenu">
                <summary class="mv-btn mv-btn-sm">更多 <span class="mv-drawer-caret">▾</span></summary>
                <div class="mv-flyout-menu">
                  <button id="btnOpenKnow" type="button" class="mv-flyout-item">${icon("book", 13)} 查看指标词条</button>
                  <button id="btnCopyLink" type="button" class="mv-flyout-item">${icon("link", 13)} 复制分享链接</button>
                  <button id="btnEmbedWidget" type="button" class="mv-flyout-item">${icon("doc", 13)} 嵌入到 Notion / 网页</button>
                  <button id="btnExportPng" type="button" class="mv-flyout-item">${icon("image", 13)} 导出高清 PNG</button>
                </div>
              </details>
            </div>
          </div>

          <div class="mv-controls-row">
            <div class="mv-control-cluster" style="flex-wrap:wrap">
              <div class="mv-seg" id="viewModeSeg" aria-label="主图表分析视图切换">
                <button type="button" class="mv-seg-btn" data-vmode="timeseries">时间序列</button>
                <button type="button" class="mv-seg-btn" data-vmode="seasonal" title="季节性叠合 (C6)">季节性</button>
                <button type="button" class="mv-seg-btn" data-vmode="dist">历史分布</button>
              </div>
              <button type="button" id="btnQuickFormula" class="mv-btn mv-btn-sm" title="开启 C1 多序列自定义公式合成器">
                <span class="mono" style="font-weight:700">f(x)</span> 公式
              </button>
              <label class="mv-muted" for="selCompare" id="lblCompare">对比 B</label>
              <select id="selCompare" class="mv-select" style="min-width:175px;max-width:250px"></select>
              <button type="button" id="btnResetZoom" class="mv-btn mv-btn-sm mv-btn-primary hidden">↺ 重置缩放</button>
            </div>

            <div class="mv-control-cluster">
              <div class="mv-seg hidden" id="seasonGranSeg" aria-label="季节性时间粒度">
                <button type="button" class="mv-seg-btn" data-sgran="month">按月 (1–12月)</button>
                <button type="button" class="mv-seg-btn" data-sgran="week">按周 (W01–W52)</button>
              </div>
              <div class="mv-seg" id="rangeSeg">
                ${["1Y", "3Y", "5Y", "10Y", "MAX"]
                  .map((r) => `<button type="button" class="mv-seg-btn" data-range="${r}">${r}</button>`)
                  .join("")}
              </div>
            </div>
          </div>

          <!-- C1 Multi-Series Custom Formula & Factor Synthesizer Workbench -->
          <div id="expFormulaWorkbench" class="mv-formula-workbench hidden">
            <div class="mv-formula-head">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span class="mv-badge mv-badge-brand mono">C1 · FORMULA AST</span>
                <strong>多序列自定义公式与合成因子工作台</strong>
                <span class="mv-muted" style="font-size:12px">支持 A..E 变量或直接输入任意指标 ID（零 eval 安全解析）</span>
              </div>
              <div class="mv-btn-group">
                <select id="selFormulaTemplate" class="mv-select" style="max-width:240px" aria-label="内置客观公式模板">
                  <option value="">载入内置客观公式模板 (16项)…</option>
                  ${FORMULA_LIBRARY.map(
                    (tpl) =>
                      `<option value="${tpl.key}">[${escapeHtml(tpl.category)}] ${escapeHtml(tpl.label)}</option>`
                  ).join("")}
                </select>
                <button type="button" id="btnToggleExtraVars" class="mv-btn mv-btn-sm">+ 变量 C/D/E</button>
                <button type="button" id="btnFormulaToStudio" class="mv-btn mv-btn-sm">送入制图工坊 →</button>
                <button type="button" id="btnExitFormula" class="mv-btn mv-btn-sm">退出公式</button>
              </div>
            </div>

            <div class="mv-formula-vars-grid" id="expFormulaVarsGrid">
              <div class="mv-formula-var-pill">
                <span class="mv-formula-slot mono">A</span>
                <span id="lblVarAName" class="mv-tree-item-name" style="font-size:12px"></span>
              </div>
              <div class="mv-formula-var-pill">
                <span class="mv-formula-slot mono">B</span>
                <span id="lblVarBHint" class="mv-tree-item-name" style="font-size:12px"></span>
              </div>
            </div>

            <div id="expExtraVarsRow" class="mv-formula-extra-vars hidden">
              <div class="mv-formula-var-select">
                <span class="mv-formula-slot mono">C</span>
                <select id="selVarC" class="mv-select" style="flex:1;min-width:0"></select>
              </div>
              <div class="mv-formula-var-select">
                <span class="mv-formula-slot mono">D</span>
                <select id="selVarD" class="mv-select" style="flex:1;min-width:0"></select>
              </div>
              <div class="mv-formula-var-select">
                <span class="mv-formula-slot mono">E</span>
                <select id="selVarE" class="mv-select" style="flex:1;min-width:0"></select>
              </div>
            </div>

            <div class="mv-formula-input-row">
              <span class="mono mv-muted" style="font-weight:700;padding:0 4px">f =</span>
              <input
                id="inpFormulaExpr"
                type="text"
                class="mv-input mono"
                style="flex:1;min-width:210px"
                placeholder="例如: A - B, (A - B) * 100, zscore(A, 60) - zscore(B, 60), yoy(A), A / us_usdcny"
                value="${escapeHtml(state.formulaExpr)}"
                spellcheck="false"
              />
              <input
                id="inpFormulaUnit"
                type="text"
                class="mv-input mono"
                style="width:88px"
                placeholder="单位(可选)"
                maxlength="16"
                value="${escapeHtml(state.formulaUnit)}"
              />
              <button type="button" id="btnApplyFormula" class="mv-btn mv-btn-primary">计算合成</button>
            </div>

            <div class="mv-formula-fn-bar" id="expFormulaFnBar">
              <span class="mv-muted" style="font-size:11.5px">算子快捷插入：</span>
              ${FORMULA_FUNCTIONS_DOC.map(
                (fn) =>
                  `<button type="button" class="mv-preset-chip mono" style="font-size:11px;padding:2px 8px" data-fn-insert="${escapeHtml(fn.insert)}">${escapeHtml(fn.label)}</button>`
              ).join("")}
            </div>
            <div id="expFormulaError" class="mv-formula-err hidden"></div>
          </div>

          <!-- Smooth Collapsible Advanced Analysis & Overlay Drawer -->
          <details class="mv-toolbar-drawer" id="expAdvDrawer">
            <summary>
              <span class="mv-drawer-caret">▾</span>
              <span>高级分析选项（合成运算 · 统计通道 · 自选日期）</span>
              <span id="expAdvBadge" class="mv-badge mv-badge-brand hidden"></span>
            </summary>
            <div class="mv-toolbar-drawer-body">
              <div class="mv-drawer-field">
                <span class="mv-drawer-label">SYNTHESIS · 序列运算</span>
                <div class="mv-seg" id="modeSeg">
                  <button type="button" class="mv-seg-btn" data-mode="dual">双轴叠加</button>
                  <button type="button" class="mv-seg-btn" data-mode="spread">差值 A−B</button>
                  <button type="button" class="mv-seg-btn" data-mode="ratio">比值 A/B</button>
                  <button type="button" class="mv-seg-btn" data-mode="formula">公式 f(x)</button>
                </div>
              </div>

              <div class="mv-drawer-field">
                <span class="mv-drawer-label">CHART &amp; CYCLE · 形态与衰退带</span>
                <div class="mv-control-cluster">
                  <div class="mv-seg" id="ctypeSeg">
                    <button type="button" class="mv-seg-btn" data-ctype="line">折线</button>
                    <button type="button" class="mv-seg-btn" data-ctype="bar">柱状</button>
                  </div>
                  <label class="mv-btn mv-btn-sm" style="cursor:pointer">
                    <input id="chkRecession" type="checkbox" checked style="margin:0" /> 美国衰退带
                  </label>
                </div>
              </div>

              <div class="mv-drawer-field">
                <span class="mv-drawer-label">OVERLAYS · 统计叠加层</span>
                <div class="mv-control-cluster">
                  <button type="button" id="btnToggleMa" class="mv-toggle-chip">MA 均线</button>
                  <button type="button" id="btnToggleBands" class="mv-toggle-chip">±1σ/2σ</button>
                  <button type="button" id="btnToggleExtrema" class="mv-toggle-chip active">峰谷</button>
                  <button type="button" id="btnToggleBase100" class="mv-toggle-chip" title="双指标同轴对比时将窗口起点归一化为 100">基期=100</button>
                  <button type="button" id="btnToggleEvents" class="mv-toggle-chip">事件锚点</button>
                </div>
              </div>

              <div class="mv-drawer-field">
                <span class="mv-drawer-label">CUSTOM WINDOW · 起止日期</span>
                <div class="mv-control-cluster">
                  <input id="inpFrom" type="date" class="mv-input num" aria-label="开始日期" />
                  <span class="mv-muted">至</span>
                  <input id="inpTo" type="date" class="mv-input num" aria-label="结束日期" />
                </div>
              </div>
            </div>
          </details>

          <div style="margin-top:12px">
            <div id="crisisBanner" class="mv-crisis-banner hidden"></div>
            <div id="seasonSummaryStrip" class="mv-season-strip hidden"></div>
            <div id="chartLegend" class="mv-chart-legend"></div>
            <div id="chartError" class="mv-banner mv-banner-warn hidden" style="border-radius:10px;margin-bottom:10px"></div>
            <div id="chartWrap" class="mv-chart-wrap">
              <div id="chartSkeleton" class="mv-skeleton hidden" style="position:absolute;inset:0;z-index:10"></div>
              <canvas id="expCanvas"></canvas>
              <div id="expTooltip" class="mv-tooltip hidden"></div>
            </div>
            <div id="expSeasonMatrixWrap" class="mv-table-scroll hidden" style="margin-top:12px"></div>
          </div>
        </section>

        <!-- Zero-API Instant Insights -->
        <section id="insightsGrid" class="mv-insights-grid"></section>

        <!-- Inline Collapsible Macro Indicator Guide (open below chart for immediate meaning/caliber/official links) -->
        <details id="expInlineGuide" class="mv-card mv-guide-details" open>
          <summary class="mv-guide-summary">
            <div>
              <span class="mv-badge mv-badge-brand" style="margin-right:6px">口径与意义</span>
              <strong id="expGuideTitle">指标含义 · 统计口径 · 官网溯源</strong>
            </div>
            <span class="mv-muted mv-guide-toggle-hint">展开说明 ▾</span>
          </summary>
          <div id="expGuideBody" class="mv-guide-body"></div>
        </details>

        <!-- Paginated Historical Table -->
        <section class="mv-card">
          <div class="mv-table-head">
            <div class="mv-btn-group">
              <h2 class="mv-section-title">历史观测明细</h2>
              <div class="mv-seg" id="tableModeSeg">
                <button type="button" class="mv-seg-btn active" data-tmode="aligned">对齐明细</button>
                <button type="button" class="mv-seg-btn" data-tmode="primary">仅主指标原期</button>
              </div>
            </div>
            <div class="mv-btn-group">
              <button id="btnToggleSort" type="button" class="mv-btn mv-btn-sm">日期：最新在前 ↓</button>
              <button id="btnExportCsv" type="button" class="mv-btn mv-btn-sm">↓ 导出 CSV</button>
            </div>
          </div>
          <div class="mv-table-scroll">
            <table class="mv-table">
              <thead id="expTableHead"></thead>
              <tbody id="expTableBody"></tbody>
            </table>
          </div>
          <div id="expPagination" class="mv-pagination"></div>
        </section>
      </div>
    </div>
  `;

  const desktopSidebar = container.querySelector("#desktopSidebar");
  const mobileDrawerBody = document.getElementById("mobileDrawerBody");
  const mobileDrawer = document.getElementById("mobileDrawer");
  const selCompare = container.querySelector("#selCompare");
  const selVarC = container.querySelector("#selVarC");
  const selVarD = container.querySelector("#selVarD");
  const selVarE = container.querySelector("#selVarE");
  const inpFormulaExpr = container.querySelector("#inpFormulaExpr");
  const inpFormulaUnit = container.querySelector("#inpFormulaUnit");
  const expFormulaWorkbench = container.querySelector("#expFormulaWorkbench");
  const expExtraVarsRow = container.querySelector("#expExtraVarsRow");
  const expFormulaError = container.querySelector("#expFormulaError");
  const seasonGranSeg = container.querySelector("#seasonGranSeg");
  const seasonSummaryStrip = container.querySelector("#seasonSummaryStrip");
  const expSeasonMatrixWrap = container.querySelector("#expSeasonMatrixWrap");
  const inpFrom = container.querySelector("#inpFrom");
  const inpTo = container.querySelector("#inpTo");
  const chkRecession = container.querySelector("#chkRecession");
  const expCanvas = container.querySelector("#expCanvas");
  const expTooltip = container.querySelector("#expTooltip");
  const chartSkeleton = container.querySelector("#chartSkeleton");
  const chartError = container.querySelector("#chartError");
  const btnToggleMa = container.querySelector("#btnToggleMa");
  const btnToggleBands = container.querySelector("#btnToggleBands");
  const btnToggleExtrema = container.querySelector("#btnToggleExtrema");
  const btnToggleBase100 = container.querySelector("#btnToggleBase100");
  const btnToggleEvents = container.querySelector("#btnToggleEvents");
  const btnResetZoom = container.querySelector("#btnResetZoom");
  const btnQuickFormula = container.querySelector("#btnQuickFormula");

  const regions = store.getRegions();

  const getActiveBindings = () => {
    const b = { A: state.id };
    if (state.cmp) b.B = state.cmp;
    if (state.varC) b.C = state.varC;
    if (state.varD) b.D = state.varD;
    if (state.varE) b.E = state.varE;
    return b;
  };

  const renderSidebarInto = (host) => {
    if (!host) return;
    const q = state.sidebarQuery.trim().toLowerCase();
    const reg = state.sidebarRegion || "ALL";
    const isFiltering = Boolean(q) || reg !== "ALL" || state.onlyImportant || state.onlyFavorites;
    const accName = isFiltering ? "" : `name="exp-acc-${host.id || "rail"}"`;
    const activeMeta = store.getIndicatorMeta(state.id);
    const activeGroup = activeMeta?.group || groups[0];
    const activeSubGroup = activeMeta?.sub_group || "其他";
    const hasActivePreset = MACRO_PRESETS.some((p) => p.id === state.id && p.cmp === state.cmp && p.mode === state.mode);

    let matchedTotal = 0;
    const groupsHtml = groups
      .map((g, gIdx) => {
        const items = indicators.filter((i) => {
          if (i.group !== g) return false;
          if (state.onlyImportant && !i.important) return false;
          if (state.onlyFavorites && !store.isFavorite(i.id)) return false;
          if (reg !== "ALL" && i.region !== reg) return false;
          if (q && !`${i.name} ${i.region} ${i.group} ${i.sub_group || ""} ${i.source || ""} ${i.id}`.toLowerCase().includes(q)) return false;
          return true;
        });
        if (!items.length) return "";
        matchedTotal += items.length;

        const bySub = new Map();
        for (const it of items) {
          const sg = it.sub_group || "其他";
          if (!bySub.has(sg)) bySub.set(sg, []);
          bySub.get(sg).push(it);
        }
        const subKeys = sortSubGroups(g, bySub.keys());
        const isGroupOpen = isFiltering ? true : !hasActivePreset && !state.activeCrisis && g === activeGroup;
        const subAccName = isFiltering ? "" : `name="exp-sub-${host.id || "rail"}-${gIdx}"`;

        const subGroupsHtml = subKeys
          .map((sg, sIdx) => {
            const subItems = bySub.get(sg);
            const isSubOpen = isFiltering
              ? true
              : (g === activeGroup && sg === activeSubGroup) || subKeys.length === 1;
            return `
              <details class="mv-sub-acc" ${subAccName} ${isSubOpen ? "open" : ""}>
                <summary>
                  <span><span class="mono mv-muted" style="font-size:0.68rem;margin-right:4px">${gIdx + 1}.${sIdx + 1}</span>${escapeHtml(sg)}</span>
                  <span class="mono mv-muted" style="font-size:0.68rem">${subItems.length} <span class="mv-drawer-caret">▾</span></span>
                </summary>
                <nav class="mv-vnav">
                  ${subItems
                    .map((i) => {
                      const fav = store.isFavorite(i.id);
                      return `<button type="button" class="mv-vnav-btn ${i.id === state.id ? "active" : ""}" data-select-id="${i.id}">
                        <span class="mv-tree-item-name">${fav ? `${icon("starFill", 11)} ` : ""}${escapeHtml(i.name)}</span>
                        <span class="num mv-muted" style="font-size:0.74rem">${formatNum(i.latest_value)}</span>
                      </button>`;
                    })
                    .join("")}
                </nav>
              </details>
            `;
          })
          .join("");

        return `
          <details class="mv-rail-acc" ${accName} ${isGroupOpen ? "open" : ""}>
            <summary>
              <span><span class="mono mv-muted" style="font-size:0.7rem;margin-right:5px">0${gIdx + 1}</span>${escapeHtml(g)}</span>
              <span class="mono mv-muted" style="font-size:0.7rem">${items.length} <span class="mv-drawer-caret">▾</span></span>
            </summary>
            <div class="mv-rail-sublist">${subGroupsHtml}</div>
          </details>
        `;
      })
      .join("");

    const presetsHtml = MACRO_PRESETS.map((p) => {
      const on = p.id === state.id && p.cmp === state.cmp && p.mode === state.mode;
      return `<button type="button" class="mv-vnav-btn ${on ? "active" : ""}" data-preset="${p.key}"><span>${escapeHtml(p.label)}</span><span class="mono mv-muted" style="font-size:0.68rem">${p.mode === "spread" ? "A−B" : p.mode === "ratio" ? "A/B" : "双轴"}</span></button>`;
    }).join("");

    const formulaPresetsHtml = FORMULA_LIBRARY.map((f) => {
      const on = state.mode === "formula" && state.formulaExpr === f.expr && state.id === f.bindings.A;
      return `<button type="button" class="mv-vnav-btn ${on ? "active" : ""}" data-fpreset="${f.key}"><span>${escapeHtml(f.label)}</span><span class="mono mv-muted" style="font-size:0.68rem">${escapeHtml(f.unit)}</span></button>`;
    }).join("");

    const crisisHtml = CRISIS_PRESETS.map((c) => {
      const on = state.activeCrisis === c.key;
      return `<button type="button" class="mv-vnav-btn ${on ? "active" : ""}" data-crisis="${c.key}"><span>${escapeHtml(c.label)}</span><span class="mono mv-muted" style="font-size:0.68rem">${c.from.slice(0, 4)}</span></button>`;
    }).join("");

    const regionOpts = `<option value="ALL">全部经济体 (${indicators.length})</option>` +
      regions.map((r) => {
        const cnt = indicators.filter((x) => x.region === r).length;
        return `<option value="${escapeHtml(r)}" ${reg === r ? "selected" : ""}>${escapeHtml(r)} (${cnt})</option>`;
      }).join("");

    const favCount = store.getFavorites().length;
    host.innerHTML = `
      <input type="search" class="mv-input" data-side-search placeholder="检索 ${indicators.length} 项指标 / 经济体 / 子类… (/)" value="${escapeHtml(state.sidebarQuery)}" />
      <select class="mv-select" data-side-region aria-label="按经济体筛选" style="width:100%">${regionOpts}</select>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px">
        <label class="mv-muted" style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:0.75rem">
          <input type="checkbox" data-side-imp ${state.onlyImportant ? "checked" : ""} /> 仅核心
        </label>
        <label class="mv-muted" style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:0.75rem">
          <input type="checkbox" data-side-fav ${state.onlyFavorites ? "checked" : ""} /> 仅收藏 (${favCount})
        </label>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px">
        <div class="mv-rail-section-label">
          <span>官方指标分类</span>
          <span>${matchedTotal}/${indicators.length}</span>
        </div>
        ${groupsHtml || '<p class="mv-muted" style="padding:8px">无匹配指标</p>'}
        <div class="mv-rail-section-label mv-rail-section-divider">
          <span>快捷组合与窗口</span>
          <span>${MACRO_PRESETS.length + FORMULA_LIBRARY.length + CRISIS_PRESETS.length}</span>
        </div>
        <details class="mv-rail-acc" ${accName} ${!isFiltering && state.mode === "formula" ? "open" : ""}>
          <summary><span>公式合成库 (C1)</span><span class="mono mv-muted" style="font-size:0.7rem">${FORMULA_LIBRARY.length} <span class="mv-drawer-caret">▾</span></span></summary>
          <nav class="mv-vnav" style="margin-top:4px">${formulaPresetsHtml}</nav>
        </details>
        <details class="mv-rail-acc" ${accName} ${!isFiltering && hasActivePreset ? "open" : ""}>
          <summary><span>经典利差预设</span><span class="mono mv-muted" style="font-size:0.7rem">${MACRO_PRESETS.length} <span class="mv-drawer-caret">▾</span></span></summary>
          <nav class="mv-vnav" style="margin-top:4px">${presetsHtml}</nav>
        </details>
        <details class="mv-rail-acc" ${accName} ${!isFiltering && state.activeCrisis ? "open" : ""}>
          <summary><span>历史危机复盘</span><span class="mono mv-muted" style="font-size:0.7rem">${CRISIS_PRESETS.length} <span class="mv-drawer-caret">▾</span></span></summary>
          <nav class="mv-vnav" style="margin-top:4px">${crisisHtml}</nav>
        </details>
      </div>
    `;
    requestAnimationFrame(() => syncGlidersIn(host));
  };

  const renderSidebars = () => {
    renderSidebarInto(desktopSidebar);
    renderSidebarInto(mobileDrawerBody);
  };

  const syncCompareAndFormulaSelects = () => {
    selCompare.innerHTML = buildGroupedIndicatorOptions(state.cmp, "不叠加对比", state.id);

    selVarC.innerHTML = buildGroupedIndicatorOptions(state.varC, "变量 C：未绑定");
    selVarD.innerHTML = buildGroupedIndicatorOptions(state.varD, "变量 D：未绑定");
    selVarE.innerHTML = buildGroupedIndicatorOptions(state.varE, "变量 E：未绑定");

    const metaA = store.getIndicatorMeta(state.id);
    const metaB = state.cmp ? store.getIndicatorMeta(state.cmp) : null;
    container.querySelector("#lblVarAName").textContent = metaA
      ? `${metaA.name} (${metaA.id})`
      : state.id;
    container.querySelector("#lblVarBHint").textContent = metaB
      ? `${metaB.name} (${metaB.id})`
      : "未选择（在上方「对比 B」选择，或在公式中直写指标 ID）";
  };

  const syncControlsUi = () => {
    const isDerivedAllowed = Boolean(state.cmp);
    const base100Allowed = Boolean(state.cmp) && state.mode === "dual" && state.viewMode === "timeseries";
    if (!base100Allowed && state.base100) state.base100 = false;

    container.querySelectorAll("#viewModeSeg .mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", state.viewMode === b.dataset.vmode);
    });

    const pMeta = store.getIndicatorMeta(state.id);
    const allowWeeklySeason =
      state.viewMode === "seasonal" &&
      state.mode !== "formula" &&
      (pMeta?.freq === "D" || pMeta?.freq === "W");
    seasonGranSeg.classList.toggle("hidden", !allowWeeklySeason);
    const effGran = state.seasonGran === "week" && allowWeeklySeason ? "week" : "month";
    seasonGranSeg.querySelectorAll(".mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.sgran === effGran);
    });
    container.querySelector("#rangeSeg").classList.toggle("hidden", state.viewMode === "seasonal");

    container.querySelectorAll("#modeSeg .mv-seg-btn").forEach((b) => {
      const m = b.dataset.mode;
      b.disabled = !isDerivedAllowed && (m === "spread" || m === "ratio");
      b.classList.toggle("active", state.mode === m);
    });
    btnQuickFormula.classList.toggle("mv-btn-primary", state.mode === "formula");
    expFormulaWorkbench.classList.toggle("hidden", state.mode !== "formula");
    expExtraVarsRow.classList.toggle("hidden", !state.showExtraVars);
    container.querySelector("#btnToggleExtraVars").textContent = state.showExtraVars
      ? "收起 C/D/E"
      : "+ 变量 C/D/E";
    inpFormulaExpr.value = state.formulaExpr;
    inpFormulaUnit.value = state.formulaUnit;

    container.querySelectorAll("#rangeSeg .mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", !state.from && !state.to && state.range === b.dataset.range);
    });
    const effType = state.ctype || pMeta?.default_chart || "line";
    container.querySelectorAll("#ctypeSeg .mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.ctype === effType);
    });
    const maPeriod = AUTO_MA_PERIOD[pMeta?.freq] || 6;
    btnToggleMa.textContent = `MA(${maPeriod}) 均线`;
    btnToggleMa.classList.toggle("active", state.showMa);
    btnToggleBands.classList.toggle("active", state.showBands);
    btnToggleExtrema.classList.toggle("active", state.showExtrema);
    btnToggleBase100.disabled = !base100Allowed;
    btnToggleBase100.classList.toggle("active", state.base100 && base100Allowed);
    btnToggleEvents.classList.toggle("active", state.showEvents);
    btnResetZoom.classList.toggle("hidden", state.viewMode !== "timeseries" || (!state.from && !state.to));

    inpFrom.value = state.from;
    inpTo.value = state.to;
    const advCount =
      (state.mode !== "dual" ? 1 : 0) +
      (state.showEvents ? 1 : 0) +
      (state.showMa ? 1 : 0) +
      (state.showBands ? 1 : 0) +
      (state.base100 && base100Allowed ? 1 : 0) +
      (state.from || state.to ? 1 : 0);
    const advBadge = container.querySelector("#expAdvBadge");
    if (advBadge) {
      advBadge.textContent = `已启用 ${advCount} 项`;
      advBadge.classList.toggle("hidden", advCount === 0);
    }
    const isFav = store.isFavorite(state.id);
    container.querySelector("#btnFavCurrent").innerHTML = `${icon(isFav ? "starFill" : "star", 13)} ${isFav ? "已收藏" : "收藏"}`;
    requestAnimationFrame(() => syncGlidersIn(container));
  };

  const renderSeasonalMatrixHtml = (sModel) => {
    if (!sModel?.ok || sModel.bucketCount > 12) return "";
    const head =
      `<tr><th>年份 / 基准</th>` +
      sModel.labels.map((lbl) => `<th class="num">${escapeHtml(lbl)}</th>`).join("") +
      `</tr>`;
    const yearRows = sModel.years
      .map(
        (row) =>
          `<tr class="${row.year === sModel.currentYear ? "mv-row-highlight" : ""}"><td class="num"><strong>${row.year}</strong></td>` +
          row.values
            .map((v) => `<td class="num">${v === null || !Number.isFinite(v) ? "—" : formatNum(v)}</td>`)
            .join("") +
          `</tr>`
      )
      .join("");
    const medRow =
      `<tr><td><strong>${sModel.lookbackYears}Y 同期中位数</strong></td>` +
      sModel.median
        .map((v) => `<td class="num">${v === null || !Number.isFinite(v) ? "—" : formatNum(v)}</td>`)
        .join("") +
      `</tr>`;
    const rangeRow =
      `<tr><td class="mv-muted">${sModel.lookbackYears}Y 极值下界 ~ 上界</td>` +
      sModel.labels
        .map((_, idx) => {
          const lo = sModel.bandMin[idx];
          const hi = sModel.bandMax[idx];
          return `<td class="num mv-muted" style="font-size:11px">${lo !== null && hi !== null ? `${formatNum(lo)}~${formatNum(hi)}` : "—"}</td>`;
        })
        .join("") +
      `</tr>`;
    return `<table class="mv-table"><thead>${head}</thead><tbody>${yearRows}${medRow}${rangeRow}</tbody></table>`;
  };

  const drawActiveChart = () => {
    if (!lastData) return;
    if (expCanvas.__mvCleanupOverlay) {
      expCanvas.__mvCleanupOverlay();
      expCanvas.__mvCleanupOverlay = null;
    }
    expTooltip.classList.add("hidden");

    const { primaryMeta, compareMeta, aligned, derived, formulaEval } = lastData;
    const isFormula = state.mode === "formula" && formulaEval;
    const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;
    const activeUnit = isFormula
      ? lastData.activeUnit
      : isDerived && state.mode === "ratio"
      ? "倍"
      : primaryMeta.unit;

    // ---------- VIEW MODE 2: C6 5-YEAR SEASONAL OVERLAY ----------
    if (state.viewMode === "seasonal") {
      const targetSeries = isFormula
        ? {
            freq: primaryMeta.freq === "Y" ? "M" : primaryMeta.freq,
            points: formulaEval.dates
              .map((d, idx) => [d, formulaEval.values[idx]])
              .filter((p) => p[1] !== null && Number.isFinite(p[1])),
          }
        : isDerived
        ? {
            freq: primaryMeta.freq === "Y" ? "M" : primaryMeta.freq,
            points: lastData.fullDerivedPoints || [],
          }
        : lastData.primarySeries;

      seasonModel = buildSeasonalOverlayModel(targetSeries, primaryMeta, {
        granularity: state.seasonGran,
        lookbackYears: 5,
      });

      if (!seasonModel.ok) {
        seasonSummaryStrip.classList.add("hidden");
        expSeasonMatrixWrap.classList.add("hidden");
        container.querySelector("#chartLegend").innerHTML = `<span class="mv-muted">${escapeHtml(seasonModel.message)}</span>`;
        renderTimeSeriesChart(expCanvas, expTooltip, { dates: [], timestamps: [], series: [] });
        return;
      }

      const colors = renderSeasonalOverlayChart(expCanvas, expTooltip, seasonModel, {
        unit: activeUnit,
        showAllYears: state.seasonShowYears,
      });
      const sm = seasonModel.summary;
      const uStr = activeUnit ? ` ${escapeHtml(activeUnit)}` : "";
      const diffStr =
        sm.vsMedian !== null ? `${sm.vsMedian > 0 ? "+" : ""}${formatNum(sm.vsMedian)}${uStr}` : "—";
      const posStr = sm.rangePos !== null ? `${Math.max(0, Math.min(100, sm.rangePos)).toFixed(0)}%` : "—";

      seasonSummaryStrip.innerHTML = `
        <div class="mv-season-kpis">
          <span class="mv-badge mv-badge-brand num">${seasonModel.currentYear} ${escapeHtml(sm.latestLabel)}：${formatNum(sm.latestVal)}${uStr}</span>
          <span class="mv-badge num">较 ${seasonModel.lookbackYears}Y 同期中位数：${diffStr}</span>
          <span class="mv-badge num">同期极值区间位置：${posStr}</span>
          <span class="mv-muted num" style="font-size:12px">历史中位峰值期：<strong>${escapeHtml(sm.peakLabel)}</strong> (${formatNum(sm.peakMedian)}) · 历史中位谷值期：<strong>${escapeHtml(sm.troughLabel)}</strong> (${formatNum(sm.troughMedian)})</span>
        </div>
        <button type="button" id="btnToggleSeasonYears" class="mv-btn mv-btn-sm">${state.seasonShowYears ? "隐藏其余单年细线" : "显示近 5 年单年细线"}</button>
      `;
      seasonSummaryStrip.classList.remove("hidden");
      seasonSummaryStrip.querySelector("#btnToggleSeasonYears")?.addEventListener("click", () => {
        state.seasonShowYears = !state.seasonShowYears;
        drawActiveChart();
      });

      container.querySelector("#chartLegend").innerHTML =
        `<div class="mv-legend-items">` +
        `<span><i class="mv-legend-dot" style="background:${colors?.curColor || "var(--mv-series-2)"}"></i>${seasonModel.currentYear}年 (最新年实线)</span>` +
        (seasonModel.prevYear !== null
          ? `<span><i class="mv-legend-dot" style="background:${colors?.prevColor || "var(--mv-series-1)"}"></i>${seasonModel.prevYear}年 (上年对照)</span>`
          : "") +
        `<span><i class="mv-legend-dot" style="background:${colors?.medColor || "var(--mv-text-2)"};height:2px;border-radius:0"></i>${seasonModel.lookbackYears}Y 同期中位数 (虚线)</span>` +
        `<span><i class="mv-legend-dot" style="background:var(--mv-band-inner);border:1px solid var(--mv-border-strong)"></i>${seasonModel.lookbackYears}Y 同期极值阴影带 (${seasonModel.histYearRange})</span>` +
        `</div><span class="mv-muted num">季节性维度：${seasonModel.bucketCount} 期</span>`;

      const matrixHtml = renderSeasonalMatrixHtml(seasonModel);
      if (matrixHtml) {
        expSeasonMatrixWrap.innerHTML = matrixHtml;
        expSeasonMatrixWrap.classList.remove("hidden");
      } else {
        expSeasonMatrixWrap.classList.add("hidden");
      }
      return;
    }

    seasonSummaryStrip.classList.add("hidden");
    expSeasonMatrixWrap.classList.add("hidden");

    // ---------- VIEW MODE 3: EMPIRICAL DISTRIBUTION HISTOGRAM ----------
    if (state.viewMode === "dist") {
      const distDates = isFormula ? formulaEval.dates : aligned.dates;
      const distVals = isFormula
        ? formulaEval.values
        : isDerived
        ? derived
        : aligned.primary;
      distModel = buildDistributionModel(distDates, distVals);
      if (!distModel.ok) {
        container.querySelector("#chartLegend").innerHTML = `<span class="mv-muted">${escapeHtml(distModel.message)}</span>`;
        renderTimeSeriesChart(expCanvas, expTooltip, { dates: [], timestamps: [], series: [] });
        return;
      }
      renderDistributionHistogram(expCanvas, expTooltip, distModel, activeUnit);
      const uStr = activeUnit ? ` ${escapeHtml(activeUnit)}` : "";
      container.querySelector("#chartLegend").innerHTML =
        `<div class="mv-legend-items">` +
        `<span><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i>最新值所在区间 (${formatNum(distModel.latest)}${uStr} · 分位 ${distModel.pctRank.toFixed(1)}%)</span>` +
        `<span><i class="mv-legend-dot" style="background:var(--mv-warn)"></i>中位数 P50 (${formatNum(distModel.p50)}${uStr})</span>` +
        `<span><i class="mv-legend-dot" style="background:var(--mv-text-muted)"></i>P10 / P90 (${formatNum(distModel.p10)} ~ ${formatNum(distModel.p90)}${uStr})</span>` +
        `</div><span class="mv-muted num">样本 N = ${distModel.n} · 分箱 ${distModel.bins.length}</span>`;
      return;
    }

    // ---------- VIEW MODE 1: TIME SERIES (SINGLE / DUAL / SPREAD / RATIO / C1 FORMULA) ----------
    const effType = state.ctype || primaryMeta.default_chart || "line";
    const useBase100 = state.base100 && compareMeta && state.mode === "dual";

    let plotDates = aligned.dates;
    let plotTs = aligned.timestamps;
    let seriesCfg = [];
    let refLines = [];

    if (isFormula) {
      plotDates = formulaEval.dates;
      plotTs = formulaEval.timestamps;
      seriesCfg = [
        {
          name: lastData.formulaTitle,
          values: formulaEval.values,
          unit: activeUnit,
          colorVar: "--mv-series-3",
          axis: "left",
          type: effType,
        },
      ];
      const hasNeg = formulaEval.values.some((v) => v !== null && v < 0);
      const hasPos = formulaEval.values.some((v) => v !== null && v > 0);
      if (hasNeg && hasPos) {
        refLines = [{ value: 0, label: "零轴 (0)", colorVar: "--mv-text-muted" }];
      }
    } else if (isDerived) {
      const sym = state.mode === "spread" ? "−" : "/";
      seriesCfg = [
        {
          name: `${primaryMeta.name} ${sym} ${compareMeta.name}`,
          values: derived,
          unit: activeUnit,
          colorVar: "--mv-series-3",
          axis: "left",
          type: effType,
        },
      ];
      if (state.mode === "spread") {
        refLines = [{ value: 0, label: "零轴 (0)", colorVar: "--mv-text-muted" }];
      }
    } else if (useBase100) {
      seriesCfg = [
        {
          name: `${primaryMeta.name} (基期=100)`,
          values: normalizeBase100(aligned.primary),
          unit: "",
          colorVar: "--mv-series-1",
          axis: "left",
          type: "line",
        },
        {
          name: `${compareMeta.name} (基期=100)`,
          values: normalizeBase100(aligned.compare),
          unit: "",
          colorVar: "--mv-series-2",
          axis: "left",
          type: "line",
          fill: false,
        },
      ];
      refLines = [{ value: 100, label: "基期起点 (100)", colorVar: "--mv-text-muted" }];
    } else {
      seriesCfg = [
        {
          name: primaryMeta.name,
          values: aligned.primary,
          unit: primaryMeta.unit,
          colorVar: "--mv-series-1",
          axis: "left",
          type: effType,
        },
      ];
      if (compareMeta) {
        seriesCfg.push({
          name: compareMeta.name,
          values: aligned.compare,
          unit: compareMeta.unit,
          colorVar: "--mv-series-2",
          axis: "right",
          type: "line",
        });
      }
      if (primaryMeta.ref_line !== null && primaryMeta.ref_line !== undefined) {
        refLines = [{ value: primaryMeta.ref_line, label: `参考线 (${primaryMeta.ref_line})`, colorVar: "--mv-text-muted" }];
      }
    }

    const maPeriod = AUTO_MA_PERIOD[primaryMeta.freq] || 6;
    const primaryPlotVals = seriesCfg[0]?.values || [];
    const maValues = state.showMa ? computeMovingAverage(primaryPlotVals, maPeriod) : null;
    const bands = state.showBands ? computeStatsBands(primaryPlotVals) : null;

    container.querySelector("#chartLegend").innerHTML =
      `<div class="mv-legend-items">` +
      seriesCfg
        .map(
          (s) =>
            `<span><i class="mv-legend-dot" style="background:var(${s.colorVar})"></i>${escapeHtml(s.name)} (${s.axis === "right" ? "右轴" : "左轴"}${s.unit ? ` · ${escapeHtml(s.unit)}` : ""})</span>`
        )
        .join("") +
      (state.showMa ? `<span><i class="mv-legend-dot" style="background:var(--mv-warn)"></i>MA(${maPeriod}) 均线</span>` : "") +
      (state.showBands && bands ? `<span><i class="mv-legend-dot" style="background:var(--mv-text-muted)"></i>±1σ/2σ 统计通道</span>` : "") +
      (state.showRecessions
        ? `<span><i class="mv-legend-dot" style="background:var(--mv-recession)"></i>美国 NBER 衰退期</span>`
        : "") +
      (state.showEvents
        ? `<span><i class="mv-legend-dot" style="background:var(--mv-warn)"></i>历史事件锚点</span>`
        : "") +
      `</div><span class="mv-muted num">对齐点数：${plotDates.length}</span>`;

    const eventMarkers = state.showEvents
      ? selectEventsForRange(macroEventsCache || [], primaryMeta, plotDates)
      : [];

    renderTimeSeriesChart(expCanvas, expTooltip, {
      dates: plotDates,
      timestamps: plotTs,
      series: seriesCfg,
      recessions: manifest.recessions_us || [],
      showRecessions: state.showRecessions,
      events: eventMarkers,
      refLines,
      maValues,
      maLabel: `MA(${maPeriod}) 均线`,
      bands,
      showExtrema: state.showExtrema,
      onBrushZoom: (startDate, endDate) => {
        state.from = startDate;
        state.to = endDate;
        refreshView();
        ctx.toast(`已放大区间：${startDate} ~ ${endDate}`);
      },
      onResetZoom: () => {
        if (!state.from && !state.to) return;
        state.from = "";
        state.to = "";
        refreshView();
        ctx.toast("已还原时间窗口");
      },
    });
  };

  const renderTable = () => {
    if (!lastData) return;
    const { primaryMeta, compareMeta, primarySeries, aligned, derived, formulaEval } = lastData;
    const isFormula = state.mode === "formula" && formulaEval;
    const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;

    let headCols = [];
    let rows = [];

    if (isFormula && state.tableMode === "aligned") {
      const refIds = lastData.formulaInputIds || [];
      headCols = [
        `<th>日期</th>`,
        ...refIds.map((rid) => {
          const rm = store.getIndicatorMeta(rid);
          return `<th>${escapeHtml(rm?.name || rid)} (${escapeHtml(rm?.unit || "")})</th>`;
        }),
        `<th>合成结果 (${escapeHtml(lastData.activeUnit || "值")})</th>`,
      ];
      rows = formulaEval.dates.map((d, i) => ({
        date: d,
        inputs: refIds.map((rid) => formulaEval.inputColumns[rid]?.[i] ?? null),
        fVal: formulaEval.values[i],
      }));
    } else if (state.tableMode === "primary" || (!compareMeta && !isFormula)) {
      const refDates = isFormula ? formulaEval.dates : aligned.dates;
      const minD = refDates[0] || "";
      const maxD = refDates[refDates.length - 1] || "";
      headCols = [`<th>日期</th>`, `<th>${escapeHtml(primaryMeta.name)} (${escapeHtml(primaryMeta.unit)})</th>`];
      rows = (primarySeries.points || [])
        .filter(([d]) => (!minD || d >= minD) && (!maxD || d <= maxD))
        .map(([d, v]) => ({ date: d, p: v, c: null, dVal: null }));
    } else {
      headCols = [`<th>日期</th>`, `<th>${escapeHtml(primaryMeta.name)} (${escapeHtml(primaryMeta.unit)})</th>`];
      if (compareMeta) {
        headCols.push(`<th>${escapeHtml(compareMeta.name)} (${escapeHtml(compareMeta.unit)})</th>`);
        if (isDerived) {
          headCols.push(`<th>${state.mode === "spread" ? "差值 (A−B)" : "比值 (A/B)"}</th>`);
        }
      }
      rows = aligned.dates.map((d, i) => ({
        date: d,
        p: aligned.primary[i],
        c: aligned.compare[i],
        dVal: derived ? derived[i] : null,
      }));
    }

    if (state.tableDesc) rows.reverse();

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    state.page = Math.max(1, Math.min(state.page, totalPages));
    const slice = rows.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);

    container.querySelector("#expTableHead").innerHTML = `<tr>${headCols.join("")}</tr>`;
    container.querySelector("#expTableBody").innerHTML = slice
      .map((r) => {
        if (isFormula && state.tableMode === "aligned" && r.inputs) {
          const tds = [
            `<td>${r.date}</td>`,
            ...r.inputs.map((v) => `<td>${formatNum(v)}</td>`),
            `<td><strong>${formatNum(r.fVal)}</strong></td>`,
          ];
          return `<tr>${tds.join("")}</tr>`;
        }
        const tds = [`<td>${r.date}</td>`, `<td>${formatNum(r.p)}</td>`];
        if (compareMeta && state.tableMode === "aligned") {
          tds.push(`<td>${formatNum(r.c)}</td>`);
          if (isDerived) tds.push(`<td><strong>${formatNum(r.dVal)}</strong></td>`);
        }
        return `<tr>${tds.join("")}</tr>`;
      })
      .join("");

    container.querySelector("#expPagination").innerHTML = `
      <span class="num">共 ${total} 条记录 · 第 ${state.page} / ${totalPages} 页</span>
      <div class="mv-btn-group">
        <button type="button" class="mv-btn mv-btn-sm" data-page="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" class="mv-btn mv-btn-sm" data-page="${state.page + 1}" ${state.page >= totalPages ? "disabled" : ""}>下一页</button>
      </div>
    `;
  };

  const refreshView = async () => {
    syncUrlState({
      view: "explorer",
      id: state.id,
      cmp: state.cmp,
      c: state.varC,
      d: state.varD,
      e: state.varE,
      mode: state.mode,
      vmode: state.viewMode,
      sgran: state.seasonGran,
      fexpr: state.mode === "formula" ? state.formulaExpr : "",
      funit: state.mode === "formula" ? state.formulaUnit : "",
      range: state.range,
      ctype: state.ctype,
      from: state.from,
      to: state.to,
    });
    syncCompareAndFormulaSelects();
    syncControlsUi();
    renderSidebars();

    const primaryMeta = store.getIndicatorMeta(state.id);
    const compareMeta = state.cmp ? store.getIndicatorMeta(state.cmp) : null;
    if (!primaryMeta) return;

    chartSkeleton.classList.remove("hidden");
    chartError.classList.add("hidden");
    expFormulaError.classList.add("hidden");

    try {
      const [primarySeries, compareSeries] = await Promise.all([
        store.loadSeries(state.id),
        compareMeta ? store.loadSeries(state.cmp) : Promise.resolve(null),
      ]);

      const aligned = alignSeriesWindow(primarySeries, compareSeries, state.range, state.from, state.to);
      const derived = compareMeta ? computeDerivedSeries(aligned, state.mode) : null;

      let fullDerivedPoints = null;
      if ((state.mode === "spread" || state.mode === "ratio") && compareMeta && compareSeries) {
        const fullAl = alignSeriesWindow(primarySeries, compareSeries, "MAX");
        const fullDv = computeDerivedSeries(fullAl, state.mode);
        fullDerivedPoints = fullAl.dates
          .map((d, idx) => [d, fullDv[idx]])
          .filter((p) => p[1] !== null && Number.isFinite(p[1]));
      }

      let formulaEval = null;
      let formulaTitle = "";
      let formulaInputIds = [];
      let activeUnit = primaryMeta.unit || "";

      if (state.mode === "formula") {
        try {
          const ast = parseFormulaAst(state.formulaExpr);
          const bindings = getActiveBindings();
          const refs = extractFormulaRefs(ast, bindings);
          if (refs.unboundSlots.length) {
            throw new Error(
              `公式引用了变量 ${refs.unboundSlots.join(", ")}，请在上方绑定对应指标（变量 B 通过「对比 B」下拉框选择，C/D/E 点击「+ 变量 C/D/E」选择）`
            );
          }
          const unknownIds = refs.directIds.filter((id) => !store.getIndicatorMeta(id));
          if (unknownIds.length) {
            throw new Error(`未识别的指标代码：${unknownIds.join(", ")}（请使用左侧目录有效指标 ID 或变量 A..E）`);
          }
          formulaInputIds = refs.requiredIndicatorIds.length ? refs.requiredIndicatorIds : [state.id];
          const loadedPairs = await Promise.all(
            formulaInputIds.map(async (rid) => [rid, await store.loadSeries(rid)])
          );
          const seriesById = Object.fromEntries(loadedPairs);
          const alignedBundle = alignNamedSeriesMap(
            seriesById,
            state.viewMode === "seasonal" ? "MAX" : state.range,
            state.from,
            state.to
          );
          formulaEval = evaluateFormulaOnAligned(ast, alignedBundle, bindings);
          formulaTitle = describeFormulaExpression(state.formulaExpr, bindings, (id) => store.getIndicatorMeta(id));
          activeUnit = state.formulaUnit.trim() || "";
        } catch (fErr) {
          expFormulaError.textContent = `公式解析提示：${fErr.message}`;
          expFormulaError.classList.remove("hidden");
        }
      }

      const isFormula = state.mode === "formula" && formulaEval;
      const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;
      if (!isFormula) {
        activeUnit = state.mode === "ratio" && isDerived ? "倍" : primaryMeta.unit;
      }

      lastData = {
        primaryMeta,
        compareMeta,
        primarySeries,
        compareSeries,
        aligned,
        derived,
        fullDerivedPoints,
        formulaEval,
        formulaTitle,
        formulaInputIds,
        activeUnit,
      };

      const validDerived = isDerived ? derived.filter((v) => v !== null) : [];
      const headlineTitle = isFormula
        ? formulaTitle
        : isDerived
        ? `${primaryMeta.name} ${state.mode === "spread" ? "−" : "/"} ${compareMeta.name}`
        : primaryMeta.name;
      const headlineVal = isFormula
        ? formulaEval.stats.latest
        : isDerived
        ? (validDerived.length ? validDerived[validDerived.length - 1] : null)
        : primaryMeta.latest_value;

      container.querySelector("#expTitle").textContent = headlineTitle;
      container.querySelector("#expBadges").innerHTML = isFormula
        ? `<span class="mv-badge mv-badge-brand mono">公式合成</span>` +
          `<span class="mono">${escapeHtml(state.formulaExpr)}</span>` +
          `<span>${formulaInputIds.length} 项输入</span>`
        : `<span>${escapeHtml(primaryMeta.region)}</span>` +
          `<span>${freqLabel(primaryMeta.freq)}</span>` +
          `<span>${escapeHtml(primaryMeta.source)}</span>`;
      container.querySelector("#expLatestVal").textContent = `${formatNum(headlineVal)}${activeUnit ? ` ${activeUnit}` : ""}`;

      const deltaEl = container.querySelector("#expDelta");
      if (isFormula && formulaEval.stats.delta !== null) {
        const dChg = formulaEval.stats.delta;
        deltaEl.textContent = `较上期 ${formatDelta(dChg)} (${formulaEval.stats.latestDate})`;
        deltaEl.className = `mv-badge num ${dChg > 0 ? "mv-badge-up" : dChg < 0 ? "mv-badge-down" : ""}`;
      } else if (isDerived && validDerived.length >= 2) {
        const dChg = validDerived[validDerived.length - 1] - validDerived[validDerived.length - 2];
        deltaEl.textContent = `较上期 ${formatDelta(dChg)}`;
        deltaEl.className = `mv-badge num ${dChg > 0 ? "mv-badge-up" : dChg < 0 ? "mv-badge-down" : ""}`;
      } else {
        deltaEl.textContent = `较上期 ${formatDelta(primaryMeta.chg, primaryMeta.unit)} (${primaryMeta.latest_date})`;
        deltaEl.className = `mv-badge num ${primaryMeta.chg > 0 ? "mv-badge-up" : primaryMeta.chg < 0 ? "mv-badge-down" : ""}`;
      }

      const pctBadge = container.querySelector("#expPctBadge");
      if (isFormula) {
        pctBadge.textContent =
          formulaEval.stats.percentileWindow !== null
            ? `窗口分位 ${formulaEval.stats.percentileWindow}% · Z ${formulaEval.stats.zScoreLatest !== null ? `${formulaEval.stats.zScoreLatest > 0 ? "+" : ""}${formulaEval.stats.zScoreLatest.toFixed(2)}σ` : "—"}`
            : "样本计算中";
        const matchedLib = FORMULA_LIBRARY.find((x) => x.expr === state.formulaExpr && x.bindings.A === state.id);
        container.querySelector("#expDesc").textContent = matchedLib
          ? `公式统计口径：${matchedLib.note}`
          : `自定义多序列合成表达式：${state.formulaExpr}（采用频率受限前向对齐 LOCF 计算，零未来函数外推）。`;
      } else {
        pctBadge.textContent = isDerived
          ? `窗口期 ${aligned.dates[0] || ""} ~ ${aligned.dates[aligned.dates.length - 1] || ""}`
          : `5 年分位 ${primaryMeta.percentile_5y ?? "—"}%`;
        container.querySelector("#expDesc").textContent = primarySeries.desc || "";
      }

      const insights = isFormula
        ? buildFormulaInsights(formulaTitle, state.formulaExpr, activeUnit, formulaEval.stats)
        : computeInstantInsights(primaryMeta, compareMeta, aligned, state.mode, derived);
      container.querySelector("#insightsGrid").innerHTML = insights
        .map(
          (ins) =>
            `<article class="mv-insight-card"><div class="mv-insight-kicker">${ins.kicker}</div><div class="mv-insight-body">${ins.body}</div></article>`
        )
        .join("");

      const crisisBanner = container.querySelector("#crisisBanner");
      const crisisObj = CRISIS_PRESETS.find((x) => x.key === state.activeCrisis);
      if (crisisBanner && crisisObj && state.viewMode === "timeseries") {
        const earliest = primaryMeta.start_date || "";
        const notCovered = Boolean(crisisObj.to && earliest && earliest > crisisObj.to);
        if (notCovered) {
          crisisBanner.innerHTML = `
            <div>
              <strong>${escapeHtml(crisisObj.label)}（${crisisObj.from.slice(0, 7)} ~ ${crisisObj.to.slice(0, 7)}）</strong>
              <span class="mv-muted" style="margin-left:6px">${escapeHtml(crisisObj.summary)}</span>
              <div class="mv-muted" style="margin-top:4px;color:var(--mv-warn)">提示：当前指标「${escapeHtml(primaryMeta.name)}」官方序列起始于 <strong class="num">${earliest}</strong>，未覆盖该危机时段，已自动回退展示全部可用历史。</div>
            </div>
            <button type="button" class="mv-btn mv-btn-sm" id="btnCloseCrisisBanner">退出复盘</button>
          `;
        } else {
          const vals = aligned.primary
            .map((v, idx) => ({ d: aligned.dates[idx], v }))
            .filter((x) => x.v !== null && Number.isFinite(x.v));
          let statsHtml = `<span class="mv-muted">该窗口内暂无有效观测</span>`;
          if (vals.length >= 2) {
            const first = vals[0];
            const last = vals[vals.length - 1];
            let hi = vals[0];
            let lo = vals[0];
            for (const x of vals) {
              if (x.v > hi.v) hi = x;
              if (x.v < lo.v) lo = x;
            }
            const netChg = last.v - first.v;
            const amp = hi.v - lo.v;
            const u = primaryMeta.unit === "%" ? "%" : ` ${primaryMeta.unit}`;
            statsHtml = `
              <span class="mv-badge num">起点→终点：${formatNum(first.v)} → ${formatNum(last.v)}${u} (${netChg > 0 ? "+" : ""}${formatNum(netChg)})</span>
              <span class="mv-badge mv-badge-up num">最高 ${formatNum(hi.v)}${u} (${hi.d.slice(0, 7)})</span>
              <span class="mv-badge mv-badge-down num">最低 ${formatNum(lo.v)}${u} (${lo.d.slice(0, 7)})</span>
              <span class="mv-badge mv-badge-brand num">最大振幅 ${formatNum(amp)}${u}</span>
            `;
          }
          crisisBanner.innerHTML = `
            <div style="flex:1;min-width:260px">
              <div><strong>危机复盘 · ${escapeHtml(crisisObj.label)}</strong> <span class="mv-muted num">(${crisisObj.from.slice(0, 7)} ~ ${crisisObj.to ? crisisObj.to.slice(0, 7) : "最新"})</span></div>
              <div class="mv-muted" style="margin:3px 0 6px">${escapeHtml(crisisObj.summary)}</div>
              <div class="mv-crisis-stats">${statsHtml}</div>
            </div>
            <button type="button" class="mv-btn mv-btn-sm" id="btnCloseCrisisBanner">退出复盘</button>
          `;
        }
        crisisBanner.classList.remove("hidden");
        crisisBanner.querySelector("#btnCloseCrisisBanner")?.addEventListener("click", () => {
          state.activeCrisis = "";
          state.from = "";
          state.to = "";
          refreshView();
        });
      } else if (crisisBanner) {
        crisisBanner.classList.add("hidden");
      }

      const renderInlineGuide = async (targetId) => {
        const tMeta = store.getIndicatorMeta(targetId) || primaryMeta;
        if (tMeta?.group) await ensureKnowledgeShard(tMeta.group);
        container.querySelector("#expGuideTitle").textContent = `${tMeta.name} — 含义 · 口径 · 官网溯源`;
        const tabsHtml = compareMeta
          ? `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">` +
            `<div class="mv-seg" id="expGuideTabSeg">` +
            `<button type="button" class="mv-seg-btn ${targetId === primaryMeta.id ? "active" : ""}" data-gtab="${primaryMeta.id}">主指标：${escapeHtml(primaryMeta.name)}</button>` +
            `<button type="button" class="mv-seg-btn ${targetId === compareMeta.id ? "active" : ""}" data-gtab="${compareMeta.id}">对比指标：${escapeHtml(compareMeta.name)}</button>` +
            `</div>` +
            `<button type="button" class="mv-btn mv-btn-sm mv-btn-primary" id="btnExpToLeadLag">领先-滞后扫描 →</button>` +
            `</div>`
          : "";
        const bodyEl = container.querySelector("#expGuideBody");
        bodyEl.innerHTML = tabsHtml + renderIndicatorGuideHtml(targetId, tMeta);
        bodyEl.querySelectorAll("[data-know-related]").forEach((btn) => {
          const rid = btn.dataset.knowRelated;
          const rm = store.getIndicatorMeta(rid);
          if (rm) btn.textContent = rm.name;
          btn.addEventListener("click", () => ctx.openKnowledge(rid));
        });
        bodyEl.querySelector("#expGuideTabSeg")?.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-gtab]");
          if (b) renderInlineGuide(b.dataset.gtab);
        });
        bodyEl.querySelector("#btnExpToLeadLag")?.addEventListener("click", () => {
          ctx.navigate("lab", { tab: "leadlag", a: primaryMeta.id, b: compareMeta.id });
        });
      };
      renderInlineGuide(primaryMeta.id);

      state.page = 1;
      drawActiveChart();
      renderTable();
    } catch (err) {
      chartError.innerHTML = `加载序列失败：${escapeHtml(err.message)} <button type="button" class="mv-btn mv-btn-sm" id="btnRetrySeries" style="margin-left:8px">重试</button>`;
      chartError.classList.remove("hidden");
      chartError.querySelector("#btnRetrySeries")?.addEventListener("click", () => refreshView());
    } finally {
      chartSkeleton.classList.add("hidden");
    }
  };

  const applyFormulaTemplate = (tplKey) => {
    const tpl = FORMULA_LIBRARY.find((x) => x.key === tplKey);
    if (!tpl) return;
    if (tpl.bindings.A && store.getIndicatorMeta(tpl.bindings.A)) state.id = tpl.bindings.A;
    state.cmp = tpl.bindings.B && store.getIndicatorMeta(tpl.bindings.B) ? tpl.bindings.B : "";
    state.varC = tpl.bindings.C && store.getIndicatorMeta(tpl.bindings.C) ? tpl.bindings.C : "";
    state.varD = tpl.bindings.D && store.getIndicatorMeta(tpl.bindings.D) ? tpl.bindings.D : "";
    state.varE = tpl.bindings.E && store.getIndicatorMeta(tpl.bindings.E) ? tpl.bindings.E : "";
    state.showExtraVars = Boolean(state.varC || state.varD || state.varE);
    state.formulaExpr = tpl.expr;
    state.formulaUnit = tpl.unit || "";
    state.mode = "formula";
    state.viewMode = "timeseries";
    state.activeCrisis = "";
    state.from = "";
    state.to = "";
    refreshView();
  };

  // Sidebar event delegation
  const bindSidebarEvents = (host) => {
    if (!host) return;
    host.onclick = (e) => {
      const fpresetBtn = e.target.closest("[data-fpreset]");
      if (fpresetBtn) {
        if (mobileDrawer?.open) mobileDrawer.close();
        animateStageSwap(container.querySelector("#expStageCard"));
        applyFormulaTemplate(fpresetBtn.dataset.fpreset);
        return;
      }
      const presetBtn = e.target.closest("[data-preset]");
      if (presetBtn) {
        const preset = MACRO_PRESETS.find((p) => p.key === presetBtn.dataset.preset);
        if (!preset) return;
        state.id = preset.id;
        state.cmp = preset.cmp;
        state.mode = preset.mode;
        state.viewMode = "timeseries";
        state.range = preset.range;
        state.from = "";
        state.to = "";
        state.activeCrisis = "";
        state.ctype = "line";
        state.base100 = false;
        if (mobileDrawer?.open) mobileDrawer.close();
        animateStageSwap(container.querySelector("#expStageCard"));
        refreshView();
        return;
      }
      const crisisBtn = e.target.closest("[data-crisis]");
      if (crisisBtn) {
        const c = CRISIS_PRESETS.find((x) => x.key === crisisBtn.dataset.crisis);
        if (!c) return;
        state.activeCrisis = c.key;
        state.viewMode = "timeseries";
        const meta = store.getIndicatorMeta(state.id);
        const earliest = meta?.start_date || "";
        if (c.to && earliest && earliest > c.to) {
          state.from = "";
          state.to = "";
          state.range = "MAX";
        } else {
          state.from = c.from;
          state.to = c.to;
        }
        if (mobileDrawer?.open) mobileDrawer.close();
        animateStageSwap(container.querySelector("#expStageCard"));
        refreshView();
        return;
      }
      const itemBtn = e.target.closest("[data-select-id]");
      if (itemBtn) {
        const nextId = itemBtn.dataset.selectId;
        state.id = nextId;
        if (state.cmp === nextId) {
          state.cmp = "";
          if (state.mode === "spread" || state.mode === "ratio") state.mode = "dual";
        }
        state.ctype = "";
        if (mobileDrawer?.open) mobileDrawer.close();
        animateStageSwap(container.querySelector("#expStageCard"));
        refreshView();
      }
    };
    host.oninput = (e) => {
      if (e.target.matches("[data-side-search]")) {
        state.sidebarQuery = e.target.value;
        renderSidebars();
        const activeInput = host.querySelector("[data-side-search]");
        if (activeInput) {
          activeInput.focus();
          activeInput.setSelectionRange(state.sidebarQuery.length, state.sidebarQuery.length);
        }
      }
    };
    host.onchange = (e) => {
      if (e.target.matches("[data-side-imp]")) {
        state.onlyImportant = e.target.checked;
        renderSidebars();
      } else if (e.target.matches("[data-side-fav]")) {
        state.onlyFavorites = e.target.checked;
        renderSidebars();
      } else if (e.target.matches("[data-side-region]")) {
        state.sidebarRegion = e.target.value || "ALL";
        renderSidebars();
      }
    };
  };

  bindSidebarEvents(desktopSidebar);
  bindSidebarEvents(mobileDrawerBody);
  bindCollapsibleRail(container.querySelector("#expShell"), "explorer", () => drawActiveChart());

  // Primary View Mode Switcher (Time Series | Seasonal C6 | Distribution)
  container.querySelector("#viewModeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-vmode]");
    if (!btn) return;
    state.viewMode = btn.dataset.vmode;
    syncUrlState({ view: "explorer", vmode: state.viewMode });
    syncControlsUi();
    drawActiveChart();
  });

  seasonGranSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sgran]");
    if (!btn) return;
    state.seasonGran = btn.dataset.sgran;
    syncUrlState({ view: "explorer", sgran: state.seasonGran });
    syncControlsUi();
    drawActiveChart();
  });

  // Quick Formula C1 toggle & workbench bindings
  btnQuickFormula.addEventListener("click", () => {
    if (state.mode === "formula") {
      state.mode = "dual";
    } else {
      state.mode = "formula";
      state.viewMode = "timeseries";
      if (!state.formulaExpr.trim()) {
        state.formulaExpr = state.cmp ? "A - B" : "zscore(A, 36)";
      }
    }
    refreshView();
  });

  container.querySelector("#btnExitFormula").addEventListener("click", () => {
    state.mode = "dual";
    refreshView();
  });

  container.querySelector("#btnToggleExtraVars").addEventListener("click", () => {
    state.showExtraVars = !state.showExtraVars;
    syncControlsUi();
  });

  selVarC.addEventListener("change", () => {
    state.varC = selVarC.value;
    if (state.mode === "formula") refreshView();
  });
  selVarD.addEventListener("change", () => {
    state.varD = selVarD.value;
    if (state.mode === "formula") refreshView();
  });
  selVarE.addEventListener("change", () => {
    state.varE = selVarE.value;
    if (state.mode === "formula") refreshView();
  });

  container.querySelector("#selFormulaTemplate").addEventListener("change", (e) => {
    const key = e.target.value;
    if (!key) return;
    e.target.value = "";
    applyFormulaTemplate(key);
  });

  const triggerApplyFormula = () => {
    const expr = inpFormulaExpr.value.trim();
    if (!expr) {
      ctx.toast("请输入公式表达式");
      return;
    }
    state.formulaExpr = expr;
    state.formulaUnit = inpFormulaUnit.value.trim();
    state.mode = "formula";
    refreshView();
  };

  container.querySelector("#btnApplyFormula").addEventListener("click", triggerApplyFormula);
  inpFormulaExpr.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      triggerApplyFormula();
    }
  });
  inpFormulaUnit.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      triggerApplyFormula();
    }
  });

  container.querySelector("#expFormulaFnBar").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-fn-insert]");
    if (!chip) return;
    const snippet = chip.dataset.fnInsert;
    const cur = inpFormulaExpr.value.trim();
    if (!cur || cur === "A - B" || cur === "A / B" || cur === "zscore(A, 36)") {
      inpFormulaExpr.value = snippet;
    } else {
      inpFormulaExpr.value = `${cur} - ${snippet}`;
    }
    inpFormulaExpr.focus();
  });

  container.querySelector("#btnFormulaToStudio").addEventListener("click", () => {
    const expr = inpFormulaExpr.value.trim() || state.formulaExpr;
    if (!expr) return;
    const bindings = getActiveBindings();
    const title = describeFormulaExpression(expr, bindings, (id) => store.getIndicatorMeta(id));
    const unit = inpFormulaUnit.value.trim() || state.formulaUnit;
    const cfg = encodeFormulaForStudio(title, unit, state.range, expr, bindings, state.showBands);
    ctx.navigate("studio", { cfg });
  });

  // Main controls
  selCompare.addEventListener("change", () => {
    state.cmp = selCompare.value;
    if (!state.cmp && (state.mode === "spread" || state.mode === "ratio")) {
      state.mode = "dual";
      state.base100 = false;
    }
    refreshView();
  });

  container.querySelector("#modeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn || btn.disabled) return;
    state.mode = btn.dataset.mode;
    if (state.mode !== "dual") state.base100 = false;
    if (state.mode === "formula" && !state.formulaExpr.trim()) {
      state.formulaExpr = state.cmp ? "A - B" : "zscore(A, 36)";
    }
    refreshView();
  });

  container.querySelector("#rangeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-range]");
    if (!btn) return;
    state.range = btn.dataset.range;
    state.from = "";
    state.to = "";
    state.activeCrisis = "";
    refreshView();
  });

  inpFrom.addEventListener("change", () => {
    state.from = inpFrom.value;
    state.viewMode = "timeseries";
    refreshView();
  });
  inpTo.addEventListener("change", () => {
    state.to = inpTo.value;
    state.viewMode = "timeseries";
    refreshView();
  });

  container.querySelector("#ctypeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ctype]");
    if (!btn) return;
    state.ctype = btn.dataset.ctype;
    state.viewMode = "timeseries";
    syncControlsUi();
    drawActiveChart();
  });

  chkRecession.addEventListener("change", () => {
    state.showRecessions = chkRecession.checked;
    drawActiveChart();
  });

  // Pro statistical overlay toggles
  btnToggleMa.addEventListener("click", () => {
    state.showMa = !state.showMa;
    state.viewMode = "timeseries";
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleBands.addEventListener("click", () => {
    state.showBands = !state.showBands;
    state.viewMode = "timeseries";
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleExtrema.addEventListener("click", () => {
    state.showExtrema = !state.showExtrema;
    state.viewMode = "timeseries";
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleBase100.addEventListener("click", () => {
    if (btnToggleBase100.disabled) return;
    state.base100 = !state.base100;
    state.viewMode = "timeseries";
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleEvents.addEventListener("click", async () => {
    state.showEvents = !state.showEvents;
    state.viewMode = "timeseries";
    syncControlsUi();
    if (state.showEvents) {
      await loadMacroEvents();
      if (
        state.showEvents &&
        lastData &&
        !selectEventsForRange(macroEventsCache || [], lastData.primaryMeta, lastData.aligned.dates).length
      ) {
        ctx.toast("当前窗口暂无历史事件锚点数据");
      }
    }
    drawActiveChart();
  });

  btnResetZoom.addEventListener("click", () => {
    state.from = "";
    state.to = "";
    state.activeCrisis = "";
    refreshView();
  });

  // Action buttons
  const expMoreMenu = container.querySelector("#expMoreMenu");
  container.querySelector("#expAdvDrawer")?.addEventListener("toggle", () => {
    requestAnimationFrame(() => syncGlidersIn(container));
  });
  container.querySelector("#btnOpenKnow").addEventListener("click", () => {
    if (expMoreMenu) expMoreMenu.open = false;
    ctx.openKnowledge(state.id);
  });
  container.querySelector("#btnFavCurrent").addEventListener("click", () => {
    const added = store.toggleFavorite(state.id);
    ctx.toast(added ? "已加入我的收藏" : "已取消收藏");
    syncControlsUi();
    renderSidebars();
  });

  container.querySelector("#btnCopyLink").addEventListener("click", async () => {
    if (expMoreMenu) expMoreMenu.open = false;
    try {
      await navigator.clipboard.writeText(window.location.href);
      ctx.toast("已复制当前视图深链接");
    } catch {
      ctx.toast("请从浏览器地址栏复制链接");
    }
  });

  container.querySelector("#btnEmbedWidget").addEventListener("click", (e) => {
    e.stopPropagation();
    if (expMoreMenu) expMoreMenu.open = false;
    ctx.openWidgetBuilder?.({
      type: "chart",
      id: state.id,
      cmp: state.cmp || "",
      range: state.range || "5Y",
    });
  });

  container.querySelector("#btnExportPng").addEventListener("click", () => {
    if (expMoreMenu) expMoreMenu.open = false;
    if (!lastData) return;
    const title = container.querySelector("#expTitle").textContent;
    const modeTag = state.viewMode === "seasonal" ? "-seasonal" : state.viewMode === "dist" ? "-dist" : "";
    exportCanvasPng(
      expCanvas,
      `macroview-${state.id}${state.cmp ? `-${state.cmp}` : ""}${modeTag}.png`,
      title,
      `MacroView Next · 来源：${lastData.primaryMeta.source} · 截止 ${lastData.primaryMeta.latest_date}`
    );
    ctx.toast("已导出 2x 高清 PNG 图卡");
  });

  container.querySelector("#btnOpenAi").addEventListener("click", () => {
    if (!lastData) return;
    if (state.mode === "formula" && lastData.formulaEval) {
      const st = lastData.formulaEval.stats;
      const u = lastData.activeUnit ? ` ${lastData.activeUnit}` : "";
      const recentRows = lastData.formulaEval.dates
        .map((d, idx) => [d, lastData.formulaEval.values[idx]])
        .filter((p) => p[1] !== null)
        .slice(-12)
        .map(([d, v]) => `  ${d}: ${formatNum(v)}${u}`)
        .join("\n");
      const summaryText =
        `[MacroView Next 结构化公式合成数据摘要]\n` +
        `合成名称: ${lastData.formulaTitle}\n` +
        `数学表达式: ${state.formulaExpr}\n` +
        `输入指标 ID: ${(lastData.formulaInputIds || []).join(", ")}\n` +
        `观测样本数: ${st.count} 期 (${lastData.formulaEval.dates[0] || "—"} ~ ${st.latestDate || "—"})\n` +
        `最新数值: ${formatNum(st.latest)}${u} (较上期 ${formatDelta(st.delta)})\n` +
        `窗口统计量: 均值=${formatNum(st.mean)}${u}, 标准差=${formatNum(st.std)}${u}, Z-Score=${st.zScoreLatest !== null ? st.zScoreLatest.toFixed(2) : "—"}σ\n` +
        `分位数结构: P10=${formatNum(st.p10)}, P25=${formatNum(st.p25)}, P50(中位)=${formatNum(st.median)}, P75=${formatNum(st.p75)}, P90=${formatNum(st.p90)} (当前分位 ${st.percentileWindow ?? "—"}%)\n` +
        `历史极值: 最高=${formatNum(st.max)}${u} (${st.maxDate}), 最低=${formatNum(st.min)}${u} (${st.minDate})\n` +
        `近期 12 期观测序列:\n${recentRows}`;
      ctx.openAiModal(summaryText);
      return;
    }
    const prompt = buildAiPrompt(
      lastData.primaryMeta,
      lastData.compareMeta,
      lastData.aligned,
      state.mode,
      lastData.derived
    );
    ctx.openAiModal(prompt);
  });

  // Table controls
  container.querySelector("#tableModeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tmode]");
    if (!btn) return;
    state.tableMode = btn.dataset.tmode;
    container.querySelectorAll("#tableModeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    state.page = 1;
    renderTable();
  });

  container.querySelector("#btnToggleSort").addEventListener("click", (e) => {
    state.tableDesc = !state.tableDesc;
    e.currentTarget.textContent = state.tableDesc ? "日期：最新在前 ↓" : "日期：最早在前 ↑";
    state.page = 1;
    renderTable();
  });

  container.querySelector("#expPagination").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-page]");
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    renderTable();
  });

  container.querySelector("#btnExportCsv").addEventListener("click", () => {
    if (!lastData) return;
    const { primaryMeta, compareMeta, aligned, derived, formulaEval } = lastData;
    const lines = [];
    if (state.mode === "formula" && formulaEval) {
      const refIds = lastData.formulaInputIds || [];
      const headers = [
        "Date",
        ...refIds.map((rid) => {
          const rm = store.getIndicatorMeta(rid);
          return `"${(rm?.name || rid).replace(/"/g, '""')}(${rm?.unit || ""})"`;
        }),
        `"Formula:${state.formulaExpr.replace(/"/g, '""')}(${lastData.activeUnit || ""})"`,
      ];
      lines.push(headers.join(","));
      for (let i = 0; i < formulaEval.dates.length; i++) {
        const cols = [
          formulaEval.dates[i],
          ...refIds.map((rid) => formulaEval.inputColumns[rid]?.[i] ?? ""),
          formulaEval.values[i] ?? "",
        ];
        lines.push(cols.join(","));
      }
    } else {
      const headers = ["Date", `"${primaryMeta.name}(${primaryMeta.unit})"`];
      if (compareMeta) headers.push(`"${compareMeta.name}(${compareMeta.unit})"`);
      if (compareMeta && derived && (state.mode === "spread" || state.mode === "ratio")) {
        headers.push(state.mode === "spread" ? "Spread(A-B)" : "Ratio(A/B)");
      }
      lines.push(headers.join(","));
      for (let i = 0; i < aligned.dates.length; i++) {
        const cols = [aligned.dates[i], aligned.primary[i] ?? ""];
        if (compareMeta) cols.push(aligned.compare[i] ?? "");
        if (compareMeta && derived && (state.mode === "spread" || state.mode === "ratio")) {
          cols.push(derived[i] ?? "");
        }
        lines.push(cols.join(","));
      }
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const endDate =
      (state.mode === "formula" && formulaEval?.dates.length
        ? formulaEval.dates[formulaEval.dates.length - 1]
        : aligned.dates[aligned.dates.length - 1]) || "data";
    a.download = `macroview-${state.mode === "formula" ? "formula" : state.id}-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    ctx.toast("已导出 UTF-8 BOM CSV 文件");
  });

  await refreshView();

  resizeObs = new ResizeObserver(() => drawActiveChart());
  resizeObs.observe(container.querySelector("#chartWrap"));

  const onTheme = () => {
    drawActiveChart();
  };
  window.addEventListener("mv-theme-change", onTheme);
  window.addEventListener("mv:themechange", onTheme);

  return {
    focusSearch: () => desktopSidebar.querySelector("[data-side-search]")?.focus(),
    getKnowledgeKey: () => state.id,
    destroy: () => {
      resizeObs?.disconnect();
      if (expCanvas.__mvCleanupOverlay) {
        expCanvas.__mvCleanupOverlay();
        expCanvas.__mvCleanupOverlay = null;
      }
      window.removeEventListener("mv-theme-change", onTheme);
      window.removeEventListener("mv:themechange", onTheme);
    },
  };
}
