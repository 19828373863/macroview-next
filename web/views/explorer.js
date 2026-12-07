/**
 * View 2: Data Explorer Pro + Statistical Overlays + Base-100 + Brush Zoom + Formula Spread Workshop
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
import { exportCanvasPng, renderTimeSeriesChart } from "../charts.js";
import { icon } from "../icons.js";
import { renderIndicatorGuideHtml } from "../knowledge.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { sortSubGroups, store, syncUrlState } from "../store.js";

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

export async function mountExplorerView(container, ctx, routeState) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();

  const defaultId = store.getIndicatorMeta(routeState.id) ? routeState.id : (indicators[0]?.id || "cn_gdp_yoy");
  const state = {
    id: defaultId,
    cmp: store.getIndicatorMeta(routeState.cmp) && routeState.cmp !== defaultId ? routeState.cmp : "",
    mode: ["dual", "spread", "ratio"].includes(routeState.mode) ? routeState.mode : "dual",
    range: ["1Y", "3Y", "5Y", "10Y", "MAX"].includes(routeState.range) ? routeState.range : "5Y",
    ctype: routeState.ctype || "",
    from: routeState.from || "",
    to: routeState.to || "",
    activeCrisis: "",
    showRecessions: true,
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
  let resizeObs = null;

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
                <span id="expBadges" class="mv-btn-group"></span>
              </div>
              <div class="mv-kpi-metrics">
                <span id="expLatestVal" class="mv-kpi-val">—</span>
                <span id="expDelta" class="mv-badge">—</span>
                <span id="expPctBadge" class="mv-badge mv-badge-brand">—</span>
              </div>
              <p id="expDesc" class="mv-muted" style="margin:6px 0 0;max-width:760px;line-height:1.5"></p>
            </div>
            <div class="mv-btn-group">
              <button id="btnFavCurrent" type="button" class="mv-btn">${icon("star", 13)} 收藏</button>
              <button id="btnOpenAi" type="button" class="mv-btn mv-btn-primary">${icon("terminal", 13)} 数据摘要</button>
              <details class="mv-flyout-details" id="expMoreMenu">
                <summary class="mv-btn">更多操作 <span class="mv-drawer-caret">▾</span></summary>
                <div class="mv-flyout-menu">
                  <button id="btnOpenKnow" type="button" class="mv-flyout-item">${icon("book", 13)} 查看指标词条</button>
                  <button id="btnCopyLink" type="button" class="mv-flyout-item">${icon("link", 13)} 复制分享链接</button>
                  <button id="btnExportPng" type="button" class="mv-flyout-item">${icon("image", 13)} 导出高清 PNG</button>
                </div>
              </details>
            </div>
          </div>

          <div class="mv-controls-row">
            <div class="mv-control-cluster">
              <label class="mv-muted" for="selCompare">对比指标</label>
              <select id="selCompare" class="mv-select" style="min-width:190px"></select>
              <button type="button" id="btnResetZoom" class="mv-btn mv-btn-sm mv-btn-primary hidden">↺ 重置缩放</button>
            </div>

            <div class="mv-control-cluster">
              <div class="mv-seg" id="rangeSeg">
                ${["1Y", "3Y", "5Y", "10Y", "MAX"]
                  .map((r) => `<button type="button" class="mv-seg-btn" data-range="${r}">${r}</button>`)
                  .join("")}
              </div>
            </div>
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
                <span class="mv-drawer-label">SYNTHESIS · 双序列运算</span>
                <div class="mv-seg" id="modeSeg">
                  <button type="button" class="mv-seg-btn" data-mode="dual">双轴叠加</button>
                  <button type="button" class="mv-seg-btn" data-mode="spread">差值 A−B</button>
                  <button type="button" class="mv-seg-btn" data-mode="ratio">比值 A/B</button>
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
            <div id="chartLegend" class="mv-chart-legend"></div>
            <div id="chartError" class="mv-banner mv-banner-warn hidden" style="border-radius:10px;margin-bottom:10px"></div>
            <div id="chartWrap" class="mv-chart-wrap">
              <div id="chartSkeleton" class="mv-skeleton hidden" style="position:absolute;inset:0;z-index:10"></div>
              <canvas id="expCanvas"></canvas>
              <div id="expTooltip" class="mv-tooltip hidden"></div>
            </div>
          </div>
        </section>

        <!-- Zero-API Instant Insights -->
        <section id="insightsGrid" class="mv-insights-grid"></section>

        <!-- Inline Collapsible Macro Indicator Guide -->
        <details id="expInlineGuide" class="mv-card mv-guide-details">
          <summary class="mv-guide-summary">
            <div>
              <span class="mv-badge mv-badge-brand" style="margin-right:6px">GUIDE</span>
              <strong id="expGuideTitle">定义 · 口径 · 阈值 · 传导 · 误区</strong>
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
  const btnResetZoom = container.querySelector("#btnResetZoom");

  const regions = store.getRegions();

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
          .map((sg) => {
            const subItems = [...bySub.get(sg)].sort((a, b) => Number(Boolean(b.important)) - Number(Boolean(a.important)));
            const isSubOpen = isFiltering
              ? true
              : (g === activeGroup && sg === activeSubGroup) || subKeys.length === 1;
            return `
              <details class="mv-sub-acc" ${subAccName} ${isSubOpen ? "open" : ""}>
                <summary>
                  <span>${sg}</span>
                  <span class="mono mv-muted" style="font-size:0.68rem">${subItems.length} <span class="mv-drawer-caret">▾</span></span>
                </summary>
                <nav class="mv-vnav">
                  ${subItems
                    .map((i) => {
                      const fav = store.isFavorite(i.id);
                      return `<button type="button" class="mv-vnav-btn ${i.id === state.id ? "active" : ""}" data-select-id="${i.id}">
                        <span class="mv-tree-item-name">${fav ? `${icon("starFill", 11)} ` : ""}${i.name}</span>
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
              <span>${g}</span>
              <span class="mono mv-muted" style="font-size:0.7rem">${items.length} <span class="mv-drawer-caret">▾</span></span>
            </summary>
            <div class="mv-rail-sublist">${subGroupsHtml}</div>
          </details>
        `;
      })
      .join("");

    const presetsHtml = MACRO_PRESETS.map((p) => {
      const on = p.id === state.id && p.cmp === state.cmp && p.mode === state.mode;
      return `<button type="button" class="mv-vnav-btn ${on ? "active" : ""}" data-preset="${p.key}"><span>${p.label}</span><span class="mono mv-muted" style="font-size:0.68rem">${p.mode === "spread" ? "A−B" : "双轴"}</span></button>`;
    }).join("");

    const crisisHtml = CRISIS_PRESETS.map((c) => {
      const on = state.activeCrisis === c.key;
      return `<button type="button" class="mv-vnav-btn ${on ? "active" : ""}" data-crisis="${c.key}"><span>${c.label}</span><span class="mono mv-muted" style="font-size:0.68rem">${c.from.slice(0, 4)}</span></button>`;
    }).join("");

    const regionOpts = `<option value="ALL">全部经济体 (${indicators.length})</option>` +
      regions.map((r) => {
        const cnt = indicators.filter((x) => x.region === r).length;
        return `<option value="${r}" ${reg === r ? "selected" : ""}>${r} (${cnt})</option>`;
      }).join("");

    const favCount = store.getFavorites().length;
    host.innerHTML = `
      <input type="search" class="mv-input" data-side-search placeholder="检索 ${indicators.length} 项指标 / 经济体 / 子类… (/)" value="${state.sidebarQuery.replace(/"/g, "&quot;")}" />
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
          <span>${MACRO_PRESETS.length + CRISIS_PRESETS.length}</span>
        </div>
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

  const syncCompareDropdown = () => {
    const optGroups = groups
      .map((g) => {
        const items = indicators.filter((i) => i.group === g && i.id !== state.id);
        if (!items.length) return "";
        const opts = items
          .map((i) => `<option value="${i.id}" ${i.id === state.cmp ? "selected" : ""}>${i.name} (${i.unit})</option>`)
          .join("");
        return `<optgroup label="${g}">${opts}</optgroup>`;
      })
      .join("");
    selCompare.innerHTML = `<option value="">不叠加对比</option>${optGroups}`;
  };

  const syncControlsUi = () => {
    const isDerivedAllowed = Boolean(state.cmp);
    const base100Allowed = Boolean(state.cmp) && state.mode === "dual";
    if (!base100Allowed && state.base100) state.base100 = false;

    container.querySelectorAll("#modeSeg .mv-seg-btn").forEach((b) => {
      const m = b.dataset.mode;
      b.disabled = !isDerivedAllowed && m !== "dual";
      b.classList.toggle("active", state.mode === m);
    });
    container.querySelectorAll("#rangeSeg .mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", !state.from && !state.to && state.range === b.dataset.range);
    });
    const effType = state.ctype || store.getIndicatorMeta(state.id)?.default_chart || "line";
    container.querySelectorAll("#ctypeSeg .mv-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.ctype === effType);
    });
    const pMeta = store.getIndicatorMeta(state.id);
    const maPeriod = AUTO_MA_PERIOD[pMeta?.freq] || 6;
    btnToggleMa.textContent = `MA(${maPeriod}) 均线`;
    btnToggleMa.classList.toggle("active", state.showMa);
    btnToggleBands.classList.toggle("active", state.showBands);
    btnToggleExtrema.classList.toggle("active", state.showExtrema);
    btnToggleBase100.disabled = !base100Allowed;
    btnToggleBase100.classList.toggle("active", state.base100 && base100Allowed);
    btnResetZoom.classList.toggle("hidden", !state.from && !state.to);

    inpFrom.value = state.from;
    inpTo.value = state.to;
    const advCount =
      (state.mode !== "dual" ? 1 : 0) +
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

  const drawActiveChart = () => {
    if (!lastData) return;
    const { primaryMeta, compareMeta, aligned, derived } = lastData;
    const effType = state.ctype || primaryMeta.default_chart || "line";
    const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;
    const useBase100 = state.base100 && compareMeta && state.mode === "dual";

    let seriesCfg = [];
    let refLines = [];
    if (isDerived) {
      const sym = state.mode === "spread" ? "−" : "/";
      const unit = state.mode === "ratio" ? "倍" : primaryMeta.unit;
      seriesCfg = [
        {
          name: `${primaryMeta.name} ${sym} ${compareMeta.name}`,
          values: derived,
          unit,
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
            `<span><i class="mv-legend-dot" style="background:var(${s.colorVar})"></i>${s.name} (${s.axis === "right" ? "右轴" : "左轴"}${s.unit ? ` · ${s.unit}` : ""})</span>`
        )
        .join("") +
      (state.showMa ? `<span><i class="mv-legend-dot" style="background:var(--mv-warn)"></i>MA(${maPeriod}) 均线</span>` : "") +
      (state.showBands && bands ? `<span><i class="mv-legend-dot" style="background:var(--mv-text-muted)"></i>±1σ/2σ 均值回归带</span>` : "") +
      (state.showRecessions
        ? `<span><i class="mv-legend-dot" style="background:var(--mv-recession)"></i>美国 NBER 衰退期</span>`
        : "") +
      `</div><span class="mv-muted num">对齐点数：${aligned.dates.length}</span>`;

    renderTimeSeriesChart(expCanvas, expTooltip, {
      dates: aligned.dates,
      timestamps: aligned.timestamps,
      series: seriesCfg,
      recessions: manifest.recessions_us || [],
      showRecessions: state.showRecessions,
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
    const { primaryMeta, compareMeta, primarySeries, aligned, derived } = lastData;
    const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;

    let rows = [];
    if (state.tableMode === "primary" || !compareMeta) {
      const minD = aligned.dates[0] || "";
      const maxD = aligned.dates[aligned.dates.length - 1] || "";
      rows = (primarySeries.points || [])
        .filter(([d]) => (!minD || d >= minD) && (!maxD || d <= maxD))
        .map(([d, v]) => ({ date: d, p: v, c: null, dVal: null }));
    } else {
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

    const headCols = [`<th>日期</th>`, `<th>${primaryMeta.name} (${primaryMeta.unit})</th>`];
    if (compareMeta && state.tableMode === "aligned") {
      headCols.push(`<th>${compareMeta.name} (${compareMeta.unit})</th>`);
      if (isDerived) {
        headCols.push(`<th>${state.mode === "spread" ? "差值 (A−B)" : "比值 (A/B)"}</th>`);
      }
    }
    container.querySelector("#expTableHead").innerHTML = `<tr>${headCols.join("")}</tr>`;

    container.querySelector("#expTableBody").innerHTML = slice
      .map((r) => {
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
      mode: state.mode,
      range: state.range,
      ctype: state.ctype,
      from: state.from,
      to: state.to,
    });
    syncCompareDropdown();
    syncControlsUi();
    renderSidebars();

    const primaryMeta = store.getIndicatorMeta(state.id);
    const compareMeta = state.cmp ? store.getIndicatorMeta(state.cmp) : null;
    if (!primaryMeta) return;

    chartSkeleton.classList.remove("hidden");
    chartError.classList.add("hidden");

    try {
      const [primarySeries, compareSeries] = await Promise.all([
        store.loadSeries(state.id),
        compareMeta ? store.loadSeries(state.cmp) : Promise.resolve(null),
      ]);

      const aligned = alignSeriesWindow(primarySeries, compareSeries, state.range, state.from, state.to);
      const derived = compareMeta ? computeDerivedSeries(aligned, state.mode) : null;
      lastData = { primaryMeta, compareMeta, primarySeries, compareSeries, aligned, derived };

      const isDerived = (state.mode === "spread" || state.mode === "ratio") && compareMeta && derived;
      const validDerived = isDerived ? derived.filter((v) => v !== null) : [];
      const headlineTitle = isDerived
        ? `${primaryMeta.name} ${state.mode === "spread" ? "−" : "/"} ${compareMeta.name}`
        : primaryMeta.name;
      const headlineVal = isDerived
        ? (validDerived.length ? validDerived[validDerived.length - 1] : null)
        : primaryMeta.latest_value;
      const headlineUnit = state.mode === "ratio" && isDerived ? "倍" : primaryMeta.unit;

      container.querySelector("#expTitle").textContent = headlineTitle;
      container.querySelector("#expBadges").innerHTML =
        `<span class="mv-badge">${primaryMeta.region}</span>` +
        `<span class="mv-badge">${freqLabel(primaryMeta.freq)}</span>` +
        `<span class="mv-badge">${primaryMeta.source}</span>`;
      container.querySelector("#expLatestVal").textContent = `${formatNum(headlineVal)} ${headlineUnit}`;

      const deltaEl = container.querySelector("#expDelta");
      if (isDerived && validDerived.length >= 2) {
        const dChg = validDerived[validDerived.length - 1] - validDerived[validDerived.length - 2];
        deltaEl.textContent = `较上期 ${formatDelta(dChg)}`;
        deltaEl.className = `mv-badge num ${dChg > 0 ? "mv-badge-up" : dChg < 0 ? "mv-badge-down" : ""}`;
      } else {
        deltaEl.textContent = `较上期 ${formatDelta(primaryMeta.chg, primaryMeta.unit)} (${primaryMeta.latest_date})`;
        deltaEl.className = `mv-badge num ${primaryMeta.chg > 0 ? "mv-badge-up" : primaryMeta.chg < 0 ? "mv-badge-down" : ""}`;
      }

      const pctBadge = container.querySelector("#expPctBadge");
      pctBadge.textContent = isDerived
        ? `窗口期 ${aligned.dates[0] || ""} ~ ${aligned.dates[aligned.dates.length - 1] || ""}`
        : `5 年分位 ${primaryMeta.percentile_5y ?? "—"}%`;
      container.querySelector("#expDesc").textContent = primarySeries.desc || "";

      const insights = computeInstantInsights(primaryMeta, compareMeta, aligned, state.mode, derived);
      container.querySelector("#insightsGrid").innerHTML = insights
        .map(
          (ins) =>
            `<article class="mv-insight-card"><div class="mv-insight-kicker">${ins.kicker}</div><div class="mv-insight-body">${ins.body}</div></article>`
        )
        .join("");

      const crisisBanner = container.querySelector("#crisisBanner");
      const crisisObj = CRISIS_PRESETS.find((x) => x.key === state.activeCrisis);
      if (crisisBanner && crisisObj) {
        const earliest = primaryMeta.start_date || "";
        const notCovered = Boolean(crisisObj.to && earliest && earliest > crisisObj.to);
        if (notCovered) {
          crisisBanner.innerHTML = `
            <div>
              <strong>${crisisObj.label}（${crisisObj.from.slice(0, 7)} ~ ${crisisObj.to.slice(0, 7)}）</strong>
              <span class="mv-muted" style="margin-left:6px">${crisisObj.summary}</span>
              <div class="mv-muted" style="margin-top:4px;color:var(--mv-warn)">提示：当前指标「${primaryMeta.name}」官方序列起始于 <strong class="num">${earliest}</strong>，未覆盖该危机时段，已自动回退展示全部可用历史。</div>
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
              <div><strong>危机复盘 · ${crisisObj.label}</strong> <span class="mv-muted num">(${crisisObj.from.slice(0, 7)} ~ ${crisisObj.to ? crisisObj.to.slice(0, 7) : "最新"})</span></div>
              <div class="mv-muted" style="margin:3px 0 6px">${crisisObj.summary}</div>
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

      const renderInlineGuide = (targetId) => {
        const tMeta = store.getIndicatorMeta(targetId) || primaryMeta;
        container.querySelector("#expGuideTitle").textContent = `${tMeta.name} — 定义 · 统计口径 · 数据说明`;
        const tabsHtml = compareMeta
          ? `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">` +
            `<div class="mv-seg" id="expGuideTabSeg">` +
            `<button type="button" class="mv-seg-btn ${targetId === primaryMeta.id ? "active" : ""}" data-gtab="${primaryMeta.id}">主指标：${primaryMeta.name}</button>` +
            `<button type="button" class="mv-seg-btn ${targetId === compareMeta.id ? "active" : ""}" data-gtab="${compareMeta.id}">对比指标：${compareMeta.name}</button>` +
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
      chartError.innerHTML = `加载序列失败：${err.message} <button type="button" class="mv-btn mv-btn-sm" id="btnRetrySeries" style="margin-left:8px">重试</button>`;
      chartError.classList.remove("hidden");
      chartError.querySelector("#btnRetrySeries")?.addEventListener("click", () => refreshView());
    } finally {
      chartSkeleton.classList.add("hidden");
    }
  };

  // Sidebar event delegation
  const bindSidebarEvents = (host) => {
    if (!host) return;
    host.onclick = (e) => {
      const presetBtn = e.target.closest("[data-preset]");
      if (presetBtn) {
        const preset = MACRO_PRESETS.find((p) => p.key === presetBtn.dataset.preset);
        if (!preset) return;
        state.id = preset.id;
        state.cmp = preset.cmp;
        state.mode = preset.mode;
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
          state.mode = "dual";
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

  // Main controls
  selCompare.addEventListener("change", () => {
    state.cmp = selCompare.value;
    if (!state.cmp) {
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
    refreshView();
  });
  inpTo.addEventListener("change", () => {
    state.to = inpTo.value;
    refreshView();
  });

  container.querySelector("#ctypeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ctype]");
    if (!btn) return;
    state.ctype = btn.dataset.ctype;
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
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleBands.addEventListener("click", () => {
    state.showBands = !state.showBands;
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleExtrema.addEventListener("click", () => {
    state.showExtrema = !state.showExtrema;
    syncControlsUi();
    drawActiveChart();
  });
  btnToggleBase100.addEventListener("click", () => {
    if (btnToggleBase100.disabled) return;
    state.base100 = !state.base100;
    syncControlsUi();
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
    try {
      await navigator.clipboard.writeText(window.location.href);
      ctx.toast("已复制当前视图深链接");
    } catch {
      ctx.toast("请从浏览器地址栏复制链接");
    }
  });

  container.querySelector("#btnExportPng").addEventListener("click", () => {
    if (!lastData) return;
    const title = container.querySelector("#expTitle").textContent;
    exportCanvasPng(
      expCanvas,
      `macroview-${state.id}${state.cmp ? `-${state.cmp}` : ""}.png`,
      title,
      `MacroView Next · 来源：${lastData.primaryMeta.source} · 截止 ${lastData.primaryMeta.latest_date}`
    );
    ctx.toast("已导出 2x 高清 PNG 图卡");
  });

  container.querySelector("#btnOpenAi").addEventListener("click", () => {
    if (!lastData) return;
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
    const { primaryMeta, compareMeta, aligned, derived } = lastData;
    const headers = ["Date", `${primaryMeta.name}(${primaryMeta.unit})`];
    if (compareMeta) headers.push(`${compareMeta.name}(${compareMeta.unit})`);
    if (compareMeta && derived && (state.mode === "spread" || state.mode === "ratio")) {
      headers.push(state.mode === "spread" ? "Spread(A-B)" : "Ratio(A/B)");
    }
    const lines = [headers.join(",")];
    for (let i = 0; i < aligned.dates.length; i++) {
      const cols = [aligned.dates[i], aligned.primary[i] ?? ""];
      if (compareMeta) cols.push(aligned.compare[i] ?? "");
      if (compareMeta && derived && (state.mode === "spread" || state.mode === "ratio")) {
        cols.push(derived[i] ?? "");
      }
      lines.push(cols.join(","));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `macroview-${state.id}-${aligned.dates[aligned.dates.length - 1] || "data"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    ctx.toast("已导出 UTF-8 BOM CSV 文件");
  });

  await refreshView();

  resizeObs = new ResizeObserver(() => drawActiveChart());
  resizeObs.observe(container.querySelector("#chartWrap"));

  const onTheme = () => drawActiveChart();
  window.addEventListener("mv-theme-change", onTheme);

  return {
    focusSearch: () => desktopSidebar.querySelector("[data-side-search]")?.focus(),
    getKnowledgeKey: () => state.id,
    destroy: () => {
      resizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
