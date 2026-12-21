/**
 * View B2: Global Central-Bank Policy Rates, Euro Sovereign Curves & USD Plumbing Desk.
 *
 * 01 全球 19 国央行政策利率周期与加/降息扩散矩阵
 *    - policy-rate levels for the G4 and 15 additional central banks
 *    - fixed-denominator 6M diffusion: share of 19 banks hiking vs cutting
 *    - cross-section table with 6M / 12M bp changes, 10Y percentile and update date
 * 02 欧元区 AAA 与全口径主权收益率曲线及外围主权利差
 *    - ECB AAA spot curve across 3M to 30Y, latest versus one year ago
 *    - Italy / France / Spain / UK 10Y spreads versus Germany in bp
 * 03 美元货币市场微观流动性管道 (NY Fed Plumbing)
 *    - SOFR 99-1 and 75-25 dispersion with SOFR daily volume KPI
 *    - bank reserves, Treasury General Account and ON RRP balances in USD trillions
 * 04 G3 央行资产负债表与人民银行结构性工具
 *    - Fed / ECB / BoJ total assets normalised to 2019-12 = 100
 *    - PBoC MLF, PSL, structural tools and treasury cash monthly net injections
 *
 * Data-only presentation: objective values, percentiles and change impulses.
 * No external URLs, no root-absolute asset paths, no emoji, no directional verdicts.
 */
import {
  computeRangeCutoff,
  formatNum as fmtNum,
  parseIsoDate as fmtDate,
} from "../analytics.js";
import {
  contrastTextForColor,
  getSeriesPalette,
  renderTimeSeriesChart as drawMultiLineChart,
  renderYieldCurveChart as drawYieldCurve,
  scaleHeatColor,
} from "../charts.js";
import { store } from "../store.js";

const DAY_MS = 86400000;
const ZERO_BP_THRESHOLD = 0.5;
const MAX_MONTH_STALE_DAYS = 62;
const MAX_QUARTER_STALE_DAYS = 120;

const CENTRAL_BANKS = [
  { id: "us_fed_funds", code: "US", name: "美国", bank: "美联储", g4: true },
  { id: "eu_ecb_dfr", code: "EU", name: "欧元区", bank: "欧洲央行", g4: true },
  { id: "jp_policy_rate", code: "JP", name: "日本", bank: "日本央行", g4: true },
  { id: "cn_lpr_1y", code: "CN", name: "中国", bank: "人民银行", g4: true },
  { id: "uk_boe_rate", code: "UK", name: "英国", bank: "英格兰银行", g4: false },
  { id: "ca_policy_rate", code: "CA", name: "加拿大", bank: "加拿大央行", g4: false },
  { id: "au_policy_rate", code: "AU", name: "澳大利亚", bank: "澳大利亚联储", g4: false },
  { id: "ch_policy_rate", code: "CH", name: "瑞士", bank: "瑞士央行", g4: false },
  { id: "se_policy_rate", code: "SE", name: "瑞典", bank: "瑞典央行", g4: false },
  { id: "no_policy_rate", code: "NO", name: "挪威", bank: "挪威央行", g4: false },
  { id: "nz_policy_rate", code: "NZ", name: "新西兰", bank: "新西兰联储", g4: false },
  { id: "kr_policy_rate", code: "KR", name: "韩国", bank: "韩国央行", g4: false },
  { id: "in_policy_rate", code: "IN", name: "印度", bank: "印度储备银行", g4: false },
  { id: "br_policy_rate", code: "BR", name: "巴西", bank: "巴西央行", g4: false },
  { id: "mx_policy_rate", code: "MX", name: "墨西哥", bank: "墨西哥央行", g4: false },
  { id: "id_policy_rate", code: "ID", name: "印度尼西亚", bank: "印度尼西亚央行", g4: false },
  { id: "tr_policy_rate", code: "TR", name: "土耳其", bank: "土耳其央行", g4: false },
  { id: "za_policy_rate", code: "ZA", name: "南非", bank: "南非储备银行", g4: false },
  { id: "pl_policy_rate", code: "PL", name: "波兰", bank: "波兰央行", g4: false },
];

const POLICY_IDS = CENTRAL_BANKS.map((bank) => bank.id);
const G4_IDS = CENTRAL_BANKS.filter((bank) => bank.g4).map((bank) => bank.id);

const EU_TENORS = [
  { label: "3M", id: "eu_ecb_aaa_3m" },
  { label: "6M", id: "eu_ecb_aaa_6m" },
  { label: "1Y", id: "eu_ecb_aaa_1y" },
  { label: "2Y", id: "eu_aaa_2y_yield" },
  { label: "5Y", id: "eu_ecb_aaa_5y" },
  { label: "7Y", id: "eu_ecb_aaa_7y" },
  { label: "10Y", id: "eu_aaa_10y_yield" },
  { label: "20Y", id: "eu_ecb_aaa_20y" },
  { label: "30Y", id: "eu_ecb_aaa_30y" },
];

const EU_SPREADS = [
  { id: "spread_it_de_10y", label: "意德 BTP − Bund" },
  { id: "spread_fr_de_10y", label: "法德 OAT − Bund" },
  { id: "spread_es_de_10y", label: "西德 Bonos − Bund" },
  { id: "spread_uk_de_10y", label: "英德 Gilt − Bund" },
];

const EU_IDS = [
  ...EU_TENORS.map((tenor) => tenor.id),
  "eu_ecb_all_2y",
  "eu_ecb_all_10y",
  ...EU_SPREADS.map((spread) => spread.id),
];

const USD_MICRO_IDS = [
  "us_sofr",
  "us_fed_funds",
  "us_sofr_effr_spread",
  "us_sofr_p99_p1_spread",
  "us_sofr_p75_p25_spread",
  "us_sofr_nyfed_vol",
  "us_nyfed_rrp_accepted",
  "us_tga_daily",
  "us_bank_reserves",
];

const G3_IDS = ["us_fed_assets", "eu_ecb_assets", "jp_boj_assets"];

const PBOC_TOOLS = [
  { id: "cn_pboc_mlf_net", label: "MLF 中期借贷便利", short: "MLF" },
  { id: "cn_pboc_psl_net", label: "PSL 抵押补充贷款", short: "PSL" },
  { id: "cn_pboc_structural_net", label: "结构性货币政策工具", short: "结构性工具" },
  { id: "cn_pboc_treasury_cash_net", label: "中央国库现金管理", short: "国库现金定存" },
];

const PBOC_IDS = PBOC_TOOLS.map((tool) => tool.id);

const ALL_IDS = [
  ...new Set([
    ...POLICY_IDS,
    ...EU_IDS,
    ...USD_MICRO_IDS,
    ...G3_IDS,
    ...PBOC_IDS,
  ]),
];

function asPoints(series) {
  const raw = Array.isArray(series?.points) ? series.points : [];
  return raw
    .filter((point) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[1])))
    .map((point) => [String(point[0]).slice(0, 10), Number(point[1])])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

function lastPoint(points) {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    if (Number.isFinite(points[index][1])) return points[index];
  }
  return null;
}

function shiftMonths(dateStr, months) {
  const timestamp = fmtDate(dateStr);
  if (!Number.isFinite(timestamp)) return "";
  const date = new Date(timestamp);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
  date.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return date.toISOString().slice(0, 10);
}

function valueAtOrBefore(points, targetDate, maxGapDays = MAX_QUARTER_STALE_DAYS) {
  if (!points.length || !targetDate) return null;
  const target = fmtDate(targetDate);
  if (!Number.isFinite(target)) return null;
  let low = 0;
  let high = points.length - 1;
  let index = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (points[mid][0] <= targetDate) {
      index = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (index < 0) return null;
  const [date, value] = points[index];
  if ((target - fmtDate(date)) / DAY_MS > maxGapDays) return null;
  return { date, value };
}

function alignOnDates(points, dates, maxGapDays = MAX_MONTH_STALE_DAYS) {
  if (!points.length) return dates.map(() => null);
  let cursor = 0;
  let last = null;
  return dates.map((date) => {
    while (cursor < points.length && points[cursor][0] <= date) {
      last = points[cursor];
      cursor += 1;
    }
    if (!last) return null;
    if ((fmtDate(date) - fmtDate(last[0])) / DAY_MS > maxGapDays) return null;
    return last[1];
  });
}

function monthEnds(startDate, endDate) {
  const start = new Date(fmtDate(startDate));
  const end = new Date(fmtDate(endDate));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const out = [];
  while (true) {
    const monthEnd = new Date(Date.UTC(year, month + 1, 0));
    if (monthEnd > end) break;
    if (monthEnd >= start) out.push(monthEnd.toISOString().slice(0, 10));
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return out;
}

function mean(values) {
  const usable = values.filter((value) => Number.isFinite(value));
  if (!usable.length) return null;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

function median(values) {
  const usable = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!usable.length) return null;
  const mid = Math.floor(usable.length / 2);
  return usable.length % 2 ? usable[mid] : (usable[mid - 1] + usable[mid]) / 2;
}

function percentileRank(points, current, years = 10) {
  if (!points.length || !Number.isFinite(current)) return null;
  const latest = lastPoint(points);
  if (!latest) return null;
  const cutoff = shiftMonths(latest[0], -years * 12);
  const values = points
    .filter((point) => point[0] >= cutoff && Number.isFinite(point[1]))
    .map((point) => point[1]);
  if (!values.length) return null;
  return (values.filter((value) => value <= current).length / values.length) * 100;
}

function signedBp(value) {
  if (!Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${fmtNum(value, 1)}`;
}

function signedInteger(value) {
  if (!Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${fmtNum(value, 0)}`;
}

function deltaClass(value) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.05) return "";
  return value > 0 ? "mv-cell-pos" : "mv-cell-neg";
}

function inlineLegendHtml(items) {
  return `<div class="mv-inline-legend">${items
    .map(
      (item) =>
        `<span><i class="mv-legend-dot" style="background:${
          item.color.startsWith("--") ? `var(${item.color})` : item.color
        }"></i>${item.label}</span>`
    )
    .join("")}</div>`;
}

function kpiCardHtml(label, value, unit, note) {
  return `<div class="mv-card" style="min-width:0">
    <div class="mv-muted" style="font-size:0.72rem;font-weight:650;line-height:1.35">${label}</div>
    <div style="display:flex;align-items:baseline;gap:5px;margin:5px 0 4px;flex-wrap:wrap">
      <span class="num" style="font-size:1.32rem;font-weight:700;line-height:1.1">${value}</span>
      <span class="mv-card-unit">${unit}</span>
    </div>
    <div class="mv-muted num" style="font-size:0.68rem;line-height:1.4">${note}</div>
  </div>`;
}

function percentileCellHtml(value) {
  if (!Number.isFinite(value)) return `<td class="num mv-muted">—</td>`;
  const background = scaleHeatColor(value, 0, 100, "warm");
  const foreground = contrastTextForColor(background);
  return `<td class="num" style="background:${background};color:${foreground};font-weight:650">${fmtNum(
    value,
    1
  )}%</td>`;
}

function signedBpCellHtml(value) {
  if (!Number.isFinite(value)) return `<td class="num mv-muted">—</td>`;
  const cls = deltaClass(value);
  return `<td class="num ${cls}">${signedBp(value)}</td>`;
}

function monthKey(dateStr) {
  return String(dateStr || "").slice(0, 7);
}

/**
 * The public store currently exposes loadSeries per indicator. This adapter keeps
 * the desk code on a single batch entry point and uses a store-level batch loader
 * when the host provides one.
 */
async function ensureIndicatorsLoaded(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (typeof store.ensureIndicatorsLoaded === "function") {
    try {
      const loaded = await store.ensureIndicatorsLoaded(unique);
      if (loaded instanceof Map) return loaded;
      if (Array.isArray(loaded)) {
        return new Map(unique.map((id, index) => [id, loaded[index] ?? null]));
      }
      if (loaded && typeof loaded === "object") {
        return new Map(unique.map((id) => [id, loaded[id] ?? null]));
      }
    } catch {
      // Fall back to per-series loading below.
    }
  }
  const entries = await Promise.all(
    unique.map(async (id) => [id, await store.loadSeries(id).catch(() => null)])
  );
  return new Map(entries);
}

function bindChartTooltip(canvas, tooltipEl) {
  if (!canvas) return () => {};
  if (tooltipEl?.id) canvas.setAttribute("aria-describedby", tooltipEl.id);
  canvas.setAttribute("tabindex", "0");
  const onKeyDown = (event) => {
    if (event.key === "Escape" && tooltipEl) tooltipEl.classList.add("hidden");
  };
  canvas.addEventListener("keydown", onKeyDown);
  return () => canvas.removeEventListener("keydown", onKeyDown);
}

export async function mountCentralBanksDesk(root, ctx, addObserver) {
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
        // Release every observer even if an individual teardown fails.
      }
    }
  };

  root.innerHTML = `<div class="mv-loading-screen"><div class="mv-spinner"></div><p>正在加载全球央行、欧元区曲线与美元流动性数据…</p></div>`;

  await store.loadManifest().catch(() => null);
  if (disposed) return cleanup;

  const loaded = await ensureIndicatorsLoaded(ALL_IDS);
  if (disposed) return cleanup;

  const cleanData = new Map();
  for (const id of ALL_IDS) cleanData.set(id, asPoints(loaded.get(id)));

  const pointsOf = (id) => cleanData.get(id) || [];

  let bankSort = "level";
  let euRange = "10Y";
  let usdRange = "5Y";

  const latestDate = (id) => {
    const point = lastPoint(pointsOf(id));
    return point ? point[0] : "";
  };

  const asOfDate =
    [...POLICY_IDS, ...EU_IDS, ...USD_MICRO_IDS, ...G3_IDS, ...PBOC_IDS]
      .map(latestDate)
      .filter(Boolean)
      .sort()
      .pop() || "—";

  const bankRows = CENTRAL_BANKS.map((bank) => {
    const points = pointsOf(bank.id);
    const latest = lastPoint(points);
    if (!latest) {
      return { bank, points, latest: null, date: "—", chg6: null, chg12: null, percentile: null };
    }
    const sixMonthsAgo = valueAtOrBefore(points, shiftMonths(latest[0], -6), MAX_QUARTER_STALE_DAYS);
    const twelveMonthsAgo = valueAtOrBefore(points, shiftMonths(latest[0], -12), MAX_QUARTER_STALE_DAYS);
    return {
      bank,
      points,
      latest: latest[1],
      date: latest[0],
      chg6: sixMonthsAgo ? (latest[1] - sixMonthsAgo.value) * 100 : null,
      chg12: twelveMonthsAgo ? (latest[1] - twelveMonthsAgo.value) * 100 : null,
      percentile: percentileRank(points, latest[1], 10),
    };
  });

  const g4Mean = mean(
    bankRows.filter((row) => G4_IDS.includes(row.bank.id)).map((row) => row.latest)
  );
  const hikes = bankRows.filter((row) => Number.isFinite(row.chg6) && row.chg6 > ZERO_BP_THRESHOLD).length;
  const cuts = bankRows.filter((row) => Number.isFinite(row.chg6) && row.chg6 < -ZERO_BP_THRESHOLD).length;
  const policyMedian = median(bankRows.map((row) => row.latest));

  const diffusion = (() => {
    const lastBankDate = POLICY_IDS.map(latestDate).filter(Boolean).sort().pop();
    if (!lastBankDate) return [];
    const dates = monthEnds("2005-01-01", lastBankDate);
    const aligned = CENTRAL_BANKS.map((bank) =>
      alignOnDates(pointsOf(bank.id), dates, MAX_MONTH_STALE_DAYS)
    );
    return dates.map((date, index) => {
      if (index < 6) return { date, upPct: null, downPct: null, upCount: null, downCount: null };
      let upCount = 0;
      let downCount = 0;
      for (const values of aligned) {
        const current = values[index];
        const prior = values[index - 6];
        if (!Number.isFinite(current) || !Number.isFinite(prior)) continue;
        const changeBp = (current - prior) * 100;
        if (changeBp > ZERO_BP_THRESHOLD) upCount += 1;
        else if (changeBp < -ZERO_BP_THRESHOLD) downCount += 1;
      }
      return {
        date,
        upPct: (upCount / CENTRAL_BANKS.length) * 100,
        downPct: (downCount / CENTRAL_BANKS.length) * 100,
        upCount,
        downCount,
      };
    });
  })();

  const euCurve = (() => {
    const anchors = EU_TENORS.map((tenor) => latestDate(tenor.id)).filter(Boolean).sort();
    const anchor = anchors.length ? anchors[anchors.length - 1] : "";
    if (!anchor) return { anchor: "", priorAnchor: "", latest: [], prior: [] };
    const priorAnchor = shiftMonths(anchor, -12);
    const latest = EU_TENORS.map((tenor) => {
      const found = valueAtOrBefore(pointsOf(tenor.id), anchor, MAX_QUARTER_STALE_DAYS);
      return found ? found.value : null;
    });
    const prior = EU_TENORS.map((tenor) => {
      const found = valueAtOrBefore(pointsOf(tenor.id), priorAnchor, MAX_QUARTER_STALE_DAYS);
      return found ? found.value : null;
    });
    return { anchor, priorAnchor, latest, prior };
  })();

  const euTenorValue = (label, source) => {
    const index = EU_TENORS.findIndex((tenor) => tenor.label === label);
    return index >= 0 ? source[index] : null;
  };

  const eu2y = euTenorValue("2Y", euCurve.latest);
  const eu10y = euTenorValue("10Y", euCurve.latest);
  const eu30y = euTenorValue("30Y", euCurve.latest);
  const euSlope = Number.isFinite(eu2y) && Number.isFinite(eu10y) ? (eu10y - eu2y) * 100 : null;
  const eu2yPrior = euTenorValue("2Y", euCurve.prior);
  const eu10yPrior = euTenorValue("10Y", euCurve.prior);
  const eu30yPrior = euTenorValue("30Y", euCurve.prior);

  const usdKpi = (() => {
    const volume = lastPoint(pointsOf("us_sofr_nyfed_vol"));
    const p99 = lastPoint(pointsOf("us_sofr_p99_p1_spread"));
    const p75 = lastPoint(pointsOf("us_sofr_p75_p25_spread"));
    const spread = lastPoint(pointsOf("us_sofr_effr_spread"));
    return {
      volume,
      p99,
      p75,
      spread,
      p99Percentile: p99
        ? percentileRank(pointsOf("us_sofr_p99_p1_spread"), p99[1], 1)
        : null,
      p75Percentile: p75
        ? percentileRank(pointsOf("us_sofr_p75_p25_spread"), p75[1], 1)
        : null,
      spreadPercentile: spread
        ? percentileRank(pointsOf("us_sofr_effr_spread"), spread[1], 1)
        : null,
    };
  })();

  const g3Series = G3_IDS.map((id) => {
    const points = pointsOf(id);
    const base = valueAtOrBefore(points, "2019-12-31", MAX_MONTH_STALE_DAYS);
    if (!base || base.value === 0) return { id, points: [], base: null };
    return {
      id,
      base,
      points: points
        .filter((point) => point[0] >= "2019-01-01")
        .map((point) => [point[0], (point[1] / base.value) * 100]),
    };
  });

  const pbocByMonth = new Map();
  const pbocLatest = new Map();
  const pbocRecentSum = new Map();
  for (const tool of PBOC_TOOLS) {
    const points = pointsOf(tool.id);
    const byMonth = new Map();
    for (const [date, value] of points) byMonth.set(monthKey(date), value);
    pbocByMonth.set(tool.id, byMonth);
    const latest = lastPoint(points);
    pbocLatest.set(tool.id, latest);
    const recent = points.slice(-3).map((point) => point[1]);
    pbocRecentSum.set(tool.id, recent.length ? recent.reduce((sum, value) => sum + value, 0) : null);
  }
  const pbocMonths = [
    ...new Set(PBOC_TOOLS.flatMap((tool) => [...(pbocByMonth.get(tool.id)?.keys() || [])])),
  ]
    .sort()
    .slice(-12)
    .reverse();

  const bankRowHtml = (row) => {
    const bank = row.bank;
    return `<tr data-jump-exp="${bank.id}" tabindex="0" title="在数据浏览器打开 ${bank.name} ${bank.bank} 政策利率" style="cursor:pointer">
      <td><span class="mono mv-muted" style="font-size:0.7rem;margin-right:6px">${bank.code}</span>${bank.name}<span class="mv-muted" style="margin-left:6px">${bank.bank}</span></td>
      <td class="num" style="font-weight:650">${fmtNum(row.latest, 2)}</td>
      ${signedBpCellHtml(row.chg6)}
      ${signedBpCellHtml(row.chg12)}
      ${percentileCellHtml(row.percentile)}
      <td class="num mv-muted">${row.date}</td>
    </tr>`;
  };

  root.innerHTML = `
    <section class="mv-fade-in" aria-label="全球央行货币政策、欧债曲线与美元流动性全景台">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px">
        <div style="min-width:0">
          <div class="mv-muted mono" style="font-size:0.7rem;letter-spacing:0.06em;font-weight:700">B2 · GLOBAL CENTRAL BANKS / EURO CURVES / USD PLUMBING</div>
          <h2 style="margin:3px 0 3px;font-size:1.18rem;line-height:1.3">全球央行货币政策、欧债曲线与美元流动性全景台</h2>
          <p class="mv-muted" style="margin:0;font-size:0.8rem">19 国政策利率与 6M 扩散 · 欧元区 AAA 即期曲线与 10Y 主权利差 · SOFR 分位离散度与三大美元流动性账户 · G3 资产负债表与人民银行月度工具</p>
        </div>
        <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">数据截点 ${asOfDate}</span>
      </div>

      <div style="display:grid;gap:14px">

        <div class="mv-card" style="min-width:0">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div style="min-width:0">
              <h3 style="margin:0 0 2px;font-size:0.96rem">01 · 全球 19 国央行政策利率周期与加/降息扩散矩阵</h3>
              <p class="mv-muted" style="margin:0;font-size:0.78rem">G4 与 15 家央行最新基准利率 · 每月末相对 6 个月前的上行/下行家数占比（分母固定为 19 国） · 横截面历史分位</p>
            </div>
            <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">19 CENTRAL BANKS · 2005 TO PRESENT</span>
          </div>

          <div class="mv-kpi-grid mv-lab-kpi-grid mv-lab-kpi-4">
            ${kpiCardHtml(
              "G4 最新基准利率均值",
              fmtNum(g4Mean, 2),
              "%",
              `美 / 欧 / 日 / 中 · 19 国截面`
            )}
            ${kpiCardHtml(
              "近 6 个月加息家数",
              String(hikes),
              "国 / 19",
              `6M 变动 > +${ZERO_BP_THRESHOLD} bp`
            )}
            ${kpiCardHtml(
              "近 6 个月降息家数",
              String(cuts),
              "国 / 19",
              `6M 变动 < −${ZERO_BP_THRESHOLD} bp`
            )}
            ${kpiCardHtml(
              "19 国最新政策利率中位数",
              fmtNum(policyMedian, 2),
              "%",
              "横截面中位数 · 各期限口径不同"
            )}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <div style="min-width:0">
              <h4 style="margin:0 0 1px;font-size:0.9rem">全球央行近 6M 变动扩散</h4>
              <p class="mv-muted" style="margin:0;font-size:0.72rem">单位：% · 月度 · 上行/下行家数占 19 国比例；样本缺失不计入方向计数</p>
            </div>
            <div class="mv-seg" id="cbBankSortSeg" role="group" aria-label="政策利率表排序">
              <button type="button" class="mv-seg-btn ${bankSort === "level" ? "active" : ""}" data-bank-sort="level" aria-pressed="${bankSort === "level"}">按最新利率</button>
              <button type="button" class="mv-seg-btn ${bankSort === "chg6" ? "active" : ""}" data-bank-sort="chg6" aria-pressed="${bankSort === "chg6"}">按 6M 变动</button>
            </div>
          </div>
          <div id="cbDiffusionLegend"></div>
          <div class="mv-chart-wrap" style="height:272px">
            <canvas id="cbDiffusionCanvas" aria-label="全球央行 6 个月变动扩散图"></canvas>
            <div id="cbDiffusionTip" class="mv-tooltip hidden"></div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin:10px 0 6px">
            <div style="min-width:0">
              <h4 style="margin:0 0 1px;font-size:0.9rem">19 国政策利率对比表</h4>
              <p id="cbBankCount" class="mv-muted" style="margin:0;font-size:0.72rem">近 6M 上行 ${hikes} 国 · 下行 ${cuts} 国 · 其余 ${19 - hikes - cuts} 国持平或样本缺失</p>
            </div>
            <span class="mv-muted mono" style="font-size:0.68rem;white-space:nowrap">点击行进入数据浏览器</span>
          </div>
          <div class="mv-table-scroll" style="max-height:430px">
            <table class="mv-table" aria-label="19 国央行政策利率对比表">
              <thead>
                <tr>
                  <th scope="col">国家 / 央行</th>
                  <th scope="col">最新利率 (%)</th>
                  <th scope="col">6M 变动 (bp)</th>
                  <th scope="col">12M 变动 (bp)</th>
                  <th scope="col">10Y 历史分位</th>
                  <th scope="col">更新日期</th>
                </tr>
              </thead>
              <tbody id="cbBankBody">
                <tr><td colspan="6" class="mv-muted" style="text-align:center;padding:16px">正在整理 19 国横截面…</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="mv-card" style="min-width:0">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div style="min-width:0">
              <h3 style="margin:0 0 2px;font-size:0.96rem">02 · 欧元区 AAA 与全口径主权收益率曲线及外围主权利差</h3>
              <p class="mv-muted" style="margin:0;font-size:0.78rem">ECB AAA 即期曲线 3M 至 30Y 最新与 12 个月前对比 · 意/法/西/英 10Y 对德国 10Y 利差</p>
            </div>
            <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">ECB SDMX · 9 TENORS</span>
          </div>

          <div class="mv-kpi-grid mv-lab-kpi-grid mv-lab-kpi-4">
            ${kpiCardHtml(
              "欧元区 AAA 2Y",
              fmtNum(eu2y, 2),
              "%",
              `12M 变动 ${signedBp(Number.isFinite(eu2y) && Number.isFinite(eu2yPrior) ? (eu2y - eu2yPrior) * 100 : null)} bp`
            )}
            ${kpiCardHtml(
              "欧元区 AAA 10Y",
              fmtNum(eu10y, 2),
              "%",
              `12M 变动 ${signedBp(Number.isFinite(eu10y) && Number.isFinite(eu10yPrior) ? (eu10y - eu10yPrior) * 100 : null)} bp`
            )}
            ${kpiCardHtml(
              "欧元区 AAA 30Y",
              fmtNum(eu30y, 2),
              "%",
              `12M 变动 ${signedBp(Number.isFinite(eu30y) && Number.isFinite(eu30yPrior) ? (eu30y - eu30yPrior) * 100 : null)} bp`
            )}
            ${kpiCardHtml(
              "AAA 10Y − 2Y 期限利差",
              signedBp(euSlope),
              "bp",
              `最新曲线锚点 ${euCurve.anchor || "—"}`
            )}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(390px,1fr));gap:14px;align-items:start">
            <section style="min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                <div style="min-width:0">
                  <h4 style="margin:0 0 1px;font-size:0.9rem">欧元区 AAA 主权即期收益率曲线</h4>
                  <p class="mv-muted" style="margin:0;font-size:0.72rem">单位：% · 3M / 6M / 1Y / 2Y / 5Y / 7Y / 10Y / 20Y / 30Y</p>
                </div>
              </div>
              <div id="cbEuCurveLegend"></div>
              <div class="mv-chart-wrap" style="height:300px">
                <canvas id="cbEuCurveCanvas" aria-label="欧元区 AAA 主权即期收益率曲线"></canvas>
                <div id="cbEuCurveTip" class="mv-tooltip hidden"></div>
              </div>
            </section>

            <section style="min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                <div style="min-width:0">
                  <h4 style="margin:0 0 1px;font-size:0.9rem">欧洲主权 10Y 利差走势</h4>
                  <p class="mv-muted" style="margin:0;font-size:0.72rem">单位：bp · 月度 · 各国 10Y 收益率减德国 10Y</p>
                </div>
                <div class="mv-seg" id="cbEuRangeSeg" role="group" aria-label="欧洲主权利差时间窗口">
                  ${["5Y", "10Y", "20Y", "MAX"]
                    .map(
                      (range) =>
                        `<button type="button" class="mv-seg-btn ${
                          euRange === range ? "active" : ""
                        }" data-eu-range="${range}" aria-pressed="${euRange === range}">${range}</button>`
                    )
                    .join("")}
                </div>
              </div>
              <div id="cbEuSpreadLegend"></div>
              <div class="mv-chart-wrap" style="height:300px">
                <canvas id="cbEuSpreadCanvas" aria-label="欧洲主权 10 年期利差走势"></canvas>
                <div id="cbEuSpreadTip" class="mv-tooltip hidden"></div>
              </div>
            </section>
          </div>
          <p class="mv-muted" style="margin:8px 0 0;font-size:0.7rem">曲线取各期限最新可得观测；利差为月度末观测，正值表示该国 10Y 收益率高于德国 10Y。</p>
        </div>

        <div class="mv-card" style="min-width:0">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div style="min-width:0">
              <h3 style="margin:0 0 2px;font-size:0.96rem">03 · 美元货币市场微观流动性管道 (NY Fed Plumbing)</h3>
              <p class="mv-muted" style="margin:0;font-size:0.78rem">SOFR 99-1 尾部离散度与 75-25 四分位离散度 · 准备金 / TGA / ON RRP 三大账户余额</p>
            </div>
            <div class="mv-seg" id="cbUsdRangeSeg" role="group" aria-label="美元流动性图表时间窗口">
              ${["3Y", "5Y", "10Y", "MAX"]
                .map(
                  (range) =>
                    `<button type="button" class="mv-seg-btn ${
                      usdRange === range ? "active" : ""
                    }" data-usd-range="${range}" aria-pressed="${usdRange === range}">${range}</button>`
                )
                .join("")}
            </div>
          </div>

          <div class="mv-kpi-grid mv-lab-kpi-grid mv-lab-kpi-4">
            ${kpiCardHtml(
              "SOFR 日成交量",
              fmtNum(usdKpi.volume?.[1], 0),
              "十亿美元",
              `最新 ${usdKpi.volume?.[0] || "—"} · NY Fed 每日成交`
            )}
            ${kpiCardHtml(
              "SOFR 99-1 分位离散度",
              fmtNum(usdKpi.p99?.[1], 2),
              "%",
              `近 1 年分位 ${fmtNum(usdKpi.p99Percentile, 1)}% · ${usdKpi.p99?.[0] || "—"}`
            )}
            ${kpiCardHtml(
              "SOFR 75-25 四分位离散度",
              fmtNum(usdKpi.p75?.[1], 2),
              "%",
              `近 1 年分位 ${fmtNum(usdKpi.p75Percentile, 1)}% · ${usdKpi.p75?.[0] || "—"}`
            )}
            ${kpiCardHtml(
              "SOFR − EFFR 利差",
              fmtNum(usdKpi.spread?.[1], 0),
              "bp",
              `近 1 年分位 ${fmtNum(usdKpi.spreadPercentile, 1)}% · ${usdKpi.spread?.[0] || "—"}`
            )}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(390px,1fr));gap:14px;align-items:start">
            <section style="min-width:0">
              <h4 style="margin:0 0 1px;font-size:0.9rem">SOFR 分位离散度</h4>
              <p class="mv-muted" style="margin:0 0 6px;font-size:0.72rem">单位：% · 日频 · 第 99 与第 1 百分位之差、第 75 与第 25 百分位之差</p>
              <div id="cbUsdDispersionLegend"></div>
              <div class="mv-chart-wrap" style="height:300px">
                <canvas id="cbUsdDispersionCanvas" aria-label="SOFR 分位离散度走势"></canvas>
                <div id="cbUsdDispersionTip" class="mv-tooltip hidden"></div>
              </div>
            </section>

            <section style="min-width:0">
              <h4 style="margin:0 0 1px;font-size:0.9rem">联储准备金 / TGA / ON RRP 三大账户</h4>
              <p class="mv-muted" style="margin:0 0 6px;font-size:0.72rem">单位：万亿美元 · ON RRP 由十亿美元折算；周频与日频按观测日对齐</p>
              <div id="cbUsdPoolLegend"></div>
              <div class="mv-chart-wrap" style="height:300px">
                <canvas id="cbUsdPoolCanvas" aria-label="联储准备金、TGA 与 ON RRP 余额走势"></canvas>
                <div id="cbUsdPoolTip" class="mv-tooltip hidden"></div>
              </div>
              <p id="cbUsdPoolLatest" class="mv-muted num" style="margin:6px 0 0;font-size:0.7rem">准备金 — · TGA — · ON RRP —</p>
            </section>
          </div>
        </div>

        <div class="mv-card" style="min-width:0">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div style="min-width:0">
              <h3 style="margin:0 0 2px;font-size:0.96rem">04 · G3 央行资产负债表与人民银行结构性工具</h3>
              <p class="mv-muted" style="margin:0;font-size:0.78rem">美联储 / 欧洲央行 / 日本央行总资产归一化指数（2019-12 = 100） · 人民银行 MLF、PSL、结构性工具与国库现金定存月度净投放</p>
            </div>
            <span class="mv-muted mono" style="font-size:0.7rem;white-space:nowrap">G3 BALANCE SHEETS · PBoC MONTHLY TOOLS</span>
          </div>

          <div class="mv-kpi-grid mv-lab-kpi-grid mv-lab-kpi-4">
            ${PBOC_TOOLS.map((tool) => {
              const latest = pbocLatest.get(tool.id);
              const recent = pbocRecentSum.get(tool.id);
              return kpiCardHtml(
                tool.label,
                signedInteger(latest?.[1]),
                "亿元",
                `最新 ${latest?.[0] || "—"} · 近 3 期合计 ${signedInteger(recent)} 亿元`
              );
            }).join("")}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;align-items:start">
            <section style="min-width:0">
              <h4 style="margin:0 0 1px;font-size:0.9rem">G3 央行总资产归一化指数</h4>
              <p class="mv-muted" style="margin:0 0 6px;font-size:0.72rem">2019-12 = 100 · 各央行以 2019-12 最近可得观测为基期 · 周频与月频按观测日对齐</p>
              <div id="cbG3Legend"></div>
              <div class="mv-chart-wrap" style="height:310px">
                <canvas id="cbG3Canvas" aria-label="G3 央行总资产归一化指数"></canvas>
                <div id="cbG3Tip" class="mv-tooltip hidden"></div>
              </div>
            </section>

            <section style="min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                <div style="min-width:0">
                  <h4 style="margin:0 0 1px;font-size:0.9rem">人民银行结构性工具月度净投放</h4>
                  <p class="mv-muted" style="margin:0;font-size:0.72rem">单位：亿元 · 最近 12 个月 · 合计为四项可得数据之和</p>
                </div>
              </div>
              <div class="mv-table-scroll" style="max-height:310px">
                <table class="mv-table" aria-label="人民银行结构性工具月度净投放汇总表">
                  <thead>
                    <tr>
                      <th scope="col">月份</th>
                      ${PBOC_TOOLS.map((tool) => `<th scope="col">${tool.short}</th>`).join("")}
                      <th scope="col">合计</th>
                    </tr>
                  </thead>
                  <tbody id="cbPbocBody">
                    <tr><td colspan="6" class="mv-muted" style="text-align:center;padding:16px">正在整理月度工具数据…</td></tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>

      </div>
    </section>
  `;

  const tooltipBindings = [
    ["#cbDiffusionCanvas", "#cbDiffusionTip"],
    ["#cbEuCurveCanvas", "#cbEuCurveTip"],
    ["#cbEuSpreadCanvas", "#cbEuSpreadTip"],
    ["#cbUsdDispersionCanvas", "#cbUsdDispersionTip"],
    ["#cbUsdPoolCanvas", "#cbUsdPoolTip"],
    ["#cbG3Canvas", "#cbG3Tip"],
  ];
  for (const [canvasSelector, tooltipSelector] of tooltipBindings) {
    addCleanup(
      bindChartTooltip(root.querySelector(canvasSelector), root.querySelector(tooltipSelector))
    );
  }

  const renderBankRows = () => {
    const body = root.querySelector("#cbBankBody");
    if (!body) return;
    const rows = bankRows.toSorted((a, b) => {
      const key = bankSort === "chg6" ? "chg6" : "latest";
      const aValue = a[key];
      const bValue = b[key];
      const aFinite = Number.isFinite(aValue);
      const bFinite = Number.isFinite(bValue);
      if (!aFinite && !bFinite) return a.bank.code.localeCompare(b.bank.code);
      if (!aFinite) return 1;
      if (!bFinite) return -1;
      return bValue - aValue;
    });
    body.innerHTML = rows.map(bankRowHtml).join("");
  };

  const renderPbocTable = () => {
    const body = root.querySelector("#cbPbocBody");
    if (!body) return;
    body.innerHTML = pbocMonths
      .map((month) => {
        const values = PBOC_TOOLS.map((tool) => pbocByMonth.get(tool.id)?.get(month) ?? null);
        const available = values.filter((value) => Number.isFinite(value));
        const total = available.length ? available.reduce((sum, value) => sum + value, 0) : null;
        return `<tr>
          <td class="mono">${month}</td>
          ${values
            .map((value) => {
              if (!Number.isFinite(value)) return `<td class="num mv-muted">—</td>`;
              return `<td class="num ${deltaClass(value)}">${signedInteger(value)}</td>`;
            })
            .join("")}
          <td class="num" style="font-weight:650">${signedInteger(total)}</td>
        </tr>`;
      })
      .join("");
  };

  const drawDiffusion = () => {
    const canvas = root.querySelector("#cbDiffusionCanvas");
    const tooltip = root.querySelector("#cbDiffusionTip");
    if (!canvas || !diffusion.length) return;
    const palette = getSeriesPalette();
    const dates = diffusion.map((row) => row.date);
    const series = [
      {
        name: "较 6 个月前上行家数占比",
        values: diffusion.map((row) => row.upPct),
        unit: "%",
        color: palette[0],
        axis: "left",
        type: "line",
      },
      {
        name: "较 6 个月前下行家数占比",
        values: diffusion.map((row) => row.downPct),
        unit: "%",
        color: palette[1],
        axis: "left",
        type: "line",
        fill: false,
      },
    ];
    const legend = root.querySelector("#cbDiffusionLegend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        series.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawMultiLineChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(fmtDate),
      series,
      yLeftBounds: { min: 0, max: 100 },
      refLines: [{ value: 50, label: "50%" }],
      showExtrema: false,
      showPriceTag: false,
    });
  };

  const drawEuCurve = () => {
    const canvas = root.querySelector("#cbEuCurveCanvas");
    const tooltip = root.querySelector("#cbEuCurveTip");
    if (!canvas || !euCurve.anchor) return;
    const palette = getSeriesPalette();
    const curves = [
      {
        name: `最新 ${euCurve.anchor}`,
        values: euCurve.latest,
        color: palette[0],
        primary: true,
      },
      {
        name: `12M 前 ${euCurve.priorAnchor}`,
        values: euCurve.prior,
        color: palette[1],
        dash: [5, 4],
      },
    ];
    const legend = root.querySelector("#cbEuCurveLegend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        curves.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawYieldCurve(canvas, tooltip, {
      tenors: EU_TENORS.map((tenor) => tenor.label),
      curves,
    });
  };

  const lastDateIn = (dates) => (dates.length ? dates[dates.length - 1] : "");

  const drawEuSpreads = () => {
    const canvas = root.querySelector("#cbEuSpreadCanvas");
    const tooltip = root.querySelector("#cbEuSpreadTip");
    if (!canvas) return;
    const allDates = [
      ...new Set(EU_SPREADS.flatMap((spread) => pointsOf(spread.id).map((point) => point[0]))),
    ].sort();
    const latest = lastDateIn(allDates);
    if (!latest) return;
    const cutoff = computeRangeCutoff(latest, euRange);
    const dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
    const palette = getSeriesPalette();
    const series = EU_SPREADS.map((spread, index) => ({
      name: spread.label,
      values: alignOnDates(pointsOf(spread.id), dates, MAX_MONTH_STALE_DAYS),
      unit: "bp",
      color: palette[index % palette.length],
      axis: "left",
      type: "line",
      fill: false,
    }));
    const legend = root.querySelector("#cbEuSpreadLegend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        series.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawMultiLineChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(fmtDate),
      series,
      refLines: [{ value: 0, label: "0 bp" }],
      showExtrema: false,
      showPriceTag: false,
    });
  };

  const drawUsdDispersion = () => {
    const canvas = root.querySelector("#cbUsdDispersionCanvas");
    const tooltip = root.querySelector("#cbUsdDispersionTip");
    if (!canvas) return;
    const ids = ["us_sofr_p99_p1_spread", "us_sofr_p75_p25_spread"];
    const allDates = [...new Set(ids.flatMap((id) => pointsOf(id).map((point) => point[0])))].sort();
    const latest = lastDateIn(allDates);
    if (!latest) return;
    const cutoff = computeRangeCutoff(latest, usdRange);
    const dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
    const palette = getSeriesPalette();
    const series = [
      {
        name: "SOFR 99-1 分位离散度",
        values: alignOnDates(pointsOf(ids[0]), dates, 14),
        unit: "%",
        color: palette[0],
        axis: "left",
        type: "line",
      },
      {
        name: "SOFR 75-25 四分位离散度",
        values: alignOnDates(pointsOf(ids[1]), dates, 14),
        unit: "%",
        color: palette[1],
        axis: "left",
        type: "line",
        fill: false,
      },
    ];
    const legend = root.querySelector("#cbUsdDispersionLegend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        series.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawMultiLineChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(fmtDate),
      series,
      showExtrema: false,
      showPriceTag: false,
    });
  };

  const drawUsdPools = () => {
    const canvas = root.querySelector("#cbUsdPoolCanvas");
    const tooltip = root.querySelector("#cbUsdPoolTip");
    if (!canvas) return;
    const pools = [
      { id: "us_bank_reserves", label: "商业银行准备金", factor: 1 },
      { id: "us_tga_daily", label: "财政部 TGA", factor: 1 },
      { id: "us_nyfed_rrp_accepted", label: "ON RRP 承接额", factor: 0.001 },
    ];
    const allDates = [...new Set(pools.flatMap((pool) => pointsOf(pool.id).map((point) => point[0])))].sort();
    const latest = lastDateIn(allDates);
    if (!latest) return;
    const cutoff = computeRangeCutoff(latest, usdRange);
    const dates = cutoff ? allDates.filter((date) => date >= cutoff) : allDates;
    const palette = getSeriesPalette();
    const series = pools.map((pool, index) => ({
      name: pool.label,
      values: alignOnDates(pointsOf(pool.id), dates, 31).map((value) =>
        Number.isFinite(value) ? value * pool.factor : null
      ),
      unit: "万亿美元",
      color: palette[index % palette.length],
      axis: "left",
      type: "line",
      fill: false,
    }));
    const legend = root.querySelector("#cbUsdPoolLegend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        series.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawMultiLineChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(fmtDate),
      series,
      showExtrema: false,
      showPriceTag: false,
    });

    const latestLine = root.querySelector("#cbUsdPoolLatest");
    if (latestLine) {
      latestLine.textContent = pools
        .map((pool) => {
          const last = lastPoint(pointsOf(pool.id));
          const converted = last ? last[1] * pool.factor : null;
          return `${pool.label} ${fmtNum(converted, 2)} 万亿美元（${last?.[0] || "—"}）`;
        })
        .join(" · ");
    }
  };

  const drawG3 = () => {
    const canvas = root.querySelector("#cbG3Canvas");
    const tooltip = root.querySelector("#cbG3Tip");
    if (!canvas) return;
    const dates = [
      ...new Set(g3Series.flatMap((entry) => entry.points.map((point) => point[0]))),
    ].sort();
    if (!dates.length) return;
    const palette = getSeriesPalette();
    const labels = {
      us_fed_assets: "美联储",
      eu_ecb_assets: "欧洲央行",
      jp_boj_assets: "日本央行",
    };
    const series = g3Series.map((entry, index) => ({
      name: labels[entry.id] || entry.id,
      values: alignOnDates(entry.points, dates, MAX_MONTH_STALE_DAYS),
      unit: "指数",
      color: palette[index % palette.length],
      axis: "left",
      type: "line",
      fill: false,
    }));
    const legend = root.querySelector("#cbG3Legend");
    if (legend) {
      legend.innerHTML = inlineLegendHtml(
        series.map((item) => ({ label: item.name, color: item.color }))
      );
    }
    drawMultiLineChart(canvas, tooltip, {
      dates,
      timestamps: dates.map(fmtDate),
      series,
      refLines: [{ value: 100, label: "2019-12 = 100" }],
      showExtrema: false,
      showPriceTag: false,
    });
  };

  const redrawAll = () => {
    drawDiffusion();
    drawEuCurve();
    drawEuSpreads();
    drawUsdDispersion();
    drawUsdPools();
    drawG3();
  };

  const scheduleRedraw = () => {
    if (disposed || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!disposed) redrawAll();
    });
  };

  const navigateExplorer = (id) => {
    if (!id) return;
    if (typeof ctx?.navigate === "function") {
      ctx.navigate("explorer", { id });
      return;
    }
    window.location.href = `?view=explorer&id=${encodeURIComponent(id)}#explorer`;
  };

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== "function") return;

      const sortButton = target.closest("[data-bank-sort]");
      if (sortButton) {
        bankSort = sortButton.dataset.bankSort === "chg6" ? "chg6" : "level";
        root.querySelectorAll("[data-bank-sort]").forEach((button) => {
          const active = button.dataset.bankSort === bankSort;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        renderBankRows();
        return;
      }

      const euButton = target.closest("[data-eu-range]");
      if (euButton) {
        euRange = euButton.dataset.euRange || "10Y";
        root.querySelectorAll("[data-eu-range]").forEach((button) => {
          const active = button.dataset.euRange === euRange;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        drawEuSpreads();
        return;
      }

      const usdButton = target.closest("[data-usd-range]");
      if (usdButton) {
        usdRange = usdButton.dataset.usdRange || "5Y";
        root.querySelectorAll("[data-usd-range]").forEach((button) => {
          const active = button.dataset.usdRange === usdRange;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        drawUsdDispersion();
        drawUsdPools();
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
      const sortButton = target.closest("[data-bank-sort]");
      if (sortButton) {
        event.preventDefault();
        sortButton.click();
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
      // The host observer hook is optional; the local observer covers resize redraws.
    }
  }

  renderBankRows();
  renderPbocTable();
  redrawAll();

  return cleanup;
}