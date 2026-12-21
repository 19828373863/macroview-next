/**
 * View: B3 Global CFTC Institutional Positioning & Inventory Cycle Desk.
 *
 * 01 CFTC 机构筹码分位热力矩阵 - cross-asset managed money / leveraged funds net
 *    positioning, weekly change, % of open interest and trailing 5Y percentile.
 * 02 联动双轴主图 - selected contract net positioning against spot price or the
 *    opposite reporting cohort (commercial hedgers / asset managers).
 * 03 美国产业链库存周期 - total / manufacturing / wholesale / retail inventory-to-
 *    sales ratios with business inventory YoY on the right axis.
 *
 * Data-only presentation: no directional verdicts, no external links, no emoji.
 */
import { computeRangeCutoff, formatNum, parseIsoDate } from "../analytics.js";
import {
  contrastTextForColor,
  cssVar,
  getSeriesPalette,
  renderTimeSeriesChart,
  scaleHeatColor,
} from "../charts.js";
import { store } from "../store.js";

const DAY_MS = 86400000;

const CATEGORIES = [
  { key: "all", label: "全部" },
  { key: "commodity", label: "大宗商品" },
  { key: "financial", label: "股指与美债" },
  { key: "fx", label: "主要外汇" },
];

const ASSETS = [
  {
    key: "gold",
    label: "黄金",
    code: "GOLD",
    category: "commodity",
    net: "cot_gold_mm_net",
    pct: "cot_gold_mm_pct_oi",
    prod: "cot_gold_prod_net",
    spot: "global_gold",
  },
  {
    key: "silver",
    label: "白银",
    code: "SILVER",
    category: "commodity",
    net: "cot_silver_mm_net",
    pct: "cot_silver_mm_pct_oi",
    prod: null,
    spot: null,
  },
  {
    key: "copper",
    label: "铜",
    code: "COPPER",
    category: "commodity",
    net: "cot_copper_mm_net",
    pct: "cot_copper_mm_pct_oi",
    prod: "cot_copper_prod_net",
    spot: "global_copper",
  },
  {
    key: "wti",
    label: "WTI 原油",
    code: "WTI",
    category: "commodity",
    net: "cot_wti_mm_net",
    pct: "cot_wti_mm_pct_oi",
    prod: "cot_wti_prod_net",
    spot: "us_wti_crude",
  },
  {
    key: "natgas",
    label: "天然气",
    code: "NATGAS",
    category: "commodity",
    net: "cot_natgas_mm_net",
    pct: null,
    prod: null,
    spot: null,
  },
  {
    key: "corn",
    label: "玉米",
    code: "CORN",
    category: "commodity",
    net: "cot_corn_mm_net",
    pct: null,
    prod: null,
    spot: null,
  },
  {
    key: "soybean",
    label: "大豆",
    code: "SOYBEAN",
    category: "commodity",
    net: "cot_soybean_mm_net",
    pct: null,
    prod: null,
    spot: null,
  },
  {
    key: "wheat",
    label: "小麦",
    code: "WHEAT",
    category: "commodity",
    net: "cot_wheat_mm_net",
    pct: null,
    prod: null,
    spot: null,
  },
  {
    key: "sp500",
    label: "标普 500",
    code: "SP500",
    category: "financial",
    net: "cot_sp500_lev_net",
    pct: "cot_sp500_lev_pct_oi",
    am: "cot_sp500_am_net",
    spot: "us_sp500",
  },
  {
    key: "nasdaq",
    label: "纳指 100",
    code: "NASDAQ",
    category: "financial",
    net: "cot_nasdaq_lev_net",
    pct: null,
    am: "cot_nasdaq_am_net",
    spot: null,
  },
  {
    key: "ust10y",
    label: "美债 10Y",
    code: "UST10Y",
    category: "financial",
    net: "cot_ust10y_lev_net",
    pct: null,
    am: "cot_ust10y_am_net",
    spot: "us_10y_yield",
  },
  {
    key: "ust2y",
    label: "美债 2Y",
    code: "UST2Y",
    category: "financial",
    net: "cot_ust2y_lev_net",
    pct: null,
    am: "cot_ust2y_am_net",
    spot: "us_2y_yield",
  },
  {
    key: "eur",
    label: "欧元",
    code: "EUR",
    category: "fx",
    net: "cot_eur_lev_net",
    pct: null,
    spot: null,
  },
  {
    key: "jpy",
    label: "日元",
    code: "JPY",
    category: "fx",
    net: "cot_jpy_lev_net",
    pct: null,
    spot: null,
  },
  {
    key: "gbp",
    label: "英镑",
    code: "GBP",
    category: "fx",
    net: "cot_gbp_lev_net",
    pct: null,
    spot: null,
  },
  {
    key: "aud",
    label: "澳元",
    code: "AUD",
    category: "fx",
    net: "cot_aud_lev_net",
    pct: null,
    spot: null,
  },
  {
    key: "chf",
    label: "瑞郎",
    code: "CHF",
    category: "fx",
    net: "cot_chf_lev_net",
    pct: null,
    spot: null,
  },
  {
    key: "cad",
    label: "加元",
    code: "CAD",
    category: "fx",
    net: "cot_cad_lev_net",
    pct: null,
    spot: null,
  },
];

const PAIR_RANGES = ["1Y", "3Y", "5Y", "MAX"];

const INVENTORY_SERIES = [
  { id: "us_inv_sales_ratio", label: "全企业库销比", axis: "left", unit: "倍" },
  { id: "us_mfg_inv_sales", label: "制造业库销比", axis: "left", unit: "倍" },
  { id: "us_wholesale_inv_sales", label: "批发商库销比", axis: "left", unit: "倍" },
  { id: "us_retail_inv_sales", label: "零售商库销比", axis: "left", unit: "倍" },
  { id: "us_bus_inv_yoy", label: "企业库存同比", axis: "right", unit: "%" },
];

const INV_RANGES = ["5Y", "10Y", "MAX"];

const FREQ_TEXT = { D: "日频", W: "周频", M: "月频", Q: "季频", Y: "年频" };
const MAX_STALE_DAYS = { D: 7, W: 21, M: 62, Q: 140, Y: 500 };

function findAsset(key) {
  return ASSETS.find((asset) => asset.key === key) || ASSETS[0];
}

function numField(meta, field) {
  const raw = meta?.[field];
  if (raw === null || raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function fmtSigned(value, decimals = 0, suffix = "") {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${formatNum(value, decimals)}${suffix}`;
}

function fmtValue(value, unit) {
  if (value === null || !Number.isFinite(value)) return "—";
  if (unit === "张") return formatNum(value, 0);
  if (unit === "%") return `${formatNum(value, 2)}%`;
  return formatNum(value, 2);
}

function overlaySpec(asset) {
  if (asset.spot) return { id: asset.spot, role: "现货 / 价格", short: "现货" };
  if (asset.prod) return { id: asset.prod, role: "商业套保盘", short: "商业" };
  if (asset.am) return { id: asset.am, role: "资管机构", short: "资管" };
  return null;
}

function counterpartySpec(asset) {
  if (asset.prod) return { id: asset.prod, label: "商业" };
  if (asset.am) return { id: asset.am, label: "资管" };
  return null;
}

function pointsOf(series) {
  const raw = series && Array.isArray(series.points) ? series.points : [];
  const points = [];
  for (const point of raw) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const date = String(point[0] || "").slice(0, 10);
    const value = Number(point[1]);
    if (!date || !Number.isFinite(value)) continue;
    points.push([date, value]);
  }
  points.sort((a, b) => parseIsoDate(a[0]) - parseIsoDate(b[0]));
  return points;
}

function windowPoints(points, range) {
  if (!points.length) return [];
  const latest = points[points.length - 1][0];
  const cutoff = computeRangeCutoff(latest, range);
  return cutoff ? points.filter((point) => point[0] >= cutoff) : points;
}

function locfValues(points, dates, freq) {
  const values = new Array(dates.length).fill(null);
  if (!points.length || !dates.length) return values;
  const staleMs = (MAX_STALE_DAYS[freq] || 62) * DAY_MS;
  const firstTs = parseIsoDate(points[0][0]);
  const lastTs = parseIsoDate(points[points.length - 1][0]);
  let cursor = 0;
  let last = null;
  for (let i = 0; i < dates.length; i += 1) {
    const ts = parseIsoDate(dates[i]);
    if (ts < firstTs || ts > lastTs + staleMs) {
      values[i] = null;
      continue;
    }
    while (cursor < points.length && parseIsoDate(points[cursor][0]) <= ts) {
      last = points[cursor][1];
      cursor += 1;
    }
    values[i] = last;
  }
  return values;
}

function buildPairWindow(netSeries, overlaySeries, range) {
  const netPoints = windowPoints(pointsOf(netSeries), range);
  if (!netPoints.length) {
    return { dates: [], timestamps: [], net: [], overlay: null };
  }
  const dates = netPoints.map((point) => point[0]);
  const overlayPoints = pointsOf(overlaySeries);
  const overlay = overlayPoints.length
    ? locfValues(overlayPoints, dates, overlaySeries?.freq || "M")
    : null;
  return {
    dates,
    timestamps: dates.map(parseIsoDate),
    net: netPoints.map((point) => point[1]),
    overlay,
  };
}

function buildInventoryWindow(seriesList, range) {
  const pointSets = seriesList.map((series) => pointsOf(series));
  let latest = "";
  for (const points of pointSets) {
    const date = points.length ? points[points.length - 1][0] : "";
    if (date && date > latest) latest = date;
  }
  if (!latest) {
    return { dates: [], timestamps: [], values: pointSets.map(() => []) };
  }
  const cutoff = computeRangeCutoff(latest, range);
  const dateSet = new Set();
  for (const points of pointSets) {
    for (const point of points) {
      if (!cutoff || point[0] >= cutoff) dateSet.add(point[0]);
    }
  }
  const dates = [...dateSet].sort((a, b) => parseIsoDate(a) - parseIsoDate(b));
  const values = pointSets.map((points, index) =>
    locfValues(points, dates, seriesList[index]?.freq || "M")
  );
  return { dates, timestamps: dates.map(parseIsoDate), values };
}

function heatCellHtml(percentile) {
  if (percentile === null || !Number.isFinite(percentile)) {
    return `<span class="mv-muted mono">—</span>`;
  }
  const background = scaleHeatColor(percentile, 0, 100);
  const foreground = contrastTextForColor(background, "#fafaf8", "#101318");
  const label = `P${formatNum(percentile, 1)}`;
  return `<span class="num mono" title="近 5 年历史分位 ${label}" style="display:inline-block;min-width:58px;padding:3px 7px;border-radius:4px;background:${background};color:${foreground};font-weight:700;text-align:center">${label}</span>`;
}

function buildPairHref(asset, range) {
  return `?view=explorer&id=${encodeURIComponent(asset.net)}&range=${encodeURIComponent(range)}#explorer`;
}

/**
 * Mount the B3 CFTC positioning and inventory cycle desk.
 * @param {HTMLElement} root
 * @param {{navigate?: Function, toast?: Function}} ctx
 * @param {(el: Element, fn: Function) => (void | Function | {disconnect?: Function})} [addObserver]
 */
export async function mountCotDesk(root, ctx, addObserver) {
  if (!root) return null;

  let manifest = null;
  try {
    manifest = await store.loadManifest();
  } catch {
    root.innerHTML = `
      <section class="mv-card">
        <h2 class="mv-section-title" style="margin-top:0">CFTC 机构筹码与库存周期工作台</h2>
        <p class="mv-muted" style="margin-top:8px">指标清单加载失败，请确认本地静态服务与 <code>data/manifest.json</code> 可用。</p>
      </section>
    `;
    return { destroy() {} };
  }

  const metaById = new Map((manifest.indicators || []).map((indicator) => [indicator.id, indicator]));
  const metaOf = (id) => (id ? metaById.get(id) || store.getIndicatorMeta(id) : null);
  const seriesCache = new Map();
  const loadSeriesCached = (id) => {
    if (!id) return Promise.resolve(null);
    if (!seriesCache.has(id)) {
      seriesCache.set(id, store.loadSeries(id).catch(() => null));
    }
    return seriesCache.get(id);
  };

  let activeCategory = "all";
  let selectedKey = "gold";
  let pairRange = "5Y";
  let invRange = "5Y";
  let pairToken = 0;
  let destroyed = false;
  let lastPair = null;
  let inventoryRaw = null;
  let cleanupObservers = () => {};

  root.innerHTML = `
    <div class="mv-fade-in" style="display:grid;gap:14px">
      <section class="mv-card" id="cotMatrixCard" style="padding:16px 18px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">B3 · CFTC POSITIONING &amp; INVENTORY CYCLE</div>
            <h2 class="mv-section-title" style="margin:3px 0 0">01  CFTC 机构筹码分位热力矩阵</h2>
          </div>
          <div id="cotCatSeg" class="mv-seg" role="tablist" aria-label="品种类别筛选">
            ${CATEGORIES.map(
              (category, index) =>
                `<button type="button" class="mv-seg-btn ${index === 0 ? "active" : ""}" data-cot-cat="${category.key}" role="tab" aria-selected="${index === 0}">${category.label}</button>`
            ).join("")}
          </div>
        </div>
        <p class="mv-muted" style="margin:8px 0 12px;line-height:1.6">管理基金（大宗商品）与杠杆基金（股指 / 美债 / 外汇）净持仓，叠加近 5 年历史分位与对手盘净头寸；点击任意品种行联动下方 02 主图。</p>
        <div class="mv-table-scroll" style="max-height:540px">
          <table class="mv-table" aria-label="CFTC 机构筹码分位矩阵">
            <thead>
              <tr>
                <th>品种</th>
                <th>最新净持仓 (张)</th>
                <th>较上周变动</th>
                <th>占 OI 比例 (%)</th>
                <th>近 5 年历史分位 (%)</th>
                <th>资管/商业对手盘净持仓 (张)</th>
              </tr>
            </thead>
            <tbody id="cotMatrixBody"></tbody>
          </table>
        </div>
        <div id="cotMatrixFoot" class="mv-muted mono" style="margin-top:9px;font-size:0.68rem;line-height:1.7"></div>
      </section>

      <section class="mv-card" id="cotPairCard" style="padding:16px 18px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">02 · LINKED DUAL-AXIS OVERLAY</div>
            <h2 class="mv-section-title" style="margin:3px 0 0">02  机构净持仓 vs 现货 / 对手盘 双轴对照图</h2>
            <div id="cotPairMeta" class="mv-muted" style="margin-top:5px;line-height:1.7"></div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div id="cotPairRangeSeg" class="mv-seg" role="group" aria-label="主图时间窗口">
              ${PAIR_RANGES.map(
                (range) =>
                  `<button type="button" class="mv-seg-btn ${range === pairRange ? "active" : ""}" data-cot-pair-range="${range}">${range}</button>`
              ).join("")}
            </div>
            <a id="cotJumpExplorer" class="mv-btn mv-btn-sm" href="#explorer" title="在 Explorer 中打开当前品种净持仓">打开 #explorer</a>
          </div>
        </div>
        <div id="cotPairLegend" class="mv-chart-legend" style="margin-top:10px"></div>
        <div id="cotPairWrap" style="position:relative;height:300px">
          <canvas id="cotPairCanvas" style="display:block;width:100%;height:100%"></canvas>
          <div id="cotPairTip" class="mv-tooltip hidden"></div>
        </div>
        <div id="cotPairFoot" class="mv-muted mono" style="margin-top:8px;font-size:0.68rem;line-height:1.7"></div>
      </section>

      <section class="mv-card" id="cotInvCard" style="padding:16px 18px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">03 · US INVENTORY CYCLE</div>
            <h2 class="mv-section-title" style="margin:3px 0 0">03  美国产业链库存周期监控面板</h2>
            <div class="mv-muted" style="margin-top:5px;line-height:1.7">全企业、制造业、批发商、零售商库销比（左轴，倍）与企业库存同比（右轴，%）的多线对照。</div>
          </div>
          <div id="cotInvRangeSeg" class="mv-seg" role="group" aria-label="库存周期时间窗口">
            ${INV_RANGES.map(
              (range) =>
                `<button type="button" class="mv-seg-btn ${range === invRange ? "active" : ""}" data-cot-inv-range="${range}">${range}</button>`
            ).join("")}
          </div>
        </div>
        <div id="cotInvSummary" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:1px;background:var(--mv-border);border:1px solid var(--mv-border);margin-top:12px"></div>
        <div id="cotInvLegend" class="mv-chart-legend" style="margin-top:10px"></div>
        <div id="cotInvWrap" style="position:relative;height:260px">
          <canvas id="cotInvCanvas" style="display:block;width:100%;height:100%"></canvas>
          <div id="cotInvTip" class="mv-tooltip hidden"></div>
        </div>
        <div id="cotInvFoot" class="mv-muted mono" style="margin-top:8px;font-size:0.68rem;line-height:1.7"></div>
      </section>
    </div>
  `;

  const matrixBody = root.querySelector("#cotMatrixBody");
  const matrixFoot = root.querySelector("#cotMatrixFoot");
  const pairMetaEl = root.querySelector("#cotPairMeta");
  const pairLegendEl = root.querySelector("#cotPairLegend");
  const pairFootEl = root.querySelector("#cotPairFoot");
  const pairWrap = root.querySelector("#cotPairWrap");
  const pairCanvas = root.querySelector("#cotPairCanvas");
  const pairTip = root.querySelector("#cotPairTip");
  const jumpExplorer = root.querySelector("#cotJumpExplorer");
  const invSummaryEl = root.querySelector("#cotInvSummary");
  const invLegendEl = root.querySelector("#cotInvLegend");
  const invFootEl = root.querySelector("#cotInvFoot");
  const invWrap = root.querySelector("#cotInvWrap");
  const invCanvas = root.querySelector("#cotInvCanvas");
  const invTip = root.querySelector("#cotInvTip");

  const renderMatrix = () => {
    const assets = ASSETS.filter((asset) => activeCategory === "all" || asset.category === activeCategory);
    const highCount = assets.filter((asset) => {
      const value = numField(metaOf(asset.net), "percentile_5y");
      return value !== null && value >= 95;
    }).length;
    const lowCount = assets.filter((asset) => {
      const value = numField(metaOf(asset.net), "percentile_5y");
      return value !== null && value <= 5;
    }).length;

    matrixBody.innerHTML = assets
      .map((asset) => {
        const netMeta = metaOf(asset.net);
        const pctMeta = metaOf(asset.pct);
        const cpSpec = counterpartySpec(asset);
        const cpMeta = cpSpec ? metaOf(cpSpec.id) : null;
        const latest = numField(netMeta, "latest_value");
        const previous = numField(netMeta, "prev_value");
        const change =
          numField(netMeta, "chg") ?? (latest !== null && previous !== null ? latest - previous : null);
        const pctValue = numField(pctMeta, "latest_value");
        const percentile = numField(netMeta, "percentile_5y");
        const cpValue = numField(cpMeta, "latest_value");
        const selected = asset.key === selectedKey;
        const changeColor =
          change === null ? "var(--mv-text-muted)" : change > 0 ? "var(--mv-up)" : change < 0 ? "var(--mv-down)" : "var(--mv-text-muted)";
        return `
          <tr data-cot-key="${asset.key}" tabindex="0" role="button" aria-pressed="${selected}" aria-selected="${selected}" class="${selected ? "is-active" : ""}" title="点击联动 02 主图">
            <td>
              <div style="display:flex;align-items:baseline;gap:7px;flex-wrap:wrap">
                <strong style="font-size:0.82rem">${asset.label}</strong>
                <span class="mv-muted mono" style="font-size:0.66rem">${asset.code}</span>
              </div>
              <div class="mv-muted mono" style="font-size:0.64rem;margin-top:2px">${netMeta?.latest_date || "—"} · ${FREQ_TEXT[netMeta?.freq] || "周频"}</div>
            </td>
            <td class="num" style="font-weight:650">${fmtValue(latest, "张")}</td>
            <td class="num" style="color:${changeColor};font-weight:650">${fmtSigned(change, 0)}</td>
            <td class="num">${pctValue === null ? `<span class="mv-muted">—</span>` : `${formatNum(pctValue, 2)}%`}</td>
            <td>${heatCellHtml(percentile)}</td>
            <td class="num">${
              cpSpec && cpValue !== null
                ? `<span class="mv-muted" style="font-size:0.64rem;margin-right:4px">${cpSpec.label}</span>${formatNum(cpValue, 0)}`
                : `<span class="mv-muted">—</span>`
            }</td>
          </tr>
        `;
      })
      .join("");

    const latestDate =
      assets
        .map((asset) => metaOf(asset.net)?.latest_date || "")
        .filter(Boolean)
        .sort()
        .pop() || "—";
    matrixFoot.textContent = `${assets.length} 个品种 · 数据截至 ${latestDate} · 近 5 年历史分位 P 值基于周频样本 · 分位 ≥ P95：${highCount} 个 · 分位 ≤ P5：${lowCount} 个 · P95 / P5 为统计参考位`;
  };

  const renderPairMeta = (asset) => {
    const netMeta = metaOf(asset.net);
    const latest = numField(netMeta, "latest_value");
    const percentile = numField(netMeta, "percentile_5y");
    const pieces = [
      `<strong style="color:var(--mv-text)">${asset.label}</strong>`,
      `<span class="mono">${asset.code}</span>`,
      `${netMeta?.name || "管理基金 / 杠杆基金净持仓"}`,
      `最新 ${netMeta?.latest_date || "—"}`,
      `${fmtValue(latest, "张")} 张`,
      percentile === null ? "近 5 年历史分位 —" : `近 5 年历史分位 P${formatNum(percentile, 1)}`,
    ];
    pairMetaEl.innerHTML = pieces.join(` <span class="mv-muted">·</span> `);
  };

  const renderPairLegend = (asset, data, netMeta, overlayMeta, spec, palette) => {
    const items = [
      `<span><i class="mv-legend-dot" style="background:${palette[0]}"></i>${netMeta?.name || `${asset.label} 净持仓`} (左轴 · 张)</span>`,
    ];
    if (spec && data.overlay) {
      items.push(
        `<span><i class="mv-legend-dot" style="background:${palette[1]}"></i>${overlayMeta?.name || spec.role} (右轴${overlayMeta?.unit ? ` · ${overlayMeta.unit}` : ""})</span>`
      );
    } else {
      items.push(`<span class="mv-muted">该品种暂无现货或对手盘对照序列，单轴展示净持仓</span>`);
    }
    const countLabel = data.dates.length ? `${data.dates.length} 个周频截面` : "当前窗口暂无样本";
    pairLegendEl.innerHTML = `<div class="mv-legend-items">${items.join("")}</div><span class="mv-muted mono">${countLabel}</span>`;
  };

  const drawPairChart = () => {
    if (!lastPair) return;
    const { asset, data, netMeta, overlayMeta, spec } = lastPair;
    const palette = getSeriesPalette();
    const series = [
      {
        name: netMeta?.name || `${asset.label} 净持仓`,
        values: data.net,
        unit: "张",
        color: palette[0],
        axis: "left",
        type: "bar",
      },
    ];
    if (spec && data.overlay) {
      series.push({
        name: overlayMeta?.name || spec.role,
        values: data.overlay,
        unit: overlayMeta?.unit || "",
        color: palette[1],
        axis: "right",
        type: "line",
        fill: false,
      });
    }

    renderPairLegend(asset, data, netMeta, overlayMeta, spec, palette);
    renderTimeSeriesChart(pairCanvas, pairTip, {
      dates: data.dates,
      timestamps: data.timestamps,
      series,
      refLines: [{ value: 0, label: "零轴 (0 张)", colorVar: "--mv-text-muted" }],
      showRecessions: false,
      showPriceTag: true,
    });

    if (!data.dates.length) {
      pairFootEl.textContent = "当前时间窗口内暂无可绘制持仓序列。";
      return;
    }
    const overlayText = spec && data.overlay
      ? `叠加 ${overlayMeta?.name || spec.role}（${overlayMeta?.freq ? FREQ_TEXT[overlayMeta.freq] || overlayMeta.freq : "发布频率"}，按发布日期前值对齐）`
      : "无现货或对手盘对照序列";
    pairFootEl.textContent = `样本 ${data.dates[0]} ~ ${data.dates[data.dates.length - 1]} · ${data.dates.length} 个周频截面 · ${overlayText} · 来源：CFTC / FRED`;
  };

  const loadPair = async () => {
    const asset = findAsset(selectedKey);
    const spec = overlaySpec(asset);
    const token = (pairToken += 1);
    renderPairMeta(asset);
    jumpExplorer.href = buildPairHref(asset, pairRange);
    jumpExplorer.title = `在 Explorer 中打开 ${asset.label} 净持仓`;
    pairFootEl.textContent = "正在加载选定品种的 CFTC 持仓与对照序列…";

    try {
      const [netSeries, overlaySeries] = await Promise.all([
        loadSeriesCached(asset.net),
        spec ? loadSeriesCached(spec.id) : Promise.resolve(null),
      ]);
      if (destroyed || token !== pairToken) return;
      const data = buildPairWindow(netSeries, overlaySeries, pairRange);
      lastPair = {
        asset,
        data,
        netMeta: metaOf(asset.net),
        overlayMeta: spec ? metaOf(spec.id) : null,
        spec,
      };
      drawPairChart();
    } catch {
      if (destroyed || token !== pairToken) return;
      pairFootEl.textContent = "选定品种的序列加载失败，请稍后重试。";
    }
  };

  const renderInventorySummary = () => {
    const palette = getSeriesPalette();
    invSummaryEl.innerHTML = INVENTORY_SERIES.map((definition, index) => {
      const meta = metaOf(definition.id);
      const value = numField(meta, "latest_value");
      const change = numField(meta, "chg");
      return `
        <div style="background:var(--mv-surface);padding:8px 10px">
          <div class="mv-muted" style="font-size:0.68rem;line-height:1.4"><i class="mv-legend-dot" style="background:${palette[index]}"></i>${definition.label}</div>
          <div class="num" style="font-size:1.02rem;font-weight:700;margin-top:4px;color:var(--mv-text)">${fmtValue(value, meta?.unit || definition.unit)}</div>
          <div class="mv-muted mono" style="font-size:0.64rem;margin-top:3px">较上月 ${fmtSigned(change, 2)} · ${meta?.latest_date || "—"}</div>
        </div>
      `;
    }).join("");
  };

  const renderInventoryLegend = (data, palette) => {
    const items = INVENTORY_SERIES.map(
      (definition, index) =>
        `<span><i class="mv-legend-dot" style="background:${palette[index]}"></i>${definition.label} (${definition.axis === "right" ? "右轴" : "左轴"}${definition.unit ? ` · ${definition.unit}` : ""})</span>`
    );
    const countLabel = data.dates.length ? `${data.dates.length} 个月度截面` : "当前窗口暂无样本";
    invLegendEl.innerHTML = `<div class="mv-legend-items">${items.join("")}</div><span class="mv-muted mono">${countLabel}</span>`;
  };

  const drawInventory = () => {
    if (!inventoryRaw) return;
    const data = buildInventoryWindow(inventoryRaw, invRange);
    const palette = getSeriesPalette();
    const series = INVENTORY_SERIES.map((definition, index) => {
      const meta = metaOf(definition.id);
      return {
        name: `${definition.label}${definition.axis === "right" ? " (右轴)" : ""}`,
        values: data.values[index] || [],
        unit: meta?.unit || definition.unit,
        color: palette[index],
        axis: definition.axis,
        type: "line",
        fill: false,
      };
    });

    renderInventorySummary();
    renderInventoryLegend(data, palette);
    renderTimeSeriesChart(invCanvas, invTip, {
      dates: data.dates,
      timestamps: data.timestamps,
      series,
      showRecessions: false,
      showPriceTag: true,
    });

    if (!data.dates.length) {
      invFootEl.textContent = "当前时间窗口内暂无可绘制库存周期序列。";
      return;
    }
    invFootEl.textContent = `样本 ${data.dates[0]} ~ ${data.dates[data.dates.length - 1]} · ${data.dates.length} 个月度截面 · 左轴：库销比 (倍) · 右轴：企业库存同比 (%) · 来源：U.S. Census Bureau / FRED`;
  };

  const loadInventory = async () => {
    invFootEl.textContent = "正在加载美国库销比与企业库存同比序列…";
    try {
      const loaded = await Promise.all(INVENTORY_SERIES.map((definition) => loadSeriesCached(definition.id)));
      if (destroyed) return;
      inventoryRaw = loaded;
      drawInventory();
    } catch {
      if (destroyed) return;
      invFootEl.textContent = "库存周期序列加载失败，请稍后重试。";
    }
  };

  const selectAsset = (key) => {
    if (!ASSETS.some((asset) => asset.key === key) || key === selectedKey) return;
    selectedKey = key;
    renderMatrix();
    loadPair();
  };

  root.querySelector("#cotCatSeg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-cot-cat]");
    if (!button) return;
    activeCategory = button.dataset.cotCat;
    root.querySelectorAll("#cotCatSeg .mv-seg-btn").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    renderMatrix();
  });

  matrixBody.addEventListener("click", (event) => {
    const row = event.target.closest("[data-cot-key]");
    if (row) selectAsset(row.dataset.cotKey);
  });

  matrixBody.addEventListener("keydown", (event) => {
    const row = event.target.closest("[data-cot-key]");
    if (!row) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectAsset(row.dataset.cotKey);
    }
  });

  root.querySelector("#cotPairRangeSeg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-cot-pair-range]");
    if (!button || button.dataset.cotPairRange === pairRange) return;
    pairRange = button.dataset.cotPairRange;
    root.querySelectorAll("#cotPairRangeSeg .mv-seg-btn").forEach((item) => {
      item.classList.toggle("active", item === button);
    });
    loadPair();
  });

  root.querySelector("#cotInvRangeSeg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-cot-inv-range]");
    if (!button || button.dataset.cotInvRange === invRange) return;
    invRange = button.dataset.cotInvRange;
    root.querySelectorAll("#cotInvRangeSeg .mv-seg-btn").forEach((item) => {
      item.classList.toggle("active", item === button);
    });
    drawInventory();
  });

  jumpExplorer.addEventListener("click", (event) => {
    if (!ctx || typeof ctx.navigate !== "function") return;
    event.preventDefault();
    const asset = findAsset(selectedKey);
    const spec = overlaySpec(asset);
    const patch = { id: asset.net, range: pairRange };
    if (spec) {
      patch.cmp = spec.id;
      patch.mode = "dual";
    }
    ctx.navigate("explorer", patch);
  });

  const bindObservers = () => {
    const disposers = [];
    const register = (element, redraw) => {
      if (!element) return;
      if (typeof addObserver === "function") {
        try {
          const handle = addObserver(element, redraw);
          if (typeof handle === "function") {
            disposers.push(handle);
          } else if (handle && typeof handle.disconnect === "function") {
            disposers.push(() => handle.disconnect());
          }
          return;
        } catch {
          // Fall through to the local ResizeObserver adapter below.
        }
      }
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => requestAnimationFrame(redraw));
      observer.observe(element);
      disposers.push(() => observer.disconnect());
    };

    register(pairWrap, drawPairChart);
    register(invWrap, drawInventory);

    // ResizeObserver above is delegated to addObserver when supplied; theme changes
    // are registered on the same module lifecycle so both redraw paths retire together.
    const onThemeChange = () => {
      renderMatrix();
      drawPairChart();
      drawInventory();
    };
    window.addEventListener("mv:themechange", onThemeChange);
    disposers.push(() => window.removeEventListener("mv:themechange", onThemeChange));

    cleanupObservers = () => {
      disposers.forEach((dispose) => {
        try {
          dispose();
        } catch {
          // Ignore teardown failures from external observer adapters.
        }
      });
      disposers.length = 0;
    };
  };

  const emptyHeat = cssVar("--mv-surface-3", "#efede7");
  root.querySelector("#cotMatrixCard")?.style.setProperty("--cot-heat-empty", emptyHeat);

  renderMatrix();
  bindObservers();
  await Promise.all([loadPair(), loadInventory()]);

  return {
    redraw: () => {
      renderMatrix();
      drawPairChart();
      drawInventory();
    },
    destroy: () => {
      destroyed = true;
      pairToken += 1;
      cleanupObservers();
    },
  };
}