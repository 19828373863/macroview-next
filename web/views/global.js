/**
 * View 3: Global Top-80 Regional Treemap Atlas + Heat Matrix + 60fps GDP Bar Chart Race
 *       + China 31-Province Pure SVG Geographic Tile Cartogram (9x8) & Bubble Scatter
 */
import { formatNum, parseIsoDate } from "../analytics.js";
import {
  contrastTextForColor,
  cssVar,
  getHeatLegendGradient,
  getRegionColor,
  getRegionTileColor,
  getSeriesPalette,
  renderTimeSeriesChart,
  scaleHeatColor,
  setupHiDpiCanvas,
} from "../charts.js";
import { icon } from "../icons.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import {
  PROV_PK_PRESETS,
  SUBTIER_ORDER,
  buildCityMomHeatmap,
  buildProvincePkRadarModel,
  buildRegionalHousingAnalytics,
  renderProvincePkRadarSvg,
} from "../regional_analytics.js";
import { store, syncUrlState } from "../store.js";

const GLOBAL_GROUPS = [
  { key: "ALL", label: "全部经济体" },
  { key: "G7", label: "G7" },
  { key: "G20", label: "G20" },
  { key: "BRICS", label: "金砖 BRICS" },
  { key: "ASEAN", label: "东盟 ASEAN" },
  { key: "ASIA", label: "亚洲" },
  { key: "EUROPE", label: "欧洲" },
  { key: "AMERICAS", label: "美洲" },
  { key: "AFRICA", label: "非洲" },
  { key: "OCEANIA", label: "大洋洲" },
];

const MATRIX_COL_SETS = {
  core: {
    label: "核心 7 维",
    cols: [
      { key: "gdp_usd_bn", label: "名义 GDP (十亿美元)", fmt: (v) => formatNum(v, 1), heat: true },
      { key: "gdp_growth", label: "实际增速 (%)", fmt: (v) => `${formatNum(v)}%`, signed: true },
      { key: "gdp_per_capita", label: "人均 GDP ($)", fmt: (v) => formatNum(v, 0) },
      { key: "cpi", label: "CPI 通胀 (%)", fmt: (v) => `${formatNum(v)}%` },
      { key: "unemp", label: "失业率 (%)", fmt: (v) => `${formatNum(v)}%` },
      { key: "trade_gdp", label: "贸易/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "debt_gdp", label: "政府债务/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
    ],
  },
  fiscal: {
    label: "财政与外部",
    cols: [
      { key: "gdp_usd_bn", label: "名义 GDP (十亿美元)", fmt: (v) => formatNum(v, 1), heat: true },
      { key: "debt_gdp", label: "政府总债务/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "fiscal_bal_gdp", label: "财政差额/GDP (%)", fmt: (v) => `${formatNum(v, 2)}%`, signed: true },
      { key: "gov_rev_gdp", label: "财政收入/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "ca_gdp", label: "经常账户/GDP (%)", fmt: (v) => `${formatNum(v, 2)}%`, signed: true },
      { key: "fx_reserves_bn", label: "外储及黄金 (十亿美元)", fmt: (v) => formatNum(v, 1) },
      { key: "fdi_gdp", label: "FDI 净流入/GDP (%)", fmt: (v) => `${formatNum(v, 2)}%` },
    ],
  },
  structure: {
    label: "产业与金融",
    cols: [
      { key: "gdp_pc_ppp", label: "人均 PPP (国际元)", fmt: (v) => formatNum(v, 0) },
      { key: "mfg_gdp", label: "制造业/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "services_gdp", label: "服务业/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "cons_gdp", label: "居民消费/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "invest_gdp", label: "投资率/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "private_credit_gdp", label: "私人信贷/GDP (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "rd_gdp", label: "研发支出/GDP (%)", fmt: (v) => `${formatNum(v, 2)}%` },
    ],
  },
  demo: {
    label: "人口与社会",
    cols: [
      { key: "population_m", label: "总人口 (百万)", fmt: (v) => formatNum(v, 2) },
      { key: "pop_growth", label: "人口年增速 (%)", fmt: (v) => `${formatNum(v, 2)}%`, signed: true },
      { key: "aging_65_pct", label: "65+老龄占比 (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "urban_pct", label: "城镇化率 (%)", fmt: (v) => `${formatNum(v, 1)}%` },
      { key: "life_exp", label: "预期寿命 (岁)", fmt: (v) => formatNum(v, 1) },
      { key: "gdp_pc_ppp", label: "人均 PPP (国际元)", fmt: (v) => formatNum(v, 0) },
      { key: "gdp_per_capita", label: "人均名义 GDP ($)", fmt: (v) => formatNum(v, 0) },
    ],
  },
};


// Standard 9x8 China 31-Province Geographic Topology Tile Grid
const CN_TILE_COORDS = [
  { name: "黑龙江", col: 7, row: 0 },
  { name: "新疆", col: 0, row: 1 },
  { name: "内蒙古", col: 4, row: 1 },
  { name: "吉林", col: 7, row: 1 },
  { name: "甘肃", col: 2, row: 2 },
  { name: "宁夏", col: 3, row: 2 },
  { name: "山西", col: 4, row: 2 },
  { name: "河北", col: 5, row: 2 },
  { name: "北京", col: 6, row: 2 },
  { name: "辽宁", col: 7, row: 2 },
  { name: "青海", col: 1, row: 3 },
  { name: "陕西", col: 3, row: 3 },
  { name: "河南", col: 4, row: 3 },
  { name: "山东", col: 5, row: 3 },
  { name: "天津", col: 6, row: 3 },
  { name: "西藏", col: 0, row: 4 },
  { name: "四川", col: 2, row: 4 },
  { name: "重庆", col: 3, row: 4 },
  { name: "湖北", col: 4, row: 4 },
  { name: "安徽", col: 5, row: 4 },
  { name: "江苏", col: 6, row: 4 },
  { name: "上海", col: 7, row: 4 },
  { name: "云南", col: 2, row: 5 },
  { name: "贵州", col: 3, row: 5 },
  { name: "湖南", col: 4, row: 5 },
  { name: "江西", col: 5, row: 5 },
  { name: "浙江", col: 6, row: 5 },
  { name: "广西", col: 3, row: 6 },
  { name: "广东", col: 4, row: 6 },
  { name: "福建", col: 5, row: 6 },
  { name: "海南", col: 4, row: 7 },
];

const PROV_METRICS = {
  gdp_cny_100m: { label: "GDP 总量 (亿元)", unit: "亿元", fmt: (v) => formatNum(v, 0), palette: "warm" },
  gdp_yoy: { label: "实际增速 (%)", unit: "%", fmt: (v) => `${formatNum(v, 1)}%`, palette: "teal" },
  gdp_per_capita_cny: { label: "人均 GDP (万元)", unit: "万元", fmt: (v) => `${(v / 10000).toFixed(1)}万`, palette: "blue" },
  pop_chg_10k: { label: "人口变动 (万人)", unit: "万人", fmt: (v) => `${v > 0 ? "+" : ""}${formatNum(v, 1)}`, palette: "diverging" },
  house_sec_yoy_avg: { label: "二手同比 (上年=100)", unit: "指数", fmt: (v) => (v !== null && v !== undefined ? formatNum(v, 1) : "—"), palette: "blue" },
  house_sec_drawdown_pct: { label: "房价距峰值回撤 (%)", unit: "%", fmt: (v) => (v !== null && v !== undefined && Number.isFinite(v) ? `${formatNum(v, 1)}%` : "—"), palette: "diverging" },
};

const CITY_HOUSE_METRICS = {
  sec_yoy: { label: "二手房同比", sKey: "sec_yoy_series", unit: "上年=100", ref: 100 },
  new_yoy: { label: "新房同比", sKey: "new_yoy_series", unit: "上年=100", ref: 100 },
  sec_mom: { label: "二手房环比", sKey: "sec_mom_series", unit: "上月=100", ref: 100 },
  new_mom: { label: "新房环比", sKey: "new_mom_series", unit: "上月=100", ref: 100 },
  sec_cum: { label: "二手定基(2011=100)", sKey: "sec_cum_series", unit: "2011=100", ref: 100 },
  new_cum: { label: "新房定基(2011=100)", sKey: "new_cum_series", unit: "2011=100", ref: 100 },
};
const CITY_SERIES_VARS = ["--mv-series-1", "--mv-series-2", "--mv-series-3", "--mv-series-4", "--mv-up", "--mv-warn"];

const CITY_TIER_SERIES = [
  { id: "cn_house_tier1_sec_yoy", name: "一线二手同比", colorVar: "--mv-series-1", panel: "tier" },
  { id: "cn_house_tier2_sec_yoy", name: "二线二手同比", colorVar: "--mv-series-2", panel: "tier" },
  { id: "cn_house_tier3_sec_yoy", name: "三线二手同比", colorVar: "--mv-series-3", panel: "tier" },
  { id: "cn_house_70_sec_yoy_avg", name: "70 城均值", colorVar: "--mv-series-4", panel: "tier" },
  { id: "cn_house_70_sec_up_pct", name: "二手环比上涨占比", colorVar: "--mv-series-5", panel: "diff" },
  { id: "cn_house_70_new_up_pct", name: "新房环比上涨占比", colorVar: "--mv-series-6", panel: "diff" },
];

let countryProfilesPromise = null;

/** Lazily load the 211-country objective profile briefs; never block the archive dialog on failure. */
function loadCountryProfiles() {
  if (!countryProfilesPromise) {
    countryProfilesPromise = fetch("./data/country_profiles.json")
      .then((res) => (res.ok ? res.json() : {}))
      .then((json) => json?.profiles || {})
      .catch(() => ({}));
  }
  return countryProfilesPromise;
}

let provinceProfilesPromise = null;

function loadProvinceProfiles() {
  if (!provinceProfilesPromise) {
    provinceProfilesPromise = fetch("./data/cn_province_profiles.json")
      .then((res) => (res.ok ? res.json() : {}))
      .then((json) => json?.profiles || {})
      .catch(() => ({}));
  }
  return provinceProfilesPromise;
}

function escapeBriefText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function renderCitiesHouseShellHtml(data, housingAnalytics, activeMetric, activeWin, hmMetric = "sec_mom", hmFilter = "CORE20") {
  const subtiers = housingAnalytics?.subtierStats || [];
  const enriched = housingAnalytics?.enrichedCities || data.cities || [];
  const total = enriched.length;
  const baseYm = housingAnalytics?.baseYm || data.dates?.[0]?.slice(0, 7) || "2011-01";
  const subtierCounts = Object.fromEntries(SUBTIER_ORDER.map((st) => [st, enriched.filter((c) => c.subTier === st).length]));
  return `
    <div class="mv-region-cards" id="citySubtierCards" style="grid-template-columns:repeat(auto-fit,minmax(205px,1fr))">
      ${subtiers
        .map(
          (st) => `
        <div class="mv-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>${st.key} (${st.count} 城)</strong>
            <span class="mv-badge num">峰值 ${st.peakDate}</span>
          </div>
          <div class="mv-muted num" style="margin-top:8px">二手定基(${baseYm}=100) <strong style="color:var(--mv-text)">${formatNum(st.latestSecCum, 1)}</strong> · 距峰值 <strong class="${st.drawdownPct < 0 ? "mv-cell-neg" : "mv-cell-pos"}">${st.drawdownPct > 0 ? "+" : ""}${formatNum(st.drawdownPct, 1)}%</strong></div>
          <div class="mv-muted num" style="margin-top:4px">二手同比 <strong style="color:var(--mv-text)">${formatNum(st.avgSecYoy, 2)}</strong> · 环比上涨占比 <strong>${formatNum(st.latestUpPct, 1)}%</strong></div>
        </div>`
        )
        .join("")}
    </div>
    <section class="mv-card" style="margin-bottom:16px">
      <div class="mv-clock-head" style="flex-wrap:wrap;gap:10px">
        <div>
          <h2>70 城月度房价与定基累计指数对比（${baseYm}–${data.latest_date?.slice(0, 7) || ""}）</h2>
          <span class="mv-muted">${data.base_note || "上年同月=100 / 上月=100"} · 定基指数由 190 期官方月度环比链式累乘（${baseYm}=100）· 点击表格或热力谱行增删对比（最多 6 城）</span>
        </div>
        <div class="mv-btn-group" style="flex-wrap:wrap">
          <div class="mv-seg" id="cityMetricSeg">
            ${Object.entries(CITY_HOUSE_METRICS).map(([k, m]) => `<button type="button" class="mv-seg-btn ${k === activeMetric ? "active" : ""}" data-cm="${k}">${m.label}</button>`).join("")}
          </div>
          <div class="mv-seg" id="cityWinSeg">
            ${[["36", "近3年"], ["60", "近5年"], ["all", "全部"]].map(([k, lbl]) => `<button type="button" class="mv-seg-btn ${k === activeWin ? "active" : ""}" data-cw="${k}">${lbl}</button>`).join("")}
          </div>
        </div>
      </div>
      <div id="cityChips" class="mv-btn-group" style="margin-bottom:10px"></div>
      <div class="mv-chart-wrap" id="cityChartWrap" style="height:340px">
        <canvas id="cityCanvas"></canvas>
        <div id="cityTip" class="mv-tooltip hidden"></div>
      </div>
    </section>
    <section class="mv-card" id="cityTierPanel" style="margin-bottom:16px">
      <div class="mv-clock-head">
        <div>
          <h2>四能级定基周期曲线与 70 城环比上涨扩散指数</h2>
          <span class="mv-muted">一线(4城) / 强二线(15城) / 普通二线(16城) / 三线(35城) 二手住宅定基累计指数（${baseYm}=100）、分能级同比与环比上涨城市占比（0%–100%）</span>
        </div>
        <span class="mv-badge num" id="cityTierLatest">—</span>
      </div>
      <div id="cityTierKpis" class="mv-region-cards" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin:10px 0 12px">
        <div class="mv-quad-box"><span>一线二手同比</span><strong class="num">—</strong></div>
        <div class="mv-quad-box"><span>二线二手同比</span><strong class="num">—</strong></div>
        <div class="mv-quad-box"><span>三线二手同比</span><strong class="num">—</strong></div>
        <div class="mv-quad-box"><span>70 城二手环比上涨</span><strong class="num">—</strong></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px">
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px">
            <span class="mv-muted" style="font-size:0.76rem">四能级二手定基累计价格指数（${baseYm}=100）</span>
            <span class="mv-btn-group" style="gap:6px">
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i>一线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i>强二线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-4)"></i>普通二线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-3)"></i>三线</span>
            </span>
          </div>
          <div class="mv-chart-wrap" id="cityCumTierChartWrap" style="height:250px">
            <canvas id="cityCumTierCanvas"></canvas>
            <div id="cityCumTierTip" class="mv-tooltip hidden"></div>
          </div>
        </div>
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px">
            <span class="mv-muted" style="font-size:0.76rem">分能级二手住宅同比指数（上年同月=100）</span>
            <span class="mv-btn-group" style="gap:6px">
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i>一线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i>二线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-3)"></i>三线</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-4)"></i>70 城均值</span>
            </span>
          </div>
          <div class="mv-chart-wrap" id="cityTierChartWrap" style="height:250px">
            <canvas id="cityTierCanvas"></canvas>
            <div id="cityTierTip" class="mv-tooltip hidden"></div>
          </div>
        </div>
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px">
            <span class="mv-muted" style="font-size:0.76rem">70 城环比上涨城市占比（%）</span>
            <span class="mv-btn-group" style="gap:6px">
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-5)"></i>二手上涨占比</span>
              <span class="mv-badge"><i class="mv-legend-dot" style="background:var(--mv-series-6)"></i>新房上涨占比</span>
            </span>
          </div>
          <div class="mv-chart-wrap" id="cityDiffChartWrap" style="height:250px">
            <canvas id="cityDiffCanvas"></canvas>
            <div id="cityDiffTip" class="mv-tooltip hidden"></div>
          </div>
        </div>
      </div>
    </section>
    <section class="mv-card" id="cityHeatmapSection" style="margin-bottom:16px">
      <div class="mv-clock-head" style="flex-wrap:wrap;gap:10px">
        <div>
          <h2>B4 · 70 城近 24 个月环比涨跌色阶热力谱（MoM %）</h2>
          <span class="mv-muted">单元格数值为月环比变动百分比（上月=100 换算为 ±%），首行为全部 70 城当月环比正增长城市占比（%）；点击任意城市行同步加入上方对比图</span>
        </div>
        <div class="mv-btn-group" style="flex-wrap:wrap">
          <div class="mv-seg" id="cityHmMetricSeg">
            <button type="button" class="mv-seg-btn ${hmMetric === "sec_mom" ? "active" : ""}" data-hmm="sec_mom">二手环比 (%)</button>
            <button type="button" class="mv-seg-btn ${hmMetric === "new_mom" ? "active" : ""}" data-hmm="new_mom">新房环比 (%)</button>
          </div>
          <div class="mv-seg" id="cityHmTierSeg">
            ${[["CORE20", "核心20城"], ["一线", "一线(4)"], ["强二线", "强二线(15)"], ["普通二线", "普通二线(16)"], ["三线", "三线(前24)"]].map(([k, lbl]) => `<button type="button" class="mv-seg-btn ${k === hmFilter ? "active" : ""}" data-hmt="${k}">${lbl}</button>`).join("")}
          </div>
        </div>
      </div>
      <div class="mv-table-scroll" id="cityHeatmapHost"></div>
    </section>
    <section class="mv-card">
      <div class="mv-table-head" style="flex-wrap:wrap;gap:8px">
        <div class="mv-underline-tabs" id="cityTierSeg">
          <button type="button" class="mv-utab active" data-ct="ALL">全部 (${total})</button>
          ${SUBTIER_ORDER.map((st) => `<button type="button" class="mv-utab" data-ct="${st}">${st} (${subtierCounts[st] || 0})</button>`).join("")}
        </div>
        <div class="mv-btn-group">
          <input id="citySearch" type="search" class="mv-input" placeholder="检索城市、省份或能级…" style="min-width:175px" />
          <button type="button" id="btnExportCityCsv" class="mv-btn mv-btn-sm">导出 CSV</button>
        </div>
      </div>
      <div class="mv-table-scroll">
        <table class="mv-table mv-sortable-table">
          <thead id="cityTableHead">
            <tr>
              <th>#</th><th style="text-align:left">城市</th><th>省份</th><th>细分能级</th>
              <th data-csort="new_yoy">新房同比</th><th data-csort="new_mom">新房环比</th>
              <th data-csort="sec_yoy" class="sorted">二手房同比 ▼</th><th data-csort="sec_mom">二手房环比</th>
              <th data-csort="sec_cum_latest">二手定基(${baseYm}=100)</th>
              <th data-csort="sec_drawdown_pct">二手距峰值回撤</th>
              <th data-csort="sec_streak">二手连涨跌</th>
            </tr>
          </thead>
          <tbody id="cityTableBody"></tbody>
        </table>
      </div>
    </section>
  `;
}

function exportCitiesHouseCsv(data, housingAnalytics, toast) {
  const list = housingAnalytics?.enrichedCities || data.cities || [];
  const baseYm = housingAnalytics?.baseYm || "2011-01";
  const lines = [`城市,省份,官方层级,细分能级,最新月份,新房同比(上年=100),新房环比(上月=100),二手房同比(上年=100),二手房环比(上月=100),二手定基(${baseYm}=100),二手峰值月份,二手距峰值回撤(%),二手环比连涨跌(月)`];
  for (const c of list) {
    lines.push([
      c.city, c.province, c.tier, c.subTier ?? c.tier, c.latest_date,
      c.new_yoy ?? "", c.new_mom ?? "", c.sec_yoy ?? "", c.sec_mom ?? "",
      c.sec_cum_latest ?? "", c.sec_peak_date ?? "", c.sec_drawdown_pct ?? "", c.sec_streak ?? "",
    ].join(","));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `macroview-cn-70cities-house-${data.latest_date || "latest"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast?.("已导出中国 70 城定基周期与最新房价 UTF-8 BOM CSV");
}


/**
 * Pure binary-split proportional Treemap layout (returns [{ ...item, x, y, w, h }]).
 */
function layoutTreemap(items, x, y, w, h) {
  const valid = items.filter((it) => it.weight > 0).sort((a, b) => b.weight - a.weight);
  const out = [];
  const recurse = (list, rx, ry, rw, rh) => {
    if (!list.length || rw <= 0 || rh <= 0) return;
    if (list.length === 1) {
      out.push({ ...list[0], x: rx, y: ry, w: rw, h: rh });
      return;
    }
    const total = list.reduce((s, it) => s + it.weight, 0);
    let acc = 0;
    let split = 1;
    for (let i = 0; i < list.length - 1; i++) {
      acc += list[i].weight;
      split = i + 1;
      if (acc >= total * 0.5) break;
    }
    const first = list.slice(0, split);
    const second = list.slice(split);
    const ratio = first.reduce((s, it) => s + it.weight, 0) / Math.max(1e-9, total);
    if (rw >= rh) {
      const w1 = rw * ratio;
      recurse(first, rx, ry, w1, rh);
      recurse(second, rx + w1, ry, rw - w1, rh);
    } else {
      const h1 = rh * ratio;
      recurse(first, rx, ry, rw, h1);
      recurse(second, rx, ry + h1, rw, rh - h1);
    }
  };
  recurse(valid, x, y, w, h);
  return out;
}

function renderMiniSpark(values, color = "var(--mv-brand)") {
  const valid = (values || []).filter((v) => v !== null && Number.isFinite(v));
  if (valid.length < 2) return `<span class="mv-muted">—</span>`;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = Math.max(1e-6, max - min);
  const pts = valid
    .map((v, i) => `${((i / (valid.length - 1)) * 76 + 2).toFixed(1)},${(22 - ((v - min) / span) * 18).toFixed(1)}`)
    .join(" ");
  return `<svg width="80" height="24" viewBox="0 0 80 24" aria-hidden="true"><polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}" /></svg>`;
}

export async function mountGlobalView(container, ctx, routeState = {}) {
  const validSubs = new Set(["matrix", "sovereign", "race", "provinces", "cities"]);
  let subTab = validSubs.has(routeState?.subtab) ? routeState.subtab : "matrix";
  let pendingIso3 = routeState?.iso3 || "";
  let pendingProv = routeState?.prov || "";
  let globalData = null;
  let provData = null;
  let citiesHouseData = null;
  let raceRaf = null;
  let activeResizeObs = null;
  let cityChartCleanup = null;

  const GLOBAL_MODULES = [
    { key: "matrix", label: "01 · 全球树图与全量国家矩阵" },
    { key: "sovereign", label: "02 · 主权指标与多国对比" },
    { key: "race", label: "03 · GDP 动态排位赛" },
    { key: "provinces", label: "04 · 中国 31 省市地图" },
    { key: "cities", label: "05 · 中国 70 城月度房价库" },
  ];

  container.innerHTML = `
    <div class="mv-workspace-shell" id="globalShell">
      <aside class="mv-vrail" aria-label="全球与省市模块目录">
        <div class="mv-rail-head">
          <span class="mv-rail-title">SPATIAL · 0${GLOBAL_MODULES.length}</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body">
          <nav class="mv-vnav" id="globalSubSeg">
            ${GLOBAL_MODULES.map(
              (m) => `<button type="button" class="mv-vnav-btn ${m.key === subTab ? "active" : ""}" data-sub="${m.key}"><span>${m.label}</span></button>`
            ).join("")}
          </nav>
          <div class="mv-rail-section">
            <button type="button" id="btnGlobalBasics" class="mv-btn mv-btn-sm" style="width:100%;justify-content:center">${icon("book", 12)} 统计口径说明</button>
          </div>
        </div>
      </aside>
      <div style="min-width:0">
        <div class="mv-stage-bar">
          <strong id="globalStageTitle" style="font-size:0.9rem"></strong>
          <span id="globalSubMeta" class="mv-muted num"></span>
        </div>
        <div id="globalSubRoot" class="mv-fade-in">
          <div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载全球与省市宏观数据集…</p></div>
        </div>
      </div>
    </div>
    <dialog id="countryDialog" class="mv-modal" closedby="any" aria-label="国家宏观档案卡"></dialog>
  `;

  const globalShell = container.querySelector("#globalShell");
  bindCollapsibleRail(globalShell, "global");

  const subRoot = container.querySelector("#globalSubRoot");
  const subMeta = container.querySelector("#globalSubMeta");
  const countryDialog = container.querySelector("#countryDialog");

  const stopRace = () => {
    if (raceRaf) {
      cancelAnimationFrame(raceRaf);
      raceRaf = null;
    }
  };
  const cleanupSub = () => {
    stopRace();
    activeResizeObs?.disconnect();
    activeResizeObs = null;
    cityChartCleanup?.();
    cityChartCleanup = null;
  };

  const [gRes, pRes] = await Promise.allSettled([store.loadGlobalEconomy(), store.loadCnProvinces()]);
  if (gRes.status === "fulfilled") globalData = gRes.value;
  if (pRes.status === "fulfilled") provData = pRes.value;

  // ==================== SUBVIEW 3.1: GLOBAL TREEMAP ATLAS + MATRIX ====================
  const renderMatrixSub = () => {
    cleanupSub();
    if (!globalData) {
      subRoot.innerHTML = `<div class="mv-card mv-stage-card"><h2>全球数据暂未就绪</h2><p>请运行 <code>python3 scripts/build_global_economy.py</code> 生成 <code>data/global_economy.json</code>。</p></div>`;
      return;
    }
    subMeta.textContent = `来源：${globalData.source} · 最新年份 ${globalData.latest_year}`;

    const countries = globalData.countries || [];
    const maxGdp = Math.max(...countries.map((c) => c.latest?.gdp_usd_bn || 0), 1);

    const medianOf = (key) => {
      const vals = countries.map((c) => c.latest?.[key]).filter((v) => v !== null && v !== undefined && Number.isFinite(v)).sort((a, b) => a - b);
      return vals.length ? vals[Math.floor(vals.length / 2)] : null;
    };
    const medians = {
      gdp_growth: medianOf("gdp_growth"),
      gdp_per_capita: medianOf("gdp_per_capita"),
      cpi: medianOf("cpi"),
      unemp: medianOf("unemp"),
    };

    let activeGroup = "ALL";
    let activeColSet = "core";
    let query = "";
    let sortKey = "gdp_usd_bn";
    let sortDesc = true;
    let tmColorBy = "region"; // region | gdp_growth | gdp_per_capita
    let selectedIso3 = "";
    const metricsMeta = globalData.metrics_meta || [];

    subRoot.innerHTML = `
      <!-- Regional Proportional Treemap Atlas (Pure SVG) -->
      <section class="mv-card" style="margin-bottom:16px">
        <div class="mv-clock-head">
          <div>
            <h2>全球 ${countries.length} 经济体区域比例矩形树图（Regional Treemap Atlas）</h2>
            <span class="mv-muted">方块面积 = ${globalData.latest_year} 名义 GDP 规模 · 按大洲聚类 · 点击任意经济体打开 24 维 45 年历史档案</span>
          </div>
          <div class="mv-seg" id="tmColorSeg">
            <button type="button" class="mv-seg-btn active" data-tmc="region">着色：大洲版图</button>
            <button type="button" class="mv-seg-btn" data-tmc="gdp_growth">实际增速 (%)</button>
            <button type="button" class="mv-seg-btn" data-tmc="gdp_per_capita">人均 GDP ($)</button>
          </div>
        </div>
        <div class="mv-treemap-wrap" id="tmWrap">
          <div id="tmSvgHost"></div>
          <div id="tmTooltip" class="mv-tooltip hidden"></div>
        </div>
        <div id="tmLegend" class="mv-color-legend"></div>
      </section>

      <section class="mv-card">
        <div class="mv-underline-tabs" id="wbGroupSeg" style="margin-bottom:10px">
          ${GLOBAL_GROUPS.map((g) => `<button type="button" class="mv-utab ${g.key === "ALL" ? "active" : ""}" data-g="${g.key}">${g.key === "ALL" ? `全部 (${countries.length})` : g.label}</button>`).join("")}
        </div>
        <div class="mv-radar-toolbar" style="flex-wrap:wrap;gap:8px">
          <div class="mv-seg" id="wbColSetSeg">
            ${Object.entries(MATRIX_COL_SETS)
              .map(([k, s]) => `<button type="button" class="mv-seg-btn ${k === activeColSet ? "active" : ""}" data-cset="${k}">${s.label}</button>`)
              .join("")}
          </div>
          <input id="wbSearch" type="search" class="mv-input" placeholder="检索 ${countries.length} 国中文名 / 英文 / ISO3…" style="min-width:220px" />
        </div>
        <div class="mv-table-scroll">
          <table class="mv-table mv-sortable-table">
            <thead id="wbTableHead"></thead>
            <tbody id="wbTableBody"></tbody>
          </table>
        </div>
        <p class="mv-muted" style="margin:10px 0 0">提示：切换上方维度组可查看全部 24 项指标；点击任意国家行按需加载该国 1980–至今完整 45 年历史曲线。</p>
      </section>
    `;

    const thead = subRoot.querySelector("#wbTableHead");
    const tbody = subRoot.querySelector("#wbTableBody");
    const tmSvgHost = subRoot.querySelector("#tmSvgHost");
    const tmTip = subRoot.querySelector("#tmTooltip");
    const tmWrap = subRoot.querySelector("#tmWrap");

    const openCountryProfile = (c) => {
      const l = c.latest || {};
      const allCards = (metricsMeta.length ? metricsMeta : [
        { key: "gdp_usd_bn", label: "名义 GDP", unit: "十亿美元", decimals: 2 },
        { key: "gdp_growth", label: "实际 GDP 增速", unit: "%", decimals: 2 },
        { key: "gdp_per_capita", label: "人均 GDP", unit: "美元", decimals: 0 },
        { key: "cpi", label: "CPI 通胀", unit: "%", decimals: 2 },
        { key: "unemp", label: "失业率", unit: "%", decimals: 2 },
        { key: "trade_gdp", label: "贸易/GDP", unit: "%", decimals: 1 },
        { key: "debt_gdp", label: "政府债务/GDP", unit: "%", decimals: 1 },
      ]).filter((m) => l[m.key] !== null && l[m.key] !== undefined && Number.isFinite(l[m.key]));

      countryDialog.innerHTML = `
        <div class="mv-modal-head">
          <div>
            <h3>${c.name_zh} <span class="mv-muted">(${c.name_en} · ${c.iso3})</span></h3>
            <div class="mv-btn-group" style="margin-top:4px">
              <span class="mv-badge">${c.region}</span>
              ${c.income_level ? `<span class="mv-badge">${c.income_level}</span>` : ""}
              ${(c.groups || []).map((g) => `<span class="mv-badge mv-badge-brand">${g}</span>`).join("")}
            </div>
          </div>
          <button type="button" class="mv-icon-btn" id="btnCloseCountry" aria-label="关闭">${icon("close", 13)}</button>
        </div>
        <div class="mv-modal-body">
          <div id="countryProfileBrief"></div>
          <div style="margin-bottom:14px;padding:12px;border:1px solid var(--mv-border);border-radius:var(--mv-radius);background:var(--mv-surface-2)">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
              <strong style="font-size:0.88rem">1980–至今 45 年历史曲线（按需加载分国档案）</strong>
              <select id="selCountryHistMetric" class="mv-select" style="min-width:200px"></select>
            </div>
            <div id="countryHistWrap" class="mv-chart-wrap" style="height:230px">
              <canvas id="countryHistCanvas"></canvas>
              <div id="countryHistTip" class="mv-tooltip hidden"></div>
            </div>
            <div id="countryHistStatus" class="mv-muted num" style="margin-top:6px;font-size:0.78rem">正在加载 ${c.iso3} 历史档案…</div>
          </div>
          <div class="mv-profile-grid">
            ${allCards
              .map((m) => {
                const yr = l[`year_${m.key}`] || (m.key === "gdp_usd_bn" ? l.year_gdp : "");
                const vStr = `${formatNum(l[m.key], m.decimals)} ${m.unit === "%" ? "%" : m.unit}`;
                return `<div class="mv-quad-box"><span>${m.label}${yr ? ` (${yr})` : ""}</span><strong class="num" style="font-size:14px;margin-top:2px">${vStr}</strong></div>`;
              })
              .join("")}
          </div>
        </div>
      `;
      countryDialog.querySelector("#btnCloseCountry").onclick = () => countryDialog.close();
      if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype) && !countryDialog.dataset.mvLightDismissBound) {
        countryDialog.dataset.mvLightDismissBound = "1";
        const outside = (ev) => {
          const r = countryDialog.getBoundingClientRect();
          return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
        };
        let pressedOut = false;
        countryDialog.addEventListener("pointerdown", (ev) => {
          pressedOut = outside(ev);
        });
        countryDialog.addEventListener("pointerup", (ev) => {
          if (pressedOut && outside(ev)) countryDialog.close();
        });
      }
      countryDialog.showModal();

      const briefHost = countryDialog.querySelector("#countryProfileBrief");
      loadCountryProfiles().then((profiles) => {
        const profile = profiles?.[c.iso3];
        if (!profile || !briefHost?.isConnected) return;
        const tags = Array.isArray(profile.tags) ? profile.tags.filter((t) => typeof t === "string" && t.trim()) : [];
        const briefSections = [
          ["01 · 经济结构与产业支柱", profile.structure],
          ["02 · 货币与汇率体制", profile.monetary],
          ["03 · 对外与资源特征", profile.external],
          ["04 · 统计口径与观察注记", profile.stat_notes],
        ];
        briefHost.innerHTML = `
          <section class="mv-card" style="padding:12px;margin-bottom:14px">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">
              <div>
                <strong style="font-size:0.88rem">客观宏观画像</strong>
                <span class="mv-muted num" style="font-size:0.74rem;margin-left:8px">${escapeBriefText(c.iso3)} · 211 国面板</span>
              </div>
              <div class="mv-btn-group">
                ${tags.map((t) => `<span class="mv-badge">${escapeBriefText(t)}</span>`).join("")}
              </div>
            </div>
            <div class="mv-guide-grid" style="margin-top:10px">
              ${briefSections
                .map(
                  ([title, text]) => `<div class="mv-quad-box"><span>${title}</span><p style="margin:4px 0 0;font-size:12.5px;line-height:1.6;color:var(--mv-text-2)">${escapeBriefText(text) || "—"}</p></div>`
                )
                .join("")}
            </div>
          </section>
        `;
      });

      const selMetric = countryDialog.querySelector("#selCountryHistMetric");
      const histCanvas = countryDialog.querySelector("#countryHistCanvas");
      const histTip = countryDialog.querySelector("#countryHistTip");
      const histStatus = countryDialog.querySelector("#countryHistStatus");
      const metaByKey = new Map(metricsMeta.map((m) => [m.key, m]));

      store
        .loadCountryArchive(c.iso3)
        .then((arch) => {
          const seriesObj = arch?.series || {};
          const keys = Object.keys(seriesObj).filter((k) => Array.isArray(seriesObj[k]) && seriesObj[k].length >= 2);
          if (!keys.length) {
            histStatus.textContent = "该经济体暂无多年历史序列。";
            return;
          }
          selMetric.innerHTML = keys
            .map((k) => {
              const m = metaByKey.get(k);
              return `<option value="${k}">${m ? `${m.label} (${m.unit})` : k}</option>`;
            })
            .join("");

          const drawHist = (mKey) => {
            const pts = seriesObj[mKey] || [];
            const m = metaByKey.get(mKey) || { label: mKey, unit: "" };
            const dates = pts.map(([y]) => `${y}-01-01`);
            const values = pts.map(([, v]) => v);
            renderTimeSeriesChart(histCanvas, histTip, {
              dates,
              timestamps: dates.map(parseIsoDate),
              series: [
                {
                  name: `${c.name_zh} · ${m.label}`,
                  values,
                  unit: m.unit,
                  colorVar: "--mv-series-1",
                  axis: "left",
                  type: mKey === "gdp_growth" || mKey === "fiscal_bal_gdp" || mKey === "ca_gdp" ? "bar" : "line",
                  fill: mKey === "gdp_usd_bn",
                },
              ],
              refLines: mKey.includes("growth") || mKey === "fiscal_bal_gdp" || mKey === "ca_gdp"
                ? [{ value: 0, label: "0 轴", colorVar: "--mv-text-muted" }]
                : [],
            });
            histStatus.textContent = `已加载 ${pts[0][0]}–${pts[pts.length - 1][0]} 共 ${pts.length} 个年度观测点 · 文件：data/countries/${c.iso3}.json`;
          };

          selMetric.onchange = () => drawHist(selMetric.value);
          requestAnimationFrame(() => drawHist(keys[0]));
        })
        .catch(() => {
          histStatus.textContent = "历史分国档案未找到或加载失败。";
        });
    };

    const drawTreemap = () => {
      const W = 980;
      const H = 396;
      const regionBuckets = new Map();
      let worldGdpTotal = 0;
      for (const c of countries) {
        const gdp = c.latest?.gdp_usd_bn || 0;
        if (gdp <= 0) continue;
        worldGdpTotal += gdp;
        const reg = c.region || "其他";
        if (!regionBuckets.has(reg)) regionBuckets.set(reg, { region: reg, weight: 0, items: [] });
        const b = regionBuckets.get(reg);
        b.weight += gdp;
        b.items.push({ ...c, weight: gdp });
      }
      const bucketsList = [...regionBuckets.values()];
      const regRects = layoutTreemap(bucketsList, 0, 0, W, H);
      const logPcMin = Math.log10(600);
      const logPcMax = Math.log10(95000);

      const cellsHtml = [];
      for (const rr of regRects) {
        const headerH = rr.h > 48 && rr.w > 88 ? 22 : 0;
        const padIn = 3.5;
        const inner = layoutTreemap(
          rr.items,
          rr.x + padIn,
          rr.y + headerH + 2.5,
          Math.max(1, rr.w - padIn * 2),
          Math.max(1, rr.h - headerH - padIn - 2)
        );
        const logWeights = rr.items.map((it) => Math.log10(Math.max(5, it.weight)));
        const regLogMin = Math.min(...logWeights, 1);
        const regLogMax = Math.max(...logWeights, regLogMin + 1);

        if (headerH > 0) {
          const sharePct = worldGdpTotal > 0 ? ((rr.weight / worldGdpTotal) * 100).toFixed(0) : "0";
          const regDot = getRegionColor(rr.region);
          const showShare = rr.w >= 145;
          cellsHtml.push(
            `<rect x="${rr.x + 1.5}" y="${rr.y + 1.5}" width="${Math.max(1, rr.w - 3)}" height="${Math.max(1, rr.h - 3)}" rx="7" fill="var(--mv-surface)" stroke="var(--mv-border)" stroke-width="1" />` +
            `<circle cx="${rr.x + 10.5}" cy="${rr.y + 12.5}" r="3.2" fill="${regDot}" />` +
            `<text x="${rr.x + 18}" y="${rr.y + 16}" fill="var(--mv-text)" font-size="11" font-weight="650">${rr.region} <tspan fill="var(--mv-text-muted)" font-weight="500">$${(rr.weight / 1000).toFixed(1)}T${showShare ? ` · ${sharePct}%` : ""}</tspan></text>`
          );
        }

        for (const box of inner) {
          let fill;
          let fg;
          if (tmColorBy === "region") {
            const lw = Math.log10(Math.max(5, box.weight));
            const shade = 0.16 + 0.8 * ((lw - regLogMin) / Math.max(0.2, regLogMax - regLogMin));
            fill = getRegionTileColor(rr.region, shade);
            fg = "#f8fafc";
          } else if (tmColorBy === "gdp_growth") {
            fill = scaleHeatColor(box.latest?.gdp_growth, -2, 7, "growth");
            fg = contrastTextForColor(fill, "#f8fafc", "#0f172a");
          } else {
            const pc = box.latest?.gdp_per_capita;
            const lpc = Number.isFinite(pc) && pc > 0 ? Math.log10(Math.max(600, pc)) : null;
            fill = scaleHeatColor(lpc, logPcMin, logPcMax, "warm");
            fg = contrastTextForColor(fill, "#f8fafc", "#0f172a");
          }

          const showLabel = box.w >= 46 && box.h >= 26;
          const showSub = box.w >= 68 && box.h >= 44;
          const growthVal = box.latest?.gdp_growth;
          const showGrowth = box.w >= 110 && box.h >= 62 && Number.isFinite(growthVal);
          const maxChars = Math.max(2, Math.floor((box.w - 13) / 11.5));
          const displayName = box.name_zh.length > maxChars ? `${box.name_zh.slice(0, Math.max(1, maxChars - 1))}…` : box.name_zh;
          const gdpStr = box.weight >= 1000 ? `$${(box.weight / 1000).toFixed(1)}T` : `$${box.weight.toFixed(0)}B`;
          const growthStr = Number.isFinite(growthVal) ? `${growthVal >= 0 ? "+" : ""}${growthVal.toFixed(1)}%` : "";
          const isSel = selectedIso3 === box.iso3;
          cellsHtml.push(
            `<g class="mv-tm-cell" data-tm-iso="${box.iso3}">` +
              `<rect x="${box.x + 1.1}" y="${box.y + 1.1}" width="${Math.max(1, box.w - 2.2)}" height="${Math.max(1, box.h - 2.2)}" rx="4.5" fill="${fill}" stroke="${isSel ? "var(--mv-accent-gold)" : "var(--mv-surface)"}" stroke-width="${isSel ? 2.4 : 0.8}" />` +
              (showLabel
                ? `<text x="${box.x + 7.5}" y="${box.y + 17}" fill="${fg}" font-size="${box.w > 110 ? 12.5 : 10.5}" font-weight="650">${displayName}</text>`
                : "") +
              (showSub
                ? `<text x="${box.x + 7.5}" y="${box.y + 32}" fill="${fg}" font-size="10.5" opacity="0.88" class="num">${gdpStr}</text>`
                : "") +
              (showGrowth
                ? `<text x="${box.x + 7.5}" y="${box.y + 46}" fill="${fg}" font-size="9.5" opacity="0.74" class="num">增速 ${growthStr}</text>`
                : "") +
            `</g>`
          );
        }
      }

      tmSvgHost.innerHTML = `<svg class="mv-treemap-svg" viewBox="0 0 ${W} ${H}" aria-label="全球${countries.length}经济体区域比例矩形树图">${cellsHtml.join("")}</svg>`;

      if (tmColorBy === "region") {
        const orderedRegs = [...bucketsList].sort((a, b) => b.weight - a.weight);
        subRoot.querySelector("#tmLegend").innerHTML =
          `<span>洲际色彩分区（深浅映射经济体体量层级）：</span>` +
          orderedRegs
            .map(
              (b) =>
                `<span style="display:inline-flex;align-items:center;gap:5px;color:var(--mv-text-2);font-weight:500">` +
                `<i class="mv-legend-dot" style="margin:0;border-radius:3px;background:${getRegionTileColor(b.region, 0.72)}"></i>${b.region}</span>`
            )
            .join("");
      } else {
        const pal = tmColorBy === "gdp_growth" ? "growth" : "warm";
        const barGrad = getHeatLegendGradient(pal);
        subRoot.querySelector("#tmLegend").innerHTML =
          `<span>${tmColorBy === "gdp_growth" ? "实际增速色标" : "人均 GDP 对数色标"}：</span>` +
          `<span class="num">${tmColorBy === "gdp_growth" ? "≤ -2%" : "$600"}</span>` +
          `<span class="mv-color-bar" style="background:${barGrad}"></span>` +
          `<span class="num">${tmColorBy === "gdp_growth" ? "≥ +7%" : "$95k+"}</span>`;
      }
    };

    const drawTable = () => {
      const colSet = MATRIX_COL_SETS[activeColSet] || MATRIX_COL_SETS.core;
      const cols = colSet.cols;
      const q = query.trim().toLowerCase();
      let list = countries.filter((c) => {
        if (activeGroup !== "ALL" && !(c.groups || []).includes(activeGroup)) return false;
        if (q && !`${c.name_zh} ${c.name_en} ${c.iso3}`.toLowerCase().includes(q)) return false;
        return true;
      });

      list = list.toSorted((a, b) => {
        const va = a.latest?.[sortKey];
        const vb = b.latest?.[sortKey];
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        return sortDesc ? vb - va : va - vb;
      });

      thead.innerHTML = `<tr>
        <th>#</th>
        <th style="text-align:left">经济体</th>
        ${cols
          .map((col) => {
            const isCur = col.key === sortKey;
            const arrow = isCur ? (sortDesc ? " ▼" : " ▲") : "";
            return `<th data-sort="${col.key}" class="${isCur ? "sorted" : ""}">${col.label}${arrow}</th>`;
          })
          .join("")}
        <th>近 15 年 GDP</th>
      </tr>`;

      tbody.innerHTML = list
        .map((c, idx) => {
          const l = c.latest || {};
          const rowHl = selectedIso3 === c.iso3 ? ` style="outline:2px solid var(--mv-brand)"` : "";
          const cells = cols
            .map((col) => {
              const v = l[col.key];
              const ok = v !== null && v !== undefined && Number.isFinite(v);
              if (col.heat) {
                const pct = Math.min(100, ((ok ? v : 0) / maxGdp) * 100).toFixed(1);
                return `<td class="mv-heat-cell" style="--heat-pct:${pct}%"><strong>${ok ? col.fmt(v) : "—"}</strong></td>`;
              }
              const cls = col.signed && ok ? (v > 0 ? "mv-cell-pos" : v < 0 ? "mv-cell-neg" : "") : "";
              return `<td class="${cls}">${ok ? col.fmt(v) : "—"}</td>`;
            })
            .join("");
          return `
            <tr class="mv-clickable-row" data-iso3="${c.iso3}"${rowHl}>
              <td class="mv-muted">${idx + 1}</td>
              <td style="text-align:left"><strong>${c.name_zh}</strong> <span class="mv-muted">${c.iso3}</span></td>
              ${cells}
              <td>${renderMiniSpark(c.gdp_sparkline)}</td>
            </tr>
          `;
        })
        .join("");
    };

    subRoot.querySelector("#tmColorSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tmc]");
      if (!b) return;
      tmColorBy = b.dataset.tmc;
      subRoot.querySelectorAll("#tmColorSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawTreemap();
    });

    tmSvgHost.addEventListener("mousemove", (e) => {
      const g = e.target.closest("[data-tm-iso]");
      if (!g) { tmTip.classList.add("hidden"); return; }
      const c = countries.find((x) => x.iso3 === g.dataset.tmIso);
      if (!c) return;
      const l = c.latest || {};
      tmTip.innerHTML =
        `<div class="mv-tooltip-date">${c.name_zh} (${c.iso3} · ${c.region})</div>` +
        `<div class="mv-tooltip-row"><span>${globalData.latest_year} GDP</span><strong class="num">$${formatNum(l.gdp_usd_bn, 1)}B</strong></div>` +
        `<div class="mv-tooltip-row"><span>实际增速</span><strong class="num">${l.gdp_growth !== null && l.gdp_growth !== undefined ? `${formatNum(l.gdp_growth)}%` : "—"}</strong></div>` +
        `<div class="mv-tooltip-row"><span>人均 GDP</span><strong class="num">${l.gdp_per_capita ? `$${formatNum(l.gdp_per_capita, 0)}` : "—"}</strong></div>` +
        `<div class="mv-muted" style="margin-top:3px">点击打开国家宏观档案</div>`;
      tmTip.classList.remove("hidden");
      const rect = tmWrap.getBoundingClientRect();
      let left = e.clientX - rect.left + 12;
      if (left + 215 > rect.width) left = Math.max(8, e.clientX - rect.left - 215);
      const top = Math.max(8, Math.min(e.clientY - rect.top - 10, rect.height - 120));
      tmTip.style.left = `${left}px`;
      tmTip.style.top = `${top}px`;
    });
    tmSvgHost.addEventListener("mouseleave", () => tmTip.classList.add("hidden"));
    tmSvgHost.addEventListener("click", (e) => {
      const g = e.target.closest("[data-tm-iso]");
      if (!g) return;
      const c = countries.find((x) => x.iso3 === g.dataset.tmIso);
      if (!c) return;
      selectedIso3 = c.iso3;
      drawTreemap();
      drawTable();
      openCountryProfile(c);
    });

    subRoot.querySelector("#wbGroupSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-g]");
      if (!btn) return;
      activeGroup = btn.dataset.g;
      subRoot.querySelectorAll("#wbGroupSeg .mv-utab").forEach((b) => b.classList.toggle("active", b === btn));
      requestAnimationFrame(() => syncGlidersIn(subRoot));
      drawTable();
      animateStageSwap(tbody);
    });
    subRoot.querySelector("#wbColSetSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cset]");
      if (!btn || btn.dataset.cset === activeColSet) return;
      activeColSet = btn.dataset.cset;
      subRoot.querySelectorAll("#wbColSetSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      const cols = MATRIX_COL_SETS[activeColSet]?.cols || [];
      if (cols.length && !cols.some((col) => col.key === sortKey)) {
        sortKey = cols[0].key;
        sortDesc = true;
      }
      drawTable();
    });
    subRoot.querySelector("#wbSearch").addEventListener("input", (e) => {
      query = e.target.value;
      drawTable();
    });
    thead.addEventListener("click", (e) => {
      const th = e.target.closest("th[data-sort]");
      if (!th) return;
      if (sortKey === th.dataset.sort) sortDesc = !sortDesc;
      else { sortKey = th.dataset.sort; sortDesc = true; }
      drawTable();
    });
    tbody.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-iso3]");
      if (!tr) return;
      const found = countries.find((c) => c.iso3 === tr.dataset.iso3);
      if (found) {
        selectedIso3 = found.iso3;
        drawTreemap();
        openCountryProfile(found);
      }
    });

    drawTreemap();
    drawTable();
    if (pendingIso3) {
      const target = countries.find((c) => c.iso3 === pendingIso3);
      pendingIso3 = "";
      if (target) {
        selectedIso3 = target.iso3;
        drawTreemap();
        drawTable();
        openCountryProfile(target);
      }
    }
  };

  // ==================== SUBVIEW 3.2: 60FPS BAR CHART RACE ====================
  const renderRaceSub = () => {
    cleanupSub();
    if (!globalData?.race?.years?.length) {
      subRoot.innerHTML = `<div class="mv-card mv-stage-card"><h2>排位赛数据暂未就绪</h2></div>`;
      return;
    }

    const race = globalData.race;
    const years = race.years;
    const series = race.series || [];
    subMeta.textContent = `全球 Top 15 经济体名义 GDP 历史演进 (${years[0]}–${years[years.length - 1]}) · 点击任意条形锁定追踪`;

    let progress = 0;
    let playing = true;
    let speed = 1;
    let lockedIso3 = "";
    let lastTs = 0;
    let barHitBoxes = [];

    subRoot.innerHTML = `
      <section class="mv-card">
        <div class="mv-race-controls">
          <div class="mv-btn-group">
            <button type="button" id="btnRacePlay" class="mv-btn mv-btn-primary">⏸ 暂停</button>
            <button type="button" id="btnRaceReplay" class="mv-btn">↺ 重播</button>
            <div class="mv-seg" id="raceSpeedSeg">
              <button type="button" class="mv-seg-btn" data-spd="0.5">0.5x</button>
              <button type="button" class="mv-seg-btn active" data-spd="1">1x</button>
              <button type="button" class="mv-seg-btn" data-spd="2">2x</button>
            </div>
            <button type="button" id="btnRaceUnlock" class="mv-btn mv-btn-sm hidden">取消锁定</button>
          </div>
          <div class="mv-race-legend">
            ${["亚洲", "欧洲", "美洲", "其他"].map((r) => `<span><i class="mv-legend-dot" style="background:${getRegionColor(r)}"></i>${r}</span>`).join("")}
          </div>
        </div>

        <div class="mv-race-slider-row">
          <span class="num mv-muted">${years[0]}</span>
          <input id="raceSlider" type="range" min="0" max="${years.length - 1}" step="0.02" value="0" style="flex:1" />
          <strong id="raceYearLabel" class="num" style="min-width:44px;text-align:right">${years[0]}</strong>
        </div>

        <div class="mv-race-canvas-wrap" id="raceWrap">
          <canvas id="raceCanvas"></canvas>
        </div>
      </section>
    `;

    const canvas = subRoot.querySelector("#raceCanvas");
    const slider = subRoot.querySelector("#raceSlider");
    const yearLbl = subRoot.querySelector("#raceYearLabel");
    const btnPlay = subRoot.querySelector("#btnRacePlay");
    const btnUnlock = subRoot.querySelector("#btnRaceUnlock");

    const yearRanks = years.map((_, yi) => {
      const pairs = series
        .map((s) => ({ iso3: s.iso3, val: s.values[yi] }))
        .filter((x) => x.val !== null && Number.isFinite(x.val))
        .sort((a, b) => b.val - a.val);
      const map = new Map();
      pairs.forEach((p, rank) => map.set(p.iso3, rank));
      return map;
    });

    const drawFrame = () => {
      const { ctx: c, w, h } = setupHiDpiCanvas(canvas);
      const textCol = cssVar("--mv-text", "#141619");
      const textMuted = cssVar("--mv-text-muted", "#616670");
      const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");

      c.clearRect(0, 0, w, h);

      const i0 = Math.min(years.length - 1, Math.floor(progress));
      const i1 = Math.min(years.length - 1, i0 + 1);
      const t = progress - i0;

      const items = [];
      for (const s of series) {
        const v0 = s.values[i0];
        const v1 = s.values[i1];
        if (v0 === null && v1 === null) continue;
        const val = (v0 ?? v1) * (1 - t) + (v1 ?? v0) * t;
        const r0 = yearRanks[i0].has(s.iso3) ? yearRanks[i0].get(s.iso3) : 18;
        const r1 = yearRanks[i1].has(s.iso3) ? yearRanks[i1].get(s.iso3) : 18;
        const rankPos = r0 * (1 - t) + r1 * t;
        if (rankPos <= 15.2) {
          items.push({ iso3: s.iso3, name_zh: s.name_zh, region: s.region, val, rankPos });
        }
      }
      items.sort((a, b) => a.rankPos - b.rankPos);
      const top = items.slice(0, 15);
      const maxVal = Math.max(...top.map((x) => x.val), 100);

      const padL = w < 460 ? 64 : 92;
      const padR = w < 460 ? 74 : 96;
      const padT = 14;
      const padB = 18;
      const plotW = Math.max(80, w - padL - padR);
      const rowH = (h - padT - padB) / 15;
      const barH = Math.max(12, rowH * 0.72);

      c.strokeStyle = gridCol;
      c.lineWidth = 1;
      for (let g = 1; g <= 4; g++) {
        const gx = padL + (plotW * g) / 4;
        c.beginPath(); c.moveTo(gx, padT); c.lineTo(gx, h - padB); c.stroke();
      }

      const displayYear = years[Math.round(progress)] || years[i0];
      c.save();
      c.fillStyle = textMuted;
      c.globalAlpha = 0.2;
      c.font = `800 ${w < 460 ? 48 : 74}px ui-monospace, "SF Mono", Menlo, monospace`;
      c.textAlign = "right";
      c.textBaseline = "bottom";
      c.fillText(String(displayYear), w - 18, h - 18);
      c.restore();

      barHitBoxes = [];
      for (const item of top) {
        const y = padT + item.rankPos * rowH;
        const bw = Math.max(3, (item.val / maxVal) * plotW);
        const col = getRegionColor(item.region);
        const dimmed = lockedIso3 && lockedIso3 !== item.iso3;

        c.save();
        c.globalAlpha = dimmed ? 0.22 : 0.92;
        c.fillStyle = col;
        c.beginPath();
        c.roundRect(padL, y + (rowH - barH) / 2, bw, barH, [0, 3, 3, 0]);
        c.fill();

        c.globalAlpha = dimmed ? 0.35 : 1;
        c.fillStyle = textCol;
        c.font = `${lockedIso3 === item.iso3 ? "700" : "600"} 12px -apple-system, BlinkMacSystemFont, sans-serif`;
        c.textAlign = "right";
        c.textBaseline = "middle";
        c.fillText(item.name_zh, padL - 8, y + rowH / 2);

        c.fillStyle = textMuted;
        c.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        c.textAlign = "left";
        const valText = item.val >= 1000 ? `$${(item.val / 1000).toFixed(2)}T` : `$${item.val.toFixed(0)}B`;
        c.fillText(valText, padL + bw + 6, y + rowH / 2);
        c.restore();

        barHitBoxes.push({ iso3: item.iso3, y, h: rowH });
      }

      slider.value = progress.toFixed(2);
      yearLbl.textContent = String(displayYear);
    };

    const tick = (ts) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.08, (ts - lastTs) / 1000);
      lastTs = ts;
      if (playing) {
        progress += dt * 1.6 * speed;
        if (progress >= years.length - 1) {
          progress = years.length - 1;
          playing = false;
          btnPlay.textContent = "▶ 播放";
        }
      }
      drawFrame();
      if (playing) raceRaf = requestAnimationFrame(tick);
      else raceRaf = null;
    };

    const startLoop = () => {
      stopRace();
      lastTs = 0;
      raceRaf = requestAnimationFrame(tick);
    };

    btnPlay.addEventListener("click", () => {
      if (progress >= years.length - 1) progress = 0;
      playing = !playing;
      btnPlay.textContent = playing ? "⏸ 暂停" : "▶ 播放";
      if (playing) startLoop();
      else stopRace();
    });
    subRoot.querySelector("#btnRaceReplay").addEventListener("click", () => {
      progress = 0; playing = true; btnPlay.textContent = "⏸ 暂停"; startLoop();
    });
    subRoot.querySelector("#raceSpeedSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-spd]");
      if (!btn) return;
      speed = Number(btn.dataset.spd);
      subRoot.querySelectorAll("#raceSpeedSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    });
    slider.addEventListener("input", () => { progress = Number(slider.value); drawFrame(); });
    canvas.addEventListener("click", (e) => {
      const rect = canvas.getBoundingClientRect();
      const my = e.clientY - rect.top;
      const hit = barHitBoxes.find((b) => my >= b.y && my <= b.y + b.h);
      if (hit) {
        lockedIso3 = lockedIso3 === hit.iso3 ? "" : hit.iso3;
        btnUnlock.classList.toggle("hidden", !lockedIso3);
        drawFrame();
      }
    });
    btnUnlock.addEventListener("click", () => { lockedIso3 = ""; btnUnlock.classList.add("hidden"); drawFrame(); });

    activeResizeObs = new ResizeObserver(() => drawFrame());
    activeResizeObs.observe(subRoot.querySelector("#raceWrap"));
    startLoop();
  };

  // ==================== SUBVIEW 3.3: CHINA 31-PROVINCE TILE CARTOGRAM + SCATTER + MULTI-PROVINCE PK ====================
  const renderProvincesSub = async () => {
    cleanupSub();
    if (!provData) {
      subRoot.innerHTML = `<div class="mv-card mv-stage-card"><h2>31 省市数据暂未就绪</h2></div>`;
      return;
    }
    if (!citiesHouseData) {
      try {
        citiesHouseData = await store.loadCnCitiesHouse();
      } catch {
        citiesHouseData = null;
      }
    }
    const housingAnalytics = citiesHouseData ? buildRegionalHousingAnalytics(citiesHouseData) : null;
    const provHousingMap = housingAnalytics?.provinceHousingMap || new Map();
    const baseYm = housingAnalytics?.baseYm || "2011-01";

    const provinces = (provData.provinces || []).map((p) => {
      const h = provHousingMap.get(p.name);
      return {
        ...p,
        house_sec_cum_latest: h?.latestSecCum ?? null,
        house_sec_drawdown_pct: h?.drawdownPct ?? null,
        house_sec_peak_date: h?.peakDate ?? "—",
      };
    });
    const byName = new Map(provinces.map((p) => [p.name, p]));
    const regions = provData.region_summary || [];
    const bench = provData.national_benchmark || { gdp_yoy: 5.0, gdp_per_capita_cny: 99665 };
    subMeta.textContent = `来源：${provData.source} · 全国增速基准 ${bench.gdp_yoy}%`;

    let filterRegion = "全部";
    let mapMetric = "gdp_cny_100m";
    let selectedProv = (pendingProv && byName.has(pendingProv)) ? pendingProv : (provinces[0]?.name || "广东");
    pendingProv = "";
    let xAxisMode = "per_capita";
    let sortKey = "gdp_cny_100m";
    let sortDesc = true;
    let pkProvs = ["广东", "江苏", "山东", "浙江"].filter((n) => byName.has(n));
    if (pkProvs.length < 2) pkProvs = provinces.slice(0, 4).map((p) => p.name);
    const PROV_PK_COLOR_VARS = ["--mv-series-1", "--mv-series-2", "--mv-series-3", "--mv-series-4"];

    subRoot.innerHTML = `
      <div class="mv-region-cards" id="provRegionCards">
        ${regions
          .map(
            (r) => `
          <button type="button" class="mv-card mv-region-card" data-reg="${r.region}">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong><i class="mv-legend-dot" style="background:${getRegionColor(r.region)}"></i>${r.region}地区 (${r.count}省)</strong>
              <span class="mv-badge num">${r.share_pct}%</span>
            </div>
            <div class="mv-card-val num" style="font-size:20px;margin-top:6px">${formatNum(r.gdp_cny_100m / 10000, 2)}<span class="mv-card-unit">万亿元</span></div>
            <div class="mv-muted num" style="margin-top:4px">人均 ¥${formatNum(r.gdp_per_capita_cny, 0)}</div>
          </button>`
          )
          .join("")}
      </div>

      <!-- China 31-Province Pure SVG Geographic Tile Cartogram -->
      <section class="mv-card" style="margin-bottom:16px">
        <div class="mv-clock-head" style="flex-wrap:wrap;gap:10px">
          <div>
            <h2>中国 31 省市地理拓扑瓦片地图（2025 官方公报 + 房价定基周期）</h2>
            <span class="mv-muted">9×8 地理拓扑布局 · 不扭曲京津沪渝琼面积 · 点击省市瓦片联动下方散点图、多省对比台与右侧详情卡</span>
          </div>
          <div class="mv-seg" id="provMetricSeg">
            ${Object.entries(PROV_METRICS)
              .map(([k, m]) => `<button type="button" class="mv-seg-btn ${k === mapMetric ? "active" : ""}" data-pm="${k}">${m.label.split(" ")[0]}</button>`)
              .join("")}
          </div>
        </div>

        <div class="mv-map-layout">
          <div class="mv-cartogram-wrap" id="cartogramWrap">
            <div id="cartogramSvgHost"></div>
            <div id="cartogramTip" class="mv-tooltip hidden"></div>
            <div id="cartogramLegend" class="mv-color-legend"></div>
          </div>

          <aside class="mv-quad-box" id="provDetailCard" style="padding:14px 15px"></aside>
        </div>
      </section>

      <section class="mv-card" style="margin-bottom:16px">
        <div class="mv-clock-head">
          <div>
            <h2>中国 31 省市 2025「质量与增速」气泡散点图</h2>
            <span class="mv-muted">气泡面积 = 常住人口规模 · 虚线为全国基准（增速 ${bench.gdp_yoy}% / 人均 ${(bench.gdp_per_capita_cny / 10000).toFixed(2)} 万元）</span>
          </div>
          <div class="mv-seg" id="provXSeg">
            <button type="button" class="mv-seg-btn active" data-xmode="per_capita">X 轴：人均 GDP (万元)</button>
            <button type="button" class="mv-seg-btn" data-xmode="gdp">X 轴：GDP 总量 (万亿元)</button>
          </div>
        </div>
        <div class="mv-chart-wrap" id="provScatterWrap" style="height:350px">
          <canvas id="provScatterCanvas"></canvas>
          <div id="provTooltip" class="mv-tooltip hidden"></div>
        </div>
      </section>

      <section class="mv-card" id="provPkSection" style="margin-bottom:16px">
        <div class="mv-clock-head" style="flex-wrap:wrap;gap:10px">
          <div>
            <h2>B4 · 多省横向纵深对比台（2–4 省 6 维全国分位雷达 + 15 年定基房价周期 + 四维结构档案）</h2>
            <span class="mv-muted">6 维雷达按全部 31 省经验分位数归一化；右侧曲线为省内 70 城样本二手住宅链式定基累计价格指数（${baseYm}=100）</span>
          </div>
          <div class="mv-btn-group" style="flex-wrap:wrap">
            <select id="selProvPkPreset" class="mv-select" aria-label="多省对比预设组合">
              <option value="">快选区域组合预设…</option>
              ${PROV_PK_PRESETS.map((pr) => `<option value="${pr.key}">${pr.label}</option>`).join("")}
            </select>
            <select id="selAddProvPk" class="mv-select" style="min-width:155px" aria-label="添加省份至对比台">
              <option value="">＋ 添加省市到对比…</option>
              ${provinces.map((p) => `<option value="${p.name}">${p.name} (#${p.rank} · ${p.region})</option>`).join("")}
            </select>
          </div>
        </div>
        <div id="provPkChips" class="mv-btn-group" style="margin-bottom:12px"></div>
        <div class="mv-pk-grid">
          <div class="mv-pk-radar-wrap">
            <strong style="font-size:13px;margin-bottom:4px">6 维全国经验分位雷达（31 省分位标尺）</strong>
            <div id="provPkRadarHost" style="width:100%;display:flex;justify-content:center"></div>
            <div id="provPkRadarLegend" class="mv-inline-legend" style="justify-content:center;margin-top:6px"></div>
          </div>
          <div class="mv-quad-box" style="padding:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">
              <strong style="margin:0;font-size:13.5px">省域样本城二手住宅定基累计价格指数（${baseYm}=100）</strong>
              <span class="mv-muted" style="font-size:11.5px">190 期月度环比链式累乘</span>
            </div>
            <div class="mv-chart-wrap" id="provPkHouseWrap" style="height:285px">
              <canvas id="provPkHouseCanvas"></canvas>
              <div id="provPkHouseTip" class="mv-tooltip hidden"></div>
            </div>
          </div>
        </div>
        <div class="mv-table-scroll" style="margin-top:12px">
          <table class="mv-table" id="provPkTable"></table>
        </div>
        <div id="provPkProfilesGrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-top:12px"></div>
      </section>

      <section class="mv-card">
        <div class="mv-table-head">
          <div class="mv-btn-group">
            <h2 class="mv-section-title">31 省市官方公报与房价周期明细表</h2>
            <span id="provFilterBadge" class="mv-badge mv-badge-brand">全部 31 省</span>
          </div>
          <button type="button" id="btnExportProvCsv" class="mv-btn mv-btn-sm">导出 CSV</button>
        </div>
        <div class="mv-table-scroll">
          <table class="mv-table mv-sortable-table" id="provMainTable">
            <thead>
              <tr>
                <th>排名</th>
                <th style="text-align:left">省市</th>
                <th>区域</th>
                <th data-psort="gdp_cny_100m">GDP (亿元)</th>
                <th data-psort="gdp_yoy">实际增速 (%)</th>
                <th data-psort="share_pct">全国占比 (%)</th>
                <th data-psort="gdp_per_capita_cny">人均 GDP (元)</th>
                <th data-psort="population_10k">常住人口 (万人)</th>
                <th data-psort="pop_chg_10k">人口增量 (万人)</th>
                <th data-psort="house_new_yoy_avg">新房同比均值</th>
                <th data-psort="house_sec_yoy_avg">二手同比均值</th>
                <th data-psort="house_sec_drawdown_pct">二手距峰值回撤</th>
              </tr>
            </thead>
            <tbody id="provTableBody"></tbody>
          </table>
        </div>
      </section>
    `;

    const cartoHost = subRoot.querySelector("#cartogramSvgHost");
    const cartoWrap = subRoot.querySelector("#cartogramWrap");
    const cartoTip = subRoot.querySelector("#cartogramTip");
    const detailCard = subRoot.querySelector("#provDetailCard");
    const canvas = subRoot.querySelector("#provScatterCanvas");
    const tip = subRoot.querySelector("#provTooltip");
    const tbody = subRoot.querySelector("#provTableBody");
    const pkHouseCanvas = subRoot.querySelector("#provPkHouseCanvas");
    const pkHouseTip = subRoot.querySelector("#provPkHouseTip");

    const addProvToPk = (name) => {
      if (!name || !byName.has(name) || pkProvs.includes(name)) return;
      if (pkProvs.length >= 4) pkProvs = [...pkProvs.slice(0, 3), name];
      else pkProvs = [...pkProvs, name];
      renderProvPkAll();
    };

    const renderDetailCard = () => {
      const p = byName.get(selectedProv) || provinces[0];
      if (!p) return;
      const yoyDiff = Number((p.gdp_yoy - bench.gdp_yoy).toFixed(1));
      const pcRatio = ((p.gdp_per_capita_cny / bench.gdp_per_capita_cny) * 100).toFixed(0);
      const hInfo = provHousingMap.get(p.name);
      const inPk = pkProvs.includes(p.name);
      detailCard.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
          <div>
            <strong style="font-size:18px;font-family:var(--mv-font-serif)">${p.name}</strong>
            <span class="mv-badge" style="margin-left:6px">${p.region}地区</span>
          </div>
          <div class="mv-btn-group">
            <span class="mv-badge mv-badge-brand num">全国 #${p.rank}</span>
            <button type="button" class="mv-btn mv-btn-sm" id="btnAddCurProvPk" ${inPk ? "disabled" : ""}>${inPk ? "已在对比台" : "＋ 加入多省对比"}</button>
          </div>
        </div>
        <div class="mv-lab-kpi-grid mv-lab-kpi-2" style="gap:8px;margin-bottom:10px">
          <div class="mv-pillar-card">
            <span class="mv-muted">2025 名义 GDP</span>
            <strong class="num" style="font-size:16px;margin-top:3px">${formatNum(p.gdp_cny_100m, 1)} 亿</strong>
            <span class="mv-muted num">占全国 ${p.share_pct}%</span>
          </div>
          <div class="mv-pillar-card">
            <span class="mv-muted">实际 GDP 增速</span>
            <strong class="num" style="font-size:16px;margin-top:3px;color:${yoyDiff >= 0 ? "var(--mv-up)" : "var(--mv-down)"}">${formatNum(p.gdp_yoy, 1)}%</strong>
            <span class="mv-muted num">较全国 ${yoyDiff >= 0 ? `+${yoyDiff}` : yoyDiff} pct</span>
          </div>
          <div class="mv-pillar-card">
            <span class="mv-muted">人均 GDP</span>
            <strong class="num" style="font-size:16px;margin-top:3px">¥${formatNum(p.gdp_per_capita_cny, 0)}</strong>
            <span class="mv-muted num">全国均值 ${pcRatio}%</span>
          </div>
          <div class="mv-pillar-card">
            <span class="mv-muted">常住人口与增量</span>
            <strong class="num" style="font-size:16px;margin-top:3px">${formatNum(p.population_10k, 1)} 万</strong>
            <span class="mv-muted num">年变动 ${p.pop_chg_10k > 0 ? `+${p.pop_chg_10k}` : p.pop_chg_10k} 万 (${p.pop_yoy_pct > 0 ? `+${p.pop_yoy_pct}` : p.pop_yoy_pct}%)</span>
          </div>
          ${p.house_cities_count ? `
          <div class="mv-pillar-card" style="grid-column:1 / -1">
            <span class="mv-muted">省内 70 城样本（${hInfo?.cities?.join("、") || `${p.house_cities_count} 城`} · ${provData.house_latest_date?.slice(0, 7) || ""}）</span>
            <strong class="num" style="font-size:14.5px;margin-top:3px">新房同比 ${formatNum(p.house_new_yoy_avg, 2)} · 二手同比 ${formatNum(p.house_sec_yoy_avg, 2)}${hInfo ? ` · 二手定基 ${formatNum(hInfo.latestSecCum, 1)} (距峰值 ${formatNum(hInfo.drawdownPct, 1)}%)` : ""}</strong>
          </div>` : ""}
        </div>
        <div id="provProfileBrief" style="margin:8px 0"></div>
        <div class="mv-muted" style="font-size:11.5px;line-height:1.5">
          下方气泡散点图已同步高亮「<span style="font-weight:700;color:var(--mv-text)">${p.name}</span>」所在位置；可点击地图任意瓦片或上方区域卡切换查看。
        </div>
      `;
      detailCard.querySelector("#btnAddCurProvPk")?.addEventListener("click", () => {
        addProvToPk(p.name);
        renderDetailCard();
      });
      const provBrief = detailCard.querySelector("#provProfileBrief");
      const activeName = p.name;
      loadProvinceProfiles().then((profiles) => {
        const prof = profiles?.[activeName];
        if (!prof || !provBrief?.isConnected || selectedProv !== activeName) return;
        const tags = Array.isArray(prof.tags) ? prof.tags.filter(Boolean) : [];
        const secs = [
          ["01 · 产业与供应链", prof.industry],
          ["02 · 财政与债务特征", prof.fiscal],
          ["03 · 人口与城镇化", prof.demographics],
          ["04 · 区域与内外贸定位", prof.regional_role],
        ].filter(([, txt]) => typeof txt === "string" && txt.trim());
        if (!secs.length) return;
        provBrief.innerHTML = `
          ${tags.length ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px">${tags.map((t) => `<span class="mv-badge">${escapeBriefText(t)}</span>`).join("")}</div>` : ""}
          <div class="mv-guide-grid" style="grid-template-columns:1fr;gap:6px">
            ${secs.map(([title, txt]) => `<div class="mv-quad-box" style="padding:7px 9px"><strong style="font-size:11.5px">${title}</strong><p class="mv-muted" style="margin:3px 0 0;font-size:11.5px;line-height:1.5">${escapeBriefText(txt)}</p></div>`).join("")}
          </div>`;
      });
    };

    const drawProvPkHouseChart = () => {
      if (!pkHouseCanvas?.isConnected || !housingAnalytics?.dates?.length) return;
      const dates = housingAnalytics.dates;
      const timestamps = dates.map(parseIsoDate);
      const series = pkProvs
        .map((name, idx) => {
          const h = provHousingMap.get(name);
          if (!h) return null;
          return {
            name: `${name} (${h.cityCount}城)`,
            values: h.secCumSeries,
            unit: `${baseYm}=100`,
            colorVar: PROV_PK_COLOR_VARS[idx % PROV_PK_COLOR_VARS.length],
            axis: "left",
            type: "line",
            fill: false,
          };
        })
        .filter(Boolean);
      if (!series.length) return;
      renderTimeSeriesChart(pkHouseCanvas, pkHouseTip, {
        dates,
        timestamps,
        series,
        refLines: [{ value: 100, label: `定基基期 (${baseYm}=100)`, colorVar: "--mv-text-muted" }],
      });
    };

    const renderProvPkAll = () => {
      const pkColors = getSeriesPalette().slice(0, 4);
      const radarModel = buildProvincePkRadarModel(provinces, pkProvs, provHousingMap);
      const selectedItems = radarModel.items;

      subRoot.querySelector("#provPkChips").innerHTML = selectedItems
        .map(
          (it, idx) =>
            `<span class="mv-badge" style="border-color:${pkColors[idx % pkColors.length]};padding:4px 10px">` +
            `<i class="mv-legend-dot" style="background:${pkColors[idx % pkColors.length]}"></i>${it.province.name} (#${it.province.rank})` +
            (selectedItems.length > 2 ? ` <button type="button" data-provpkrm="${it.province.name}" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0 0 0 4px;font-weight:700" aria-label="移除${it.province.name}">×</button>` : "") +
            `</span>`
        )
        .join("");

      const matchedPreset = PROV_PK_PRESETS.find((pr) => pr.provinces.join(",") === pkProvs.join(","));
      const selPreset = subRoot.querySelector("#selProvPkPreset");
      if (selPreset) selPreset.value = matchedPreset ? matchedPreset.key : "";

      subRoot.querySelector("#provPkRadarHost").innerHTML = renderProvincePkRadarSvg(radarModel, pkColors);
      subRoot.querySelector("#provPkRadarLegend").innerHTML = selectedItems
        .map((it, idx) => `<span><i class="mv-legend-dot" style="background:${pkColors[idx % pkColors.length]}"></i>${it.province.name}</span>`)
        .join("");

      drawProvPkHouseChart();

      const tableRows = [
        { label: "2025 名义 GDP (亿元)", get: (it) => it.province.gdp_cny_100m, fmt: (v) => formatNum(v, 1) },
        { label: "全国 GDP 占比 (%)", get: (it) => it.province.share_pct, fmt: (v) => `${formatNum(v, 2)}%` },
        { label: "实际 GDP 增速 (%)", get: (it) => it.province.gdp_yoy, fmt: (v) => `${formatNum(v, 1)}%` },
        { label: "较全国增速差值 (pp)", get: (it) => it.province.gdp_yoy - bench.gdp_yoy, fmt: (v) => `${v >= 0 ? "+" : ""}${formatNum(v, 1)} pp` },
        { label: "人均 GDP (元)", get: (it) => it.province.gdp_per_capita_cny, fmt: (v) => `¥${formatNum(v, 0)}` },
        { label: "常住人口 (万人)", get: (it) => it.province.population_10k, fmt: (v) => formatNum(v, 1) },
        { label: "常住人口年变动 (万人)", get: (it) => it.province.pop_chg_10k, fmt: (v) => `${v > 0 ? "+" : ""}${formatNum(v, 1)}` },
        { label: "70 城样本二手同比 (上年=100)", get: (it) => it.province.house_sec_yoy_avg, fmt: (v) => formatNum(v, 2) },
        { label: `二手定基累计指数 (${baseYm}=100)`, get: (it) => it.housing?.latestSecCum ?? null, fmt: (v) => formatNum(v, 1) },
        { label: "二手历史峰值月份", get: (it) => it.housing?.peakDate ?? null, rawStr: true },
        { label: "二手距峰值累计回撤 (%)", get: (it) => it.housing?.drawdownPct ?? null, fmt: (v) => `${v > 0 ? "+" : ""}${formatNum(v, 1)}%` },
      ];

      const head = `<thead><tr><th style="text-align:left">省域对比指标</th>${selectedItems.map((it, i) => `<th><i class="mv-legend-dot" style="background:${pkColors[i % pkColors.length]}"></i>${it.province.name} (${it.province.region})</th>`).join("")}</tr></thead>`;
      const body = `<tbody>${tableRows.map((r) => {
        const tds = selectedItems.map((it) => {
          const v = r.get(it);
          if (r.rawStr) return `<td class="num">${v && v !== "—" ? v : "—"}</td>`;
          if (v === null || v === undefined || !Number.isFinite(v)) return `<td class="mv-muted">—</td>`;
          return `<td class="num">${r.fmt(v)}</td>`;
        }).join("");
        return `<tr><td style="text-align:left"><strong>${r.label}</strong></td>${tds}</tr>`;
      }).join("")}</tbody>`;
      subRoot.querySelector("#provPkTable").innerHTML = head + body;

      const profGrid = subRoot.querySelector("#provPkProfilesGrid");
      loadProvinceProfiles().then((profiles) => {
        if (!profGrid?.isConnected) return;
        profGrid.innerHTML = selectedItems
          .map((it, i) => {
            const prof = profiles?.[it.province.name];
            if (!prof) return "";
            const tags = Array.isArray(prof.tags) ? prof.tags.slice(0, 4) : [];
            return `
              <div class="mv-quad-box" style="padding:10px 12px">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
                  <strong><i class="mv-legend-dot" style="background:${pkColors[i % pkColors.length]}"></i>${it.province.name} · 结构档案</strong>
                  <span class="mv-badge num">#${it.province.rank}</span>
                </div>
                ${tags.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px">${tags.map((t) => `<span class="mv-badge">${escapeBriefText(t)}</span>`).join("")}</div>` : ""}
                <p class="mv-muted" style="margin:4px 0;font-size:11.5px;line-height:1.5"><strong style="color:var(--mv-text)">产业：</strong>${escapeBriefText(prof.industry || "—")}</p>
                <p class="mv-muted" style="margin:4px 0;font-size:11.5px;line-height:1.5"><strong style="color:var(--mv-text)">财政：</strong>${escapeBriefText(prof.fiscal || "—")}</p>
              </div>`;
          })
          .join("");
      });
    };

    const drawCartogram = () => {
      const mInfo = PROV_METRICS[mapMetric];
      const vals = provinces.map((p) => p[mapMetric]).filter((v) => Number.isFinite(v));
      const minV = vals.length ? Math.min(...vals) : 0;
      const maxV = vals.length ? Math.max(...vals) : 1;

      const sortedForMetric = provinces.toSorted((a, b) => {
        const va = a[mapMetric];
        const vb = b[mapMetric];
        if (va === null || va === undefined || !Number.isFinite(va)) return 1;
        if (vb === null || vb === undefined || !Number.isFinite(vb)) return -1;
        return vb - va;
      });
      const metricRank = new Map(sortedForMetric.map((p, i) => [p.name, i + 1]));

      const cellW = 66;
      const cellH = 54;
      const gap = 6;
      const W = 9 * (cellW + gap) + gap;
      const H = 8 * (cellH + gap) + gap;

      const tiles = CN_TILE_COORDS.map((tc) => {
        const p = byName.get(tc.name);
        if (!p) return "";
        const val = p[mapMetric];
        const hasVal = val !== null && val !== undefined && Number.isFinite(val);
        const fill = hasVal ? scaleHeatColor(val, minV, maxV, mInfo.palette) : "var(--mv-surface-2)";
        const fg = hasVal ? contrastTextForColor(fill, "#f8fafc", "#0f172a") : "var(--mv-text-muted)";
        const x = gap + tc.col * (cellW + gap);
        const y = gap + tc.row * (cellH + gap);
        const dim = filterRegion !== "全部" && p.region !== filterRegion ? 0.25 : 1;
        const isSel = selectedProv === p.name;
        const shortVal = !hasVal
          ? "—"
          : mapMetric === "gdp_cny_100m"
          ? `${(val / 10000).toFixed(1)}万亿`
          : mapMetric === "gdp_per_capita_cny"
          ? `${(val / 10000).toFixed(1)}万`
          : mInfo.fmt(val);
        return `
          <g class="mv-tile-g ${isSel ? "selected" : ""}" data-prov="${p.name}" data-mrank="${metricRank.get(p.name)}" opacity="${dim}">
            <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="5.5" fill="${fill}" stroke="var(--mv-surface)" stroke-width="1.2" />
            <text x="${x + cellW / 2}" y="${y + 22}" text-anchor="middle" fill="${fg}" font-size="12" font-weight="650">${p.name}</text>
            <text x="${x + cellW / 2}" y="${y + 40}" text-anchor="middle" fill="${fg}" font-size="10" opacity="0.9" class="num">${shortVal}</text>
          </g>
        `;
      }).join("");

      cartoHost.innerHTML = `<svg class="mv-cartogram-svg" viewBox="0 0 ${W} ${H}" aria-label="中国31省市地理拓扑瓦片图">${tiles}</svg>`;

      subRoot.querySelector("#cartogramLegend").innerHTML =
        `<span>${mInfo.label}：</span>` +
        `<span class="num">${mInfo.fmt(minV)}</span>` +
        `<span class="mv-color-bar" style="background:${getHeatLegendGradient(mInfo.palette)}"></span>` +
        `<span class="num">${mInfo.fmt(maxV)}</span>`;
    };

    const drawScatter = () => {
      const { ctx: c, w, h } = setupHiDpiCanvas(canvas);
      const textCol = cssVar("--mv-text", "#141619");
      const textMuted = cssVar("--mv-text-muted", "#616670");
      const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
      const surfaceCol = cssVar("--mv-surface", "#ffffff");
      c.clearRect(0, 0, w, h);

      const list = filterRegion === "全部" ? provinces : provinces.filter((p) => p.region === filterRegion);
      const padL = 52, padR = 26, padT = 20, padB = 36;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const xVal = (p) => (xAxisMode === "per_capita" ? p.gdp_per_capita_cny / 10000 : p.gdp_cny_100m / 10000);
      const xs = provinces.map(xVal);
      const ys = provinces.map((p) => p.gdp_yoy);
      const xMin = Math.max(0, Math.min(...xs) * 0.85);
      const xMax = Math.max(...xs) * 1.08;
      const yMin = Math.min(...ys) - 0.6;
      const yMax = Math.max(...ys) + 0.6;

      const toX = (v) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
      const toY = (v) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

      c.strokeStyle = gridCol;
      c.fillStyle = textMuted;
      c.font = "11px sans-serif";
      for (let i = 0; i <= 4; i++) {
        const yv = yMin + ((yMax - yMin) * i) / 4;
        const py = toY(yv);
        c.beginPath(); c.moveTo(padL, py); c.lineTo(padL + plotW, py); c.stroke();
        c.textAlign = "right"; c.textBaseline = "middle";
        c.fillText(`${yv.toFixed(1)}%`, padL - 6, py);

        const xv = xMin + ((xMax - xMin) * i) / 4;
        const px = toX(xv);
        c.textAlign = i === 0 ? "left" : i === 4 ? "right" : "center";
        c.textBaseline = "top";
        c.fillText(`${xv.toFixed(1)}${xAxisMode === "per_capita" ? "万" : "万亿"}`, px, padT + plotH + 8);
      }

      c.save();
      c.strokeStyle = textMuted;
      c.setLineDash([5, 4]);
      c.lineWidth = 1.2;
      const by = toY(bench.gdp_yoy);
      c.beginPath(); c.moveTo(padL, by); c.lineTo(padL + plotW, by); c.stroke();
      if (xAxisMode === "per_capita") {
        const bx = toX(bench.gdp_per_capita_cny / 10000);
        c.beginPath(); c.moveTo(bx, padT); c.lineTo(bx, padT + plotH); c.stroke();
      }
      c.restore();

      const hitNodes = [];
      for (const p of list) {
        const px = toX(xVal(p));
        const py = toY(p.gdp_yoy);
        const r = Math.max(5.5, Math.min(20, Math.sqrt(p.population_10k / 45)));
        const col = getRegionColor(p.region);
        const isSel = p.name === selectedProv;

        if (isSel) {
          c.beginPath();
          c.arc(px, py, r + 6, 0, Math.PI * 2);
          c.strokeStyle = cssVar("--mv-brand", "#1b4d89");
          c.lineWidth = 2.4;
          c.stroke();
        }

        c.beginPath();
        c.arc(px, py, r, 0, Math.PI * 2);
        c.fillStyle = col;
        c.globalAlpha = isSel ? 0.95 : 0.72;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = surfaceCol;
        c.lineWidth = 1.4;
        c.stroke();

        if (isSel || p.rank <= 10 || p.name === "北京" || p.name === "上海" || p.name === "西藏" || list.length <= 12) {
          c.fillStyle = textCol;
          c.font = `${isSel ? "800" : "600"} 10.5px sans-serif`;
          c.textAlign = "center";
          c.textBaseline = "bottom";
          c.fillText(p.name, px, py - r - 3);
        }
        hitNodes.push({ p, px, py, r, col });
      }

      canvas.onmousemove = (e) => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let best = null, bestD = 26;
        for (const n of hitNodes) {
          const d = Math.hypot(n.px - mx, n.py - my);
          if (d < Math.max(n.r + 6, bestD)) { bestD = d; best = n; }
        }
        if (!best) { tip.classList.add("hidden"); return; }
        const p = best.p;
        tip.innerHTML =
          `<div class="mv-tooltip-date"><i class="mv-legend-dot" style="background:${best.col}"></i>${p.name} (#${p.rank} · ${p.region})</div>` +
          `<div class="mv-tooltip-row"><span>2025 GDP</span><strong class="num">${formatNum(p.gdp_cny_100m, 1)} 亿元</strong></div>` +
          `<div class="mv-tooltip-row"><span>实际增速</span><strong class="num">${formatNum(p.gdp_yoy)}%</strong></div>` +
          `<div class="mv-tooltip-row"><span>人均 GDP</span><strong class="num">¥${formatNum(p.gdp_per_capita_cny, 0)}</strong></div>` +
          `<div class="mv-tooltip-row"><span>常住人口</span><strong class="num">${formatNum(p.population_10k, 1)} 万人 (${p.pop_chg_10k > 0 ? "+" : ""}${formatNum(p.pop_chg_10k, 1)})</strong></div>`;
        tip.classList.remove("hidden");
        let left = best.px + 14;
        if (left + 230 > w) left = Math.max(8, best.px - 230);
        tip.style.left = `${left}px`;
        tip.style.top = `${Math.max(8, Math.min(best.py - 20, h - 130))}px`;
      };
      canvas.onmouseleave = () => tip.classList.add("hidden");
      canvas.onclick = (e) => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const hit = hitNodes.find((n) => Math.hypot(n.px - mx, n.py - my) < n.r + 8);
        if (hit) {
          selectedProv = hit.p.name;
          drawCartogram();
          renderDetailCard();
          drawScatter();
        }
      };
    };

    const drawProvTable = () => {
      let list = filterRegion === "全部" ? [...provinces] : provinces.filter((p) => p.region === filterRegion);
      list.sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        if (va === null || va === undefined || !Number.isFinite(va)) return 1;
        if (vb === null || vb === undefined || !Number.isFinite(vb)) return -1;
        return sortDesc ? vb - va : va - vb;
      });
      subRoot.querySelector("#provFilterBadge").textContent = filterRegion === "全部" ? `全部 ${list.length} 省` : `${filterRegion} (${list.length} 省)`;

      tbody.innerHTML = list
        .map((p) => {
          const popBadge =
            p.pop_chg_10k > 0
              ? `<span class="mv-badge mv-badge-up num">+${formatNum(p.pop_chg_10k, 1)}</span>`
              : `<span class="mv-muted num">${formatNum(p.pop_chg_10k, 1)}</span>`;
          const fmtH = (v) => (v !== null && v !== undefined && Number.isFinite(v) ? formatNum(v, 2) : "—");
          const dd = p.house_sec_drawdown_pct;
          const ddCell = Number.isFinite(dd)
            ? `<td class="num ${dd < 0 ? "mv-cell-neg" : "mv-cell-pos"}">${dd > 0 ? "+" : ""}${formatNum(dd, 1)}%</td>`
            : `<td class="mv-muted">—</td>`;
          return `
            <tr class="mv-clickable-row ${p.name === selectedProv ? "is-active" : ""}" data-tprov="${p.name}">
              <td class="mv-muted">${p.rank}</td>
              <td style="text-align:left"><strong>${p.name}</strong></td>
              <td><span class="mv-badge">${p.region}</span></td>
              <td><strong>${formatNum(p.gdp_cny_100m, 1)}</strong></td>
              <td class="${p.gdp_yoy >= bench.gdp_yoy ? "mv-cell-pos" : ""}">${formatNum(p.gdp_yoy)}%</td>
              <td>${formatNum(p.share_pct)}%</td>
              <td>¥${formatNum(p.gdp_per_capita_cny, 0)}</td>
              <td>${formatNum(p.population_10k, 1)}</td>
              <td>${popBadge}</td>
              <td class="num">${fmtH(p.house_new_yoy_avg)}</td>
              <td class="num">${fmtH(p.house_sec_yoy_avg)}</td>
              ${ddCell}
            </tr>
          `;
        })
        .join("");
    };

    subRoot.querySelector("#selProvPkPreset").addEventListener("change", (e) => {
      const pr = PROV_PK_PRESETS.find((x) => x.key === e.target.value);
      if (!pr) return;
      pkProvs = pr.provinces.filter((n) => byName.has(n));
      renderProvPkAll();
      renderDetailCard();
    });
    subRoot.querySelector("#selAddProvPk").addEventListener("change", (e) => {
      const name = e.target.value;
      e.target.value = "";
      addProvToPk(name);
      renderDetailCard();
    });
    subRoot.querySelector("#provPkChips").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-provpkrm]");
      if (!rm || pkProvs.length <= 2) return;
      pkProvs = pkProvs.filter((n) => n !== rm.dataset.provpkrm);
      renderProvPkAll();
      renderDetailCard();
    });

    subRoot.querySelector("#provMetricSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pm]");
      if (!b) return;
      mapMetric = b.dataset.pm;
      subRoot.querySelectorAll("#provMetricSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawCartogram();
    });

    cartoHost.addEventListener("mousemove", (e) => {
      const g = e.target.closest("[data-prov]");
      if (!g) { cartoTip.classList.add("hidden"); return; }
      const p = byName.get(g.dataset.prov);
      if (!p) return;
      const mInfo = PROV_METRICS[mapMetric];
      cartoTip.innerHTML =
        `<div class="mv-tooltip-date">${p.name} · ${p.region}地区 (GDP 全国 #${p.rank})</div>` +
        `<div class="mv-tooltip-row"><span>${mInfo.label}</span><strong class="num">${mInfo.fmt(p[mapMetric])} (#${g.dataset.mrank})</strong></div>` +
        `<div class="mv-tooltip-row"><span>实际增速</span><strong class="num">${formatNum(p.gdp_yoy, 1)}%</strong></div>` +
        `<div class="mv-tooltip-row"><span>人均 GDP</span><strong class="num">¥${formatNum(p.gdp_per_capita_cny, 0)}</strong></div>`;
      cartoTip.classList.remove("hidden");
      const rect = cartoWrap.getBoundingClientRect();
      let left = e.clientX - rect.left + 12;
      if (left + 210 > rect.width) left = Math.max(8, e.clientX - rect.left - 210);
      cartoTip.style.left = `${left}px`;
      cartoTip.style.top = `${Math.max(8, Math.min(e.clientY - rect.top - 10, rect.height - 110))}px`;
    });
    cartoHost.addEventListener("mouseleave", () => cartoTip.classList.add("hidden"));
    cartoHost.addEventListener("click", (e) => {
      const g = e.target.closest("[data-prov]");
      if (!g) return;
      selectedProv = g.dataset.prov;
      drawCartogram();
      renderDetailCard();
      drawScatter();
      drawProvTable();
    });

    tbody.addEventListener("click", (e) => {
      const tr = e.target.closest("[data-tprov]");
      if (!tr) return;
      selectedProv = tr.dataset.tprov;
      drawCartogram();
      renderDetailCard();
      drawScatter();
      drawProvTable();
    });

    subRoot.querySelector("#provRegionCards").addEventListener("click", (e) => {
      const card = e.target.closest("[data-reg]");
      if (!card) return;
      const r = card.dataset.reg;
      filterRegion = filterRegion === r ? "全部" : r;
      subRoot.querySelectorAll(".mv-region-card").forEach((el) => el.classList.toggle("active", el.dataset.reg === filterRegion));
      drawCartogram();
      drawScatter();
      drawProvTable();
    });

    subRoot.querySelector("#provXSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-xmode]");
      if (!btn) return;
      xAxisMode = btn.dataset.xmode;
      subRoot.querySelectorAll("#provXSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      drawScatter();
    });

    subRoot.querySelector("#provMainTable thead").addEventListener("click", (e) => {
      const th = e.target.closest("th[data-psort]");
      if (!th) return;
      if (sortKey === th.dataset.psort) sortDesc = !sortDesc;
      else { sortKey = th.dataset.psort; sortDesc = true; }
      drawProvTable();
    });

    subRoot.querySelector("#btnExportProvCsv").addEventListener("click", () => {
      const lines = [`排名,省市,区域,GDP(亿元),实际增速(%),全国占比(%),人均GDP(元),常住人口(万人),人口增量(万人),人口增速(%),新房同比均值,二手同比均值,二手定基(${baseYm}=100),二手峰值月份,二手距峰值回撤(%)`];
      for (const p of provinces) {
        lines.push([
          p.rank, p.name, p.region, p.gdp_cny_100m, p.gdp_yoy, p.share_pct, p.gdp_per_capita_cny,
          p.population_10k, p.pop_chg_10k, p.pop_yoy_pct ?? "",
          p.house_new_yoy_avg ?? "", p.house_sec_yoy_avg ?? "",
          p.house_sec_cum_latest ?? "", p.house_sec_peak_date ?? "", p.house_sec_drawdown_pct ?? "",
        ].join(","));
      }
      const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `macroview-cn-provinces-${provData.year}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      ctx.toast("已导出中国 31 省市公报与房价定基周期 UTF-8 BOM CSV");
    });

    activeResizeObs = new ResizeObserver(() => {
      drawScatter();
      drawProvPkHouseChart();
    });
    activeResizeObs.observe(subRoot.querySelector("#provScatterWrap"));
    const pkWrap = subRoot.querySelector("#provPkHouseWrap");
    if (pkWrap) activeResizeObs.observe(pkWrap);
    drawCartogram();
    renderDetailCard();
    drawScatter();
    renderProvPkAll();
    drawProvTable();
  };

  // ==================== SUBVIEW 3.4: SOVEREIGN DEBT x MISERY RADAR + 2-4 COUNTRY PK ====================
  const renderSovereignPkSub = () => {
    cleanupSub();
    if (!globalData?.countries?.length) {
      subRoot.innerHTML = `<div class="mv-card mv-stage-card"><h2>全球主权数据暂未就绪</h2></div>`;
      return;
    }

    const countries = globalData.countries;
    const byIso = new Map(countries.map((c) => [c.iso3, c]));
    const latestYear = globalData.latest_year || 2025;
    subMeta.textContent = `来源：${globalData.source} · ${countries.length} 个经济体主权指标散点与多国对比 (${latestYear})`;

    const PK_PRESETS = [
      { key: "ch_us_jp_in", label: "中 / 美 / 日 / 印", list: ["CHN", "USA", "JPN", "IND"] },
      { key: "g7", label: "G7 四强", list: ["USA", "DEU", "JPN", "GBR"] },
      { key: "brics", label: "金砖四国", list: ["CHN", "IND", "BRA", "ZAF"] },
      { key: "east_asia", label: "东亚三强", list: ["CHN", "JPN", "KOR"] },
      { key: "eu4", label: "欧洲四强", list: ["DEU", "GBR", "FRA", "ITA"] },
    ];
    const getPkColors = () => getSeriesPalette().slice(0, 4);
    const PK_COLOR_VARS = ["--mv-series-1", "--mv-series-2", "--mv-series-3", "--mv-series-4"];

    let pkList = ["CHN", "USA", "JPN", "IND"].filter((iso) => byIso.has(iso));

    // Pre-compute plotted sovereign risk points (countries with finite debt_gdp, cpi, unemp)
    const riskPoints = countries
      .map((c) => {
        const l = c.latest || {};
        const misery = Number.isFinite(l.cpi) && Number.isFinite(l.unemp) ? Number((l.cpi + l.unemp).toFixed(2)) : null;
        return {
          c,
          debt: Number.isFinite(l.debt_gdp) ? l.debt_gdp : null,
          misery,
          gdp: Number.isFinite(l.gdp_usd_bn) ? l.gdp_usd_bn : 0,
        };
      })
      .filter((p) => p.debt !== null && p.misery !== null);

    const top12RiskIsos = new Set(
      riskPoints.toSorted((a, b) => b.gdp - a.gdp).slice(0, 12).map((p) => p.c.iso3)
    );
    const missingDebtTop = countries
      .filter((c) => !Number.isFinite(c.latest?.debt_gdp))
      .slice(0, 6)
      .map((c) => c.name_zh);

    subRoot.innerHTML = `
      <section class="mv-card" style="margin-bottom:16px">
        <div class="mv-clock-head">
          <div>
            <h2>全球 ${countries.length} 个经济体「政府债务/GDP × (CPI + 失业率)」二维散点分布</h2>
            <span class="mv-muted">纵轴 = CPI 通胀 + 失业率 · 气泡面积 = 名义 GDP · 虚线参考线：债务 80% / 纵轴 10% · 点击气泡加入下方对比</span>
          </div>
          <div class="mv-race-legend">
            ${["亚洲", "欧洲", "美洲", "非洲", "大洋洲"].map((r) => `<span><i class="mv-legend-dot" style="background:${getRegionColor(r)}"></i>${r}</span>`).join("")}
          </div>
        </div>
        <div class="mv-chart-wrap" id="sovWrap" style="height:375px">
          <canvas id="sovCanvas"></canvas>
          <div id="sovTip" class="mv-tooltip hidden"></div>
        </div>
        <p class="mv-muted" style="margin:8px 0 0;font-size:11.5px">
          当前气泡图覆盖 ${riskPoints.length} 个经济体（广义政府总债务/GDP 采用 IMF WEO 统一口径，横轴截断上限 180%、纵轴截断上限 35% 以防超高债或高通胀经济体压缩主体分布；日本等超高债务国贴近右边界展示）${missingDebtTop.length ? `；暂缺债务数据的经济体（如 ${missingDebtTop.join("、")} 等）可在下方 PK 台对比其余维度。` : "。"}
        </p>
      </section>

      <section class="mv-card">
        <div class="mv-clock-head">
          <div>
            <h2>多国横向数据对比台（2–4 国同屏 7 维指标）</h2>
            <span class="mv-muted">选择预设组合或从 ${countries.length} 个经济体下拉自由增删，同屏对比 7 维标准化雷达、15 年实际 GDP 增速与各项最新读数</span>
          </div>
          <div class="mv-btn-group">
            <select id="selPkPreset" class="mv-select" aria-label="经典多国组合">
              <option value="">快选组合预设…</option>
              ${PK_PRESETS.map((p) => `<option value="${p.key}">${p.label}</option>`).join("")}
            </select>
            <select id="selAddPk" class="mv-select" style="min-width:165px">
              <option value="">＋ 添加经济体到 PK…</option>
              ${countries.map((c) => `<option value="${c.iso3}">${c.name_zh} (${c.iso3})</option>`).join("")}
            </select>
          </div>
        </div>

        <div id="pkActiveChips" class="mv-btn-group" style="margin-bottom:14px"></div>

        <div class="mv-pk-grid">
          <div class="mv-pk-radar-wrap">
            <strong style="font-size:13px;margin-bottom:4px">7 维标准化宏观指标雷达（0–100 标尺）</strong>
            <div id="pkRadarHost" style="width:100%;display:flex;justify-content:center"></div>
            <div id="pkRadarLegend" class="mv-inline-legend" style="justify-content:center;margin-top:6px"></div>
          </div>
          <div class="mv-quad-box" style="padding:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">
              <strong style="margin:0;font-size:13.5px">近 15 年实际 GDP 增速轨迹对比 (${latestYear - 14}–${latestYear})</strong>
              <span class="mv-muted" style="font-size:11.5px">年度不变价同比 (%)</span>
            </div>
            <div class="mv-chart-wrap" id="pkGrowthWrap" style="height:290px">
              <canvas id="pkGrowthCanvas"></canvas>
              <div id="pkGrowthTip" class="mv-tooltip hidden"></div>
            </div>
          </div>
        </div>

        <div class="mv-table-scroll">
          <table class="mv-table" id="pkTable"></table>
        </div>
      </section>
    `;

    const sovCanvas = subRoot.querySelector("#sovCanvas");
    const sovTip = subRoot.querySelector("#sovTip");
    const pkGrowthCanvas = subRoot.querySelector("#pkGrowthCanvas");
    const pkGrowthTip = subRoot.querySelector("#pkGrowthTip");

    const drawSovereignScatter = () => {
      const { ctx: c, w, h } = setupHiDpiCanvas(sovCanvas);
      const textCol = cssVar("--mv-text", "#141619");
      const textMuted = cssVar("--mv-text-muted", "#616670");
      const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
      const surfaceCol = cssVar("--mv-surface", "#ffffff");
      const warnCol = cssVar("--mv-warn", "#a45606");
      c.clearRect(0, 0, w, h);

      const padL = 50, padR = 24, padT = 24, padB = 38;
      const plotW = Math.max(80, w - padL - padR);
      const plotH = Math.max(80, h - padT - padB);
      const xMin = 0, xMax = 180;
      const yMin = 0, yMax = 35;

      const toX = (v) => padL + (Math.max(xMin, Math.min(xMax, v)) / xMax) * plotW;
      const toY = (v) => padT + plotH - (Math.max(yMin, Math.min(yMax, v)) / yMax) * plotH;

      // Theme-aware subtle quadrant washes
      const qx = toX(80);
      const qy = toY(10);
      c.fillStyle = cssVar("--mv-quad-1", "rgba(184, 51, 46, 0.048)");
      c.fillRect(qx, padT, padL + plotW - qx, qy - padT);
      c.fillStyle = cssVar("--mv-quad-4", "rgba(14, 116, 104, 0.048)");
      c.fillRect(padL, qy, qx - padL, padT + plotH - qy);
      c.fillStyle = cssVar("--mv-quad-3", "rgba(27, 77, 137, 0.048)");
      c.fillRect(qx, qy, padL + plotW - qx, padT + plotH - qy);
      c.fillStyle = cssVar("--mv-quad-2", "rgba(168, 98, 10, 0.048)");
      c.fillRect(padL, padT, qx - padL, qy - padT);

      // Grid & axes
      c.strokeStyle = gridCol;
      c.fillStyle = textMuted;
      c.font = "11px sans-serif";
      for (const yv of [0, 5, 10, 15, 20, 25, 30, 35]) {
        const py = toY(yv);
        c.beginPath(); c.moveTo(padL, py); c.lineTo(padL + plotW, py); c.stroke();
        c.textAlign = "right"; c.textBaseline = "middle";
        c.fillText(`${yv}%`, padL - 6, py);
      }
      for (const xv of [0, 40, 80, 120, 160]) {
        const px = toX(xv);
        c.beginPath(); c.moveTo(px, padT); c.lineTo(px, padT + plotH); c.stroke();
        c.textAlign = "center"; c.textBaseline = "top";
        c.fillText(`${xv}%`, px, padT + plotH + 8);
      }

      // Quadrant dashed reference lines (Debt 80%, Misery 10%)
      c.save();
      c.strokeStyle = warnCol;
      c.setLineDash([5, 4]);
      c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(qx, padT); c.lineTo(qx, padT + plotH); c.stroke();
      c.beginPath(); c.moveTo(padL, qy); c.lineTo(padL + plotW, qy); c.stroke();
      c.restore();

      // Quadrant coordinate labels
      c.font = "600 11px sans-serif";
      c.fillStyle = textMuted;
      c.textAlign = "right"; c.textBaseline = "top";
      c.fillText("债务 ≥ 80% · 合计 ≥ 10%", padL + plotW - 6, padT + 6);
      c.textAlign = "left";
      c.fillText("债务 < 80% · 合计 ≥ 10%", padL + 6, padT + 6);
      c.textBaseline = "bottom";
      c.fillText("债务 < 80% · 合计 < 10%", padL + 6, padT + plotH - 6);
      c.textAlign = "right";
      c.fillText("债务 ≥ 80% · 合计 < 10%", padL + plotW - 6, padT + plotH - 6);

      // Axis labels
      c.fillStyle = textMuted;
      c.font = "11px sans-serif";
      c.textAlign = "center"; c.textBaseline = "bottom";
      c.fillText("政府债务 / GDP (%) →", padL + plotW / 2, h - 2);

      const hitNodes = [];
      const sortedPts = riskPoints.toSorted((a, b) => b.gdp - a.gdp);

      for (const pt of sortedPts) {
        const px = toX(pt.debt);
        const py = toY(pt.misery);
        const r = Math.max(4.5, Math.min(22, Math.sqrt(pt.gdp / 65)));
        const col = getRegionColor(pt.c.region);
        const inPk = pkList.includes(pt.c.iso3);

        if (inPk) {
          c.beginPath();
          c.arc(px, py, r + 5, 0, Math.PI * 2);
          c.strokeStyle = cssVar("--mv-brand", "#1b4d89");
          c.lineWidth = 2.2;
          c.stroke();
        }

        c.beginPath();
        c.arc(px, py, r, 0, Math.PI * 2);
        c.fillStyle = col;
        c.globalAlpha = inPk ? 0.94 : 0.72;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = surfaceCol;
        c.lineWidth = 1.4;
        c.stroke();

        hitNodes.push({ pt, px, py, r, er: r + (inPk ? 6.5 : 1.5), col, inPk });
      }

      // Pass 2: 4-direction collision-free label placement avoiding both labels & neighboring bubble rings
      const placedBoxes = [];
      const labelTargets = hitNodes
        .filter((n) => n.inPk || top12RiskIsos.has(n.pt.c.iso3))
        .sort((a, b) => Number(b.inPk) - Number(a.inPk) || b.pt.gdp - a.pt.gdp);

      const hitsBubble = (box, selfNode) =>
        hitNodes.some((n) => {
          if (n === selfNode) return false;
          const cx = Math.max(box.x1, Math.min(n.px, box.x2));
          const cy = Math.max(box.y1, Math.min(n.py, box.y2));
          return Math.hypot(n.px - cx, n.py - cy) < n.er + 2;
        });

      for (const node of labelTargets) {
        const name = node.pt.c.name_zh;
        c.font = `${node.inPk ? "800" : "600"} 10.5px sans-serif`;
        const tw = c.measureText(name).width + 4;
        const th = 12;
        const gap = node.er + 4;
        const candidates = [
          { tx: node.px, ty: node.py - gap, align: "center", base: "bottom", x1: node.px - tw / 2, x2: node.px + tw / 2, y1: node.py - gap - th, y2: node.py - gap },
          { tx: node.px, ty: node.py + gap, align: "center", base: "top", x1: node.px - tw / 2, x2: node.px + tw / 2, y1: node.py + gap, y2: node.py + gap + th },
          { tx: node.px + gap, ty: node.py, align: "left", base: "middle", x1: node.px + gap, x2: node.px + gap + tw, y1: node.py - th / 2, y2: node.py + th / 2 },
          { tx: node.px - gap, ty: node.py, align: "right", base: "middle", x1: node.px - gap - tw, x2: node.px - gap, y1: node.py - th / 2, y2: node.py + th / 2 },
        ];
        const chosen = candidates.find(
          (cand) =>
            cand.x1 >= padL + 2 &&
            cand.x2 <= padL + plotW - 2 &&
            cand.y1 >= padT + 14 &&
            cand.y2 <= padT + plotH - 14 &&
            !placedBoxes.some((b) => !(cand.x2 < b.x1 - 2 || cand.x1 > b.x2 + 2 || cand.y2 < b.y1 - 2 || cand.y1 > b.y2 + 2)) &&
            !hitsBubble(cand, node)
        );
        if (chosen) {
          placedBoxes.push(chosen);
          c.fillStyle = textCol;
          c.textAlign = chosen.align;
          c.textBaseline = chosen.base;
          c.fillText(name, chosen.tx, chosen.ty);
        }
      }

      sovCanvas.onmousemove = (e) => {
        const rect = sovCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let best = null, bestD = 26;
        for (const n of hitNodes) {
          const d = Math.hypot(n.px - mx, n.py - my);
          if (d < Math.max(n.r + 6, bestD)) { bestD = d; best = n; }
        }
        if (!best) { sovTip.classList.add("hidden"); return; }
        const cObj = best.pt.c;
        const l = cObj.latest || {};
        sovTip.innerHTML =
          `<div class="mv-tooltip-date"><i class="mv-legend-dot" style="background:${best.col}"></i>${cObj.name_zh} (${cObj.iso3} · ${cObj.region})</div>` +
          `<div class="mv-tooltip-row"><span>痛苦指数 (CPI+失业率)</span><strong class="num">${formatNum(best.pt.misery, 1)}%</strong></div>` +
          `<div class="mv-tooltip-row"><span>政府债务 / GDP</span><strong class="num">${formatNum(best.pt.debt, 1)}%</strong></div>` +
          `<div class="mv-tooltip-row"><span>名义 GDP / 增速</span><strong class="num">$${formatNum(l.gdp_usd_bn, 0)}B / ${formatNum(l.gdp_growth, 1)}%</strong></div>` +
          `<div class="mv-tooltip-row"><span>CPI / 失业率</span><strong class="num">${formatNum(l.cpi, 1)}% / ${formatNum(l.unemp, 1)}%</strong></div>` +
          `<div class="mv-muted" style="margin-top:3px">点击气泡加入/切换下方多国 PK 对比</div>`;
        sovTip.classList.remove("hidden");
        let left = best.px + 14;
        if (left + 235 > w) left = Math.max(8, best.px - 235);
        sovTip.style.left = `${left}px`;
        sovTip.style.top = `${Math.max(8, Math.min(best.py - 20, h - 140))}px`;
      };
      sovCanvas.onmouseleave = () => sovTip.classList.add("hidden");
      sovCanvas.onclick = (e) => {
        const rect = sovCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const hit = hitNodes.find((n) => Math.hypot(n.px - mx, n.py - my) < n.r + 8);
        if (!hit) return;
        const iso = hit.pt.c.iso3;
        if (pkList.includes(iso)) {
          if (pkList.length > 2) pkList = pkList.filter((x) => x !== iso);
        } else {
          if (pkList.length >= 4) pkList = [...pkList.slice(0, 3), iso];
          else pkList = [...pkList, iso];
        }
        renderPkAll();
        drawSovereignScatter();
      };
    };

    const drawRadarSvg = (selected) => {
      const axes = [
        { key: "gdp_usd_bn", label: "GDP规模", norm: (l) => (Number.isFinite(l.gdp_usd_bn) ? Math.min(1, Math.log10(Math.max(10, l.gdp_usd_bn)) / Math.log10(35000)) : 0.25) },
        { key: "gdp_growth", label: "实际增速", norm: (l) => (Number.isFinite(l.gdp_growth) ? Math.max(0.1, Math.min(1, (l.gdp_growth + 2) / 10)) : 0.25) },
        { key: "gdp_per_capita", label: "人均GDP", norm: (l) => (Number.isFinite(l.gdp_per_capita) ? Math.max(0.1, Math.min(1, l.gdp_per_capita / 95000)) : 0.25) },
        { key: "cpi", label: "CPI 反向标尺", norm: (l) => (Number.isFinite(l.cpi) ? Math.max(0.1, Math.min(1, 1 - Math.abs(l.cpi - 2) / 15)) : 0.25) },
        { key: "unemp", label: "失业率反向标尺", norm: (l) => (Number.isFinite(l.unemp) ? Math.max(0.1, Math.min(1, 1 - l.unemp / 18)) : 0.25) },
        { key: "trade_gdp", label: "外贸/GDP", norm: (l) => (Number.isFinite(l.trade_gdp) ? Math.max(0.1, Math.min(1, l.trade_gdp / 160)) : 0.25) },
        { key: "debt_gdp", label: "债务/GDP 反向标尺", norm: (l) => (Number.isFinite(l.debt_gdp) ? Math.max(0.1, Math.min(1, 1 - l.debt_gdp / 160)) : 0.35) },
      ];
      const cx = 180, cy = 158, R = 104, N = axes.length;
      const ptAt = (i, rFrac) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / N;
        return [cx + Math.cos(ang) * R * rFrac, cy + Math.sin(ang) * R * rFrac];
      };

      const rings = [0.25, 0.5, 0.75, 1.0].map((rf) => {
        const pts = axes.map((_, i) => ptAt(i, rf).map((n) => n.toFixed(1)).join(",")).join(" ");
        return `<polygon points="${pts}" fill="none" stroke="var(--mv-border-strong)" stroke-width="1" stroke-dasharray="${rf < 1 ? "3,3" : "none"}" />`;
      }).join("");

      const spokes = axes.map((ax, i) => {
        const [x, y] = ptAt(i, 1);
        const [lx, ly] = ptAt(i, 1.22);
        const anchor = Math.abs(lx - cx) < 12 ? "middle" : lx > cx ? "start" : "end";
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--mv-border)" stroke-width="1" />` +
          `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" fill="var(--mv-text-2)" font-size="11" font-weight="600">${ax.label}</text>`;
      }).join("");

      const pkColors = getPkColors();
      const polys = selected.map((c, idx) => {
        const col = pkColors[idx % pkColors.length];
        const pts = axes.map((ax, i) => ptAt(i, ax.norm(c.latest || {})).map((n) => n.toFixed(1)).join(",")).join(" ");
        return `<polygon points="${pts}" fill="${col}" fill-opacity="0.16" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" />`;
      }).join("");

      subRoot.querySelector("#pkRadarHost").innerHTML = `<svg class="mv-pk-radar-svg" viewBox="0 0 360 316" aria-label="7维多国宏观对比雷达图">${rings}${spokes}${polys}</svg>`;
      subRoot.querySelector("#pkRadarLegend").innerHTML = selected
        .map((c, idx) => `<span><i class="mv-legend-dot" style="background:${pkColors[idx % pkColors.length]}"></i>${c.name_zh}</span>`)
        .join("");
    };

    const drawPkGrowthChart = (selected) => {
      const len = 15;
      const startYr = latestYear - len + 1;
      const dates = Array.from({ length: len }, (_, i) => `${startYr + i}-01-01`);
      const timestamps = dates.map(parseIsoDate);
      const series = selected.map((c, idx) => {
        const arr = (c.growth_sparkline || []).slice(-len);
        const padded = Array(Math.max(0, len - arr.length)).fill(null).concat(arr);
        return {
          name: c.name_zh,
          values: padded,
          unit: "%",
          colorVar: PK_COLOR_VARS[idx % PK_COLOR_VARS.length],
          axis: "left",
          type: "line",
          fill: false,
        };
      });
      renderTimeSeriesChart(pkGrowthCanvas, pkGrowthTip, {
        dates,
        timestamps,
        series,
        refLines: [{ value: 0, label: "零增长线 (0%)", colorVar: "--mv-text-muted" }],
      });
    };

    const drawPkTable = (selected) => {
      const pkColors = getPkColors();
      const rows = [
        { label: "名义 GDP (十亿美元)", get: (l) => l.gdp_usd_bn, fmt: (v) => `$${formatNum(v, 1)}B` },
        { label: "实际 GDP 增速 (%)", get: (l) => l.gdp_growth, fmt: (v) => `${formatNum(v, 2)}%` },
        { label: "人均 GDP ($)", get: (l) => l.gdp_per_capita, fmt: (v) => `$${formatNum(v, 0)}` },
        { label: "CPI 通胀率 (%)", get: (l) => l.cpi, fmt: (v) => `${formatNum(v, 2)}%` },
        { label: "失业率 (%)", get: (l) => l.unemp, fmt: (v) => `${formatNum(v, 2)}%` },
        { label: "CPI + 失业率 (%)", get: (l) => (Number.isFinite(l.cpi) && Number.isFinite(l.unemp) ? l.cpi + l.unemp : null), fmt: (v) => `${formatNum(v, 2)}%` },
        { label: "外贸依存度 (贸易/GDP)", get: (l) => l.trade_gdp, fmt: (v) => `${formatNum(v, 1)}%` },
        { label: "政府债务 / GDP (%)", get: (l) => l.debt_gdp, fmt: (v) => `${formatNum(v, 1)}%` },
      ];

      const head = `<thead><tr><th style="text-align:left">宏观指标维度</th>${selected.map((c, i) => `<th><i class="mv-legend-dot" style="background:${pkColors[i % pkColors.length]}"></i>${c.name_zh} (${c.iso3})</th>`).join("")}</tr></thead>`;
      const body = `<tbody>${rows.map((r) => {
        const vals = selected.map((c) => r.get(c.latest || {}));
        const tds = vals.map((v) => {
          if (v === null || v === undefined || !Number.isFinite(v)) return `<td class="mv-muted">—</td>`;
          return `<td class="num">${r.fmt(v)}</td>`;
        }).join("");
        return `<tr><td style="text-align:left"><strong>${r.label}</strong></td>${tds}</tr>`;
      }).join("")}</tbody>`;
      subRoot.querySelector("#pkTable").innerHTML = head + body;
    };

    const renderPkAll = () => {
      const pkColors = getPkColors();
      const selected = pkList.map((iso) => byIso.get(iso)).filter(Boolean);
      subRoot.querySelector("#pkActiveChips").innerHTML = selected
        .map(
          (c, idx) =>
            `<span class="mv-badge" style="border-color:${pkColors[idx % pkColors.length]};padding:4px 10px">` +
            `<i class="mv-legend-dot" style="background:${pkColors[idx % pkColors.length]}"></i>${c.name_zh}` +
            (selected.length > 2 ? ` <button type="button" data-pkrm="${c.iso3}" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0 0 0 4px;font-weight:700" aria-label="移除${c.name_zh}">×</button>` : "") +
            `</span>`
        )
        .join("");

      const matchedPreset = PK_PRESETS.find((x) => x.list.join(",") === pkList.join(","));
      const selPresetEl = subRoot.querySelector("#selPkPreset");
      if (selPresetEl) selPresetEl.value = matchedPreset ? matchedPreset.key : "";

      drawRadarSvg(selected);
      drawPkGrowthChart(selected);
      drawPkTable(selected);
    };

    subRoot.querySelector("#selPkPreset").addEventListener("change", (e) => {
      const p = PK_PRESETS.find((x) => x.key === e.target.value);
      if (!p) return;
      pkList = p.list.filter((iso) => byIso.has(iso));
      renderPkAll();
      drawSovereignScatter();
    });
    subRoot.querySelector("#pkActiveChips").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-pkrm]");
      if (!rm || pkList.length <= 2) return;
      pkList = pkList.filter((iso) => iso !== rm.dataset.pkrm);
      renderPkAll();
      drawSovereignScatter();
    });
    subRoot.querySelector("#selAddPk").addEventListener("change", (e) => {
      const iso = e.target.value;
      e.target.value = "";
      if (!iso || pkList.includes(iso)) return;
      if (pkList.length >= 4) {
        pkList = [...pkList.slice(0, 3), iso];
        ctx.toast("最多同屏对比 4 国，已替换第 4 槽位");
      } else {
        pkList = [...pkList, iso];
      }
      renderPkAll();
      drawSovereignScatter();
    });

    drawSovereignScatter();
    renderPkAll();
    activeResizeObs = new ResizeObserver(() => {
      drawSovereignScatter();
      drawPkGrowthChart(pkList.map((iso) => byIso.get(iso)).filter(Boolean));
    });
    activeResizeObs.observe(subRoot.querySelector("#sovWrap"));
  };

  // ==================== SUBVIEW 3.5: CHINA 70-CITY MONTHLY HOUSING DB + CUMULATIVE CYCLES + 24M HEATMAP ====================
  const renderCitiesHouseSub = async () => {
    cleanupSub();
    if (!citiesHouseData) {
      subRoot.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载中国 70 城月度房价库…</p></div>`;
      try {
        citiesHouseData = await store.loadCnCitiesHouse();
      } catch {
        subRoot.innerHTML = `<div class="mv-card mv-stage-card"><h2>70 城房价数据暂未就绪</h2><p>请运行 <code>python3 scripts/build_cn_cities_house.py</code>。</p></div>`;
        return;
      }
    }
    const housingAnalytics = buildRegionalHousingAnalytics(citiesHouseData);
    const cities = housingAnalytics.enrichedCities || [];
    const byCity = new Map(cities.map((c) => [c.city, c]));
    const allDates = housingAnalytics.dates || [];
    subMeta.textContent = `来源：${citiesHouseData.source} · ${cities.length} 城 × ${allDates.length} 个月 (最新 ${citiesHouseData.latest_date})`;

    let activeMetric = "sec_yoy";
    let activeWin = "60";
    let activeTier = "ALL";
    let query = "";
    let sortKey = "sec_yoy";
    let sortDesc = true;
    let hmMetric = "sec_mom";
    let hmFilter = "CORE20";
    let selectedCities = ["北京", "上海", "广州", "深圳"].filter((x) => byCity.has(x));
    if (!selectedCities.length && cities.length) selectedCities = [cities[0].city];

    subRoot.innerHTML = renderCitiesHouseShellHtml(citiesHouseData, housingAnalytics, activeMetric, activeWin, hmMetric, hmFilter);
    const canvas = subRoot.querySelector("#cityCanvas");
    const tip = subRoot.querySelector("#cityTip");
    const chipsEl = subRoot.querySelector("#cityChips");
    const tbody = subRoot.querySelector("#cityTableBody");
    const hmHost = subRoot.querySelector("#cityHeatmapHost");

    const cumTierCanvas = subRoot.querySelector("#cityCumTierCanvas");
    const cumTierTip = subRoot.querySelector("#cityCumTierTip");
    const cumTierWrap = subRoot.querySelector("#cityCumTierChartWrap");
    const tierCanvas = subRoot.querySelector("#cityTierCanvas");
    const tierTip = subRoot.querySelector("#cityTierTip");
    const tierChartWrap = subRoot.querySelector("#cityTierChartWrap");
    const diffCanvas = subRoot.querySelector("#cityDiffCanvas");
    const diffTip = subRoot.querySelector("#cityDiffTip");
    const diffChartWrap = subRoot.querySelector("#cityDiffChartWrap");
    const tierKpisEl = subRoot.querySelector("#cityTierKpis");
    const tierLatestEl = subRoot.querySelector("#cityTierLatest");
    const tierById = new Map();
    let cityDisposed = false;

    const toggleCitySelection = (city) => {
      if (!city || !byCity.has(city)) return;
      if (selectedCities.includes(city)) {
        if (selectedCities.length > 1) selectedCities = selectedCities.filter((x) => x !== city);
      } else if (selectedCities.length >= 6) {
        selectedCities = [...selectedCities.slice(1), city];
        ctx.toast("最多同屏对比 6 个城市，已自动替换最早选中的城市");
      } else {
        selectedCities = [...selectedCities, city];
      }
      drawCityChart();
      drawCityTable();
      drawMomHeatmap();
    };

    const drawCumSubtierChart = () => {
      if (!cumTierCanvas?.isConnected || !allDates.length) return;
      const winN = activeWin === "all" ? allDates.length : Number(activeWin) || allDates.length;
      const startIdx = Math.max(0, allDates.length - winN);
      const dates = allDates.slice(startIdx);
      const specs = [
        { key: "一线", colorVar: "--mv-series-1" },
        { key: "强二线", colorVar: "--mv-series-2" },
        { key: "普通二线", colorVar: "--mv-series-4" },
        { key: "三线", colorVar: "--mv-series-3" },
      ];
      const series = specs
        .map((sp) => {
          const st = housingAnalytics.subtierSeriesByKey[sp.key];
          if (!st) return null;
          return {
            name: `${sp.key} (${st.count}城)`,
            values: st.secCumSeries.slice(startIdx),
            unit: `${housingAnalytics.baseYm}=100`,
            colorVar: sp.colorVar,
            axis: "left",
            type: "line",
            fill: false,
          };
        })
        .filter(Boolean);
      renderTimeSeriesChart(cumTierCanvas, cumTierTip, {
        dates,
        timestamps: dates.map(parseIsoDate),
        series,
        refLines: [{ value: 100, label: `基期 (${housingAnalytics.baseYm}=100)`, colorVar: "--mv-text-muted" }],
      });
    };

    const latestObservation = (entry) => {
      if (!entry) return null;
      let best = null;
      for (const [date, value] of entry.map) {
        if (!Number.isFinite(value)) continue;
        if (!best || date > best.date) best = { date, value };
      }
      return best;
    };

    const drawTierPanel = () => {
      if (cityDisposed) return;
      drawCumSubtierChart();
      const drawPanelChart = (chartCanvas, chartTip, entries, refValue, refLabel) => {
        if (!chartCanvas?.isConnected || !entries.length) return;
        const dateSet = new Set();
        for (const entry of entries) {
          for (const date of entry.map.keys()) dateSet.add(date);
        }
        const panelDates = [...dateSet].sort();
        if (!panelDates.length) return;
        const winN = activeWin === "all" ? panelDates.length : Number(activeWin) || panelDates.length;
        const startIdx = Math.max(0, panelDates.length - winN);
        const dates = panelDates.slice(startIdx);
        renderTimeSeriesChart(chartCanvas, chartTip, {
          dates,
          timestamps: dates.map(parseIsoDate),
          series: entries.map((entry) => ({
            name: entry.name,
            values: dates.map((date) => (entry.map.has(date) ? entry.map.get(date) : null)),
            unit: entry.unit,
            colorVar: entry.colorVar,
            axis: "left",
            type: "line",
            fill: false,
          })),
          refLines: [{ value: refValue, label: refLabel, colorVar: "--mv-text-muted" }],
        });
      };

      drawPanelChart(
        tierCanvas,
        tierTip,
        CITY_TIER_SERIES.filter((s) => s.panel === "tier").map((s) => tierById.get(s.id)).filter(Boolean),
        100,
        "持平基准 (100)"
      );
      drawPanelChart(
        diffCanvas,
        diffTip,
        CITY_TIER_SERIES.filter((s) => s.panel === "diff").map((s) => tierById.get(s.id)).filter(Boolean),
        50,
        "半数城市线 (50%)"
      );

      if (tierLatestEl) {
        const latestDate = [...tierById.values()]
          .map((entry) => latestObservation(entry)?.date)
          .filter(Boolean)
          .sort()
          .pop();
        tierLatestEl.textContent = latestDate ? latestDate.slice(0, 7) : "—";
      }
    };

    const renderTierKpis = () => {
      if (!tierKpisEl) return;
      const kpis = [
        { id: "cn_house_tier1_sec_yoy", label: "一线二手同比", pct: false },
        { id: "cn_house_tier2_sec_yoy", label: "二线二手同比", pct: false },
        { id: "cn_house_tier3_sec_yoy", label: "三线二手同比", pct: false },
        { id: "cn_house_70_sec_up_pct", label: "70 城二手环比上涨", pct: true },
      ];
      tierKpisEl.innerHTML = kpis
        .map((kpi) => {
          const obs = latestObservation(tierById.get(kpi.id));
          const valueText = obs ? (kpi.pct ? `${formatNum(obs.value, 1)}%` : formatNum(obs.value, 2)) : "—";
          return `<div class="mv-quad-box"><span>${kpi.label}</span><strong class="num" style="font-size:15px;margin-top:2px">${valueText}</strong></div>`;
        })
        .join("");
    };

    const loadTierPanel = async () => {
      const settled = await Promise.allSettled(CITY_TIER_SERIES.map((s) => store.loadSeries(s.id)));
      if (cityDisposed) return;
      settled.forEach((res, idx) => {
        if (res.status !== "fulfilled") return;
        const points = res.value?.points;
        if (!Array.isArray(points) || !points.length) return;
        const map = new Map();
        for (const point of points) {
          if (!Array.isArray(point) || point.length < 2) continue;
          const value = Number(point[1]);
          if (!Number.isFinite(value)) continue;
          map.set(String(point[0]).slice(0, 10), value);
        }
        if (!map.size) return;
        tierById.set(CITY_TIER_SERIES[idx].id, {
          ...CITY_TIER_SERIES[idx],
          unit: res.value?.unit || "",
          map,
        });
      });
      renderTierKpis();
      drawTierPanel();
    };

    const drawMomHeatmap = () => {
      if (!hmHost) return;
      const hm = buildCityMomHeatmap(housingAnalytics, hmMetric, hmFilter, 24);
      const heatCellStyle = (v) => {
        if (v === null || !Number.isFinite(v)) return "background:transparent;color:var(--mv-text-muted)";
        const bg = scaleHeatColor(v, -1.1, 1.1, "diverging");
        return `background:${bg};color:${contrastTextForColor(bg, "#fafaf8", "#141619")}`;
      };
      const breadthCellStyle = (pct) => {
        if (pct === null || !Number.isFinite(pct)) return "";
        const bg = scaleHeatColor(pct, 0, 100, "teal");
        return `background:${bg};color:${contrastTextForColor(bg, "#fafaf8", "#141619")}`;
      };
      const headCols = hm.cols.map((ym) => `<th class="num" style="font-size:10.5px;padding:5px 4px">${ym.slice(2)}</th>`).join("");
      const breadthCells = hm.breadthUpPct
        .map((pct) => `<td class="num" style="font-size:10.5px;padding:4px 3px;font-weight:700;${breadthCellStyle(pct)}">${pct !== null ? `${pct.toFixed(0)}%` : "—"}</td>`)
        .join("");
      const bodyRows = hm.rows
        .map((r) => {
          const isSel = selectedCities.includes(r.city);
          const cells = r.momPctVals
            .map((v) => `<td class="num" style="font-size:10.5px;padding:4px 3px;${heatCellStyle(v)}">${v === null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}`}</td>`)
            .join("");
          const streakStr = r.streak > 0 ? `+${r.streak}月` : r.streak < 0 ? `${r.streak}月` : "持平";
          return `
            <tr class="mv-clickable-row ${isSel ? "is-active" : ""}" data-hmcity="${r.city}">
              <td style="text-align:left;white-space:nowrap"><strong>${r.city}</strong> <span class="mv-muted" style="font-size:10.5px">${r.subTier}</span></td>
              <td class="num">${r.latestCum !== null ? formatNum(r.latestCum, 1) : "—"}</td>
              <td class="num ${r.drawdownPct < 0 ? "mv-cell-neg" : "mv-cell-pos"}">${r.drawdownPct !== null ? `${r.drawdownPct > 0 ? "+" : ""}${formatNum(r.drawdownPct, 1)}%` : "—"}</td>
              <td class="num">${streakStr}</td>
              ${cells}
            </tr>`;
        })
        .join("");

      hmHost.innerHTML = `
        <table class="mv-table" id="cityMomHeatmapTable" style="font-size:11.5px">
          <thead>
            <tr>
              <th style="text-align:left;min-width:96px">城市 / 能级</th>
              <th>定基</th>
              <th>距峰值</th>
              <th>连涨跌</th>
              ${headCols}
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom:2px solid var(--mv-border-strong)">
              <td style="text-align:left;white-space:nowrap"><strong>70 城上涨扩散率</strong></td>
              <td class="mv-muted">—</td>
              <td class="mv-muted">—</td>
              <td class="mv-muted">占比</td>
              ${breadthCells}
            </tr>
            ${bodyRows}
          </tbody>
        </table>`;
    };

    const tierThemeEvents = ["mv-theme-change", "mv:themechange"];
    const onTierTheme = () => {
      drawTierPanel();
      drawMomHeatmap();
    };
    tierThemeEvents.forEach((ev) => window.addEventListener(ev, onTierTheme));
    cityChartCleanup = () => {
      cityDisposed = true;
      tierThemeEvents.forEach((ev) => window.removeEventListener(ev, onTierTheme));
    };
    void loadTierPanel();

    const drawCityChart = () => {
      const mInfo = CITY_HOUSE_METRICS[activeMetric] || CITY_HOUSE_METRICS.sec_yoy;
      const winN = activeWin === "all" ? allDates.length : Number(activeWin);
      const startIdx = Math.max(0, allDates.length - winN);
      const dates = allDates.slice(startIdx);
      const timestamps = dates.map(parseIsoDate);
      const series = selectedCities.map((name, idx) => {
        const c = byCity.get(name);
        return {
          name,
          values: (c?.[mInfo.sKey] || []).slice(startIdx),
          unit: mInfo.unit,
          colorVar: CITY_SERIES_VARS[idx % CITY_SERIES_VARS.length],
          axis: "left",
          type: "line",
          fill: false,
        };
      });
      const refLbl = activeMetric.endsWith("_cum") ? `定基基期 (${housingAnalytics.baseYm}=100)` : "持平基准线 (100)";
      renderTimeSeriesChart(canvas, tip, {
        dates,
        timestamps,
        series,
        refLines: [{ value: mInfo.ref ?? 100, label: refLbl, colorVar: "--mv-text-muted" }],
      });
      chipsEl.innerHTML =
        selectedCities
          .map(
            (name, idx) =>
              `<span class="mv-badge" style="padding:4px 10px"><i class="mv-legend-dot" style="background:var(${CITY_SERIES_VARS[idx % CITY_SERIES_VARS.length]})"></i>${name}` +
              (selectedCities.length > 1 ? ` <button type="button" data-crm="${name}" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0 0 0 4px;font-weight:700" aria-label="移除${name}">×</button>` : "") +
              `</span>`
          )
          .join("") +
        `<button type="button" id="btnResetTier1" class="mv-btn mv-btn-sm">重置一线四城</button>`;
    };

    const drawCityTable = () => {
      const q = query.trim().toLowerCase();
      let list = cities.filter((c) => {
        if (activeTier !== "ALL" && c.subTier !== activeTier && c.tier !== activeTier) return false;
        if (q && !`${c.city} ${c.province} ${c.tier} ${c.subTier}`.toLowerCase().includes(q)) return false;
        return true;
      });
      list = list.toSorted((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        if (va === null || va === undefined || !Number.isFinite(va)) return 1;
        if (vb === null || vb === undefined || !Number.isFinite(vb)) return -1;
        return sortDesc ? vb - va : va - vb;
      });
      subRoot.querySelectorAll("#cityTableHead th[data-csort]").forEach((th) => {
        th.classList.toggle("sorted", th.dataset.csort === sortKey);
        const base = th.textContent.replace(/[▲▼]\s*$/, "").trim();
        th.textContent = th.dataset.csort === sortKey ? `${base} ${sortDesc ? "▼" : "▲"}` : base;
      });
      const fmtCell = (v) => {
        if (v === null || v === undefined || !Number.isFinite(v)) return `<td class="mv-muted">—</td>`;
        const cls = v > 100 ? "mv-cell-pos" : v < 100 ? "mv-cell-neg" : "";
        return `<td class="num ${cls}">${formatNum(v, 1)}</td>`;
      };
      tbody.innerHTML = list
        .map((c, idx) => {
          const isSel = selectedCities.includes(c.city);
          const dd = c.sec_drawdown_pct;
          const ddCls = Number.isFinite(dd) ? (dd < 0 ? "mv-cell-neg" : "mv-cell-pos") : "";
          const st = c.sec_streak || 0;
          const stCls = st > 0 ? "mv-cell-pos" : st < 0 ? "mv-cell-neg" : "mv-muted";
          const stText = st > 0 ? `+${st}月` : st < 0 ? `${st}月` : "0月";
          return `<tr class="mv-clickable-row ${isSel ? "is-active" : ""}" data-city="${c.city}">
            <td class="mv-muted">${idx + 1}</td>
            <td style="text-align:left"><strong>${c.city}</strong></td>
            <td>${c.province}</td>
            <td><span class="mv-badge">${c.subTier}</span></td>
            ${fmtCell(c.new_yoy)}${fmtCell(c.new_mom)}${fmtCell(c.sec_yoy)}${fmtCell(c.sec_mom)}
            <td class="num"><strong>${c.sec_cum_latest !== null ? formatNum(c.sec_cum_latest, 1) : "—"}</strong></td>
            <td class="num ${ddCls}" title="历史峰值 ${c.sec_peak_date} (${c.sec_peak_index})">${Number.isFinite(dd) ? `${dd > 0 ? "+" : ""}${formatNum(dd, 1)}%` : "—"}</td>
            <td class="num ${stCls}">${stText}</td>
          </tr>`;
        })
        .join("");
    };

    subRoot.querySelector("#cityMetricSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cm]");
      if (!b) return;
      activeMetric = b.dataset.cm;
      subRoot.querySelectorAll("#cityMetricSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawCityChart();
    });
    subRoot.querySelector("#cityWinSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cw]");
      if (!b) return;
      activeWin = b.dataset.cw;
      subRoot.querySelectorAll("#cityWinSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawCityChart();
      drawTierPanel();
    });
    subRoot.querySelector("#cityHmMetricSeg")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-hmm]");
      if (!b) return;
      hmMetric = b.dataset.hmm;
      subRoot.querySelectorAll("#cityHmMetricSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawMomHeatmap();
    });
    subRoot.querySelector("#cityHmTierSeg")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-hmt]");
      if (!b) return;
      hmFilter = b.dataset.hmt;
      subRoot.querySelectorAll("#cityHmTierSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      drawMomHeatmap();
    });
    hmHost?.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-hmcity]");
      if (!tr) return;
      toggleCitySelection(tr.dataset.hmcity);
    });
    subRoot.querySelector("#cityTierSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-ct]");
      if (!b) return;
      activeTier = b.dataset.ct;
      subRoot.querySelectorAll("#cityTierSeg .mv-utab").forEach((x) => x.classList.toggle("active", x === b));
      requestAnimationFrame(() => syncGlidersIn(subRoot));
      drawCityTable();
    });
    subRoot.querySelector("#citySearch").addEventListener("input", (e) => { query = e.target.value; drawCityTable(); });
    subRoot.querySelector("#btnExportCityCsv").addEventListener("click", () => exportCitiesHouseCsv(citiesHouseData, housingAnalytics, ctx.toast));
    subRoot.querySelector("#cityTableHead").addEventListener("click", (e) => {
      const th = e.target.closest("th[data-csort]");
      if (!th) return;
      if (sortKey === th.dataset.csort) sortDesc = !sortDesc;
      else { sortKey = th.dataset.csort; sortDesc = true; }
      drawCityTable();
    });
    chipsEl.addEventListener("click", (e) => {
      if (e.target.closest("#btnResetTier1")) {
        selectedCities = ["北京", "上海", "广州", "深圳"].filter((x) => byCity.has(x));
        drawCityChart(); drawCityTable(); drawMomHeatmap(); return;
      }
      const rm = e.target.closest("[data-crm]");
      if (!rm || selectedCities.length <= 1) return;
      selectedCities = selectedCities.filter((x) => x !== rm.dataset.crm);
      drawCityChart(); drawCityTable(); drawMomHeatmap();
    });
    tbody.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-city]");
      if (!tr) return;
      toggleCitySelection(tr.dataset.city);
    });
    drawCityChart();
    drawCumSubtierChart();
    drawMomHeatmap();
    drawCityTable();
    activeResizeObs = new ResizeObserver(() => {
      drawCityChart();
      drawTierPanel();
    });
    activeResizeObs.observe(subRoot.querySelector("#cityChartWrap"));
    if (cumTierWrap) activeResizeObs.observe(cumTierWrap);
    if (tierChartWrap) activeResizeObs.observe(tierChartWrap);
    if (diffChartWrap) activeResizeObs.observe(diffChartWrap);
  };

  const renderActiveSub = async (animate = false) => {
    container.querySelectorAll("#globalSubSeg .mv-vnav-btn").forEach((b) => b.classList.toggle("active", b.dataset.sub === subTab));
    const curMod = GLOBAL_MODULES.find((m) => m.key === subTab) || GLOBAL_MODULES[0];
    const titleEl = container.querySelector("#globalStageTitle");
    if (titleEl) titleEl.textContent = curMod.label;
    requestAnimationFrame(() => syncGlidersIn(globalShell));

    if (subTab === "matrix") await renderMatrixSub();
    else if (subTab === "race") await renderRaceSub();
    else if (subTab === "sovereign") await renderSovereignPkSub();
    else if (subTab === "cities") await renderCitiesHouseSub();
    else await renderProvincesSub();

    requestAnimationFrame(() => syncGlidersIn(subRoot));
    if (animate) animateStageSwap(subRoot);
  };

  container.querySelector("#globalSubSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sub]");
    if (!btn || btn.dataset.sub === subTab) return;
    subTab = btn.dataset.sub;
    syncUrlState({ view: "global", subtab: subTab, iso3: "", prov: "" }, true);
    renderActiveSub(true);
  });

  subRoot.addEventListener("click", (e) => {
    if (e.target.closest(".mv-seg-btn")) requestAnimationFrame(() => syncGlidersIn(subRoot));
  });

  const onTheme = () => {
    if (subTab === "provinces" || subTab === "race" || subTab === "matrix" || subTab === "sovereign" || subTab === "cities") renderActiveSub();
  };
  container.querySelector("#btnGlobalBasics")?.addEventListener("click", () => ctx.openKnowledge("global_basics"));
  window.addEventListener("mv-theme-change", onTheme);

  renderActiveSub();

  return {
    focusSearch: () => subRoot.querySelector("#wbSearch")?.focus(),
    getKnowledgeKey: () => "global_basics",
    destroy: () => {
      cleanupSub();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
