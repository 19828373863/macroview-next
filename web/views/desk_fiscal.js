/**
 * View: B1 Global Fiscal & Sovereign Debt Desk (Pure Data, Zero Verdicts)
 *
 * 01 美国财政收支结构与债务融资成本
 *    - MTS monthly receipts / outlays: individual tax, corporate tax, net interest,
 *      defense and social security (USD bn)
 *    - Outstanding Treasury average rates by security type (%), or fiscal balance
 *      and TGA cash balance on a dual axis
 * 02 G14 three-sector leverage & private-sector debt service matrix (BIS)
 *    - Government / household / corporate leverage, private credit gap and DSR
 *    - Sortable Swiss grid with heat cells on government leverage, credit gap and DSR
 *    - Click a country row to open its government leverage series in the explorer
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

const RANGE_OPTIONS = ["3Y", "5Y", "10Y", "MAX"];

const MTS_SERIES = [
  { id: "us_mts_indiv_tax_m", label: "个人所得税" },
  { id: "us_mts_corp_tax_m", label: "企业所得税" },
  { id: "us_mts_net_interest_m", label: "净利息支出" },
  { id: "us_mts_defense_m", label: "国防支出" },
  { id: "us_mts_socsec_m", label: "社会保障支出" },
];

const RATE_SERIES = [
  { id: "us_debt_avg_rate_all", label: "全部计息国债加权平均" },
  { id: "us_debt_avg_rate_bills", label: "短期国库券 Bills" },
  { id: "us_debt_avg_rate_notes", label: "中期国债 Notes" },
  { id: "us_debt_avg_rate_bonds", label: "长期国债 Bonds" },
];

const KPI_SPECS = [
  { id: "us_debt_to_gdp_q", label: "美国联邦债务 / GDP", unit: "%", decimals: 1 },
  { id: "us_net_interest_gdp", label: "美国净利息支出 / GDP", unit: "%", decimals: 2 },
  { id: "us_debt_avg_rate_all", label: "美国国债平均利率", unit: "%", decimals: 2 },
  { id: "us_tga_daily", label: "美国财政部 TGA 现金余额", unit: "万亿美元", decimals: 2 },
];

const US_SERIES_IDS = [
  ...new Set([
    ...KPI_SPECS.map((item) => item.id),
    ...MTS_SERIES.map((item) => item.id),
    ...RATE_SERIES.map((item) => item.id),
    "us_fiscal_balance_fy",
    "us_tga_daily",
  ]),
];

const BIS_COUNTRIES = [
  { cc: "cn", label: "中国" },
  { cc: "us", label: "美国" },
  { cc: "eu", label: "欧元区" },
  { cc: "jp", label: "日本" },
  { cc: "uk", label: "英国" },
  { cc: "de", label: "德国" },
  { cc: "fr", label: "法国" },
  { cc: "ca", label: "加拿大" },
  { cc: "au", label: "澳大利亚" },
  { cc: "kr", label: "韩国" },
  { cc: "in", label: "印度" },
  { cc: "br", label: "巴西" },
  { cc: "mx", label: "墨西哥" },
  { cc: "ch", label: "瑞士" },
];

const BIS_FIELDS = [
  { key: "gov", suffix: "bis_credit_gov_gdp", label: "政府杠杆率", unit: "% of GDP", heat: "warm" },
  { key: "hh", suffix: "bis_credit_hh_gdp", label: "居民杠杆率", unit: "% of GDP", heat: null },
  { key: "corp", suffix: "bis_credit_corp_gdp", label: "企业杠杆率", unit: "% of GDP", heat: null },
  { key: "gap", suffix: "bis_credit_gap", label: "私人信贷缺口", unit: "pp", heat: "diverging" },
  { key: "dsr", suffix: "bis_dsr_priv", label: "私营部门偿债率 DSR", unit: "%", heat: "teal" },
];

const BIS_TABLE_HEADERS = [
  { key: "country", label: "国家 / 经济体", align: "left" },
  ...BIS_FIELDS.map((field) => ({ key: field.key, label: `${field.label} (${field.unit})` })),
  { key: "date", label: "最新数据日" },
];

function bisSeriesId(cc, field) {
  return `${cc}_${field.suffix}`;
}

const BIS_SERIES_IDS = BIS_COUNTRIES.flatMap((country) =>
  BIS_FIELDS.map((field) => bisSeriesId(country.cc, field))
);

function asPoints(series) {
  return Array.isArray(series?.points) ? series.points : [];
}

function latestFinitePoint(series) {
  const points = asPoints(series);
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const [date, value] = points[i] || [];
    if (value === null || value === undefined || value === "") continue;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return [date, numeric];
  }
  return null;
}

function unionDates(seriesList) {
  const dates = new Set();
  for (const series of seriesList) {
    for (const point of asPoints(series)) {
      if (point?.[0]) dates.add(point[0]);
    }
  }
  return [...dates].sort();
}

function stepLookupOnDates(points, dates) {
  if (!Array.isArray(points) || !points.length) return dates.map(() => null);
  let cursor = -1;
  return dates.map((date) => {
    while (cursor + 1 < points.length && points[cursor + 1][0] <= date) cursor += 1;
    if (cursor < 0) return null;
    const rawValue = points[cursor][1];
    if (rawValue === null || rawValue === undefined || rawValue === "") return null;
    const value = Number(rawValue);
    return Number.isFinite(value) ? value : null;
  });
}

function inlineLegendHtml(items) {
  return `<div class="mv-inline-legend">${items
    .map(
      (item) =>
        `<span><i class="mv-legend-dot" style="background:${item.color}"></i>${item.label}</span>`
    )
    .join("")}</div>`;
}

function extentOf(rows, key) {
  const values = rows.map((row) => row[key]).filter((value) => Number.isFinite(value));
  if (!values.length) return { min: 0, max: 1 };
  return { min: Math.min(...values), max: Math.max(...values) };
}

function heatCellHtml(value, domain, palette) {
  if (!Number.isFinite(value)) return `<td class="num mv-muted">—</td>`;
  const background = scaleHeatColor(value, domain.min, domain.max, palette);
  const foreground = contrastTextForColor(background);
  return `<td class="num" style="background:${background};color:${foreground};font-weight:600">${formatNum(
    value,
    1
  )}</td>`;
}

function numericCellHtml(value) {
  return Number.isFinite(value)
    ? `<td class="num">${formatNum(value, 1)}</td>`
    : `<td class="num mv-muted">—</td>`;
}

function kpiCardHtml(spec, series) {
  const meta = store.getIndicatorMeta(spec.id);
  const latest = latestFinitePoint(series);
  const rawValue = meta?.latest_value ?? latest?.[1];
  const date = meta?.latest_date || latest?.[0] || "—";
  const percentile = meta?.percentile_5y;
  const hasPercentile =
    percentile !== null && percentile !== undefined && Number.isFinite(Number(percentile));
  const percentileText = hasPercentile
    ? ` · 5年分位 ${formatNum(percentile, 1)}%`
    : "";
  return `<button type="button" class="mv-card mv-kpi-card" data-jump-exp="${spec.id}" title="点击查看 ${meta?.name || spec.id} 序列" style="text-align:left;cursor:pointer;min-width:0">
    <div class="mv-muted" style="font-size:0.74rem;font-weight:600;line-height:1.35">${spec.label}</div>
    <div style="display:flex;align-items:baseline;gap:5px;margin:5px 0;flex-wrap:wrap">
      <span class="num" style="font-size:1.35rem;font-weight:700;color:var(--mv-text)">${formatNum(rawValue, spec.decimals)}</span>
      <span class="mv-muted num" style="font-size:0.72rem">${spec.unit}</span>
    </div>
    <div class="mv-muted num" style="font-size:0.7rem">最新 ${date}${percentileText}</div>
  </button>`;
}

export async function mountFiscalDesk(root, ctx, addObserver) {
  if (!root) return () => {};

  let disposed = false;
  let rafId = 0;
  const cleanups = [];
  const abort = new AbortController();

  const addCleanup = (fn) => {
    if (typeof fn === "function") cleanups.push(fn);
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    abort.abort();
    while (cleanups.length) {
      const fn = cleanups.pop();
      try {
        fn();
      } catch {
        // Ignore individual teardown failures so every observer is released.
      }
    }
  };

  root.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载美国财政部与 BIS 财政数据…</p></div>`;

  await store.loadManifest().catch(() => null);
  if (disposed) return cleanup;

  const usEntries = await Promise.all(
    US_SERIES_IDS.map((id) => store.loadSeries(id).catch(() => null))
  );
  if (disposed) return cleanup;

  const usData = new Map(US_SERIES_IDS.map((id, index) => [id, usEntries[index]]));

  let range = "5Y";
  let rateMode = "rates";
  let sortKey = "gov";
  let sortDir = "desc";
  let bisLoading = true;
  let bisData = new Map();

  root.innerHTML = `
    <section class="mv-fade-in" aria-label="全球财政与主权债务工作台">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px">
        <div style="min-width:0">
          <div class="mv-muted mono" style="font-size:0.7rem;letter-spacing:0.06em;font-weight:700">B1 · GLOBAL FISCAL &amp; SOVEREIGN DEBT</div>
          <h2 style="margin:3px 0 3px;font-size:1.18rem;line-height:1.3">全球财政与主权债务可持续性工作台</h2>
          <p class="mv-muted" style="margin:0;font-size:0.8rem">美国财政部月度收支与存量付息成本 · BIS 14 个经济体三部门杠杆率与私营部门偿债率</p>
        </div>
        <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">US TREASURY / BIS</span>
      </div>

      <div class="mv-lab-kpi-grid mv-lab-kpi-4">
        ${KPI_SPECS.map((spec) => kpiCardHtml(spec, usData.get(spec.id))).join("")}
      </div>

      <div class="mv-card" style="margin-bottom:14px;min-width:0">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div style="min-width:0">
            <h3 style="margin:0 0 2px;font-size:0.96rem">01 · 美国财政收支结构与债务融资成本</h3>
            <p class="mv-muted" style="margin:0;font-size:0.78rem">左：MTS 月度核心收入与支出（十亿美元） · 右：存量国债分品种平均利率（%）或财年赤字与 TGA 双轴</p>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;align-items:start">
          <section style="min-width:0">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <div style="min-width:0">
                <h4 style="margin:0 0 1px;font-size:0.9rem">美国财政部 MTS 月度收入与支出</h4>
                <p class="mv-muted" style="margin:0;font-size:0.72rem">单位：十亿美元 · 月度</p>
              </div>
              <div class="mv-seg" id="fiscalMtsRangeSeg" role="group" aria-label="MTS 图表时间窗口">
                ${RANGE_OPTIONS.map(
                  (option) =>
                    `<button type="button" class="mv-seg-btn ${option === range ? "active" : ""}" data-fiscal-range="${option}" aria-pressed="${option === range}">${option}</button>`
                ).join("")}
              </div>
            </div>
            <div id="fiscalMtsLegend"></div>
            <div class="mv-chart-wrap" style="height:270px">
              <canvas id="fiscalMtsCanvas"></canvas>
              <div id="fiscalMtsTip" class="mv-tooltip hidden"></div>
            </div>
          </section>

          <section style="min-width:0">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <div style="min-width:0">
                <h4 id="fiscalRateTitle" style="margin:0 0 1px;font-size:0.9rem">美国国债存量分品种平均利率</h4>
                <p id="fiscalRateNote" class="mv-muted" style="margin:0;font-size:0.72rem">单位：% · 月度 · 存量加权平均</p>
              </div>
              <div class="mv-seg" id="fiscalRateModeSeg" role="group" aria-label="国债利率与赤字 TGA 视角切换">
                <button type="button" class="mv-seg-btn active" data-fiscal-rate-mode="rates" aria-pressed="true">分品种利率</button>
                <button type="button" class="mv-seg-btn" data-fiscal-rate-mode="fiscal" aria-pressed="false">赤字与 TGA</button>
              </div>
            </div>
            <div id="fiscalRateLegend"></div>
            <div class="mv-chart-wrap" style="height:270px">
              <canvas id="fiscalRateCanvas"></canvas>
              <div id="fiscalRateTip" class="mv-tooltip hidden"></div>
            </div>
          </section>
        </div>
        <p class="mv-muted" style="margin:8px 0 0;font-size:0.7rem">来源：美国财政部 Fiscal Data / MTS Table 9；赤字为财年口径，TGA 为每日收盘现金余额。</p>
      </div>

      <div class="mv-card" style="min-width:0">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:8px">
          <div style="min-width:0">
            <h3 style="margin:0 0 2px;font-size:0.96rem">02 · G14 经济体三部门杠杆率与私营部门偿债率 (BIS)</h3>
            <p class="mv-muted" style="margin:0;font-size:0.78rem">政府 / 居民 / 企业杠杆率（% of GDP） · 私人信贷缺口（pp） · 私营非金融部门偿债率 DSR（%）</p>
          </div>
          <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">14 ECONOMIES · BIS WS_TC / WS_DSR</span>
        </div>
        <p id="bisDataNote" class="mv-muted" style="margin:0 0 8px;font-size:0.72rem">点击表头排序；点击国家行进入数据浏览器查看对应政府杠杆率序列。政府杠杆率、私人信贷缺口与 DSR 按 14 国当前横截面着色，空白为源数据未覆盖。</p>
        <div class="mv-table-scroll">
          <table class="mv-table mv-sortable-table" id="bisMatrixTable">
            <thead>
              <tr>
                ${BIS_TABLE_HEADERS.map(
                  (header) => `<th scope="col" data-sort="${header.key}" tabindex="0" aria-sort="none" style="${
                    header.align === "left" ? "text-align:left;" : ""
                  }white-space:nowrap"><span>${header.label}</span><span data-sort-arrow class="mv-muted" style="margin-left:4px"></span></th>`
                ).join("")}
              </tr>
            </thead>
            <tbody id="bisMatrixBody">
              <tr><td colspan="${BIS_TABLE_HEADERS.length}" class="mv-muted" style="text-align:center;padding:16px">正在加载 BIS 14 国数据…</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const navigateExplorer = (id) => {
    if (!id) return;
    if (typeof ctx?.navigate === "function") {
      ctx.navigate("explorer", { id });
      return;
    }
    window.location.href = `?view=explorer&id=${encodeURIComponent(id)}#explorer`;
  };

  const drawMts = () => {
    const canvas = root.querySelector("#fiscalMtsCanvas");
    const tooltip = root.querySelector("#fiscalMtsTip");
    if (!canvas) return;

    const allDates = unionDates(MTS_SERIES.map((item) => usData.get(item.id)));
    if (!allDates.length) return;
    const cutoff = computeRangeCutoff(allDates[allDates.length - 1], range);
    const dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
    if (!dates.length) return;

    const palette = getSeriesPalette();
    const series = MTS_SERIES.map((item, index) => ({
      name: item.label,
      values: stepLookupOnDates(usData.get(item.id)?.points, dates),
      unit: "十亿美元",
      color: palette[index % palette.length],
      axis: "left",
      type: "line",
    }));

    const legend = root.querySelector("#fiscalMtsLegend");
    if (legend) legend.innerHTML = inlineLegendHtml(series.map((item) => ({ label: item.name, color: item.color })));

    renderTimeSeriesChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(parseIsoDate),
      series,
    });
  };

  const drawRate = () => {
    const canvas = root.querySelector("#fiscalRateCanvas");
    const tooltip = root.querySelector("#fiscalRateTip");
    if (!canvas) return;

    const palette = getSeriesPalette();
    const ink = cssVar("--mv-ink-strong", "#181a1f");
    const title = root.querySelector("#fiscalRateTitle");
    const note = root.querySelector("#fiscalRateNote");
    let dates = [];
    let series = [];
    let refLines = [];

    if (rateMode === "fiscal") {
      const deficit = usData.get("us_fiscal_balance_fy");
      const tga = usData.get("us_tga_daily");
      const allDates = unionDates([deficit, tga]);
      if (!allDates.length) return;
      const cutoff = computeRangeCutoff(allDates[allDates.length - 1], range);
      dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
      if (!dates.length) return;

      series = [
        {
          name: "联邦财年赤字 / 盈余",
          values: stepLookupOnDates(deficit?.points, dates),
          unit: "十亿美元",
          color: palette[1],
          axis: "left",
          type: "line",
        },
        {
          name: "TGA 每日现金余额",
          values: stepLookupOnDates(tga?.points, dates),
          unit: "万亿美元",
          color: palette[0],
          axis: "right",
          type: "line",
        },
      ];
      refLines = [{ value: 0, label: "零轴", colorVar: "--mv-text-muted" }];
      if (title) title.textContent = "联邦财年赤字 / 盈余与 TGA 现金余额";
      if (note) note.textContent = "左轴：十亿美元 · 右轴：万亿美元 · 财年赤字为负值";
    } else {
      const allDates = unionDates(RATE_SERIES.map((item) => usData.get(item.id)));
      if (!allDates.length) return;
      const cutoff = computeRangeCutoff(allDates[allDates.length - 1], range);
      dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
      if (!dates.length) return;

      series = RATE_SERIES.map((item, index) => ({
        name: item.label,
        values: stepLookupOnDates(usData.get(item.id)?.points, dates),
        unit: "%",
        color: index === 0 ? ink : palette[(index + 1) % palette.length],
        axis: "left",
        type: "line",
      }));
      if (title) title.textContent = "美国国债存量分品种平均利率";
      if (note) note.textContent = "单位：% · 月度 · 全部 / Bills / Notes / Bonds 存量加权平均";
    }

    const legend = root.querySelector("#fiscalRateLegend");
    if (legend) legend.innerHTML = inlineLegendHtml(series.map((item) => ({ label: item.name, color: item.color })));

    renderTimeSeriesChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(parseIsoDate),
      series,
      refLines,
    });
  };

  const syncSortHeaders = () => {
    root.querySelectorAll("#bisMatrixTable th[data-sort]").forEach((th) => {
      const active = th.dataset.sort === sortKey;
      th.classList.toggle("sorted", active);
      th.setAttribute("aria-sort", active ? (sortDir === "asc" ? "ascending" : "descending") : "none");
      const arrow = th.querySelector("[data-sort-arrow]");
      if (arrow) arrow.textContent = active ? (sortDir === "asc" ? "↑" : "↓") : "";
    });
  };

  const renderBisTable = () => {
    const tbody = root.querySelector("#bisMatrixBody");
    if (!tbody) return;
    syncSortHeaders();

    if (bisLoading) {
      tbody.innerHTML = `<tr><td colspan="${BIS_TABLE_HEADERS.length}" class="mv-muted" style="text-align:center;padding:16px">正在加载 BIS 14 国数据…</td></tr>`;
      return;
    }

    const rows = BIS_COUNTRIES.map((country) => {
      const row = {
        cc: country.cc,
        label: country.label,
        date: "",
        govId: bisSeriesId(country.cc, BIS_FIELDS[0]),
      };
      for (const field of BIS_FIELDS) {
        const point = latestFinitePoint(bisData.get(bisSeriesId(country.cc, field)));
        row[field.key] = point ? point[1] : null;
        if (point?.[0] && point[0] > row.date) row.date = point[0];
      }
      if (!row.date) row.date = "—";
      return row;
    });

    const govDomain = extentOf(rows, "gov");
    const gapDomain = extentOf(rows, "gap");
    const dsrDomain = extentOf(rows, "dsr");

    const valueForSort = (row) => {
      if (sortKey === "country") return row.label;
      if (sortKey === "date") return row.date;
      return row[sortKey];
    };

    rows.sort((a, b) => {
      const aValue = valueForSort(a);
      const bValue = valueForSort(b);
      if (typeof aValue === "string" || typeof bValue === "string") {
        const compared = String(aValue).localeCompare(String(bValue), "zh-CN");
        return sortDir === "asc" ? compared : -compared;
      }
      const aValid = Number.isFinite(aValue);
      const bValid = Number.isFinite(bValue);
      if (!aValid && !bValid) return a.label.localeCompare(b.label, "zh-CN");
      if (!aValid) return 1;
      if (!bValid) return -1;
      return sortDir === "asc" ? aValue - bValue : bValue - aValue;
    });

    tbody.innerHTML = rows
      .map(
        (row) => `<tr class="mv-clickable-row" data-jump-exp="${row.govId}" tabindex="0" title="查看 ${row.label} 政府杠杆率序列">
          <td style="text-align:left"><strong>${row.label}</strong><div class="mv-muted" style="font-size:0.7rem">${row.cc.toUpperCase()}</div></td>
          ${heatCellHtml(row.gov, govDomain, "warm")}
          ${numericCellHtml(row.hh)}
          ${numericCellHtml(row.corp)}
          ${heatCellHtml(row.gap, gapDomain, "diverging")}
          ${heatCellHtml(row.dsr, dsrDomain, "teal")}
          <td class="num mv-muted">${row.date}</td>
        </tr>`
      )
      .join("");

    const note = root.querySelector("#bisDataNote");
    if (note) {
      const latest = rows
        .map((row) => row.date)
        .filter((date) => date && date !== "—")
        .sort()
        .pop();
      note.textContent = `BIS 最新季度 ${latest || "—"} · 点击表头排序；点击国家行进入数据浏览器查看对应政府杠杆率序列。政府杠杆率、私人信贷缺口与 DSR 按 14 国当前横截面着色，空白为源数据未覆盖。`;
    }
  };

  const applySort = (key) => {
    if (!key) return;
    if (sortKey === key) {
      sortDir = sortDir === "asc" ? "desc" : "asc";
    } else {
      sortKey = key;
      sortDir = key === "country" ? "asc" : "desc";
    }
    renderBisTable();
  };

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== "function") return;

      const rangeButton = target.closest("[data-fiscal-range]");
      if (rangeButton) {
        range = rangeButton.dataset.fiscalRange || "5Y";
        root.querySelectorAll("[data-fiscal-range]").forEach((button) => {
          const active = button.dataset.fiscalRange === range;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        drawMts();
        drawRate();
        return;
      }

      const modeButton = target.closest("[data-fiscal-rate-mode]");
      if (modeButton) {
        rateMode = modeButton.dataset.fiscalRateMode === "fiscal" ? "fiscal" : "rates";
        root.querySelectorAll("[data-fiscal-rate-mode]").forEach((button) => {
          const active = button.dataset.fiscalRateMode === rateMode;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        drawRate();
        return;
      }

      const sortHeader = target.closest("[data-sort]");
      if (sortHeader) {
        applySort(sortHeader.dataset.sort);
        return;
      }

      const jumpTarget = target.closest("[data-jump-exp]");
      if (jumpTarget) navigateExplorer(jumpTarget.dataset.jumpExp);
    },
    { signal: abort.signal }
  );

  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const target = event.target;
      if (!target || typeof target.closest !== "function") return;

      const sortHeader = target.closest("[data-sort]");
      if (sortHeader) {
        event.preventDefault();
        applySort(sortHeader.dataset.sort);
        return;
      }

      const jumpTarget = target.closest("[data-jump-exp]");
      if (jumpTarget && jumpTarget.tagName !== "BUTTON") {
        event.preventDefault();
        navigateExplorer(jumpTarget.dataset.jumpExp);
      }
    },
    { signal: abort.signal }
  );

  const redrawAll = () => {
    drawMts();
    drawRate();
    if (!bisLoading) renderBisTable();
  };

  const scheduleRedraw = () => {
    if (disposed || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!disposed) redrawAll();
    });
  };

  let resizeObserver = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => scheduleRedraw());
    resizeObserver.observe(root);
    addCleanup(() => resizeObserver.disconnect());
  }

  const onThemeChange = () => scheduleRedraw();
  window.addEventListener("mv-theme-change", onThemeChange);
  window.addEventListener("mv:themechange", onThemeChange);
  addCleanup(() => {
    window.removeEventListener("mv-theme-change", onThemeChange);
    window.removeEventListener("mv:themechange", onThemeChange);
  });

  if (typeof addObserver === "function") {
    try {
      const hostCleanup =
        addObserver.length >= 2 ? addObserver(root, scheduleRedraw) : addObserver(scheduleRedraw);
      if (typeof hostCleanup === "function") addCleanup(hostCleanup);
    } catch {
      // The host observer hook is optional; local observers already cover redraw.
    }
  }

  drawMts();
  drawRate();
  renderBisTable();

  const manifestAvailable = Boolean(store.getIndicatorMeta("us_debt_to_gdp_q"));
  const bisIds = manifestAvailable
    ? BIS_SERIES_IDS.filter((id) => Boolean(store.getIndicatorMeta(id)))
    : BIS_SERIES_IDS;
  const bisEntries = await Promise.all(
    bisIds.map((id) => store.loadSeries(id).catch(() => null))
  );
  if (!disposed) {
    bisData = new Map(bisIds.map((id, index) => [id, bisEntries[index]]));
    bisLoading = false;
    renderBisTable();
  }

  return cleanup;
}