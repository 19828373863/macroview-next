/**
 * MacroView Next top-level application shell:
 * - Hash/Query routing across pulse / explorer / lab / global / studio
 * - Light/Dark theme persistence & broadcast
 * - Global Macro Knowledge Encyclopedia dialog, Cmd+K Quick Search Catalog & One-Click Research Brief
 * - Global keyboard shortcuts (1-5, Cmd/Ctrl+K, /, ?, T)
 */
import { formatDelta, formatNum, freqLabel } from "./analytics.js";
import { auth } from "./auth.js";
import { initAuthUi } from "./auth_ui.js";
import { FORMULA_LIBRARY } from "./formula_engine.js";
import { icon } from "./icons.js";
import { INDICATOR_GUIDES, MODEL_GUIDES, ensureKnowledgeShard, renderIndicatorGuideHtml } from "./knowledge.js";
import { animateStageSwap, initNavGlider, syncGlidersIn } from "./motion.js";
import { generateMacroBrief } from "./report.js";
import { parseRouteState, store, syncUrlState } from "./store.js";
import { mountExplorerView } from "./views/explorer.js";
import { mountGlobalView } from "./views/global.js";
import { mountLabView } from "./views/lab.js";
import { mountPulseView } from "./views/pulse.js";
import { mountStudioView } from "./views/studio.js";
import { openWidgetBuilderModal } from "./widgets.js";

const appEl = document.getElementById("app");
const viewRoot = document.getElementById("viewRoot");
const btnMobileMenu = document.getElementById("btnMobileMenu");
const mobileDrawer = document.getElementById("mobileDrawer");
const aiDialog = document.getElementById("aiDialog");
const aiPromptText = document.getElementById("aiPromptText");
const knowledgeDialog = document.getElementById("knowledgeDialog");
const reportDialog = document.getElementById("reportDialog");
const encyclopediaDialog = document.getElementById("encyclopediaDialog");
const healthDialog = document.getElementById("healthDialog");
const apiDialog = document.getElementById("apiDialog");
const widgetDialog = document.getElementById("widgetDialog");
const commandDialog = document.getElementById("commandDialog");
const authDialog = document.getElementById("authDialog");
const toastEl = document.getElementById("mvToast");

const MODEL_ROUTE_MAP = {
  cycle_clock: { view: "pulse" },
  model_macro_momentum: { view: "lab", tab: "momentum" },
  model_credit_impulse: { view: "lab", tab: "cycle" },
  model_empirical_clock: { view: "lab", tab: "cycle" },
  model_fed_liquidity: { view: "lab", tab: "centralbank" },
  real_rate: { view: "lab", tab: "centralbank" },
  recession_radar: { view: "lab", tab: "stress" },
  stress_curve: { view: "lab", tab: "stress" },
  cn_scissors: { view: "lab", tab: "stress" },
  model_shock_simulator: { view: "lab", tab: "quant" },
  model_fx_commodity_radar: { view: "lab", tab: "fxcomm" },
  model_cn_property_trade: { view: "lab", tab: "cnprop" },
  lead_lag: { view: "lab", tab: "quant" },
  corr_matrix: { view: "lab", tab: "matrix" },
  historical_analog: { view: "lab", tab: "quant" },
  cn_rates_workbench: { view: "lab", tab: "cnrates" },
  model_cot_inventory: { view: "lab", tab: "cot" },
  model_fiscal_debt: { view: "lab", tab: "fiscal" },
  model_central_banks_plumbing: { view: "lab", tab: "cbglobal" },
  model_inflation_glossary: { view: "lab", tab: "inflation" },
  model_macro_calendar: { view: "lab", tab: "calendar" },
  global_basics: { view: "global" },
};

let currentViewHandle = null;
let currentViewName = "";
let toastTimer = null;
let syncTopNavGlider = () => {};

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2400);
}

function applyTheme(theme, opts = {}) {
  const val = store.setTheme(theme, opts);
  document.documentElement.dataset.theme = val;
  appEl.setAttribute("data-theme", val);
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) metaScheme.content = val;
  const metaThemeCol = document.getElementById("metaThemeColor") || document.querySelector('meta[name="theme-color"]');
  if (metaThemeCol) metaThemeCol.content = val === "dark" ? "#090c10" : "#f5f6f8";
  document.getElementById("themeIconSun")?.classList.toggle("hidden", val === "dark");
  document.getElementById("themeIconMoon")?.classList.toggle("hidden", val !== "dark");
  window.dispatchEvent(new CustomEvent("mv-theme-change", { detail: { theme: val } }));
}

function openAiModal(promptText) {
  aiPromptText.value = promptText;
  if (typeof aiDialog.showModal === "function") {
    aiDialog.showModal();
  }
}

async function openEncyclopediaModal() {
  if (!encyclopediaDialog) return;
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();
  const modelEntries = Object.entries(MODEL_GUIDES).map(([key, m]) => ({
    kind: "model",
    key,
    title: m.title,
    group: "分析模型",
    region: "模型方法",
    summary: m.tagline,
    route: MODEL_ROUTE_MAP[key] || { view: "lab" },
  }));
  const indEntries = indicators.map((ind) => ({
    kind: "indicator",
    key: ind.id,
    title: ind.name,
    group: ind.group,
    region: ind.region,
    freq: ind.freq,
    unit: ind.unit,
    latest_value: ind.latest_value,
    percentile_5y: ind.percentile_5y,
    summary: INDICATOR_GUIDES[ind.id]?.summary || "",
  }));

  const allEntries = [...modelEntries, ...indEntries];
  let activeCat = "ALL";
  let query = "";

  const catCounts = new Map();
  catCounts.set("ALL", allEntries.length);
  catCounts.set("分析模型", modelEntries.length);
  for (const g of groups) {
    catCounts.set(g, indEntries.filter((x) => x.group === g).length);
  }
  const catList = ["ALL", "分析模型", ...groups];

  encyclopediaDialog.innerHTML = `
    <div class="mv-modal-head">
      <div>
        <h3>宏观指标与模型词典</h3>
        <p class="mv-muted">覆盖 ${indicators.length} 项官方时间序列与 ${modelEntries.length} 项分析模型 · 快捷键 ? 词条 / ⌘K 检索</p>
      </div>
      <button type="button" class="mv-icon-btn" id="btnCloseEnc" aria-label="关闭百科全书">${icon("close", 14)}</button>
    </div>
    <div class="mv-modal-body" style="display:flex;flex-direction:column;gap:12px">
      <input id="encSearchInput" type="search" class="mv-input" placeholder="检索指标、模型、地区或概念（如：萨姆、剪刀差、TIPS、VIX、LPR）…" style="width:100%" />
      <div class="mv-underline-tabs" id="encCatSeg">
        ${catList
          .map(
            (c) =>
              `<button type="button" class="mv-utab ${c === "ALL" ? "active" : ""}" data-ecat="${c}">${c === "ALL" ? "全部" : c} (${catCounts.get(c) || 0})</button>`
          )
          .join("")}
      </div>
      <div id="encGrid" class="mv-enc-grid"></div>
    </div>
  `;

  const gridEl = encyclopediaDialog.querySelector("#encGrid");
  const searchEl = encyclopediaDialog.querySelector("#encSearchInput");

  const renderList = () => {
    const q = query.trim().toLowerCase();
    const list = allEntries.filter((item) => {
      if (activeCat !== "ALL" && item.group !== activeCat) return false;
      if (q) {
        const hay = `${item.title} ${item.key} ${item.group} ${item.region} ${item.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!list.length) {
      gridEl.innerHTML = `<div class="mv-muted" style="grid-column:1/-1;text-align:center;padding:24px">未找到匹配的指标或模型，请尝试其他关键词。</div>`;
      return;
    }

    gridEl.innerHTML = list
      .map((item) => {
        const badgeRight =
          item.kind === "indicator"
            ? `<span class="mv-badge num">${formatNum(item.latest_value)} ${item.unit} · ${item.percentile_5y ?? "—"}%分位</span>`
            : `<span class="mv-badge mv-badge-brand">分析模型</span>`;
        const jumpBtn =
          item.kind === "indicator"
            ? `<button type="button" class="mv-btn mv-btn-sm" data-ejump-ind="${item.key}">浏览器 →</button>`
            : `<button type="button" class="mv-btn mv-btn-sm" data-ejump-mod="${item.key}">打开模型 →</button>`;
        return `
          <article class="mv-enc-card" data-eknow="${item.key}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
              <strong style="font-size:13.5px;line-height:1.35">${item.title}</strong>
              ${badgeRight}
            </div>
            <p class="mv-muted" style="margin:5px 0 8px;line-height:1.5">${item.summary}</p>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <span class="mv-muted" style="font-size:11.5px">${item.group} · ${item.region}</span>
              <div class="mv-btn-group">
                <button type="button" class="mv-btn mv-btn-sm" data-eknow-btn="${item.key}">词条</button>
                ${jumpBtn}
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  };

  encyclopediaDialog.querySelector("#btnCloseEnc").onclick = () => encyclopediaDialog.close();
  encyclopediaDialog.querySelector("#encCatSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ecat]");
    if (!b) return;
    activeCat = b.dataset.ecat;
    encyclopediaDialog.querySelectorAll("#encCatSeg .mv-utab").forEach((x) => x.classList.toggle("active", x === b));
    requestAnimationFrame(() => syncGlidersIn(encyclopediaDialog));
    renderList();
    animateStageSwap(gridEl);
  });
  searchEl.addEventListener("input", () => {
    query = searchEl.value;
    renderList();
  });
  gridEl.addEventListener("click", (e) => {
    const jInd = e.target.closest("[data-ejump-ind]");
    if (jInd) {
      e.stopPropagation();
      encyclopediaDialog.close();
      renderRoute({ view: "explorer", id: jInd.dataset.ejumpInd }, true);
      return;
    }
    const jMod = e.target.closest("[data-ejump-mod]");
    if (jMod) {
      e.stopPropagation();
      const target = MODEL_ROUTE_MAP[jMod.dataset.ejumpMod] || { view: "lab" };
      encyclopediaDialog.close();
      renderRoute(target, true);
      return;
    }
    const kBtn = e.target.closest("[data-eknow-btn]") || e.target.closest("[data-eknow]");
    if (kBtn) {
      const key = kBtn.dataset.eknowBtn || kBtn.dataset.eknow;
      encyclopediaDialog.close();
      openKnowledge(key);
    }
  });

  renderList();
  if (!encyclopediaDialog.open && typeof encyclopediaDialog.showModal === "function") {
    encyclopediaDialog.showModal();
  }
  requestAnimationFrame(() => syncGlidersIn(encyclopediaDialog));
  setTimeout(() => searchEl.focus(), 30);
}

let lastCmdClosedAt = 0;

async function openCommandPalette() {
  if (!commandDialog || Date.now() - lastCmdClosedAt < 250) return;
  const [manifest, globalData, provData] = await Promise.all([
    store.loadManifest().catch(() => ({ indicators: [] })),
    store.loadGlobalEconomy().catch(() => null),
    store.loadCnProvinces().catch(() => null),
  ]);

  const indicators = manifest.indicators || [];
  const countries = globalData?.countries || [];
  const provinces = provData?.provinces || [];

  const quickActions = [
    {
      cat: "快捷指令",
      icon: icon("sun", 14),
      title: "切换浅色 / 暗色主题",
      sub: "瑞士石纸刊物版 ↔ 黑曜石量化终端版",
      badge: "T",
      hay: "切换主题 浅色 暗黑 dark light theme bloomberg ft",
      run: () => applyTheme(appEl.getAttribute("data-theme") === "dark" ? "light" : "dark"),
    },
    {
      cat: "快捷指令",
      icon: icon("doc", 14),
      title: "生成宏观数据快照",
      sub: "汇总官方指标读数与统计计算结果，支持 A4 打印/PDF",
      badge: "快照",
      hay: "快照 简报 研报 report pdf markdown 生成 数据",
      run: () => openReportModal(),
    },
    {
      cat: "快捷指令",
      icon: icon("sliders", 14),
      title: "数据源健康与血缘监控",
      sub: "查看同步状态、新鲜度 SLA 与备源降级明细",
      badge: "SLA",
      hay: "健康 监控 血缘 health sla ops 运维",
      run: () => openHealthModal(),
    },
    {
      cat: "快捷指令",
      icon: icon("book", 14),
      title: `打开宏观指标与模型词典（${indicators.length} 指标 + ${Object.keys(MODEL_GUIDES).length} 模型）`,
      sub: "按分组查阅指标定义、统计口径与阈值区间",
      badge: "词典",
      hay: "百科 知识 encyclopedia 指南",
      run: () => openEncyclopediaModal(),
    },
    {
      cat: "快捷指令",
      icon: icon("image", 14),
      title: "进入制图工坊（2× 海报导出）",
      sub: "4 序列自由叠图、3 套出版主题与链接分享",
      badge: "5",
      hay: "制图工坊 海报 studio png 导出 分享",
      run: () => renderRoute({ view: "studio" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("sliders", 14),
      title: "打开中国利率全谱系与收益率曲线",
      sub: "分析模型 → 央行与流动性：政策利率走廊、中债 14 条曲线、利差与离岸利率",
      badge: "3",
      hay: "中国利率 政策利率 逆回购 OMO MLF SLF LPR FDR007 DR007 国债 国开 城投 存单 曲线 rates",
      run: () => renderRoute({ view: "lab", tab: "cnrates" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("terminal", 14),
      title: "打开多序列自定义公式合成器 (C1)",
      sub: "数据浏览器 → 支持 A..E 五变量与全库指标 ID 四则/YoY/Z-Score 实时合成",
      badge: "C1",
      hay: "公式 合成器 因子 差值 比值 zscore yoy formula c1",
      run: () => renderRoute({ view: "explorer", id: "cn_m1_yoy", cmp: "cn_m2_yoy", mode: "formula", fexpr: "A - B", funit: "pct pt", vmode: "timeseries" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("clock", 14),
      title: "打开五年季节性同月/同周叠合图 (C6)",
      sub: "数据浏览器 → 近 5 年极值阴影带、中位数基准与当年/去年轨迹同屏对比",
      badge: "C6",
      hay: "季节性 同月 同周 叠合 五年 极值带 中位数 seasonal c6",
      run: () => renderRoute({ view: "explorer", id: "cn_rmb_loan", mode: "dual", vmode: "seasonal" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("sliders", 14),
      title: "打开美/中/欧主权曲线远期·蝶式·静态骑乘台 (C3)",
      sub: "分析模型 → 10 期限全谱系曲线、1Y1Y/2Y1Y/5Y5Y 远期 5Y 分位矩阵与 Carry+Roll 保护垫",
      badge: "C3",
      hay: "收益率曲线 远期 1y1y 2y1y 5y5y 蝶式 2s5s10s 骑乘 carry roll cushion 期限溢价 acm yieldcurve c3",
      run: () => renderRoute({ view: "lab", tab: "yieldcurve" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("sliders", 14),
      title: "打开中债 14 条曲线远期蝶式与静态骑乘计算台 (C3)",
      sub: "中国利率全谱系 → 02 收益率曲线工作台：国债/国开/地方债/信用债 Carry+Roll 与 5Y 分位",
      badge: "C3",
      hay: "中债 国债 国开 地方债 城投 中票 远期 蝶式 骑乘 carry roll fdr007 fr007 c3",
      run: () => renderRoute({ view: "lab", tab: "cnrates", subtab: "curves" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("globe", 14),
      title: "打开全球 19 国央行周期与美元流动性管道台 (B2)",
      sub: "分析模型 → 19 国政策利率 6M 扩散、欧债利差、SOFR 99-1 分位离散度与 G3+PBOC 资产端",
      badge: "B2",
      hay: "全球央行 19国 扩散 欧债 btp bund sofr 离散度 管道 plumbing g3 pboc mlf psl cbglobal b2",
      run: () => renderRoute({ view: "lab", tab: "cbglobal" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("chart", 14),
      title: "打开通胀与 GDP 分项拉动贡献度堆叠拆解台 (C4)",
      sub: "分析模型 → 美国 CPI 六分项拉动、中国三次产业 GDP 拉动、欧元区 GDP 与 HICP 成员国拉动",
      badge: "C4",
      hay: "通胀拆解 gdp拆解 拉动 贡献度 堆叠柱状图 三次产业 居住 supercore hicp c4",
      run: () => renderRoute({ view: "lab", tab: "inflation" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("globe", 14),
      title: "打开中国 31 省多维对比雷达与 70 城定基房价周期热力台 (B4)",
      sub: "全球与区域 → 2-4 省全国分位雷达 PK、2011=100 链式定基房价、峰值回撤与 24 月环比热力谱",
      badge: "B4",
      hay: "31省 多省pk 雷达 70城 房价 定基指数 峰值回撤 强二线 热力图 provinces cities b4",
      run: () => renderRoute({ view: "global", sub: "provinces" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("lab", 14),
      title: "打开全球跨资产动态相关性与波动率分位数矩阵 (C2)",
      sub: "分析模型 → 14×14 日频跨资产多体制相关性、Fisher-z 断裂监控与 17 项波动率 5Y 分位数矩阵",
      badge: "C2",
      hay: "跨资产 相关性 波动率 分位数 vix gvz ovx fisher 断裂 热力矩阵 matrix crossasset c2",
      run: () => renderRoute({ view: "lab", tab: "matrix" }, true),
    },
    {
      cat: "快捷指令",
      icon: icon("book", 14),
      title: "打开 747 项全库透明数据血缘与官方原始表号检索台 (板块 D)",
      sub: "分析模型 → 检索全部 747 项指标的上游适配器、官方序列代码、P5-P95 分位与四大危机期基准读数",
      badge: "D",
      hay: "数据血缘 百科 官方代码 fred bis eurostat oecd cftc 危机极值 lineage glossary d",
      run: () => renderRoute({ view: "lab", tab: "inflation" }, true),
    },
  ];

  const modelItems = Object.entries(MODEL_GUIDES).map(([key, m]) => ({
    cat: "分析模型",
    icon: icon("sliders", 14),
    title: m.title,
    sub: m.tagline,
    badge: "MOD",
    hay: `${m.title} ${m.tagline} ${key} 分析模型`,
    run: () => renderRoute(MODEL_ROUTE_MAP[key] || { view: "lab" }, true),
  }));

  const indicatorItems = indicators.map((ind) => ({
    cat: "官方指标",
    icon: icon("chart", 14),
    title: ind.name,
    sub: `${ind.group} · ${ind.region} · ${ind.source}`,
    badge: `${formatNum(ind.latest_value)} ${ind.unit}`,
    hay: `${ind.name} ${ind.id} ${ind.group} ${ind.region} ${ind.source} ${INDICATOR_GUIDES[ind.id]?.summary || ""}`,
    run: () => renderRoute({ view: "explorer", id: ind.id }, true),
  }));

  const countryItems = countries.map((c) => ({
    cat: "全球经济体",
    icon: icon("globe", 14),
    title: `${c.name_zh} (${c.iso3})`,
    sub: `${c.name_en} · ${c.region} · GDP $${formatNum(c.latest?.gdp_usd_bn, 0)}B`,
    badge: c.latest?.gdp_growth != null ? `增速 ${formatNum(c.latest.gdp_growth, 1)}%` : c.region,
    hay: `${c.name_zh} ${c.name_en} ${c.iso3} ${c.region} ${(c.groups || []).join(" ")} 全球 国家`,
    run: () => renderRoute({ view: "global", subtab: "matrix", iso3: c.iso3, prov: "" }, true),
  }));

  const provinceItems = provinces.map((p) => ({
    cat: "中国省市",
    icon: icon("globe", 14),
    title: `${p.name}（全国第 ${p.rank}）`,
    sub: `${p.region} · GDP ${formatNum(p.gdp_cny_100m, 0)} 亿元 · 人均 ¥${formatNum(p.gdp_per_capita_cny, 0)}`,
    badge: `增速 ${formatNum(p.gdp_yoy, 1)}%`,
    hay: `${p.name} ${p.region} 省市 省份 gdp 中国`,
    run: () => renderRoute({ view: "global", subtab: "provinces", prov: p.name, iso3: "" }, true),
  }));

  const formulaItems = FORMULA_LIBRARY.map((f) => ({
    cat: "客观公式模板 (C1)",
    icon: icon("terminal", 14),
    title: f.label,
    sub: `${f.category} · f = ${f.expr} · ${f.note}`,
    badge: f.unit || "C1",
    hay: `${f.label} ${f.category} ${f.expr} ${f.note} ${Object.values(f.bindings).join(" ")} 公式 合成 c1`,
    run: () =>
      renderRoute(
        {
          view: "explorer",
          id: f.bindings.A,
          cmp: f.bindings.B || "",
          c: f.bindings.C || "",
          d: f.bindings.D || "",
          e: f.bindings.E || "",
          mode: "formula",
          vmode: "timeseries",
          fexpr: f.expr,
          funit: f.unit || "",
        },
        true
      ),
  }));

  const allItems = [
    ...quickActions,
    ...formulaItems,
    ...modelItems,
    ...indicatorItems,
    ...countryItems,
    ...provinceItems,
  ];

  let activeIdx = 0;
  let filtered = [];

  commandDialog.innerHTML = `
    <div class="mv-cmd-head">
      <span class="mv-cmd-prompt" aria-hidden="true">⌘K</span>
      <input id="cmdInput" type="search" class="mv-cmd-input" placeholder="搜索 ${indicators.length} 指标 · ${modelItems.length} 模型 · ${countryItems.length} 国家 · ${provinceItems.length} 省市 或输入指令…" autocomplete="off" />
      <button type="button" class="mv-icon-btn" id="btnCloseCmd" aria-label="关闭指令面板">${icon("close", 14)}</button>
    </div>
    <div id="cmdList" class="mv-cmd-list" role="listbox"></div>
    <div class="mv-cmd-foot">
      <span class="mv-muted num">共索引 ${allItems.length} 条全域对象 · 1-5 切视图 · / 搜指标 · ? 百科 · 画布拖拽缩放/双击还原</span>
      <span class="mv-muted">↑↓ 选择 · Enter 直达 · Esc 关闭</span>
    </div>
  `;

  const inputEl = commandDialog.querySelector("#cmdInput");
  const listEl = commandDialog.querySelector("#cmdList");

  const executeItem = (item) => {
    if (!item) return;
    lastCmdClosedAt = Date.now();
    inputEl.blur();
    if (commandDialog.open) commandDialog.close();
    setTimeout(() => item.run(), 0);
  };

  const renderCmdList = () => {
    const tokens = inputEl.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      filtered = [...quickActions, ...modelItems.slice(0, 6), ...indicatorItems.slice(0, 10)];
    } else {
      filtered = allItems
        .filter((it) => {
          const h = it.hay.toLowerCase();
          return tokens.every((tk) => h.includes(tk));
        })
        .slice(0, 40);
    }
    if (activeIdx >= filtered.length) activeIdx = 0;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="mv-muted" style="text-align:center;padding:28px 12px">未匹配到结果，请尝试输入：净流动性、萨姆、SOFR、广东、日本、研报、暗黑</div>`;
      return;
    }

    let lastCat = "";
    listEl.innerHTML = filtered
      .map((it, idx) => {
        const catHeader = it.cat !== lastCat ? `<div class="mv-cmd-cat">${it.cat}</div>` : "";
        lastCat = it.cat;
        return `${catHeader}<button type="button" class="mv-cmd-item ${idx === activeIdx ? "active" : ""}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === activeIdx}">
          <span class="mv-cmd-icon">${it.icon}</span>
          <span class="mv-cmd-text">
            <strong>${it.title}</strong>
            <span class="mv-muted">${it.sub}</span>
          </span>
          <span class="mv-badge num">${it.badge}</span>
        </button>`;
      })
      .join("");
  };

  const syncActiveHighlight = () => {
    listEl.querySelectorAll(".mv-cmd-item").forEach((el) => {
      const on = Number(el.dataset.cmdIdx) === activeIdx;
      el.classList.toggle("active", on);
      el.setAttribute("aria-selected", String(on));
      if (on) el.scrollIntoView({ block: "nearest" });
    });
  };

  inputEl.addEventListener("input", () => {
    activeIdx = 0;
    renderCmdList();
  });
  commandDialog.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx + 1) % filtered.length;
        syncActiveHighlight();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        syncActiveHighlight();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      executeItem(filtered[activeIdx]);
    }
  };
  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmd-idx]");
    if (!btn) return;
    executeItem(filtered[Number(btn.dataset.cmdIdx)]);
  });
  listEl.addEventListener("mousemove", (e) => {
    const btn = e.target.closest("[data-cmd-idx]");
    if (!btn) return;
    const idx = Number(btn.dataset.cmdIdx);
    if (idx !== activeIdx) {
      activeIdx = idx;
      syncActiveHighlight();
    }
  });
  commandDialog.querySelector("#btnCloseCmd").onclick = () => commandDialog.close();
  commandDialog.onclick = (e) => {
    if (e.target === commandDialog) commandDialog.close();
  };

  renderCmdList();
  if (!commandDialog.open && typeof commandDialog.showModal === "function") {
    commandDialog.showModal();
  }
  setTimeout(() => inputEl.focus(), 20);
}

async function openReportModal() {
  if (!reportDialog) return;
  reportDialog.innerHTML = `
    <div class="mv-modal-head">
      <div><h3>正在生成宏观数据快照…</h3><p class="mv-muted">正在汇总官方时间序列与统计指标</p></div>
      <button type="button" class="mv-icon-btn" id="btnCloseRep" aria-label="关闭">${icon("close", 14)}</button>
    </div>
    <div class="mv-modal-body"><div class="mv-loading-screen" style="min-height:180px"><div class="mv-spinner"></div></div></div>
  `;
  reportDialog.querySelector("#btnCloseRep")?.addEventListener("click", () => reportDialog.close());
  if (!reportDialog.open && typeof reportDialog.showModal === "function") {
    reportDialog.showModal();
  }

  try {
    const brief = await generateMacroBrief(store);
    reportDialog.innerHTML = `
      <div class="mv-modal-head mv-no-print">
        <div>
          <h3>MacroView Next 宏观数据快照</h3>
          <p class="mv-muted">基于静态官方数据汇编 · 支持 A4 打印 / 另存 PDF 与 Markdown 导出</p>
        </div>
        <button type="button" class="mv-icon-btn" id="btnCloseRep" aria-label="关闭快照">${icon("close", 14)}</button>
      </div>
      <div class="mv-modal-body mv-report-scroll">${brief.html}</div>
      <div class="mv-modal-foot mv-no-print">
        <span class="mv-muted">打印时自动切换为 A4 白底黑字排版</span>
        <div class="mv-btn-group">
          <button type="button" class="mv-btn" id="btnCopyRepMd">${icon("copy", 13)} 复制 Markdown</button>
          <button type="button" class="mv-btn mv-btn-primary" id="btnPrintRep">${icon("print", 13)} 打印 / 另存 PDF</button>
        </div>
      </div>
    `;
    reportDialog.querySelector("#btnCloseRep")?.addEventListener("click", () => reportDialog.close());
    reportDialog.querySelector("#btnPrintRep")?.addEventListener("click", () => window.print());
    reportDialog.querySelector("#btnCopyRepMd")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(brief.markdown);
        showToast("已复制完整 Markdown 数据快照");
      } catch {
        showToast("剪贴板权限受限，请手动选择复制");
      }
    });
    reportDialog.onclick = (e) => {
      if (e.target === reportDialog) reportDialog.close();
    };
  } catch (err) {
    reportDialog.querySelector(".mv-modal-body").innerHTML = `<p class="mv-muted">生成数据快照失败：${err.message}</p>`;
  }
}

function openKnowledge(key, liveContext = null) {
  if (!knowledgeDialog) return;

  const meta = liveContext || store.getIndicatorMeta(key);
  const isModel = Boolean(MODEL_GUIDES[key]);
  const isIndicator = Boolean(INDICATOR_GUIDES[key] || (!isModel && meta));

  if (isIndicator) {
    const title = meta?.name || key;
    const liveStr = meta
      ? `最新读数 ${formatNum(meta.latest_value)} ${meta.unit}（${meta.latest_date}） · 较上期 ${formatDelta(meta.chg, meta.unit)} · 近 5 年分位 ${meta.percentile_5y ?? "—"}%`
      : "";
    const badges = meta
      ? `<span class="mv-badge">${meta.region}</span><span class="mv-badge">${freqLabel(meta.freq)}</span><span class="mv-badge">${meta.source}</span>`
      : "";

    knowledgeDialog.innerHTML = `
      <div class="mv-modal-head">
        <div>
          <h3>${title}</h3>
          <div class="mv-btn-group" style="margin-top:4px">${badges}</div>
        </div>
        <button type="button" class="mv-icon-btn" id="btnCloseKnow" aria-label="关闭百科">${icon("close", 14)}</button>
      </div>
      <div class="mv-modal-body mv-know-scroll" id="knowBodyHost">
        ${renderIndicatorGuideHtml(key, meta, liveStr)}
      </div>
      <div class="mv-modal-foot">
        <span class="mv-muted">点击关联指标可继续切换词条</span>
        <div class="mv-btn-group">
          <button type="button" class="mv-btn mv-btn-primary" id="btnKnowGoExp">数据浏览器分析 →</button>
          <button type="button" class="mv-btn" id="btnKnowDone">关闭</button>
        </div>
      </div>
    `;

    const bindRelatedBtns = () => {
      knowledgeDialog.querySelectorAll("[data-know-related]").forEach((btn) => {
        const rid = btn.dataset.knowRelated;
        const rmeta = store.getIndicatorMeta(rid);
        if (rmeta) btn.textContent = rmeta.name;
        btn.addEventListener("click", () => openKnowledge(rid));
      });
    };
    bindRelatedBtns();

    if (meta?.group && (!INDICATOR_GUIDES[key]?.summary || !INDICATOR_GUIDES[key]?.lineage?.upstream_code)) {
      ensureKnowledgeShard(meta.group).then((loaded) => {
        if (loaded && knowledgeDialog.open) {
          const bodyHost = knowledgeDialog.querySelector("#knowBodyHost");
          if (bodyHost) {
            bodyHost.innerHTML = renderIndicatorGuideHtml(key, meta, liveStr);
            bindRelatedBtns();
          }
        }
      });
    } else if (!INDICATOR_GUIDES[key] && meta && !meta.desc) {
      store.loadSeries(key).then((s) => {
        if (s?.desc && knowledgeDialog.open) {
          const bodyHost = knowledgeDialog.querySelector("#knowBodyHost");
          if (bodyHost) {
            bodyHost.innerHTML = renderIndicatorGuideHtml(key, { ...meta, desc: s.desc }, liveStr);
            bindRelatedBtns();
          }
        }
      });
    }
    knowledgeDialog.querySelector("#btnKnowGoExp")?.addEventListener("click", () => {
      knowledgeDialog.close();
      renderRoute({ view: "explorer", id: key }, true);
    });
  } else if (isModel) {
    const m = MODEL_GUIDES[key];
    knowledgeDialog.innerHTML = `
      <div class="mv-modal-head">
        <div>
          <h3>${m.title}</h3>
          <p class="mv-muted">${m.tagline}</p>
        </div>
        <button type="button" class="mv-icon-btn" id="btnCloseKnow" aria-label="关闭百科">${icon("close", 14)}</button>
      </div>
      <div class="mv-modal-body mv-know-scroll">
        <div class="mv-guide-grid">
          <div class="mv-quad-box"><strong>计算口径与公式原理</strong><p>${m.principle}</p></div>
          <div class="mv-quad-box"><strong>统计边界与口径说明</strong><p>${m.limitations}</p></div>
        </div>
      </div>
      <div class="mv-modal-foot">
        <span class="mv-muted">MacroView Next 宏观知识百科 · 快捷键 ⌘K 检索全库</span>
        <button type="button" class="mv-btn mv-btn-primary" id="btnKnowDone">我知道了</button>
      </div>
    `;
  } else {
    openKnowledge("cycle_clock");
    return;
  }

  knowledgeDialog.querySelector("#btnCloseKnow")?.addEventListener("click", () => knowledgeDialog.close());
  knowledgeDialog.querySelector("#btnKnowDone")?.addEventListener("click", () => knowledgeDialog.close());
  knowledgeDialog.onclick = (e) => {
    if (e.target === knowledgeDialog) knowledgeDialog.close();
  };
  if (!knowledgeDialog.open && typeof knowledgeDialog.showModal === "function") {
    knowledgeDialog.showModal();
  }
}

function formatBeijingTime(isoStr) {
  if (!isoStr) return "—";
  try {
    const d = new Date(isoStr);
    return d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
  } catch {
    return isoStr;
  }
}

async function initHealthPill() {
  const dot = document.getElementById("healthDot");
  const txt = document.getElementById("healthPillText");
  if (!dot || !txt) return;
  const health = await store.loadHealth();
  if (health && health.summary) {
    const s = health.summary;
    const st = health.overall_status;
    const online = s.total - (s.failed || 0);
    dot.className = `mv-health-dot ${st === "critical" ? "mv-dot-alert" : st === "degraded" ? "mv-dot-warn" : "mv-dot-safe"}`;
    let lbl = "系统健康";
    if (st === "critical" || (s.failed || 0) > 0) lbl = "异常告警";
    else if ((s.fallback_used || 0) > 0) lbl = `备源降级 ${s.fallback_used} 项`;
    else if ((s.stale || 0) > 0) lbl = `${s.stale} 项滞后`;
    else if (st === "degraded") lbl = "部分预警";
    txt.textContent = `${lbl} · ${online}/${s.total} 在线 · 数据血缘`;
  } else {
    try {
      const m = await store.loadManifest();
      const cnt = (m.indicators || []).length;
      dot.className = "mv-health-dot mv-dot-safe";
      txt.textContent = `系统就绪 · ${cnt}/${cnt} 指标在线 · 数据血缘`;
    } catch {
      dot.className = "mv-health-dot mv-dot-warn";
      txt.textContent = "数据索引未加载";
    }
  }
}

async function openHealthModal() {
  if (!healthDialog) return;
  const [health, manifest, opsDigest] = await Promise.all([
    store.loadHealth(),
    store.loadManifest().catch(() => null),
    store.loadOpsDigest(),
  ]);
  const items = health?.indicators || (manifest?.indicators || []).map((i) => ({
    id: i.id, name: i.name, group: i.group, freq: i.freq, source: i.source,
    active_adapter: "cached", status: i.status || "ok", used_fallback: false,
    consecutive_failures: 0, start_date: i.start_date, latest_date: i.latest_date,
    latest_value: i.latest_value, count: i.count, lag_days: "—", freshness: "fresh",
  }));
  const s = health?.summary || {
    total: items.length, updated: items.length, fallback_used: 0, preserved: 0, failed: 0,
    fresh: items.length, warn: 0, stale: 0,
    total_observations: items.reduce((a, b) => a + (b.count || 0), 0),
  };
  const overall = health?.overall_status || "healthy";
  const overallBadge = overall === "critical" ? "mv-lamp-alert" : overall === "degraded" ? "mv-lamp-watch" : "mv-lamp-safe";
  const genAt = health?.generated_at || manifest?.generated_at || "";
  const adapters = health?.adapters || {};

  const highPills = (opsDigest?.extreme_highs || []).slice(0, 6);
  const lowPills = (opsDigest?.extreme_lows || []).slice(0, 6);
  const opsDigestHtml = opsDigest
    ? `
      <details class="mv-ops-digest-card" open>
        <summary class="mv-ops-digest-head">
          <div>
            <strong>自动化运维晨报与极值快照</strong>
            <span class="mv-muted num" style="margin-left:8px">生成于 ${(opsDigest.generated_at || "").replace("T", " ").replace("Z", " UTC")}</span>
          </div>
          <button type="button" class="mv-btn mv-btn-sm mv-btn-primary" id="btnCopyOpsDigest">${icon("copy", 12)} 复制 Markdown</button>
        </summary>
        <div class="mv-ops-digest-body">
          ${highPills.length ? `<div class="mv-ops-pill-row"><span class="mv-muted mono" style="font-weight:600;flex-shrink:0">HIGH ≥P95</span>${highPills.map((p) => `<button type="button" class="mv-alert-pill mv-alert-high" data-ops-jump="${p.id}">${p.name} <span class="num">${formatNum(p.latest_value)}${p.unit === "%" ? "%" : ""} (P${formatNum(p.percentile_5y, 0)})</span></button>`).join("")}</div>` : ""}
          ${lowPills.length ? `<div class="mv-ops-pill-row"><span class="mv-muted mono" style="font-weight:600;flex-shrink:0">LOW ≤P5</span>${lowPills.map((p) => `<button type="button" class="mv-alert-pill mv-alert-low" data-ops-jump="${p.id}">${p.name} <span class="num">${formatNum(p.latest_value)}${p.unit === "%" ? "%" : ""} (P${formatNum(p.percentile_5y, 0)})</span></button>`).join("")}</div>` : ""}
        </div>
      </details>
    `
    : "";

  let filterMode = "ALL";
  let query = "";

  healthDialog.innerHTML = `
    <div class="mv-modal-head">
      <div>
        <h3>数据源健康与血缘监控台</h3>
        <p class="mv-muted num">上次同步：${genAt.replace("T", " ").replace("Z", " UTC")}（北京时间 ${formatBeijingTime(genAt)}）</p>
      </div>
      <button type="button" class="mv-icon-btn" id="btnCloseHealth" aria-label="关闭监控台">${icon("close", 14)}</button>
    </div>
    <div class="mv-modal-body mv-health-scroll">
      ${opsDigestHtml}
      <div class="mv-lab-kpi-grid mv-lab-kpi-4" style="margin-bottom:12px">
        <div class="mv-quad-box"><span>整体状态</span><div style="margin-top:4px"><span class="mv-badge ${overallBadge}">${overall.toUpperCase()}</span></div></div>
        <div class="mv-quad-box"><span>在线指标 / 总观测点</span><strong class="num" style="font-size:15px;margin-top:3px">${s.total - (s.failed || 0)}/${s.total} · ${(s.total_observations || 0).toLocaleString("zh-CN")} 点</strong></div>
        <div class="mv-quad-box"><span>新鲜度 SLA 分布</span><strong class="num" style="font-size:13.5px;margin-top:3px">新鲜 ${s.fresh} / 预警 ${s.warn} / 滞后 ${s.stale}</strong></div>
        <div class="mv-quad-box"><span>降级与熔断</span><strong class="num" style="font-size:13.5px;margin-top:3px">备源 ${s.fallback_used || 0} · 缓存保护 ${s.preserved || 0} · 失败 ${s.failed || 0}</strong></div>
      </div>
      ${
        Object.keys(adapters).length
          ? `<div class="mv-adapter-grid">${Object.entries(adapters).map(([k, v]) => `<div class="mv-quad-box"><strong>${k}</strong><span class="num">成功 ${v.ok} / 失败 ${v.fail} · 均耗 ${v.avg_ms}ms</span></div>`).join("")}</div>`
          : ""
      }
      <div class="mv-underline-tabs" id="healthFilterSeg" style="margin-bottom:10px">
        <button type="button" class="mv-utab active" data-hf="ALL">全部 (${items.length})</button>
        <button type="button" class="mv-utab" data-hf="FRESH">新鲜 (${s.fresh})</button>
        <button type="button" class="mv-utab" data-hf="ATTN">预警/滞后 (${(s.warn || 0) + (s.stale || 0)})</button>
        <button type="button" class="mv-utab" data-hf="FB">备源降级 (${s.fallback_used || 0})</button>
      </div>
      <div class="mv-radar-toolbar" style="margin-bottom:10px">
        <span class="mv-muted">点击任意行直达数据浏览器复核原始序列</span>
        <input id="healthSearch" type="search" class="mv-input" placeholder="搜索指标名称 / ID / 数据源…" style="min-width:210px" />
      </div>
      <div class="mv-table-scroll">
        <table class="mv-table mv-health-table">
          <thead>
            <tr>
              <th style="width:27%;text-align:left">指标名称</th>
              <th style="width:7%">频次</th>
              <th style="width:23%">数据源 / 适配器</th>
              <th style="width:19%">历史区间</th>
              <th style="width:9%">最新值</th>
              <th style="width:7%">滞后</th>
              <th style="width:8%">SLA</th>
            </tr>
          </thead>
          <tbody id="healthTableBody"></tbody>
        </table>
      </div>
    </div>
  `;

  const tbody = healthDialog.querySelector("#healthTableBody");
  const renderRows = () => {
    const q = query.trim().toLowerCase();
    const list = items.filter((it) => {
      if (filterMode === "FRESH" && it.freshness !== "fresh") return false;
      if (filterMode === "ATTN" && it.freshness === "fresh") return false;
      if (filterMode === "FB" && !it.used_fallback) return false;
      if (q && !`${it.name} ${it.id} ${it.source} ${it.active_adapter}`.toLowerCase().includes(q)) return false;
      return true;
    });
    tbody.innerHTML = list.map((it) => {
      const slaCls = it.freshness === "fresh" ? "mv-lamp-safe" : it.freshness === "warn" ? "mv-lamp-watch" : "mv-lamp-alert";
      const fbTag = it.used_fallback ? ` <span class="mv-badge mv-lamp-watch">备</span>` : "";
      return `<tr>
        <td style="text-align:left" title="${it.name} (${it.id})"><strong class="mv-cell-trunc">${it.name}</strong><div class="mv-muted mv-cell-sub">${it.id}</div></td>
        <td>${freqLabel(it.freq)}</td>
        <td title="${it.source} (${it.active_adapter || "—"})"><div class="mv-cell-trunc">${it.source}${fbTag}</div><div class="mv-muted mv-cell-sub">${it.active_adapter || "—"}</div></td>
        <td class="mv-muted num">${(it.start_date || "—").slice(0, 7)}~${(it.latest_date || "—").slice(0, 7)}</td>
        <td class="num">${formatNum(it.latest_value)}</td>
        <td class="num">${it.lag_days !== null && it.lag_days !== undefined ? `${it.lag_days}天` : "—"}</td>
        <td><span class="mv-badge ${slaCls}">${it.freshness}</span></td>
      </tr>`;
    }).join("");
  };

  healthDialog.querySelector("#btnCopyOpsDigest")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const mdText = opsDigest?.digest_text || "";
    if (!mdText) return;
    try {
      await navigator.clipboard.writeText(mdText);
      showToast("已复制 Markdown 运维晨报（可直接粘贴发飞书/Slack）");
    } catch {
      showToast("剪贴板权限受限，请检查浏览器权限");
    }
  });
  healthDialog.querySelectorAll("[data-ops-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.opsJump;
      if (healthDialog.open) healthDialog.close();
      renderRoute({ view: "explorer", id: targetId }, true);
    });
  });

  healthDialog.querySelector("#btnCloseHealth").onclick = () => healthDialog.close();
  healthDialog.querySelector("#healthFilterSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-hf]");
    if (!b) return;
    filterMode = b.dataset.hf;
    healthDialog.querySelectorAll("#healthFilterSeg .mv-utab").forEach((x) => x.classList.toggle("active", x === b));
    requestAnimationFrame(() => syncGlidersIn(healthDialog));
    renderRows();
  });
  healthDialog.querySelector("#healthSearch").addEventListener("input", (e) => { query = e.target.value; renderRows(); });
  renderRows();
  if (!healthDialog.open && typeof healthDialog.showModal === "function") healthDialog.showModal();
  requestAnimationFrame(() => syncGlidersIn(healthDialog));
}

function openApiModal() {
  if (!apiDialog) return;
  const origin = window.location.origin;
  const base = `${origin}/api/v1`;
  const endpoints = [
    { path: "/indicators?q=PMI&freq=M&limit=10", desc: "检索 747 项指标元数据（支持 q / group / region / freq / format=csv）" },
    { path: "/indicators/cn_pmi_mfg?tail=12", desc: "单指标解码时间序列 + 统计口径 + 宏观意义 + 官网链接" },
    { path: "/indicators/us_cpi_yoy?start=2022-01-01&format=csv", desc: "单指标直出标准 CSV（供 pandas / Excel 直接导入）" },
    { path: "/batch?ids=cn_pmi_mfg,us_cpi_yoy,cn_10y_yield&tail=12", desc: "单次批量拉取多条指标并按日期对齐宽表（最多 20 项）" },
    { path: "/countries?group=G20", desc: "全球 211 国 24 维最新截面（及 /countries/CHN 45 年档案）" },
    { path: "/provinces", desc: "中国 31 省市多维面板（支持 format=csv）" },
    { path: "/cities-housing?tier=一线", desc: "中国 70 城月度房价库（支持 city / tier / format=csv）" },
    { path: "/cn-rates?curve=cgb", desc: "中债 14 条收益率曲线与人民银行月度流动性" },
    { path: "/health", desc: "全库 SLA 新鲜度与异常摘要" },
  ];
  const samplePath = "/indicators/cn_pmi_mfg?tail=6";
  const curlCmd = `curl -s "${base}${samplePath}"`;
  const pyCmd = `import pandas as pd\ndf = pd.read_csv("${base}/batch?ids=cn_pmi_mfg,us_cpi_yoy&start=2020-01-01&format=csv", parse_dates=["date"], index_col="date")\nprint(df.tail())`;

  apiDialog.innerHTML = `
    <div class="mv-modal-head">
      <div>
        <h3>MacroView Open Data API v1</h3>
        <p class="mv-muted">只读 REST 接口（JSON / CSV · 支持 CORS、日期切片、多序列宽表对齐与可选 API Key 鉴权）</p>
      </div>
      <button type="button" class="mv-icon-btn" id="btnCloseApi" aria-label="关闭 API 面板">${icon("close", 14)}</button>
    </div>
    <div class="mv-modal-body mv-health-scroll" style="display:flex;flex-direction:column;gap:14px">
      <div class="mv-quad-box">
        <strong>接口基地址与 OpenAPI 3.1 规范</strong>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:6px">
          <code class="mono" style="font-size:0.8rem">${base}</code>
          <div class="mv-btn-group">
            <a class="mv-btn mv-btn-sm" href="./api/v1/openapi.json" target="_blank" rel="noopener noreferrer">OpenAPI JSON ↗</a>
            <button type="button" class="mv-btn mv-btn-sm" id="btnCopyApiCurl">${icon("copy", 12)} 复制 curl</button>
            <button type="button" class="mv-btn mv-btn-sm" id="btnCopyApiPy">${icon("copy", 12)} 复制 Python</button>
          </div>
        </div>
      </div>

      <div class="mv-table-scroll">
        <table class="mv-table">
          <thead>
            <tr>
              <th style="text-align:left">端点路径</th>
              <th style="text-align:left">用途说明</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${endpoints
              .map(
                (ep) => `<tr>
                  <td style="text-align:left"><code class="mono" style="font-size:0.75rem">/api/v1${ep.path}</code></td>
                  <td style="text-align:left;white-space:normal;color:var(--mv-text-2)">${ep.desc}</td>
                  <td><button type="button" class="mv-btn mv-btn-sm" data-api-try="${ep.path}">试跑</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
          <strong style="font-size:0.82rem">在线响应预览</strong>
          <span id="apiTryStatus" class="mv-muted mono">点击上方任意「试跑」实时调用当前服务</span>
        </div>
        <pre id="apiTryOutput" class="mv-api-code mv-api-preview">${curlCmd}\n\n# Python (pandas)\n${pyCmd}</pre>
      </div>

      <p class="mv-muted" style="margin:0;line-height:1.6">
        本地启动含 API 的完整服务：<code>python3 scripts/api_server.py --port 8095</code>；部署至 EdgeOne / Cloudflare Pages 时自动挂载 <code>edge-functions/api/v1/[[path]].js</code>。如需启用访问密钥，设置环境变量 <code>MACROVIEW_API_KEYS=key1,key2</code> 并传入 <code>X-API-Key</code> 请求头。
      </p>
    </div>
  `;

  apiDialog.querySelector("#btnCloseApi").onclick = () => apiDialog.close();
  apiDialog.querySelector("#btnCopyApiCurl").onclick = async () => {
    try {
      await navigator.clipboard.writeText(curlCmd);
      showToast("已复制 curl 示例命令");
    } catch {
      showToast("剪贴板权限受限");
    }
  };
  apiDialog.querySelector("#btnCopyApiPy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(pyCmd);
      showToast("已复制 Python pandas 读取代码");
    } catch {
      showToast("剪贴板权限受限");
    }
  };
  const outEl = apiDialog.querySelector("#apiTryOutput");
  const stEl = apiDialog.querySelector("#apiTryStatus");
  apiDialog.querySelectorAll("[data-api-try]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = `./api/v1${btn.dataset.apiTry}`;
      stEl.textContent = `GET ${target} …`;
      const t0 = performance.now();
      try {
        const res = await fetch(target);
        const dt = Math.round(performance.now() - t0);
        const ct = res.headers.get("content-type") || "";
        const raw = await res.text();
        stEl.textContent = `HTTP ${res.status} · ${dt}ms · ${ct.split(";")[0]}`;
        if (ct.includes("application/json")) {
          const parsed = JSON.parse(raw);
          outEl.textContent = JSON.stringify(parsed, null, 2).slice(0, 6000);
        } else {
          outEl.textContent = raw.slice(0, 6000);
        }
      } catch (err) {
        stEl.textContent = "请求失败（请使用 python3 scripts/api_server.py 启动服务）";
        outEl.textContent = String(err?.message || err);
      }
    });
  });

  if (!apiDialog.open && typeof apiDialog.showModal === "function") apiDialog.showModal();
}

async function renderRoute(routePatch = null, pushHistory = false) {
  const route = routePatch ? syncUrlState(routePatch, !pushHistory) : parseRouteState();
  const targetView = route.view || "pulse";

  if (currentViewHandle && typeof currentViewHandle.destroy === "function") {
    currentViewHandle.destroy();
    currentViewHandle = null;
  }

  const prevView = currentViewName;
  currentViewName = targetView;

  document.querySelectorAll(".mv-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === targetView);
  });
  syncTopNavGlider();
  btnMobileMenu.classList.toggle("hidden", targetView !== "explorer");

  const ctx = {
    navigate: (view, extra = {}) => renderRoute({ view, ...extra }, true),
    toast: showToast,
    openAiModal,
    openKnowledge,
    openReport: openReportModal,
    openEncyclopedia: openEncyclopediaModal,
    openWidgetBuilder: (preset) => openWidgetBuilderModal(widgetDialog, showToast, preset),
  };

  try {
    if (targetView === "pulse") {
      currentViewHandle = await mountPulseView(viewRoot, ctx);
    } else if (targetView === "explorer") {
      currentViewHandle = await mountExplorerView(viewRoot, ctx, route);
    } else if (targetView === "lab") {
      currentViewHandle = await mountLabView(viewRoot, ctx, route);
    } else if (targetView === "global") {
      currentViewHandle = await mountGlobalView(viewRoot, ctx, route);
    } else if (targetView === "studio") {
      currentViewHandle = await mountStudioView(viewRoot, ctx, route);
    }
    if (prevView && prevView !== targetView) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      animateStageSwap(viewRoot);
    }
    requestAnimationFrame(() => syncGlidersIn(viewRoot));
  } catch (err) {
    viewRoot.innerHTML = `
      <div class="mv-card mv-stage-card">
        <h2>数据加载失败</h2>
        <p>${err.message}</p>
        <p class="mv-muted">请确认已在项目根目录启动本地静态服务（<code>python3 -m http.server 8080</code>）且 <code>data/manifest.json</code> 存在。</p>
        <button type="button" class="mv-btn mv-btn-primary" id="btnReloadApp">重新加载</button>
      </div>
    `;
    viewRoot.querySelector("#btnReloadApp")?.addEventListener("click", () => renderRoute());
  }
}

function initShell() {
  if (window.location.protocol === "file:") {
    document.getElementById("fileProtocolBanner")?.classList.remove("hidden");
  }

  applyTheme(store.getTheme(), { silent: true });
  syncTopNavGlider = initNavGlider(document.querySelector(".mv-nav"));
  document.addEventListener("click", (e) => {
    const seg = e.target.closest(".mv-seg, .mv-underline-tabs");
    if (seg) requestAnimationFrame(() => syncGlidersIn(seg.parentElement || document));
    document.querySelectorAll(".mv-flyout-details[open]").forEach((det) => {
      if (!det.contains(e.target)) det.open = false;
    });
  });
  if (typeof HTMLDetailsElement !== "undefined" && !Object.hasOwn(HTMLDetailsElement.prototype, "name")) {
    document.addEventListener(
      "toggle",
      (event) => {
        const det = event.target;
        if (!(det instanceof HTMLDetailsElement) || !det.open || !det.hasAttribute("name")) return;
        const n = CSS.escape(det.getAttribute("name"));
        for (const other of document.querySelectorAll(`details[name="${n}"]`)) {
          if (other !== det) other.open = false;
        }
      },
      { capture: true }
    );
  }
  document.getElementById("btnThemeToggle")?.addEventListener("click", () => {
    applyTheme(appEl.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });
  if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e, dlg) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dlg) => {
      let pressedOut = false;
      dlg.addEventListener("pointerdown", (e) => {
        pressedOut = outside(e, dlg);
      });
      dlg.addEventListener("pointerup", (e) => {
        if (pressedOut && outside(e, dlg)) dlg.close();
      });
    });
  }
  document.getElementById("btnOpenCmdPalette")?.addEventListener("click", (e) => {
    e.currentTarget?.blur?.();
    openCommandPalette();
  });
  document.getElementById("btnOpenEncyclopedia")?.addEventListener("click", () => openEncyclopediaModal());
  document.getElementById("btnOpenReport")?.addEventListener("click", () => openReportModal());
  document.getElementById("btnHealthMonitor")?.addEventListener("click", () => openHealthModal());
  document.getElementById("btnOpenApiDocs")?.addEventListener("click", () => openApiModal());
  document.getElementById("btnOpenWidgets")?.addEventListener("click", () => openWidgetBuilderModal(widgetDialog, showToast));
  initHealthPill();

  const authUi = initAuthUi({
    dialogEl: authDialog,
    topbarBtn: document.getElementById("btnAuthAccount"),
    showToast,
    onAfterSync: () => renderRoute(),
  });
  window.addEventListener("mv-user-state-sync", (e) => {
    const t = e.detail?.theme;
    if ((t === "light" || t === "dark") && t !== appEl.getAttribute("data-theme")) {
      applyTheme(t, { silent: true });
    }
  });
  auth.init().then(() => {
    if (auth.consumePendingRecovery()) {
      authUi.openAuthModal("recovery");
    } else {
      const hashErr = auth.consumePendingHashError();
      if (hashErr) showToast(hashErr);
    }
  });

  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      renderRoute({ view: el.dataset.nav, iso3: "", prov: "" }, true);
    });
  });

  btnMobileMenu?.addEventListener("click", () => {
    if (typeof mobileDrawer?.showModal === "function") mobileDrawer.showModal();
  });
  document.getElementById("btnCloseDrawer")?.addEventListener("click", () => mobileDrawer?.close());
  mobileDrawer?.addEventListener("click", (e) => {
    if (e.target === mobileDrawer) mobileDrawer.close();
  });

  const closeAi = () => aiDialog?.close();
  document.getElementById("btnCloseAi")?.addEventListener("click", closeAi);
  document.getElementById("btnDoneAi")?.addEventListener("click", closeAi);
  aiDialog?.addEventListener("click", (e) => {
    if (e.target === aiDialog) closeAi();
  });
  document.getElementById("btnCopyAi")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(aiPromptText.value);
      showToast("已复制结构化数据摘要");
    } catch {
      aiPromptText.select();
      showToast("已全选文本，请按 Cmd/Ctrl+C 复制");
    }
  });

  window.addEventListener("popstate", () => renderRoute());

  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    const tag = (e.target?.tagName || "").toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select";

    if (e.key === "/" && !e.shiftKey && !isTyping) {
      e.preventDefault();
      currentViewHandle?.focusSearch?.();
      return;
    }
    if (e.key === "?" && !isTyping) {
      e.preventDefault();
      const key =
        currentViewHandle?.getKnowledgeKey?.() ||
        (currentViewName === "global" ? "global_basics" : "cycle_clock");
      openKnowledge(key);
      return;
    }
    if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      openCommandPalette();
    } else if (e.key === "t" || e.key === "T") {
      applyTheme(appEl.getAttribute("data-theme") === "dark" ? "light" : "dark");
    } else if (e.key === "1") {
      renderRoute({ view: "pulse" }, true);
    } else if (e.key === "2") {
      renderRoute({ view: "explorer" }, true);
    } else if (e.key === "3") {
      renderRoute({ view: "lab" }, true);
    } else if (e.key === "4") {
      renderRoute({ view: "global" }, true);
    } else if (e.key === "5") {
      renderRoute({ view: "studio" }, true);
    }
  });

  renderRoute();
}

initShell();
