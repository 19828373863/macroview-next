/**
 * View B6: Macro Quant Methodology Glossary & US Inflation Structure Desk.
 *
 * C4 US inflation structure decomposition:
 *   - four headline KPIs with latest date and trailing 12M change in percentage points
 *   - three switchable chart views (headline versus sticky core / shelter transmission /
 *     goods and volatile components) across 3Y / 5Y / 10Y / ALL windows
 *   - eleven-component statistics table with 1M / 3M / 12M changes and 10Y percentile
 *
 * 60-entry institutional macro and quantitative methodology glossary:
 *   - module-level lazy cache of ./data/macro_glossary.json
 *   - live keyword search and category filter with entry counts
 *   - three-column cards: objective definition, caliber difference, formula or anchor
 *
 * Presentation is data-only. No external URLs, no root-absolute paths, no emoji and no
 * directional verdict copy. Every dynamic string is HTML-escaped before insertion.
 */
import { computeRangeCutoff, formatNum, parseIsoDate } from "../analytics.js";
import { cssVar, getSeriesPalette, isDarkTheme, setupHiDpiCanvas } from "../charts.js";
import {
  C4_DECOMP_TEMPLATES,
  buildContributionCsv,
  buildContributionDecomposition,
  exportContributionPng,
  renderStackedContributionChart,
} from "../contribution_engine.js";
import { INDICATOR_GUIDES, KNOWLEDGE_GROUP_SLUGS, ensureAllKnowledgeShards } from "../knowledge.js";
import { store } from "../store.js";

const KPI_SPECS = [
  { id: "us_cpi_yoy", label: "美国 CPI 同比" },
  { id: "us_pce_yoy", label: "美国 PCE 同比" },
  { id: "us_sticky_core_cpi_yoy", label: "黏性核心 CPI 同比" },
  { id: "us_cpi_core_services_yoy", label: "核心服务(除能源)同比" },
];

const INFLATION_METRICS = [
  { id: "us_cpi_yoy", label: "美国 CPI 同比", short: "CPI 同比" },
  { id: "us_pce_yoy", label: "美国 PCE 同比", short: "PCE 同比" },
  { id: "us_sticky_core_cpi_yoy", label: "黏性核心 CPI 同比", short: "黏性核心 CPI" },
  { id: "us_cpi_core_services_yoy", label: "核心服务(除能源)同比", short: "核心服务" },
  { id: "us_cpi_shelter_yoy", label: "居住分项同比", short: "居住" },
  { id: "us_cpi_oer_yoy", label: "业主等价租金 (OER) 同比", short: "OER" },
  { id: "us_cpi_rent_yoy", label: "主要居所租金同比", short: "主要居所租金" },
  { id: "us_cpi_durables_yoy", label: "耐用品分项同比", short: "耐用品" },
  { id: "us_cpi_nondurables_yoy", label: "非耐用品分项同比", short: "非耐用品" },
  { id: "us_cpi_food_yoy", label: "食品分项同比", short: "食品" },
  { id: "us_cpi_energy_yoy", label: "能源分项同比", short: "能源" },
];

const CHART_VIEWS = [
  {
    key: "A",
    label: "A · 总通胀 vs 核心粘性",
    desc: "CPI / PCE / 黏性核心 / 核心服务",
    ids: [
      "us_cpi_yoy",
      "us_pce_yoy",
      "us_sticky_core_cpi_yoy",
      "us_cpi_core_services_yoy",
    ],
  },
  {
    key: "B",
    label: "B · 居住与租金传导",
    desc: "居住 / OER / 主要居所租金",
    ids: ["us_cpi_shelter_yoy", "us_cpi_oer_yoy", "us_cpi_rent_yoy"],
  },
  {
    key: "C",
    label: "C · 商品与波动项",
    desc: "耐用品 / 非耐用品 / 食品 / 能源",
    ids: [
      "us_cpi_durables_yoy",
      "us_cpi_nondurables_yoy",
      "us_cpi_food_yoy",
      "us_cpi_energy_yoy",
    ],
  },
];

const RANGE_OPTIONS = ["3Y", "5Y", "10Y", "ALL"];
const REFERENCE_LINE = 2.0;

const STYLE_TEXT = `
  .mv-glossary-desk { display: grid; gap: 14px; }
  .mv-glossary-hero {
    position: relative;
    padding: 20px 22px;
    border: 1px solid var(--mv-border, #dfddd5);
    border-radius: var(--mv-radius-md, 8px);
    background: var(--mv-surface, #ffffff);
    overflow: hidden;
  }
  .mv-glossary-hero::after {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 4px;
    background: var(--mv-brand, #1b4d89);
  }
  .mv-glossary-kicker {
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: 0.68rem;
    letter-spacing: 0.09em;
    color: var(--mv-text-muted, #616670);
    text-transform: uppercase;
  }
  .mv-glossary-hero h1 {
    margin: 5px 0 7px;
    font-family: var(--mv-font-serif, Georgia, serif);
    font-size: clamp(1.3rem, 2.2vw, 1.85rem);
    letter-spacing: -0.02em;
    color: var(--mv-text, #141619);
  }
  .mv-glossary-hero p {
    margin: 0;
    max-width: 92ch;
    color: var(--mv-text-2, #3c4046);
    font-size: 0.82rem;
    line-height: 1.75;
  }
  .mv-glossary-kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }
  .mv-glossary-kpi {
    padding: 13px 14px 12px;
    border: 1px solid var(--mv-border, #dfddd5);
    border-radius: var(--mv-radius-md, 8px);
    background: var(--mv-surface, #ffffff);
  }
  .mv-glossary-kpi-label {
    color: var(--mv-text-2, #3c4046);
    font-size: 0.73rem;
    line-height: 1.5;
    min-height: 2.2em;
  }
  .mv-glossary-kpi-value {
    margin-top: 5px;
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: clamp(1.35rem, 2.3vw, 1.8rem);
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--mv-text, #141619);
  }
  .mv-glossary-kpi-unit { margin-left: 2px; font-size: 0.78rem; font-weight: 500; color: var(--mv-text-muted, #616670); }
  .mv-glossary-kpi-meta {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 10px;
    margin-top: 7px;
    padding-top: 7px;
    border-top: 1px solid var(--mv-border, #dfddd5);
    color: var(--mv-text-muted, #616670);
    font-size: 0.67rem;
  }
  .mv-glossary-kpi-meta strong { font-weight: 650; }
  .mv-glossary-card { padding: 16px 18px; }
  .mv-glossary-card-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    flex-wrap: wrap;
  }
  .mv-glossary-card-head h2 { margin: 3px 0 0; }
  .mv-glossary-card-head p { margin: 6px 0 0; font-size: 0.77rem; line-height: 1.65; }
  .mv-glossary-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .mv-glossary-chart-wrap { position: relative; height: 340px; width: 100%; }
  .mv-glossary-chart-wrap canvas { display: block; width: 100%; height: 100%; }
  .mv-glossary-table-scroll { max-height: 520px; overflow: auto; }
  .mv-glossary-table tr[data-metric-id] { cursor: pointer; }
  .mv-glossary-table tr[data-metric-id]:focus-visible {
    outline: 2px solid var(--mv-brand, #1b4d89);
    outline-offset: -2px;
  }
  .mv-glossary-section-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .mv-glossary-search {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 280px;
    min-width: 220px;
  }
  .mv-glossary-search span {
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: 0.66rem;
    letter-spacing: 0.06em;
    color: var(--mv-text-muted, #616670);
    white-space: nowrap;
  }
  .mv-glossary-search input {
    width: 100%;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--mv-border-strong, #86837a);
    border-radius: var(--mv-radius, 5px);
    background: var(--mv-surface, #ffffff);
    color: var(--mv-text, #141619);
    font: inherit;
    font-size: 0.78rem;
  }
  .mv-glossary-search input:focus-visible {
    outline: 2px solid var(--mv-brand, #1b4d89);
    outline-offset: 1px;
  }
  .mv-glossary-catbar { margin: 2px 0 12px; }
  .mv-glossary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(330px, 1fr));
    gap: 12px;
  }
  .mv-glossary-entry {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 15px;
    border: 1px solid var(--mv-border, #dfddd5);
    border-radius: var(--mv-radius-md, 8px);
    background: var(--mv-surface, #ffffff);
  }
  .mv-glossary-entry-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 8px;
    padding-bottom: 9px;
    border-bottom: 1px solid var(--mv-border, #dfddd5);
  }
  .mv-glossary-term {
    margin: 0;
    font-family: var(--mv-font-serif, Georgia, serif);
    font-size: 0.98rem;
    font-weight: 700;
    line-height: 1.45;
    color: var(--mv-text, #141619);
  }
  .mv-glossary-en {
    margin: 3px 0 0;
    color: var(--mv-text-muted, #616670);
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: 0.64rem;
    line-height: 1.45;
    word-break: break-word;
  }
  .mv-glossary-tag {
    display: inline-block;
    padding: 2px 7px;
    border: 1px solid var(--mv-border, #dfddd5);
    border-radius: 999px;
    background: var(--mv-surface-3, #efede7);
    color: var(--mv-text-2, #3c4046);
    font-size: 0.62rem;
    line-height: 1.6;
    white-space: nowrap;
  }
  .mv-glossary-cols {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
  }
  .mv-glossary-col {
    padding-left: 8px;
    border-left: 2px solid var(--mv-border, #dfddd5);
  }
  .mv-glossary-col h4 {
    margin: 0 0 4px;
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: 0.61rem;
    letter-spacing: 0.04em;
    color: var(--mv-text-muted, #616670);
    font-weight: 650;
  }
  .mv-glossary-col p {
    margin: 0;
    color: var(--mv-text-2, #3c4046);
    font-size: 0.72rem;
    line-height: 1.68;
    overflow-wrap: anywhere;
  }
  .mv-glossary-foot {
    margin-top: 10px;
    color: var(--mv-text-muted, #616670);
    font-family: var(--mv-font-mono, ui-monospace, monospace);
    font-size: 0.67rem;
    line-height: 1.7;
  }
  .mv-glossary-empty {
    padding: 26px 18px;
    border: 1px dashed var(--mv-border-strong, #86837a);
    border-radius: var(--mv-radius-md, 8px);
    text-align: center;
    color: var(--mv-text-muted, #616670);
    font-size: 0.78rem;
  }
  @media (max-width: 1050px) {
    .mv-glossary-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 760px) {
    .mv-glossary-cols { grid-template-columns: 1fr; }
    .mv-glossary-col { border-left: 0; padding-left: 0; }
    .mv-glossary-col + .mv-glossary-col { padding-top: 7px; border-top: 1px solid var(--mv-border, #dfddd5); }
    .mv-glossary-grid { grid-template-columns: 1fr; }
    .mv-glossary-chart-wrap { height: 300px; }
  }
  @media (max-width: 520px) {
    .mv-glossary-kpi-grid { grid-template-columns: 1fr; }
    .mv-glossary-hero { padding: 16px 15px; }
  }
`;

const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value) {
  return String(value === null || value === undefined ? "" : value).replace(
    /[&<>"']/g,
    (ch) => ESCAPE_MAP[ch]
  );
}

function toText(value) {
  return value === null || value === undefined ? "" : String(value);
}

function numOf(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatPct(value) {
  return Number.isFinite(value) ? `${formatNum(value, 2)}%` : "—";
}

function formatPp(value) {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)} pp`;
}

function deltaClass(value) {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return "";
  return value > 0 ? "mv-cell-pos" : "mv-cell-neg";
}

function latestPoint(points) {
  const list = Array.isArray(points) ? points : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const point = list[index];
    if (point && Number.isFinite(Number(point[1])) && point[0]) {
      return { date: String(point[0]).slice(0, 10), value: Number(point[1]) };
    }
  }
  return null;
}

function shiftMonths(dateStr, months) {
  const base = new Date(parseIsoDate(dateStr));
  if (Number.isNaN(base.getTime())) return "";
  const day = base.getUTCDate();
  base.setUTCDate(1);
  base.setUTCMonth(base.getUTCMonth() + months);
  const monthEnd = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)
  ).getUTCDate();
  base.setUTCDate(Math.min(day, monthEnd));
  return base.toISOString().slice(0, 10);
}

function shiftYears(dateStr, years) {
  const base = new Date(parseIsoDate(dateStr));
  if (Number.isNaN(base.getTime())) return "";
  const month = base.getUTCMonth();
  const day = base.getUTCDate();
  base.setUTCDate(1);
  base.setUTCFullYear(base.getUTCFullYear() + years);
  base.setUTCMonth(month);
  const monthEnd = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)
  ).getUTCDate();
  base.setUTCDate(Math.min(day, monthEnd));
  return base.toISOString().slice(0, 10);
}

/** Latest finite observation at or before the target ISO date. */
function valueAtOrBefore(points, targetDate) {
  const list = Array.isArray(points) ? points : [];
  if (!targetDate || !list.length) return null;
  let low = 0;
  let high = list.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const date = String(list[mid]?.[0] || "").slice(0, 10);
    if (date <= targetDate) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  for (let index = found; index >= 0; index -= 1) {
    const value = Number(list[index]?.[1]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function changeOverMonths(points, latest, months) {
  if (!latest) return null;
  const target = shiftMonths(latest.date, -months);
  const prior = valueAtOrBefore(points, target);
  if (!Number.isFinite(prior)) return null;
  return latest.value - prior;
}

function percentile10y(points, latest) {
  if (!latest) return null;
  const cutoff = shiftYears(latest.date, -10);
  const values = (Array.isArray(points) ? points : [])
    .filter((point) => {
      const value = Number(point?.[1]);
      const date = String(point?.[0] || "").slice(0, 10);
      return Number.isFinite(value) && (!cutoff || date >= cutoff);
    })
    .map((point) => Number(point[1]));
  if (values.length < 2) return null;
  const below = values.filter((value) => value <= latest.value).length;
  return (below / values.length) * 100;
}

function inlineLegendHtml(seriesList) {
  return `<div class="mv-legend-items">${seriesList
    .map(
      (item) =>
        `<span><i class="mv-legend-dot" style="background:${escapeHtml(
          item.color
        )}"></i>${escapeHtml(item.name)}</span>`
    )
    .join("")}</div>`;
}

function emptyChartState() {
  return { empty: true };
}

/**
 * Draw an aligned multi-series time-series chart on a HiDPI canvas.
 * Returns the geometry and base bitmap consumed by bindChartTooltip.
 */
function drawMultiLineChart(canvas, tooltipEl, config) {
  if (!canvas) return emptyChartState();
  let setup = null;
  try {
    setup = setupHiDpiCanvas(canvas);
  } catch {
    return emptyChartState();
  }
  const { ctx, w, h } = setup;
  const dates = Array.isArray(config?.dates) ? config.dates : [];
  const timestamps = Array.isArray(config?.timestamps)
    ? config.timestamps
    : dates.map((date) => parseIsoDate(date));
  const palette = getSeriesPalette();
  const seriesList = (Array.isArray(config?.series) ? config.series : []).map(
    (item, index) => ({
      ...item,
      color: item.color || palette[index % palette.length],
      values: Array.isArray(item.values) ? item.values : [],
    })
  );

  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const refCol = cssVar("--mv-warn", "#a45606");

  ctx.clearRect(0, 0, w, h);
  if (tooltipEl) tooltipEl.classList.add("hidden");

  if (!dates.length || !seriesList.length) {
    ctx.fillStyle = textMuted;
    ctx.font = '13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("当前时间窗口内暂无可绘制数据", w / 2, h / 2);
    if (tooltipEl) tooltipEl.classList.add("hidden");
    return emptyChartState();
  }

  const padL = w < 480 ? 44 : 56;
  const padR = w < 480 ? 18 : 26;
  const padT = 22;
  const padB = 34;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);

  const values = [];
  for (const item of seriesList) {
    for (const value of item.values) {
      if (Number.isFinite(value)) values.push(value);
    }
  }
  for (const ref of config?.referenceLines || []) {
    if (Number.isFinite(ref.value)) values.push(ref.value);
  }
  if (!values.length) {
    ctx.fillStyle = textMuted;
    ctx.font = '13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("当前时间窗口内暂无可绘制数据", w / 2, h / 2);
    if (tooltipEl) tooltipEl.classList.add("hidden");
    return emptyChartState();
  }

  let minValue = Math.min(...values);
  let maxValue = Math.max(...values);
  if (Math.abs(maxValue - minValue) < 1) {
    maxValue += 1;
    minValue -= 1;
  }
  const margin = (maxValue - minValue) * 0.12;
  minValue = Math.floor((minValue - margin) * 2) / 2;
  maxValue = Math.ceil((maxValue + margin) * 2) / 2;
  const span = Math.max(1e-6, maxValue - minValue);

  const xOf = (index) =>
    padL + (dates.length <= 1 ? plotW / 2 : (index / (dates.length - 1)) * plotW);
  const yOf = (value) => padT + plotH - ((value - minValue) / span) * plotH;

  ctx.font = '10.5px ui-monospace, "SF Mono", Menlo, monospace';
  ctx.lineWidth = 1;
  const ticks = 5;
  for (let index = 0; index <= ticks; index += 1) {
    const ratio = index / ticks;
    const y = padT + plotH - ratio * plotH;
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();

    const value = minValue + ratio * span;
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(formatNum(value, Math.abs(value) >= 100 ? 0 : 2), padL - 6, y);
  }

  if (minValue < 0 && maxValue > 0) {
    const zeroY = yOf(0);
    ctx.save();
    ctx.strokeStyle = cssVar("--mv-border-strong", "#86837a");
    ctx.globalAlpha = 0.55;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(padL + plotW, zeroY);
    ctx.stroke();
    ctx.restore();
  }

  for (const ref of config?.referenceLines || []) {
    if (!Number.isFinite(ref.value)) continue;
    const y = yOf(ref.value);
    if (y < padT || y > padT + plotH) continue;
    ctx.save();
    ctx.strokeStyle = refCol;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = refCol;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(ref.label || `${ref.value}%`, padL + 4, y - 3);
    ctx.restore();
  }

  for (const item of seriesList) {
    ctx.save();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let started = false;
    for (let index = 0; index < dates.length; index += 1) {
      const value = item.values[index];
      if (!Number.isFinite(value)) {
        started = false;
        continue;
      }
      const x = xOf(index);
      const y = yOf(value);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  for (const item of seriesList) {
    let lastIndex = -1;
    for (let index = item.values.length - 1; index >= 0; index -= 1) {
      if (Number.isFinite(item.values[index])) {
        lastIndex = index;
        break;
      }
    }
    if (lastIndex < 0) continue;
    const x = xOf(lastIndex);
    const y = yOf(item.values[lastIndex]);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
    ctx.strokeStyle = surfaceCol;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = textMuted;
  ctx.font = '10.5px ui-monospace, "SF Mono", Menlo, monospace';
  ctx.textBaseline = "top";
  const xTicks = w < 460 ? 4 : 6;
  for (let index = 0; index <= xTicks; index += 1) {
    const ratio = index / xTicks;
    const dateIndex =
      dates.length <= 1 ? 0 : Math.round(ratio * (dates.length - 1));
    const x = xOf(dateIndex);
    const label = String(dates[dateIndex] || "").slice(0, 7);
    ctx.textAlign = index === 0 ? "left" : index === xTicks ? "right" : "center";
    ctx.fillText(label, x, padT + plotH + 8);
  }

  ctx.fillStyle = textMuted;
  ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("同比 %", padL, 4);

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.stroke();

  const baseImage = ctx.getImageData(0, 0, canvas.width, canvas.height);

  return {
    empty: false,
    ctx,
    w,
    h,
    padL,
    padR,
    padT,
    padB,
    plotW,
    plotH,
    dates,
    timestamps,
    series: seriesList,
    xOf,
    yOf,
    baseImage,
  };
}

/** Bind nearest-date crosshair and tooltip interaction to a chart returned above. */
function bindChartTooltip(canvas, tooltipEl, chart) {
  if (!canvas || !chart || chart.empty || !chart.ctx) {
    if (tooltipEl) tooltipEl.classList.add("hidden");
    return;
  }

  const { ctx, w, dates, series, xOf, yOf, baseImage } = chart;

  const clear = () => {
    ctx.putImageData(baseImage, 0, 0);
    if (tooltipEl) tooltipEl.classList.add("hidden");
  };

  const nearestIndex = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    if (mx < chart.padL - 8 || mx > chart.padL + chart.plotW + 8) return -1;
    const clamped = Math.max(chart.padL, Math.min(chart.padL + chart.plotW, mx));
    const ratio = (clamped - chart.padL) / chart.plotW;
    return Math.max(0, Math.min(dates.length - 1, Math.round(ratio * (dates.length - 1))));
  };

  const onMove = (event) => {
    const point = event.touches ? event.touches[0] : event;
    if (!point) return;
    const index = nearestIndex(point.clientX);
    if (index < 0) {
      clear();
      return;
    }

    ctx.putImageData(baseImage, 0, 0);
    const x = xOf(index);

    ctx.save();
    ctx.strokeStyle = cssVar("--mv-border-strong", "#86837a");
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, chart.padT);
    ctx.lineTo(x, chart.padT + chart.plotH);
    ctx.stroke();
    ctx.restore();

    const rows = [];
    for (const item of series) {
      const value = item.values[index];
      if (Number.isFinite(value)) {
        ctx.beginPath();
        ctx.arc(x, yOf(value), 4, 0, Math.PI * 2);
        ctx.fillStyle = item.color;
        ctx.fill();
        ctx.strokeStyle = cssVar("--mv-surface", "#ffffff");
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      rows.push(
        `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${escapeHtml(
          item.color
        )}"></i>${escapeHtml(item.name)}</span><strong class="num">${
          Number.isFinite(value) ? `${formatNum(value, 2)}%` : "—"
        }</strong></div>`
      );
    }

    if (tooltipEl) {
      tooltipEl.innerHTML = `<div class="mv-tooltip-date num">${escapeHtml(
        dates[index]
      )}</div>${rows.join("")}`;
      tooltipEl.classList.remove("hidden");
      const tooltipWidth = tooltipEl.offsetWidth || 220;
      const tooltipHeight = tooltipEl.offsetHeight || 100;
      let left = x + 14;
      if (left + tooltipWidth > w - 8) left = Math.max(8, x - tooltipWidth - 14);
      const top = Math.max(8, Math.min(chart.padT + 12, chart.h - tooltipHeight - 8));
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    }
  };

  canvas.onmousemove = onMove;
  canvas.onmouseleave = clear;
  canvas.ontouchmove = onMove;
  canvas.ontouchend = clear;
}

function buildViewSeries(seriesById, view, range) {
  const ids = view.ids;
  const latestDates = ids
    .map((id) => latestPoint(seriesById[id]?.points)?.date || "")
    .filter(Boolean)
    .sort();
  const latestDate = latestDates.length ? latestDates[latestDates.length - 1] : "";
  const cutoff =
    range === "ALL" || !latestDate ? "" : computeRangeCutoff(latestDate, range);

  const dateMap = new Map();
  for (let seriesIndex = 0; seriesIndex < ids.length; seriesIndex += 1) {
    const points = Array.isArray(seriesById[ids[seriesIndex]]?.points)
      ? seriesById[ids[seriesIndex]].points
      : [];
    for (const point of points) {
      const date = String(point?.[0] || "").slice(0, 10);
      const value = Number(point?.[1]);
      if (!date || !Number.isFinite(value)) continue;
      if (cutoff && date < cutoff) continue;
      if (!dateMap.has(date)) dateMap.set(date, new Array(ids.length).fill(null));
      dateMap.get(date)[seriesIndex] = value;
    }
  }

  const dates = [...dateMap.keys()].sort();
  const palette = getSeriesPalette();
  const seriesList = ids.map((id, index) => {
    const metric = INFLATION_METRICS.find((item) => item.id === id);
    return {
      id,
      name: seriesById[id]?.name || metric?.short || id,
      color: palette[index % palette.length],
      values: dates.map((date) => dateMap.get(date)[index]),
      unit: "%",
    };
  });

  return { dates, series: seriesList, latestDate, cutoff };
}

/**
 * Module-level lazy cache for the glossary JSON. The network request is created once
 * per page session and shared by every mount of this view.
 */
let glossaryCache = null;
let glossaryPromise = null;

function loadGlossary() {
  if (glossaryCache) return Promise.resolve(glossaryCache);
  if (!glossaryPromise) {
    glossaryPromise = fetch("./data/macro_glossary.json", { cache: "no-cache" })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((payload) => {
        const entries = Array.isArray(payload?.entries) ? payload.entries : [];
        glossaryCache = {
          updatedAt: toText(payload?.updated_at),
          entries: entries.map((entry) => ({
            id: toText(entry?.id),
            term: toText(entry?.term),
            en: toText(entry?.en),
            category: toText(entry?.category) || "未分类",
            definition: toText(entry?.definition),
            caliberDiff: toText(entry?.caliber_diff),
            formula: toText(entry?.formula_or_anchor),
          })),
        };
        return glossaryCache;
      })
      .catch((error) => {
        glossaryPromise = null;
        throw error;
      });
  }
  return glossaryPromise;
}

function categoryCounts(entries) {
  const counts = new Map();
  for (const entry of entries) {
    counts.set(entry.category, (counts.get(entry.category) || 0) + 1);
  }
  return [...counts.entries()];
}

function glossaryCardHtml(entry) {
  return `
    <article class="mv-glossary-entry">
      <header class="mv-glossary-entry-head">
        <div>
          <h3 class="mv-glossary-term">${escapeHtml(entry.term)}</h3>
          <p class="mv-glossary-en">${escapeHtml(entry.en)}</p>
        </div>
        <span class="mv-glossary-tag">${escapeHtml(entry.category)}</span>
      </header>
      <div class="mv-glossary-cols">
        <section class="mv-glossary-col">
          <h4>01 · 客观定义</h4>
          <p>${escapeHtml(entry.definition)}</p>
        </section>
        <section class="mv-glossary-col">
          <h4>02 · 口径差异与误读辨析</h4>
          <p>${escapeHtml(entry.caliberDiff)}</p>
        </section>
        <section class="mv-glossary-col">
          <h4>03 · 核心公式与统计锚点</h4>
          <p>${escapeHtml(entry.formula)}</p>
        </section>
      </div>
    </article>
  `;
}

/**
 * Mount the B6 glossary and inflation structure desk.
 * @param {HTMLElement} root
 * @param {{navigate?: Function, toast?: Function}} ctx
 * @param {(el: Element, fn: Function) => (void | Function | {disconnect?: Function})} [addObserver]
 */
export async function mountGlossaryDesk(root, ctx, addObserver) {
  if (!root) return null;

  root.innerHTML = `
    ${`<style>${STYLE_TEXT}</style>`}
    <div class="mv-glossary-desk mv-fade-in" id="glossaryDesk">
      <header class="mv-glossary-hero">
        <div class="mv-glossary-kicker">B6 + C4 · INFLATION / GDP CONTRIBUTION DECOMPOSITION &amp; METHODOLOGY GLOSSARY</div>
        <h1>通胀与 GDP 分项拉动贡献度拆解台及宏观量化方法论词典</h1>
        <p>采用官方统计权重对美国 CPI 六分项、中国三次产业实际 GDP、欧元区 GDP 与 HICP 成员国进行无重叠正交拉动拆解（百分点 pp），并配备 11 项美国通胀分项看板与 60 项统计口径辨析词典。</p>
      </header>

      <section class="mv-card mv-glossary-card" aria-labelledby="inflationTitle">
        <div class="mv-glossary-card-head">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">C4 · INFLATION STRUCTURE DECOMPOSITION</div>
            <h2 class="mv-section-title" id="inflationTitle">美国通胀结构分项拆解面板</h2>
            <p class="mv-muted">四个总量指标置顶，分项按居住传导与商品波动两组展开；统计表覆盖全部 11 个口径，并给出 1M / 3M / 12M 变化与近 10 年历史分位。</p>
          </div>
          <div class="mv-muted mono" id="inflationFreshness" style="font-size:0.68rem">数据加载中</div>
        </div>

        <div class="mv-glossary-kpi-grid" id="inflationKpis" style="margin-top:12px">
          ${KPI_SPECS.map(
            (item) => `
              <div class="mv-glossary-kpi">
                <div class="mv-glossary-kpi-label">${escapeHtml(item.label)}</div>
                <div class="mv-glossary-kpi-value" data-kpi-value="${item.id}">—</div>
                <div class="mv-glossary-kpi-meta">
                  <span data-kpi-date="${item.id}">最新日期 —</span>
                  <span data-kpi-change="${item.id}">12M —</span>
                </div>
              </div>
            `
          ).join("")}
        </div>

        <div class="mv-controls-row">
          <div class="mv-glossary-controls">
            <div class="mv-seg" id="inflationViewSeg" role="tablist" aria-label="通胀结构视图切换">
              ${CHART_VIEWS.map(
                (view, index) => `
                  <button type="button" class="mv-seg-btn ${index === 0 ? "active" : ""}" data-view="${view.key}" role="tab" aria-selected="${index === 0}" title="${escapeHtml(view.desc)}">${escapeHtml(view.label)}</button>
                `
              ).join("")}
            </div>
          </div>
          <div class="mv-glossary-controls">
            <span class="mv-muted mono" style="font-size:0.67rem">时间范围</span>
            <div class="mv-seg" id="inflationRangeSeg" role="group" aria-label="图表时间范围">
              ${RANGE_OPTIONS.map(
                (range) => `
                  <button type="button" class="mv-seg-btn ${range === "5Y" ? "active" : ""}" data-range="${range}">${range}</button>
                `
              ).join("")}
            </div>
          </div>
        </div>

        <div id="inflationLegend" class="mv-chart-legend" style="margin-top:12px"></div>
        <div class="mv-glossary-chart-wrap" id="inflationChartWrap">
          <canvas id="inflationCanvas" role="img" aria-label="美国通胀分项同比多线图"></canvas>
          <div id="inflationTooltip" class="mv-tooltip hidden"></div>
        </div>
        <div id="inflationChartFoot" class="mv-glossary-foot">选择上方视图与时间范围查看分项同比序列。</div>

        <div class="mv-table-scroll mv-glossary-table-scroll" style="margin-top:12px">
          <table class="mv-table mv-glossary-table" aria-label="美国通胀分项统计表">
            <thead>
              <tr>
                <th>通胀分项</th>
                <th>最新同比</th>
                <th>1M 变化 (pp)</th>
                <th>3M 变化 (pp)</th>
                <th>12M 变化 (pp)</th>
                <th>近 10 年历史分位</th>
                <th>更新日期</th>
              </tr>
            </thead>
            <tbody id="inflationTableBody">
              <tr><td colspan="7" class="mv-muted">正在加载分项序列…</td></tr>
            </tbody>
          </table>
        </div>
        <div class="mv-glossary-foot" id="inflationTableFoot">单位：同比百分比 (%)；变化量：百分点 (pp)；历史分位基于近 10 年观测样本计算。</div>
      </section>

      <section class="mv-card mv-glossary-card" id="c4ContribSection" aria-labelledby="c4ContribTitle">
        <div class="mv-glossary-card-head">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">C4 · ORTHOGONAL ADDITIVE CONTRIBUTION STACK</div>
            <h2 class="mv-section-title" id="c4ContribTitle">通胀与实际 GDP 分项拉动贡献度堆叠拆解面板</h2>
            <p class="mv-muted" id="c4ContribSubtitle">正负双向堆叠柱展示各分项对总同比增速的百分点拉动 (pp)，粗实线为官方总同比序列 (%)，残差项显式闭合确保 ∑分项拉动 ≡ 官方总增速。</p>
          </div>
          <div class="mv-btn-group">
            <button type="button" class="mv-btn mv-btn-sm" id="btnExportC4Csv">导出 CSV</button>
            <button type="button" class="mv-btn mv-btn-sm" id="btnExportC4Png">导出 PNG</button>
          </div>
        </div>

        <div class="mv-controls-row">
          <div class="mv-glossary-controls">
            <div class="mv-seg" id="c4TemplateSeg" role="tablist" aria-label="分项拉动拆解模板切换">
              ${C4_DECOMP_TEMPLATES.map(
                (tpl, idx) => `
                  <button type="button" class="mv-seg-btn ${idx === 0 ? "active" : ""}" data-c4tpl="${escapeHtml(tpl.key)}" role="tab" aria-selected="${idx === 0}">${escapeHtml(tpl.label)}</button>
                `
              ).join("")}
            </div>
          </div>
          <div class="mv-glossary-controls">
            <span class="mv-muted mono" style="font-size:0.67rem">时间范围</span>
            <div class="mv-seg" id="c4RangeSeg" role="group" aria-label="分项拉动时间范围">
              ${RANGE_OPTIONS.map(
                (range) => `
                  <button type="button" class="mv-seg-btn ${range === "5Y" ? "active" : ""}" data-c4range="${range}">${range}</button>
                `
              ).join("")}
            </div>
          </div>
        </div>

        <div id="c4ContribLegend" class="mv-chart-legend" style="margin-top:12px"></div>
        <div class="mv-glossary-chart-wrap" id="c4ContribChartWrap">
          <canvas id="c4ContribCanvas" role="img" aria-label="通胀与GDP分项拉动贡献度堆叠柱状图"></canvas>
          <div id="c4ContribTooltip" class="mv-tooltip hidden"></div>
        </div>
        <div id="c4ContribFoot" class="mv-glossary-foot">正在加载分项拉动拆解序列…</div>

        <div class="mv-table-scroll mv-glossary-table-scroll" style="margin-top:12px">
          <table class="mv-table mv-glossary-table" id="c4ContribTable" aria-label="分项拉动贡献度闭合对账表">
            <thead>
              <tr>
                <th style="text-align:left">分项组成 / 对账项</th>
                <th>统计权重</th>
                <th>最新拉动 (pp)</th>
                <th>较上期 Δ (pp)</th>
                <th>较1年前 Δ (pp)</th>
                <th>窗口期均拉动 (pp)</th>
                <th>占当期总增速比重</th>
              </tr>
            </thead>
            <tbody id="c4ContribBody">
              <tr><td colspan="7" class="mv-muted">正在计算分项拉动闭合矩阵…</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="mv-card mv-glossary-card" id="dLineageSection" aria-labelledby="dLineageTitle">
        <div class="mv-glossary-card-head" style="flex-wrap:wrap;gap:12px">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">D · 747-SERIES DATA LINEAGE & CRISIS BENCHMARK EXPLORER</div>
            <h2 class="mv-section-title" id="dLineageTitle">D · 747 项全库透明数据血缘、官方原始代码与历史危机基准台</h2>
            <p class="mv-muted">基于 6 大懒加载知识分片（<code>data/knowledge/*.json</code>）100% 覆盖全部指标：公开上游取数适配器、官方原始序列/报表号、全历史 P5–P95 实证分位与 2008 / 2015 / 2020 / 2022 四大危机基准期真实读数。点击任一行打开完整五维方法论百科弹窗。</p>
          </div>
          <div class="mv-btn-group" style="flex-wrap:wrap">
            <input id="inpDLinSearch" type="search" class="mv-input" placeholder="检索指标名、ID 或官方代码 (如 CPIAUCSL / WS_TC)…" style="min-width:255px" />
            <select id="selDLinAdapter" class="mv-select" aria-label="按上游取数适配器筛选">
              <option value="ALL">全部上游适配器</option>
            </select>
            <button type="button" id="btnExportDLinCsv" class="mv-btn mv-btn-sm">导出 747 项血缘 CSV</button>
          </div>
        </div>
        <div class="mv-controls-row" style="margin-top:8px">
          <div class="mv-seg" id="dLinGroupSeg" style="flex-wrap:wrap">
            <button type="button" class="mv-seg-btn active" data-dlingrp="ALL">全部</button>
            ${Object.keys(KNOWLEDGE_GROUP_SLUGS).map((g) => `<button type="button" class="mv-seg-btn" data-dlingrp="${escapeHtml(g)}">${escapeHtml(g)}</button>`).join("")}
          </div>
          <span class="mv-muted mono" id="dLinMetaBadge" style="font-size:0.74rem">正在加载 6 大知识血缘分片…</span>
        </div>
        <div class="mv-table-scroll mv-glossary-table-scroll" style="margin-top:10px;max-height:460px">
          <table class="mv-table mv-glossary-table" id="dLineageTable">
            <thead>
              <tr>
                <th style="text-align:left">指标名称 / ID</th>
                <th style="text-align:left">适配器 · 官方原始代码</th>
                <th>覆盖区间 (期数)</th>
                <th>最新值 (历史分位 / Z)</th>
                <th>全历史分布 [最低 · P50 · 最高]</th>
                <th style="text-align:left">四大历史基准期真实读数</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="dLineageBody">
              <tr><td colspan="7" class="mv-muted">正在载入 6 大分类知识与数据血缘分片…</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="mv-card mv-glossary-card" id="glossarySection" aria-labelledby="glossaryTitle">
        <div class="mv-glossary-card-head">
          <div>
            <div class="mv-muted mono" style="font-size:0.68rem;letter-spacing:0.08em">60-ENTRY CALIBER LIBRARY</div>
            <h2 class="mv-section-title" id="glossaryTitle">机构级宏观与量化方法论词典</h2>
            <p class="mv-muted">按分类浏览或实时检索术语；每张卡片固定三栏：客观定义、口径差异与误读辨析、核心公式与统计锚点。</p>
          </div>
          <div class="mv-glossary-search">
            <span>关键词</span>
            <input id="glossarySearch" type="search" placeholder="搜索术语、英文名、定义、口径或公式" autocomplete="off" aria-label="词典关键词实时搜索">
          </div>
        </div>

        <div id="glossaryCats" class="mv-seg mv-glossary-catbar" role="group" aria-label="词条分类筛选"></div>
        <div id="glossaryGrid" class="mv-glossary-grid" aria-live="polite">
          <div class="mv-glossary-empty">正在加载词典数据…</div>
        </div>
        <div class="mv-glossary-foot" id="glossaryFoot">词典数据按需加载；条目文本均按纯文本转义渲染。</div>
      </section>
    </div>
  `;

  const desk = root.querySelector("#glossaryDesk");
  const kpisEl = root.querySelector("#inflationKpis");
  const viewSeg = root.querySelector("#inflationViewSeg");
  const rangeSeg = root.querySelector("#inflationRangeSeg");
  const legendEl = root.querySelector("#inflationLegend");
  const chartWrap = root.querySelector("#inflationChartWrap");
  const canvas = root.querySelector("#inflationCanvas");
  const tooltipEl = root.querySelector("#inflationTooltip");
  const chartFoot = root.querySelector("#inflationChartFoot");
  const tableBody = root.querySelector("#inflationTableBody");
  const tableFoot = root.querySelector("#inflationTableFoot");
  const freshnessEl = root.querySelector("#inflationFreshness");
  const glossaryCats = root.querySelector("#glossaryCats");
  const glossaryGrid = root.querySelector("#glossaryGrid");
  const glossaryFoot = root.querySelector("#glossaryFoot");
  const searchInput = root.querySelector("#glossarySearch");

  const c4TplSeg = root.querySelector("#c4TemplateSeg");
  const c4RangeSeg = root.querySelector("#c4RangeSeg");
  const c4LegendEl = root.querySelector("#c4ContribLegend");
  const c4SubtitleEl = root.querySelector("#c4ContribSubtitle");
  const c4Canvas = root.querySelector("#c4ContribCanvas");
  const c4Tooltip = root.querySelector("#c4ContribTooltip");
  const c4FootEl = root.querySelector("#c4ContribFoot");
  const c4BodyEl = root.querySelector("#c4ContribBody");

  const state = {
    activeView: "A",
    activeRange: "5Y",
    c4TemplateKey: C4_DECOMP_TEMPLATES[0].key,
    c4Range: "5Y",
    c4Model: null,
    meta: new Map(),
    series: Object.create(null),
    loaded: false,
    glossary: null,
    glossaryLoaded: false,
    glossaryQuery: "",
    glossaryCategory: "全部",
    glossaryError: "",
  };

  let destroyed = false;
  let cleanupObservers = () => {};
  let glossaryTimer = null;

  const goExplorer = (id) => {
    if (ctx && typeof ctx.navigate === "function") {
      ctx.navigate("explorer", { id });
      return;
    }
    window.location.hash = "#explorer";
  };

  const renderKpis = () => {
    for (const spec of KPI_SPECS) {
      const series = state.series[spec.id];
      const points = Array.isArray(series?.points) ? series.points : [];
      const latest = latestPoint(points);
      const valueEl = kpisEl?.querySelector(`[data-kpi-value="${spec.id}"]`);
      const dateEl = kpisEl?.querySelector(`[data-kpi-date="${spec.id}"]`);
      const changeEl = kpisEl?.querySelector(`[data-kpi-change="${spec.id}"]`);
      if (!latest) {
        if (valueEl) valueEl.innerHTML = `<span class="mv-muted">—</span>`;
        if (dateEl) dateEl.textContent = "最新日期 —";
        if (changeEl) changeEl.textContent = "12M —";
        continue;
      }
      const change = changeOverMonths(points, latest, 12);
      if (valueEl) {
        valueEl.innerHTML = `${formatNum(latest.value, 2)}<span class="mv-glossary-kpi-unit">%</span>`;
      }
      if (dateEl) dateEl.textContent = `最新日期 ${latest.date}`;
      if (changeEl) {
        changeEl.innerHTML = `12M <strong class="${deltaClass(change)}">${formatPp(change)}</strong>`;
      }
    }
  };

  const renderTable = () => {
    if (!tableBody) return;
    tableBody.innerHTML = INFLATION_METRICS.map((metric) => {
      const points = Array.isArray(state.series[metric.id]?.points)
        ? state.series[metric.id].points
        : [];
      const latest = latestPoint(points);
      const change1m = changeOverMonths(points, latest, 1);
      const change3m = changeOverMonths(points, latest, 3);
      const change12m = changeOverMonths(points, latest, 12);
      const percentile = percentile10y(points, latest);
      const name = state.series[metric.id]?.name || metric.label;
      return `
        <tr data-metric-id="${escapeHtml(metric.id)}" data-href="#explorer" tabindex="0" role="link" title="点击在 Explorer 中打开该指标">
          <td>
            <strong style="font-size:0.8rem">${escapeHtml(name)}</strong>
            <div class="mv-muted mono" style="font-size:0.63rem;margin-top:2px">${escapeHtml(metric.id)}</div>
          </td>
          <td class="num" style="font-weight:650">${latest ? formatPct(latest.value) : "—"}</td>
          <td class="num ${deltaClass(change1m)}">${formatPp(change1m)}</td>
          <td class="num ${deltaClass(change3m)}">${formatPp(change3m)}</td>
          <td class="num ${deltaClass(change12m)}">${formatPp(change12m)}</td>
          <td class="num">${percentile === null ? '<span class="mv-muted">—</span>' : `P${formatNum(percentile, 1)}`}</td>
          <td class="num">${latest ? escapeHtml(latest.date) : "—"}</td>
        </tr>
      `;
    }).join("");

    if (tableFoot) {
      const withData = INFLATION_METRICS.filter(
        (metric) => latestPoint(state.series[metric.id]?.points) !== null
      ).length;
      tableFoot.textContent = `覆盖 ${INFLATION_METRICS.length} 个通胀分项，其中 ${withData} 个存在可用观测；点击任意行跳转 #explorer。变化量单位：百分点 (pp)。`;
    }
  };

  const renderChart = () => {
    if (!canvas || destroyed) return;
    const view = CHART_VIEWS.find((item) => item.key === state.activeView) || CHART_VIEWS[0];
    if (legendEl) {
      legendEl.innerHTML = state.loaded
        ? `<div class="mv-muted mono" style="font-size:0.67rem">${escapeHtml(view.desc)}</div>`
        : `<div class="mv-muted mono" style="font-size:0.67rem">正在加载序列…</div>`;
    }

    if (!state.loaded) {
      drawMultiLineChart(canvas, tooltipEl, { dates: [], series: [] });
      return;
    }

    const { dates, series, latestDate } = buildViewSeries(
      state.series,
      view,
      state.activeRange
    );
    const palette = getSeriesPalette();
    if (legendEl) {
      legendEl.innerHTML = `${inlineLegendHtml(
        series.map((item, index) => ({
          name: item.name,
          color: item.color || palette[index % palette.length],
        }))
      )}<span class="mv-muted mono" style="font-size:0.67rem">${dates.length} 个观测截面</span>`;
    }

    const chart = drawMultiLineChart(canvas, tooltipEl, {
      dates,
      series,
      referenceLines: [
        {
          value: REFERENCE_LINE,
          label: "2.0% 参考线",
        },
      ],
    });
    bindChartTooltip(canvas, tooltipEl, chart);

    if (chartFoot) {
      if (!dates.length) {
        chartFoot.textContent = "当前时间窗口内暂无可用序列，可切换时间范围或稍后重试。";
      } else {
        const first = dates[0];
        const last = dates[dates.length - 1];
        chartFoot.textContent = `样本 ${first} 至 ${last} · 锚点最新日期 ${latestDate || last} · 虚线为 2.0% 参考线 · 数据来源：BLS / BEA / Atlanta Fed / FRED`;
      }
    }
  };

  const renderGlossaryCats = () => {
    if (!glossaryCats) return;
    const entries = state.glossary?.entries || [];
    if (!entries.length) {
      glossaryCats.replaceChildren();
      return;
    }
    const counts = categoryCounts(entries);
    const buttons = [
      { category: "全部", count: entries.length },
      ...counts.map(([category, count]) => ({ category, count })),
    ];
    glossaryCats.innerHTML = buttons
      .map(
        (item) => `
          <button type="button" class="mv-seg-btn ${
            state.glossaryCategory === item.category ? "active" : ""
          }" data-gcat="${escapeHtml(item.category)}" aria-pressed="${state.glossaryCategory === item.category}">${escapeHtml(
            item.category
          )} <span class="num" style="opacity:0.72">${item.count}</span></button>
        `
      )
      .join("");
  };

  const filteredEntries = () => {
    const entries = state.glossary?.entries || [];
    const query = state.glossaryQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (
        state.glossaryCategory !== "全部" &&
        entry.category !== state.glossaryCategory
      ) {
        return false;
      }
      if (!query) return true;
      return [
        entry.term,
        entry.en,
        entry.category,
        entry.definition,
        entry.caliberDiff,
        entry.formula,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  };

  const renderGlossaryCards = () => {
    if (!glossaryGrid) return;
    if (state.glossaryError) {
      glossaryGrid.innerHTML = `
        <div class="mv-glossary-empty">
          <p style="margin:0 0 10px">词典数据加载失败，请确认本地静态服务可用。</p>
          <button type="button" class="mv-btn mv-btn-sm" id="glossaryRetry">重新加载</button>
        </div>
      `;
      glossaryGrid
        .querySelector("#glossaryRetry")
        ?.addEventListener("click", () => {
          state.glossaryError = "";
          loadGlossaryData();
        });
      return;
    }

    if (!state.glossaryLoaded) {
      glossaryGrid.innerHTML = `<div class="mv-glossary-empty">正在加载词典数据…</div>`;
      return;
    }

    const entries = filteredEntries();
    if (!entries.length) {
      glossaryGrid.innerHTML = `<div class="mv-glossary-empty">未找到匹配词条，可调整关键词或切换分类。</div>`;
    } else {
      glossaryGrid.innerHTML = entries.map(glossaryCardHtml).join("");
    }

    if (glossaryFoot) {
      const updated = state.glossary?.updatedAt
        ? ` · 数据更新 ${state.glossary.updatedAt}`
        : "";
      glossaryFoot.textContent = `显示 ${entries.length} / ${state.glossary?.entries.length || 0} 项${updated} · 文本按纯文本转义渲染`;
    }
  };

  const renderGlossary = () => {
    renderGlossaryCats();
    renderGlossaryCards();
  };

  const loadGlossaryData = async () => {
    if (destroyed) return;
    state.glossaryError = "";
    renderGlossaryCards();
    try {
      const payload = await loadGlossary();
      if (destroyed) return;
      state.glossary = payload;
      state.glossaryLoaded = true;
      renderGlossary();
    } catch {
      if (destroyed) return;
      state.glossaryLoaded = false;
      state.glossaryError = "load-failed";
      renderGlossaryCards();
    }
  };

  viewSeg?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (!button) return;
    state.activeView = button.dataset.view || "A";
    viewSeg.querySelectorAll("[data-view]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    renderChart();
  });

  rangeSeg?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-range]");
    if (!button) return;
    state.activeRange = button.dataset.range || "5Y";
    rangeSeg.querySelectorAll("[data-range]").forEach((item) => {
      item.classList.toggle("active", item === button);
    });
    renderChart();
  });

  tableBody?.addEventListener("click", (event) => {
    const row = event.target.closest("tr[data-metric-id]");
    if (!row) return;
    goExplorer(row.dataset.metricId);
  });

  tableBody?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const row = event.target.closest("tr[data-metric-id]");
    if (!row) return;
    event.preventDefault();
    goExplorer(row.dataset.metricId);
  });

  searchInput?.addEventListener("input", (event) => {
    state.glossaryQuery = event.target.value || "";
    renderGlossaryCards();
  });

  glossaryCats?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-gcat]");
    if (!button) return;
    state.glossaryCategory = button.dataset.gcat || "全部";
    renderGlossaryCats();
    renderGlossaryCards();
  });

  const registerObserver = (element, redraw) => {
    if (!element) return;
    if (typeof addObserver === "function") {
      try {
        const handle = addObserver(element, redraw);
        if (typeof handle === "function") {
          cleanupObservers = handle;
        } else if (handle && typeof handle.disconnect === "function") {
          cleanupObservers = () => handle.disconnect();
        }
        return;
      } catch {
        // Fall through to the local ResizeObserver adapter.
      }
    }
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => requestAnimationFrame(redraw));
    observer.observe(element);
    cleanupObservers = () => observer.disconnect();
  };

  const renderC4Decomposition = () => {
    if (!c4Canvas || destroyed) return;
    const tpl = C4_DECOMP_TEMPLATES.find((t) => t.key === state.c4TemplateKey) || C4_DECOMP_TEMPLATES[0];
    if (c4SubtitleEl) c4SubtitleEl.textContent = tpl.subtitle;
    if (!state.loaded) {
      renderStackedContributionChart(c4Canvas, c4Tooltip, null);
      return;
    }
    const model = buildContributionDecomposition(tpl.key, state.series, state.c4Range);
    state.c4Model = model;
    const inkCol = cssVar("--mv-ink-strong", isDarkTheme() ? "#f3f5f8" : "#111317");

    if (c4LegendEl && model.ok) {
      const legItems = [
        { name: `${tpl.headlineLabel} (%)`, color: inkCol },
        ...model.tracks.map((tr) => ({
          name: `${tr.label}${tr.weightPct !== null ? ` (${tr.weightPct}%)` : ""}`,
          color: tr.color,
        })),
      ];
      c4LegendEl.innerHTML = `${inlineLegendHtml(legItems)}<span class="mv-muted mono" style="font-size:0.67rem">${model.periods.length} 期对齐截面</span>`;
    }

    renderStackedContributionChart(c4Canvas, c4Tooltip, model);

    if (c4FootEl) {
      if (!model.ok) {
        c4FootEl.textContent = "当前拆解模板缺少可对齐的共同历史期。";
      } else {
        c4FootEl.textContent = `对齐样本 ${model.periods[0]} 至 ${model.latestPeriod}（共 ${model.periods.length} 期） · 最新期 ${tpl.headlineLabel} = ${formatNum(model.latestHeadline, 2)}% · 点击表格任意分项行可进入数据浏览器查看底层序列。`;
      }
    }

    if (c4BodyEl) {
      if (!model.ok) {
        c4BodyEl.innerHTML = `<tr><td colspan="7" class="mv-muted">暂无可用拆解结果。</td></tr>`;
      } else {
        const rowsHtml = model.summaryRows
          .map((row) => {
            const wText = row.weightPct !== null ? `${row.weightPct.toFixed(1)}%` : "闭合平衡项";
            const shareText =
              row.sharePct !== null && Number.isFinite(row.sharePct)
                ? `${row.sharePct >= 0 ? "+" : ""}${row.sharePct.toFixed(1)}%`
                : "—";
            return `
              <tr data-metric-id="${escapeHtml(row.refId)}" tabindex="0" role="link" title="点击在数据浏览器中打开 ${escapeHtml(row.refId)}">
                <td style="text-align:left">
                  <span><i class="mv-legend-dot" style="background:${escapeHtml(row.color)}"></i><strong>${escapeHtml(row.label)}</strong></span>
                  <div class="mv-muted mono" style="font-size:0.63rem;margin-top:2px">${escapeHtml(row.refId)}</div>
                </td>
                <td class="num mv-muted">${escapeHtml(wText)}</td>
                <td class="num ${deltaClass(row.latestPp)}"><strong>${formatPp(row.latestPp)}</strong></td>
                <td class="num ${deltaClass(row.deltaPrevPp)}">${formatPp(row.deltaPrevPp)}</td>
                <td class="num ${deltaClass(row.delta1yPp)}">${formatPp(row.delta1yPp)}</td>
                <td class="num mv-muted">${formatPp(row.meanWindowPp)}</td>
                <td class="num">${escapeHtml(shareText)}</td>
              </tr>
            `;
          })
          .join("");
        const dPrevHead =
          model.prevHeadline !== null ? model.latestHeadline - model.prevHeadline : null;
        const d1yHead =
          model.yoyHeadline !== null ? model.latestHeadline - model.yoyHeadline : null;
        const meanHead =
          model.headlineValues.reduce((a, b) => a + b, 0) / Math.max(1, model.headlineValues.length);
        const totalRowHtml = `
          <tr style="background:var(--mv-surface-2);font-weight:700">
            <td style="text-align:left"><strong>合计：${escapeHtml(tpl.headlineLabel)} (${escapeHtml(model.latestPeriod)})</strong></td>
            <td class="num">100.0%</td>
            <td class="num"><strong>${formatNum(model.latestHeadline, 2)}%</strong></td>
            <td class="num ${deltaClass(dPrevHead)}">${formatPp(dPrevHead)}</td>
            <td class="num ${deltaClass(d1yHead)}">${formatPp(d1yHead)}</td>
            <td class="num">${formatNum(meanHead, 2)}%</td>
            <td class="num">100.0%</td>
          </tr>
        `;
        c4BodyEl.innerHTML = rowsHtml + totalRowHtml;
      }
    }
  };

  c4TplSeg?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-c4tpl]");
    if (!btn) return;
    state.c4TemplateKey = btn.dataset.c4tpl;
    c4TplSeg.querySelectorAll("[data-c4tpl]").forEach((el) => {
      const on = el === btn;
      el.classList.toggle("active", on);
      el.setAttribute("aria-selected", String(on));
    });
    renderC4Decomposition();
  });

  c4RangeSeg?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-c4range]");
    if (!btn) return;
    state.c4Range = btn.dataset.c4range || "5Y";
    c4RangeSeg.querySelectorAll("[data-c4range]").forEach((el) => {
      el.classList.toggle("active", el === btn);
    });
    renderC4Decomposition();
  });

  c4BodyEl?.addEventListener("click", (event) => {
    const row = event.target.closest("tr[data-metric-id]");
    if (row) goExplorer(row.dataset.metricId);
  });

  root.querySelector("#btnExportC4Png")?.addEventListener("click", () => {
    if (state.c4Model?.ok) exportContributionPng(c4Canvas, state.c4Model);
  });

  root.querySelector("#btnExportC4Csv")?.addEventListener("click", () => {
    if (!state.c4Model?.ok) return;
    const csv = buildContributionCsv(state.c4Model);
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `c4-contribution-${state.c4Model.template.key}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const onThemeChange = () => {
    if (!destroyed) {
      renderChart();
      renderC4Decomposition();
    }
  };
  window.addEventListener("mv:themechange", onThemeChange);
  window.addEventListener("mv-theme-change", onThemeChange);

  registerObserver(chartWrap, () => {
    if (!destroyed) {
      renderChart();
      renderC4Decomposition();
    }
  });

  if (desk) {
    desk.style.setProperty(
      "--mv-glossary-accent",
      cssVar("--mv-brand", "#1b4d89")
    );
  }

  renderChart();
  renderTable();
  renderC4Decomposition();

  let dLinGroup = "ALL";
  let dLinAdapter = "ALL";
  let dLinQuery = "";
  let dLinReady = false;
  const dLinBodyEl = root.querySelector("#dLineageBody");
  const dLinBadgeEl = root.querySelector("#dLinMetaBadge");
  const selDLinAdapter = root.querySelector("#selDLinAdapter");

  const renderDLineageTable = () => {
    if (!dLinBodyEl) return;
    const allInds = [...(state.meta?.values() || [])];
    if (!allInds.length || !dLinReady) return;
    const q = dLinQuery.trim().toLowerCase();
    const filtered = allInds.filter((ind) => {
      if (dLinGroup !== "ALL" && ind.group !== dLinGroup) return false;
      const g = INDICATOR_GUIDES[ind.id];
      const lin = g?.lineage || {};
      if (dLinAdapter !== "ALL" && lin.adapter !== dLinAdapter) return false;
      if (q) {
        const hay = `${ind.id} ${ind.name} ${ind.sub_group || ""} ${ind.source || ""} ${lin.adapter || ""} ${lin.upstream_code || ""} ${g?.summary || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const shown = filtered.slice(0, 120);
    if (dLinBadgeEl) {
      dLinBadgeEl.textContent = `匹配 ${filtered.length} / ${allInds.length} 项 (100% 血缘覆盖${filtered.length > 120 ? " · 展示前 120 项，可输入关键词精确过滤" : ""})`;
    }
    if (!shown.length) {
      dLinBodyEl.innerHTML = `<tr><td colspan="7" class="mv-muted">当前筛选条件下无匹配指标。</td></tr>`;
      return;
    }
    dLinBodyEl.innerHTML = shown
      .map((ind) => {
        const g = INDICATOR_GUIDES[ind.id] || {};
        const lin = g.lineage || {};
        const crisisTags = Array.isArray(lin.crisis_anchors) && lin.crisis_anchors.length
          ? lin.crisis_anchors
              .map((ca) => `<span class="mv-badge num" style="font-size:10px;margin:1px 2px">${escapeHtml(ca.label.slice(0, 4))}:${ca.value}</span>`)
              .join("")
          : `<span class="mv-muted" style="font-size:11px">样本起点晚于基准期</span>`;
        const pctStr = lin.latest_pct !== undefined ? `${lin.latest_pct}% / ${lin.latest_z >= 0 ? `+${lin.latest_z}` : lin.latest_z}σ` : "—";
        return `
          <tr class="mv-clickable-row" data-dlin-know="${escapeHtml(ind.id)}">
            <td style="text-align:left">
              <strong>${escapeHtml(ind.name)}</strong>
              <div class="mv-muted mono" style="font-size:10.5px">${escapeHtml(ind.id)} · ${escapeHtml(ind.group)}/${escapeHtml(ind.sub_group || "")}</div>
            </td>
            <td style="text-align:left">
              <span class="mv-badge mono">${escapeHtml(lin.adapter || "—")}</span>
              ${lin.fallbacks?.length ? `<span class="mv-badge" style="font-size:10px" title="备用源: ${escapeHtml(lin.fallbacks.join(", "))}">+${lin.fallbacks.length}备</span>` : ""}
              <div class="mv-muted mono" style="font-size:10.5px;margin-top:2px;word-break:break-all">${escapeHtml(lin.upstream_code || "—")}</div>
            </td>
            <td class="num" style="font-size:11.5px">${escapeHtml(lin.start_date?.slice(0, 7) || "—")}~${escapeHtml(lin.end_date?.slice(0, 7) || "—")}<div class="mv-muted">${lin.points || 0} 期</div></td>
            <td class="num"><strong>${lin.latest_value ?? "—"}</strong> <span class="mv-muted" style="font-size:10.5px">${escapeHtml(ind.unit || "")}</span><div class="mv-muted" style="font-size:10.5px">${pctStr}</div></td>
            <td class="num" style="font-size:11px">[${lin.min ?? "—"} · <strong>${lin.p50 ?? "—"}</strong> · ${lin.max ?? "—"}]</td>
            <td style="text-align:left">${crisisTags}</td>
            <td><button type="button" class="mv-btn mv-btn-sm" data-dlin-exp="${escapeHtml(ind.id)}">看图</button></td>
          </tr>`;
      })
      .join("");
  };

  root.querySelector("#dLinGroupSeg")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dlingrp]");
    if (!b) return;
    dLinGroup = b.dataset.dlingrp;
    root.querySelectorAll("#dLinGroupSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderDLineageTable();
  });
  selDLinAdapter?.addEventListener("change", (e) => {
    dLinAdapter = e.target.value;
    renderDLineageTable();
  });
  root.querySelector("#inpDLinSearch")?.addEventListener("input", (e) => {
    dLinQuery = e.target.value;
    renderDLineageTable();
  });
  dLinBodyEl?.addEventListener("click", (e) => {
    const expBtn = e.target.closest("[data-dlin-exp]");
    if (expBtn) {
      e.stopPropagation();
      goExplorer(expBtn.dataset.dlinExp);
      return;
    }
    const tr = e.target.closest("tr[data-dlin-know]");
    if (tr && typeof ctx?.openKnowledge === "function") {
      ctx.openKnowledge(tr.dataset.dlinKnow);
    }
  });
  root.querySelector("#btnExportDLinCsv")?.addEventListener("click", () => {
    const allInds = [...(state.meta?.values() || [])];
    if (!allInds.length) return;
    const header = "指标ID,指标名称,一级分类,二级分组,频率,单位,法定来源,适配器,官方原始代码,变换管线,备用源数,起始日期,最新日期,总期数,最新值,全历史分位(%),全历史Z,最小值,P5,P50,P95,最大值";
    const lines = [header];
    for (const ind of allInds) {
      const lin = INDICATOR_GUIDES[ind.id]?.lineage || {};
      const esc = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
      lines.push([
        ind.id, esc(ind.name), ind.group, ind.sub_group || "", ind.freq, esc(ind.unit || ""), esc(ind.source || ""),
        lin.adapter || "", esc(lin.upstream_code || ""), esc(lin.transform || "raw"), (lin.fallbacks || []).length,
        lin.start_date || "", lin.end_date || "", lin.points ?? "", lin.latest_value ?? "",
        lin.latest_pct ?? "", lin.latest_z ?? "", lin.min ?? "", lin.p5 ?? "", lin.p50 ?? "", lin.p95 ?? "", lin.max ?? "",
      ].join(","));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "macroview-747-data-lineage-v3.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  glossaryTimer = setTimeout(() => {
    loadGlossaryData();
  }, 0);

  const allSeriesIds = [
    ...new Set([
      ...INFLATION_METRICS.map((m) => m.id),
      ...C4_DECOMP_TEMPLATES.flatMap((t) => t.requiredIds),
    ]),
  ];

  try {
    const [manifest] = await Promise.all([store.loadManifest(), ensureAllKnowledgeShards()]);
    if (destroyed) return null;
    state.meta = new Map(
      (manifest?.indicators || []).map((indicator) => [indicator.id, indicator])
    );
    dLinReady = true;
    if (selDLinAdapter) {
      const adCounts = new Map();
      for (const ind of state.meta.values()) {
        const ad = INDICATOR_GUIDES[ind.id]?.lineage?.adapter || "unknown";
        adCounts.set(ad, (adCounts.get(ad) || 0) + 1);
      }
      const sortedAds = [...adCounts.entries()].sort((a, b) => b[1] - a[1]);
      selDLinAdapter.innerHTML =
        `<option value="ALL">全部上游适配器 (${state.meta.size})</option>` +
        sortedAds.map(([ad, cnt]) => `<option value="${escapeHtml(ad)}">${escapeHtml(ad)} (${cnt})</option>`).join("");
    }
    renderDLineageTable();
    const results = await Promise.all(
      allSeriesIds.map(async (id) => {
        try {
          const series = await store.loadSeries(id);
          return [id, series];
        } catch {
          return [id, null];
        }
      })
    );
    if (destroyed) return null;
    state.series = Object.create(null);
    for (const [id, series] of results) {
      state.series[id] = series;
    }
    state.loaded = true;

    const latestDates = INFLATION_METRICS.map(
      (metric) => latestPoint(state.series[metric.id]?.points)?.date || ""
    )
      .filter(Boolean)
      .sort();
    if (freshnessEl) {
      freshnessEl.textContent = latestDates.length
        ? `数据截至 ${latestDates[latestDates.length - 1]} · ${INFLATION_METRICS.length} 个通胀分项 + ${C4_DECOMP_TEMPLATES.length} 套拉动拆解`
        : "当前无可用分项序列";
    }

    renderKpis();
    renderTable();
    renderChart();
    renderC4Decomposition();
  } catch {
    if (destroyed) return null;
    state.loaded = true;
    if (freshnessEl) freshnessEl.textContent = "指标清单加载失败";
    renderKpis();
    renderTable();
    renderChart();
    renderC4Decomposition();
  }

  return {
    focusSearch: () => searchInput?.focus(),
    redraw: () => {
      renderKpis();
      renderTable();
      renderChart();
      renderC4Decomposition();
      renderGlossary();
    },
    destroy: () => {
      destroyed = true;
      if (glossaryTimer) clearTimeout(glossaryTimer);
      glossaryTimer = null;
      window.removeEventListener("mv:themechange", onThemeChange);
      window.removeEventListener("mv-theme-change", onThemeChange);
      for (const cv of [canvas, c4Canvas]) {
        if (cv) {
          cv.onmousemove = null;
          cv.onmouseleave = null;
          cv.ontouchmove = null;
          cv.ontouchend = null;
        }
      }
      try {
        cleanupObservers();
      } catch {
        // Ignore teardown failures from external observer adapters.
      }
      cleanupObservers = () => {};
    },
  };
}