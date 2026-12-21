/**
 * MacroView Next Fixed-Income Yield Curve Quantitative Analytics Engine (C3):
 * - Arbitrage-free piecewise log-discount curve interpolation (piecewise-flat instantaneous forwards)
 * - Implied forward rates (1Y1Y, 2Y1Y, 3Y2Y, 5Y5Y, 10Y10Y, 10Y20Y)
 * - Slope & Butterfly curvature spreads (2s5s10s, 1s5s10s, 2s10s30s, 5s10s30s in bp)
 * - Static Carry, Roll-down Capital Gain & Breakeven Yield Cushion Calculator (with funding benchmark support)
 * - 5-Year Historical Daily Curve Factor Time-Series & Empirical 5Y Percentile / Z-Score Engine
 *
 * Pure mathematical & empirical statistics only — zero subjective verdicts, zero external dependencies.
 */
import { computeRangeCutoff, parseIsoDate } from "./analytics.js";

const DAY_MS = 86400000;

export const STANDARD_CARRY_TENORS = [
  { label: "1Y", years: 1.0 },
  { label: "2Y", years: 2.0 },
  { label: "3Y", years: 3.0 },
  { label: "5Y", years: 5.0 },
  { label: "7Y", years: 7.0 },
  { label: "10Y", years: 10.0 },
  { label: "20Y", years: 20.0 },
  { label: "30Y", years: 30.0 },
];

export const C3_FACTOR_DEFS = [
  {
    key: "fwd_1y1y",
    label: "1Y1Y 隐含远期 (1Y→2Y)",
    shortLabel: "1Y1Y",
    unit: "%",
    kind: "forward",
    start: 1.0,
    tenor: 1.0,
    desc: "1 年后起息的 1 年期远期利率，反映债券市场定价的未来第 2 年短期利率中枢",
  },
  {
    key: "fwd_2y1y",
    label: "2Y1Y 隐含远期 (2Y→3Y)",
    shortLabel: "2Y1Y",
    unit: "%",
    kind: "forward",
    start: 2.0,
    tenor: 1.0,
    desc: "2 年后起息的 1 年期远期利率，刻画中期货币政策利率路径",
  },
  {
    key: "fwd_3y2y",
    label: "3Y2Y 隐含远期 (3Y→5Y)",
    shortLabel: "3Y2Y",
    unit: "%",
    kind: "forward",
    start: 3.0,
    tenor: 2.0,
    desc: "3 年后起息的 2 年期远期利率，衔接中短端与中长端利率定价",
  },
  {
    key: "fwd_5y5y",
    label: "5Y5Y 隐含远期 (5Y→10Y)",
    shortLabel: "5Y5Y",
    unit: "%",
    kind: "forward",
    start: 5.0,
    tenor: 5.0,
    desc: "5 年后起息的 5 年期远期利率，剔除短期周期扰动的长期名义增长与通胀定价锚",
  },
  {
    key: "slope_10y2y",
    label: "10Y−2Y 期限斜率",
    shortLabel: "10Y−2Y",
    unit: "bp",
    kind: "slope",
    tShort: 2.0,
    tLong: 10.0,
    desc: "10 年期减 2 年期到期收益率（基点），度量收益率曲线整体陡峭或倒挂程度",
  },
  {
    key: "fly_2s5s10s",
    label: "2s5s10s 蝶式曲率",
    shortLabel: "2s5s10s",
    unit: "bp",
    kind: "butterfly",
    legs: [2.0, 5.0, 10.0],
    desc: "2 × 5Y − (2Y + 10Y)（基点），度量曲线中段（Belly）相对两翼的凸度与曲率",
  },
  {
    key: "fly_5s10s30s",
    label: "5s10s30s 超长蝶式",
    shortLabel: "5s10s30s",
    unit: "bp",
    kind: "butterfly",
    legs: [5.0, 10.0, 30.0],
    desc: "2 × 10Y − (5Y + 30Y)（基点），度量 10Y 基准点相对 5Y 与 30Y 超长端的曲率结构",
  },
];

/**
 * Normalize raw (years, yieldPct) arrays/objects into sorted finite knots.
 */
export function buildCurveKnots(tenors, values) {
  const byT = new Map();
  if (Array.isArray(tenors) && Array.isArray(values)) {
    const n = Math.min(tenors.length, values.length);
    for (let i = 0; i < n; i++) {
      const rawT = typeof tenors[i] === "object" ? tenors[i]?.years : tenors[i];
      const t = Number(rawT);
      const y = values[i] === null || values[i] === undefined ? NaN : Number(values[i]);
      if (Number.isFinite(t) && t > 0 && Number.isFinite(y)) {
        byT.set(t, y);
      }
    }
  }
  return [...byT.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, y]) => ({ t, y }));
}

/**
 * Arbitrage-free piecewise log-discount interpolation:
 * Linearly interpolates L(t) = t * ln(1 + y(t)/100) between bracketing knots,
 * guaranteeing continuous yields and piecewise-flat positive discount factors.
 */
export function interpolateCurveYield(knots, targetYears, opts = {}) {
  if (!Array.isArray(knots) || !knots.length) return null;
  const t = Number(targetYears);
  if (!Number.isFinite(t) || t <= 0) return null;

  const first = knots[0];
  const last = knots[knots.length - 1];

  if (Math.abs(t - first.t) <= 1e-6) return first.y;
  if (Math.abs(t - last.t) <= 1e-6) return last.y;

  if (t < first.t) {
    if (opts.clampShortEnd && first.t <= 1.0) return first.y;
    return null;
  }
  if (t > last.t) {
    return null;
  }

  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[i];
    const b = knots[i + 1];
    if (Math.abs(t - a.t) <= 1e-6) return a.y;
    if (Math.abs(t - b.t) <= 1e-6) return b.y;
    if (t > a.t && t < b.t) {
      const baseA = 1 + a.y / 100;
      const baseB = 1 + b.y / 100;
      if (baseA <= 0 || baseB <= 0) {
        const w = (t - a.t) / (b.t - a.t);
        return a.y + w * (b.y - a.y);
      }
      const logA = a.t * Math.log(baseA);
      const logB = b.t * Math.log(baseB);
      const w = (t - a.t) / (b.t - a.t);
      const logT = logA + w * (logB - logA);
      return (Math.exp(logT / t) - 1) * 100;
    }
  }
  return null;
}

/**
 * Implied annual-compounded forward rate (%) starting at `startYears` for `tenorYears`.
 * Example: startYears=1, tenorYears=1 -> 1Y1Y; startYears=5, tenorYears=5 -> 5Y5Y.
 */
export function computeImpliedForwardFromKnots(knots, startYears, tenorYears) {
  const t1 = Number(startYears);
  const dt = Number(tenorYears);
  if (!Number.isFinite(t1) || !Number.isFinite(dt) || t1 < 0 || dt <= 0) return null;
  const t2 = t1 + dt;
  if (t1 === 0) return interpolateCurveYield(knots, t2);

  const y1 = interpolateCurveYield(knots, t1);
  const y2 = interpolateCurveYield(knots, t2);
  if (y1 === null || y2 === null) return null;

  const b1 = 1 + y1 / 100;
  const b2 = 1 + y2 / 100;
  if (b1 <= 0 || b2 <= 0) return null;

  return (Math.pow(Math.pow(b2, t2) / Math.pow(b1, t1), 1 / dt) - 1) * 100;
}

/**
 * Term slope in bp: (y(tLong) - y(tShort)) * 100.
 */
export function computeSlopeBpFromKnots(knots, tShort, tLong) {
  const ys = interpolateCurveYield(knots, tShort);
  const yl = interpolateCurveYield(knots, tLong);
  if (ys === null || yl === null) return null;
  return (yl - ys) * 100;
}

/**
 * Butterfly curvature spread in bp: (2 * y(tBelly) - y(tShort) - y(tLong)) * 100.
 */
export function computeButterflyBpFromKnots(knots, tShort, tBelly, tLong) {
  const ys = interpolateCurveYield(knots, tShort);
  const ym = interpolateCurveYield(knots, tBelly);
  const yl = interpolateCurveYield(knots, tLong);
  if (ys === null || ym === null || yl === null) return null;
  return (2 * ym - ys - yl) * 100;
}

export function evaluateCurveFactor(knots, factorDef) {
  if (!knots?.length || !factorDef) return null;
  if (factorDef.kind === "forward") {
    return computeImpliedForwardFromKnots(knots, factorDef.start, factorDef.tenor);
  }
  if (factorDef.kind === "slope") {
    return computeSlopeBpFromKnots(knots, factorDef.tShort, factorDef.tLong);
  }
  if (factorDef.kind === "butterfly") {
    const [s, m, l] = factorDef.legs;
    return computeButterflyBpFromKnots(knots, s, m, l);
  }
  return null;
}

/**
 * Clean price (par = 100) of a fixed-coupon bond with annual coupon `couponPct` (%)
 * and remaining maturity `remYears`, discounted at `yieldPct` (%) with `freq` payments/year.
 */
export function priceBondPar100(couponPct, remYears, yieldPct, freq = 2) {
  if (!Number.isFinite(couponPct) || !Number.isFinite(remYears) || !Number.isFinite(yieldPct)) {
    return null;
  }
  if (remYears <= 1e-8) return 100.0;
  const m = Math.max(1, freq);
  const periods = remYears * m;
  const cPer = couponPct / 100 / m;
  const rPer = yieldPct / 100 / m;
  if (1 + rPer <= 1e-6) return null;

  let annuity;
  if (Math.abs(rPer) < 1e-10) {
    annuity = periods;
  } else {
    annuity = (1 - Math.pow(1 + rPer, -periods)) / rPer;
  }
  const pvRedemption = Math.pow(1 + rPer, -periods);
  return 100 * (cPer * annuity + pvRedemption);
}

/**
 * Numerical central-difference Modified Duration (in years) at `(couponPct, remYears, yieldPct)`.
 */
export function computeModifiedDuration(couponPct, remYears, yieldPct, freq = 2) {
  if (!Number.isFinite(remYears) || remYears <= 1e-6) return 0;
  const p0 = priceBondPar100(couponPct, remYears, yieldPct, freq);
  const pDown = priceBondPar100(couponPct, remYears, yieldPct - 0.01, freq);
  const pUp = priceBondPar100(couponPct, remYears, yieldPct + 0.01, freq);
  if (!p0 || pDown === null || pUp === null) return 0;
  return (pDown - pUp) / (2 * 0.0001 * p0);
}

/**
 * Build Static Carry, Roll-down Capital Gain & Breakeven Cushion matrix across standard tenors.
 *
 * Definitions (assuming unchanged yield curve over holding horizon `h` years):
 * - spotYield: y(T) (%)
 * - rolledYield: y(T - h) (%) interpolated along curve
 * - rollSlideBp: (y(T) - y(T - h)) * 100 (bp yield roll-down)
 * - couponCarryBp: y(T) * h * 100 (unlevered coupon carry in bp)
 * - netCarryBp: (y(T) - fundingRatePct) * h * 100 (net carry over short funding benchmark in bp)
 * - rollReturnBp: (P(c=y(T), T-h, y(T-h)) - 100) * 100 (capital gain from rolling down the curve in bp)
 * - totalReturnBp: activeCarryBp + rollReturnBp (total static expected horizon return in bp)
 * - breakevenCushionBp: totalReturnBp / modDurationEnd (parallel yield rise in bp absorbed before return < 0)
 */
export function computeCarryRollTable(knots, options = {}) {
  if (!Array.isArray(knots) || knots.length < 2) return [];
  const horizonYears = Number(options.horizonYears) > 0 ? Number(options.horizonYears) : 1.0;
  const hasFunding =
    options.fundingRatePct !== null &&
    options.fundingRatePct !== undefined &&
    Number.isFinite(Number(options.fundingRatePct));
  const fundingRatePct = hasFunding ? Number(options.fundingRatePct) : null;
  const tenors = options.tenors || STANDARD_CARRY_TENORS;
  const minKnot = knots[0].t;
  const maxKnot = knots[knots.length - 1].t;

  const rows = [];
  for (const item of tenors) {
    const T = Number(item.years);
    if (!Number.isFinite(T) || T < Math.max(horizonYears, minKnot - 1e-6) || T > maxKnot + 1e-6) {
      continue;
    }
    const spotYield = interpolateCurveYield(knots, T, { clampShortEnd: true });
    if (spotYield === null) continue;

    const remYears = Math.max(0, T - horizonYears);
    const couponCarryBp = spotYield * horizonYears * 100;
    const netCarryBp = hasFunding ? (spotYield - fundingRatePct) * horizonYears * 100 : couponCarryBp;
    const activeCarryBp = hasFunding ? netCarryBp : couponCarryBp;

    if (remYears <= 1e-6) {
      rows.push({
        label: item.label,
        years: T,
        remYears: 0,
        spotYield,
        rolledYield: spotYield,
        rollSlideBp: 0,
        modDurationEnd: 0,
        couponCarryBp,
        netCarryBp,
        activeCarryBp,
        rollReturnBp: 0,
        totalReturnBp: activeCarryBp,
        unleveredTotalBp: couponCarryBp,
        breakevenCushionBp: null,
      });
      continue;
    }

    const rolledYield = interpolateCurveYield(knots, remYears, { clampShortEnd: true });
    if (rolledYield === null) continue;

    const rollSlideBp = (spotYield - rolledYield) * 100;
    const pEnd = priceBondPar100(spotYield, remYears, rolledYield, 2);
    const modDurationEnd = computeModifiedDuration(spotYield, remYears, rolledYield, 2);
    const rollReturnBp = pEnd !== null ? (pEnd - 100) * 100 : modDurationEnd * rollSlideBp;
    const totalReturnBp = activeCarryBp + rollReturnBp;
    const unleveredTotalBp = couponCarryBp + rollReturnBp;
    const breakevenCushionBp = modDurationEnd > 0.05 ? totalReturnBp / modDurationEnd : null;

    rows.push({
      label: item.label,
      years: T,
      remYears,
      spotYield,
      rolledYield,
      rollSlideBp,
      modDurationEnd,
      couponCarryBp,
      netCarryBp,
      activeCarryBp,
      rollReturnBp,
      totalReturnBp,
      unleveredTotalBp,
      breakevenCushionBp,
    });
  }
  return rows;
}

function quantileSorted(sorted, q) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const frac = pos - lo;
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

/**
 * Build 5-Year Historical Daily Curve Factor Time-Series & Empirical 5Y Percentiles
 * from a curve's individual tenor series [{ years, id }, ...].
 */
export function buildHistoricalCurveFactorPanel(tenorSpecs, seriesById, options = {}) {
  const windowYears = Number(options.windowYears) || 5;
  const maxGapDays = Number(options.maxGapDays) || 18;
  const factorDefs = options.factorDefs || C3_FACTOR_DEFS;

  const cleanTenors = [];
  let latestAnchor = "";
  for (const spec of tenorSpecs || []) {
    const s = seriesById instanceof Map ? seriesById.get(spec.id) : seriesById?.[spec.id];
    const pts = (s?.points || [])
      .filter((p) => Array.isArray(p) && p[0] && Number.isFinite(Number(p[1])))
      .map(([d, v]) => [String(d).slice(0, 10), Number(v)]);
    if (!pts.length) continue;
    const lastD = pts[pts.length - 1][0];
    if (lastD > latestAnchor) latestAnchor = lastD;
    cleanTenors.push({ years: Number(spec.years), label: spec.label, id: spec.id, pts });
  }

  if (cleanTenors.length < 3 || !latestAnchor) {
    return { ok: false, latestDate: "", factors: {}, byKey: {} };
  }

  // Keep up to max(windowYears + 1, 10) years of history for charting & 5Y percentiles
  const historyCutoff = computeRangeCutoff(latestAnchor, "10Y");
  const dateSet = new Set();
  for (const ct of cleanTenors) {
    for (const [d] of ct.pts) {
      if (!historyCutoff || d >= historyCutoff) dateSet.add(d);
    }
  }
  const dates = [...dateSet].sort();
  const timestamps = dates.map(parseIsoDate);

  // Align each tenor onto `dates` with restricted LOCF (`maxGapDays`)
  const alignedTenors = cleanTenors.map((ct) => {
    const out = new Array(dates.length).fill(null);
    let cursor = 0;
    let lastPt = null;
    for (let i = 0; i < dates.length; i++) {
      const d = dates[i];
      while (cursor < ct.pts.length && ct.pts[cursor][0] <= d) {
        lastPt = ct.pts[cursor];
        cursor++;
      }
      if (lastPt && (timestamps[i] - parseIsoDate(lastPt[0])) / DAY_MS <= maxGapDays) {
        out[i] = lastPt[1];
      }
    }
    return { years: ct.years, values: out };
  });

  const factorArrays = Object.fromEntries(factorDefs.map((f) => [f.key, new Array(dates.length).fill(null)]));

  for (let i = 0; i < dates.length; i++) {
    const knots = [];
    for (const at of alignedTenors) {
      const v = at.values[i];
      if (v !== null && Number.isFinite(v)) knots.push({ t: at.years, y: v });
    }
    if (knots.length < 3) continue;
    knots.sort((a, b) => a.t - b.t);
    for (const f of factorDefs) {
      const val = evaluateCurveFactor(knots, f);
      if (val !== null && Number.isFinite(val)) {
        factorArrays[f.key][i] = Number(val.toFixed(4));
      }
    }
  }

  const pctCutoff = computeRangeCutoff(latestAnchor, `${windowYears}Y`);
  const d1mIso = new Date(parseIsoDate(latestAnchor) - 30 * DAY_MS).toISOString().slice(0, 10);
  const d1yIso = new Date(parseIsoDate(latestAnchor) - 365 * DAY_MS).toISOString().slice(0, 10);

  const byKey = {};
  for (const f of factorDefs) {
    const arr = factorArrays[f.key];
    let latest = null;
    let latestDate = "";
    let val1m = null;
    let val1y = null;
    const winSample = [];

    for (let i = 0; i < dates.length; i++) {
      const v = arr[i];
      if (v === null) continue;
      const d = dates[i];
      latest = v;
      latestDate = d;
      if (d <= d1mIso) val1m = v;
      if (d <= d1yIso) val1y = v;
      if (!pctCutoff || d >= pctCutoff) winSample.push(v);
    }

    const sorted = winSample.toSorted((a, b) => a - b);
    const pct5y =
      latest !== null && sorted.length >= 10
        ? Number(((sorted.filter((x) => x <= latest).length / sorted.length) * 100).toFixed(1))
        : null;
    let z5y = null;
    if (latest !== null && winSample.length >= 10) {
      const mean = winSample.reduce((s, x) => s + x, 0) / winSample.length;
      const std = Math.sqrt(winSample.reduce((s, x) => s + (x - mean) ** 2, 0) / winSample.length);
      if (std > 1e-9) z5y = (latest - mean) / std;
    }

    const multBp = f.unit === "%" ? 100 : 1;
    byKey[f.key] = {
      ...f,
      dates,
      timestamps,
      values: arr,
      latest,
      latestDate,
      chg1mBp: latest !== null && val1m !== null ? (latest - val1m) * multBp : null,
      chg1yBp: latest !== null && val1y !== null ? (latest - val1y) * multBp : null,
      pct5y,
      z5y,
      min5y: sorted.length ? sorted[0] : null,
      med5y: sorted.length ? quantileSorted(sorted, 0.5) : null,
      max5y: sorted.length ? sorted[sorted.length - 1] : null,
      sampleCount5y: sorted.length,
    };
  }

  return {
    ok: true,
    latestDate: latestAnchor,
    dates,
    timestamps,
    byKey,
  };
}
