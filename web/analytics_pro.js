/**
 * MacroView Next Institutional Quantitative Engines (v2.0 Phase 3 / Milestone 8)
 * Pure-function ES Module — 100% live-computed from data/series/*.json, zero hardcoded data, zero NaN/Infinity leakage.
 *
 * Exports:
 * 1. computeChinaCreditImpulse(rmbLoanSeries, targetSeries, leadMonths = 6)
 * 2. computeMacroMomentumComposite(seriesMap)
 * 3. computeFedLiquidityEngine(seriesMap)
 * 4. computeEmpiricalClockPlaybook(seriesMap, region = "US")
 * 5. computeMacroShockModel(seriesMap, shocks)
 */
import { computePearson, parseIsoDate, resampleToMonthly } from "./analytics.js";

function shiftYm(ym, deltaMonths) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1;
  const total = y * 12 + m + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = (((total % 12) + 12) % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

function safeRound(v, dec = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const p = 10 ** dec;
  return Math.round(v * p) / p;
}

/**
 * Compute 12M rolling sum & YoY growth (%) for monthly flow series (e.g., cn_rmb_loan).
 * Returns [{ ym, date, l12, yoy, accel }]
 */
function buildRolling12Credit(rmbLoanSeries) {
  const monthly = resampleToMonthly(rmbLoanSeries, { ffill: false });
  if (monthly.length < 26) return [];

  const l12Map = new Map();
  for (let i = 11; i < monthly.length; i++) {
    let sum = 0;
    for (let k = i - 11; k <= i; k++) sum += monthly[k].value;
    l12Map.set(monthly[i].ym, sum);
  }

  const yoyMap = new Map();
  for (const [ym, val] of l12Map.entries()) {
    const prev = l12Map.get(shiftYm(ym, -12));
    if (prev !== undefined && Math.abs(prev) > 1e-6) {
      yoyMap.set(ym, ((val / prev) - 1) * 100);
    }
  }

  const out = [];
  const yms = [...yoyMap.keys()].sort();
  for (const ym of yms) {
    const curYoy = yoyMap.get(ym);
    const prevYoy = yoyMap.get(shiftYm(ym, -12));
    if (prevYoy !== undefined) {
      out.push({
        ym,
        date: `${ym}-01`,
        l12: safeRound(l12Map.get(ym), 1),
        yoy: safeRound(curYoy, 2),
        accel: safeRound(curYoy - prevYoy, 2),
      });
    }
  }
  return out;
}

/**
 * Rolling Z-Score over the past `windowMonths` (default 120M = 10Y), falling back to expanding window >= 18M.
 */
function rollingZScoreMap(monthlyArr, windowMonths = 120, invert = false) {
  const out = new Map();
  const vals = monthlyArr.map((x) => x.value);
  for (let i = 0; i < monthlyArr.length; i++) {
    const start = Math.max(0, i - windowMonths + 1);
    const slice = vals.slice(start, i + 1).filter((v) => Number.isFinite(v));
    if (slice.length < 18) continue;
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
    const std = Math.sqrt(variance);
    if (std < 1e-9) continue;
    const rawZ = (vals[i] - mean) / std;
    const z = Math.max(-3.0, Math.min(3.0, invert ? -rawZ : rawZ));
    out.set(monthlyArr[i].ym, safeRound(z, 3));
  }
  return out;
}

/**
 * 1. China Credit Impulse Engine:
 * - Rolling 12M sum of cn_rmb_loan -> YoY growth -> 12M acceleration -> standardized Z-Score
 * - Shifts impulse forward by `leadMonths` (0 / +6 / +9 / +12) and aligns with targetSeries
 * - Computes live Pearson r & sample size N
 */
export function computeChinaCreditImpulse(rmbLoanSeries, targetSeries, leadMonths = 6, opts = {}) {
  const targetTransform = opts.targetTransform === "yoy" ? "yoy" : "raw";
  const creditArr = buildRolling12Credit(rmbLoanSeries);
  if (creditArr.length < 24) {
    return {
      dates: [],
      timestamps: [],
      impulseZ: [],
      target: [],
      corr: { r: null, n: 0 },
      latest: null,
      leadMonths,
      targetTransform,
    };
  }

  // Standardize 12M acceleration into Z-Score (10Y rolling window)
  const accelAsMonthly = creditArr.map((c) => ({ ym: c.ym, date: c.date, value: c.accel }));
  const zMapRaw = rollingZScoreMap(accelAsMonthly, 120, false);

  // Shifted map: impulse at month t is placed at t + leadMonths so it visually aligns with target[t + leadMonths]
  const shiftedZ = new Map();
  for (const [ym, z] of zMapRaw.entries()) {
    shiftedZ.set(shiftYm(ym, leadMonths), z);
  }

  const targetMonthly = resampleToMonthly(targetSeries, { ffill: false });
  const rawTargetMap = new Map(targetMonthly.map((x) => [x.ym, x.value]));
  const targetMap = new Map();
  if (targetTransform === "yoy") {
    for (const [ym, val] of rawTargetMap.entries()) {
      const prev = rawTargetMap.get(shiftYm(ym, -12));
      if (Number.isFinite(val) && Number.isFinite(prev) && Math.abs(prev) > 1e-6) {
        targetMap.set(ym, safeRound(((val / prev) - 1) * 100, 2));
      }
    }
  } else {
    for (const [ym, val] of rawTargetMap.entries()) {
      targetMap.set(ym, val);
    }
  }

  const allYms = [...new Set([...shiftedZ.keys(), ...targetMap.keys()])].sort();
  const minImpulseYm = [...shiftedZ.keys()].sort()[0] || "";
  const trimmedYms = allYms.filter((ym) => !minImpulseYm || ym >= minImpulseYm);

  const dates = trimmedYms.map((ym) => `${ym}-01`);
  const timestamps = dates.map(parseIsoDate);
  const impulseZ = trimmedYms.map((ym) => (shiftedZ.has(ym) ? shiftedZ.get(ym) : null));
  const target = trimmedYms.map((ym) => (targetMap.has(ym) ? targetMap.get(ym) : null));

  const corr = computePearson(impulseZ, target);

  const lastCredit = creditArr[creditArr.length - 1];
  const lastZ = zMapRaw.get(lastCredit.ym) ?? null;
  const prevZ = creditArr.length >= 2 ? zMapRaw.get(creditArr[creditArr.length - 2].ym) ?? null : null;
  const status =
    lastZ === null
      ? { label: "数据不足", cls: "" }
      : lastZ >= 0.5
      ? { label: "宽信用扩张脉冲", cls: "mv-lamp-safe" }
      : lastZ <= -0.5
      ? { label: "信用脉冲收缩", cls: "mv-lamp-alert" }
      : { label: "信用脉冲中性磨底", cls: "mv-lamp-watch" };

  return {
    dates,
    timestamps,
    impulseZ,
    target,
    corr,
    leadMonths,
    targetTransform,
    latest: {
      date: lastCredit.date,
      l12Trillion: safeRound(lastCredit.l12 / 10000, 2), // 亿元 -> 万亿元
      yoy: lastCredit.yoy,
      accel: lastCredit.accel,
      zScore: lastZ,
      zDelta: lastZ !== null && prevZ !== null ? safeRound(lastZ - prevZ, 2) : null,
      status,
    },
  };
}

/**
 * 2. China & US Three-Pillar Macro Momentum Composite (10Y Rolling Z-Score):
 * China: Growth (PMI, Ind, Export, Retail), Credit (M1, M2, Loan 12M YoY), Price (PPI, CPI)
 * US:    Growth (IndPro, Retail, Payems, -InitialClaims), Credit/Fin (-NFCI, -Baa, M2), Price (CorePCE, CoreCPI)
 */
export function computeMacroMomentumComposite(seriesMap) {
  const buildLoanYoyMonthly = () => {
    const arr = buildRolling12Credit(seriesMap.get("cn_rmb_loan"));
    return arr.map((x) => ({ ym: x.ym, date: x.date, value: x.yoy }));
  };

  const getMonthly = (id) => {
    if (id === "__cn_loan_12m_yoy__") return buildLoanYoyMonthly();
    const s = seriesMap.get(id);
    if (!s) return [];
    return resampleToMonthly(s, { ffill: false });
  };

  const pillarSpecs = {
    cn: [
      {
        key: "growth",
        name: "增长支柱",
        items: [
          { id: "cn_pmi_mfg", invert: false },
          { id: "cn_ind_yoy", invert: false },
          { id: "cn_export_yoy", invert: false },
          { id: "cn_retail_yoy", invert: false },
        ],
      },
      {
        key: "credit",
        name: "信用支柱",
        items: [
          { id: "cn_m1_yoy", invert: false },
          { id: "cn_m2_yoy", invert: false },
          { id: "__cn_loan_12m_yoy__", invert: false },
        ],
      },
      {
        key: "price",
        name: "价格支柱",
        items: [
          { id: "cn_ppi_yoy", invert: false },
          { id: "cn_cpi_yoy", invert: false },
        ],
      },
    ],
    us: [
      {
        key: "growth",
        name: "增长支柱",
        items: [
          { id: "us_indpro_yoy", invert: false },
          { id: "us_retail_yoy", invert: false },
          { id: "us_payems_chg", invert: false },
          { id: "us_initial_claims", invert: true },
        ],
      },
      {
        key: "credit",
        name: "金融信用支柱",
        items: [
          { id: "us_nfci", invert: true },
          { id: "us_baa_spread", invert: true },
          { id: "us_m2_yoy", invert: false },
        ],
      },
      {
        key: "price",
        name: "通胀支柱",
        items: [
          { id: "us_core_pce_yoy", invert: false },
          { id: "us_core_cpi_yoy", invert: false },
        ],
      },
    ],
  };

  const computeRegion = (specs) => {
    const pillarMaps = [];
    const pillarLatest = [];
    const allYms = new Set();

    for (const pillar of specs) {
      const zMaps = pillar.items.map((it) => rollingZScoreMap(getMonthly(it.id), 120, it.invert));
      const pYms = new Set();
      for (const zm of zMaps) for (const ym of zm.keys()) { pYms.add(ym); allYms.add(ym); }

      const pMap = new Map();
      const sortedPYms = [...pYms].sort();
      for (const ym of sortedPYms) {
        const active = zMaps.map((m) => m.get(ym)).filter((v) => v !== undefined && Number.isFinite(v));
        if (active.length) {
          pMap.set(ym, safeRound(active.reduce((a, b) => a + b, 0) / active.length, 3));
        }
      }
      pillarMaps.push(pMap);
      const lastYm = sortedPYms[sortedPYms.length - 1] || "—";
      const lastVal = pMap.get(lastYm) ?? null;
      const prevYm = sortedPYms.length >= 2 ? sortedPYms[sortedPYms.length - 2] : null;
      const prevVal = prevYm ? pMap.get(prevYm) ?? null : null;
      pillarLatest.push({
        key: pillar.key,
        name: pillar.name,
        latestYm: lastYm,
        z: lastVal,
        delta: lastVal !== null && prevVal !== null ? safeRound(lastVal - prevVal, 2) : null,
      });
    }

    const compMap = new Map();
    const sortedAll = [...allYms].sort();
    for (const ym of sortedAll) {
      const vals = pillarMaps.map((m) => m.get(ym)).filter((v) => v !== undefined && Number.isFinite(v));
      if (vals.length >= 2) {
        compMap.set(ym, safeRound(vals.reduce((a, b) => a + b, 0) / vals.length, 3));
      }
    }
    const lastCompYm = [...compMap.keys()].sort().slice(-1)[0] || "—";
    return { compMap, pillarLatest, latestYm: lastCompYm, latestZ: compMap.get(lastCompYm) ?? null };
  };

  const cn = computeRegion(pillarSpecs.cn);
  const us = computeRegion(pillarSpecs.us);

  const unionYms = [...new Set([...cn.compMap.keys(), ...us.compMap.keys()])].sort();
  const dates = unionYms.map((ym) => `${ym}-01`);
  const timestamps = dates.map(parseIsoDate);

  return {
    dates,
    timestamps,
    cnSeries: unionYms.map((ym) => (cn.compMap.has(ym) ? cn.compMap.get(ym) : null)),
    usSeries: unionYms.map((ym) => (us.compMap.has(ym) ? us.compMap.get(ym) : null)),
    pillars: { cn: cn.pillarLatest, us: us.pillarLatest },
    latest: {
      cnYm: cn.latestYm,
      cnZ: cn.latestZ,
      usYm: us.latestYm,
      usZ: us.latestZ,
      gap: cn.latestZ !== null && us.latestZ !== null ? safeRound(cn.latestZ - us.latestZ, 2) : null,
    },
  };
}

/**
 * 3. Fed Liquidity & Transparent Taylor Rule Engine:
 * - WALCL 13W & 52W net expansion/contraction + QE/QT state
 * - Transparent Taylor Rule: taylor = 2.0 + corePce + 0.5*(corePce - 2.0) - 1.0*(unrate - 4.0)
 * - Supporting gauges: 30Y mortgage, initial claims (4W avg), NFCI, Baa spread, 10Y-3M spread
 */
export function computeFedLiquidityEngine(seriesMap) {
  const walclPts = (seriesMap.get("us_fed_assets")?.points || []).filter((p) => Number.isFinite(p[1]));
  const latestWalcl = walclPts.length ? walclPts[walclPts.length - 1] : ["—", null];
  const w13 = walclPts.length > 13 ? walclPts[walclPts.length - 14][1] : null;
  const w52 = walclPts.length > 52 ? walclPts[walclPts.length - 53][1] : null;
  const chg13w = latestWalcl[1] !== null && w13 !== null ? safeRound(latestWalcl[1] - w13, 3) : null;
  const chg52w = latestWalcl[1] !== null && w52 !== null ? safeRound(latestWalcl[1] - w52, 3) : null;

  let qtRegime = { label: "资产负债表平稳", cls: "mv-badge-brand" };
  if (chg13w !== null) {
    if (chg13w <= -0.05) qtRegime = { label: "QT 持续缩表", cls: "mv-lamp-watch" };
    else if (chg13w >= 0.05) qtRegime = { label: "QE / 扩表注水", cls: "mv-lamp-safe" };
  }

  // Wall Street Core Formula: Fed Net Liquidity = WALCL - TGA - ON RRP (weekly trillion USD)
  const tgaPts = (seriesMap.get("us_tga")?.points || []).filter((p) => Number.isFinite(p[1]));
  const rrpPts = (seriesMap.get("us_on_rrp")?.points || []).filter((p) => Number.isFinite(p[1]));
  const netLiqPoints = [];
  if (walclPts.length && tgaPts.length && rrpPts.length) {
    let iT = 0;
    let iR = 0;
    let curT = null;
    let curR = null;
    for (const [d, wVal] of walclPts) {
      while (iT < tgaPts.length && tgaPts[iT][0] <= d) { curT = tgaPts[iT][1]; iT++; }
      while (iR < rrpPts.length && rrpPts[iR][0] <= d) { curR = rrpPts[iR][1]; iR++; }
      if (curT !== null && curR !== null) {
        const nl = safeRound(wVal - curT - curR, 3);
        if (nl !== null) netLiqPoints.push([d, nl]);
      }
    }
  }
  const latestNetLiq = netLiqPoints.length ? netLiqPoints[netLiqPoints.length - 1] : ["—", null];
  const nl13 = netLiqPoints.length > 13 ? netLiqPoints[netLiqPoints.length - 14][1] : null;
  const nl52 = netLiqPoints.length > 52 ? netLiqPoints[netLiqPoints.length - 53][1] : null;
  const netLiqChg13w = latestNetLiq[1] !== null && nl13 !== null ? safeRound(latestNetLiq[1] - nl13, 3) : null;
  const netLiqChg52w = latestNetLiq[1] !== null && nl52 !== null ? safeRound(latestNetLiq[1] - nl52, 3) : null;

  // Monthly Taylor Rule history
  const mPce = new Map(resampleToMonthly(seriesMap.get("us_core_pce_yoy")).map((x) => [x.ym, x.value]));
  const mUnr = new Map(resampleToMonthly(seriesMap.get("us_unrate")).map((x) => [x.ym, x.value]));
  const mFed = new Map(resampleToMonthly(seriesMap.get("us_fed_funds"), { ffill: true }).map((x) => [x.ym, x.value]));

  const commonYms = [...mPce.keys()].filter((ym) => mUnr.has(ym) && mFed.has(ym)).sort();
  const taylorDates = commonYms.map((ym) => `${ym}-01`);
  const taylorTimestamps = taylorDates.map(parseIsoDate);
  const taylorVals = [];
  const fedVals = [];
  for (const ym of commonYms) {
    const pce = mPce.get(ym);
    const unr = mUnr.get(ym);
    const tRate = 2.0 + pce + 0.5 * (pce - 2.0) - 1.0 * (unr - 4.0);
    taylorVals.push(safeRound(tRate, 2));
    fedVals.push(safeRound(mFed.get(ym), 2));
  }

  const lastTIdx = commonYms.length - 1;
  const latestTaylor = lastTIdx >= 0 ? taylorVals[lastTIdx] : null;
  const latestFed = lastTIdx >= 0 ? fedVals[lastTIdx] : null;
  const latestCorePce = lastTIdx >= 0 ? mPce.get(commonYms[lastTIdx]) : null;
  const latestUnr = lastTIdx >= 0 ? mUnr.get(commonYms[lastTIdx]) : null;
  const gapBp = latestFed !== null && latestTaylor !== null ? Math.round((latestFed - latestTaylor) * 100) : null;

  // Initial claims 4-week avg
  const claimsPts = (seriesMap.get("us_initial_claims")?.points || []).filter((p) => Number.isFinite(p[1]));
  const latestClaims = claimsPts.length ? claimsPts[claimsPts.length - 1] : ["—", null];
  const claims4w =
    claimsPts.length >= 4
      ? safeRound(claimsPts.slice(-4).reduce((a, b) => a + b[1], 0) / 4, 1)
      : latestClaims[1];

  const lastOf = (id) => {
    const pts = (seriesMap.get(id)?.points || []).filter((p) => Number.isFinite(p[1]));
    return pts.length ? { date: pts[pts.length - 1][0], value: pts[pts.length - 1][1] } : { date: "—", value: null };
  };

  // Bank Reserves buffer vs $3.0T ample-reserves threshold & SOFR-EFFR friction spread (bp)
  const reservesLast = lastOf("us_bank_reserves");
  const reservesBuffer = reservesLast.value !== null ? safeRound(reservesLast.value - 3.0, 2) : null;
  const sofrLast = lastOf("us_sofr");
  const effrLast = lastOf("us_fed_funds");
  const sofrEffrBp =
    sofrLast.value !== null && effrLast.value !== null
      ? Math.round((sofrLast.value - effrLast.value) * 100)
      : null;

  return {
    walcl: {
      latestDate: latestWalcl[0],
      latestTrillion: safeRound(latestWalcl[1], 2),
      chg13w,
      chg52w,
      regime: qtRegime,
    },
    netLiquidity: {
      available: netLiqPoints.length >= 10,
      series: { freq: "W", unit: "万亿美元", points: netLiqPoints },
      latestDate: latestNetLiq[0],
      latestTrillion: safeRound(latestNetLiq[1], 2),
      chg13w: netLiqChg13w,
      chg52w: netLiqChg52w,
      tgaLatest: safeRound(lastOf("us_tga").value, 2),
      rrpLatest: safeRound(lastOf("us_on_rrp").value, 2),
    },
    reserves: {
      available: reservesLast.value !== null,
      latestDate: reservesLast.date,
      latestTrillion: safeRound(reservesLast.value, 2),
      bufferTrillion: reservesBuffer,
      status:
        reservesBuffer === null
          ? { label: "待同步", cls: "" }
          : reservesBuffer >= 0.3
          ? { label: "准备金充裕", cls: "mv-lamp-safe" }
          : reservesBuffer >= 0
          ? { label: "逼近 $3T 警戒", cls: "mv-lamp-watch" }
          : { label: "低于 $3T 红线", cls: "mv-lamp-alert" },
    },
    taylor: {
      dates: taylorDates,
      timestamps: taylorTimestamps,
      taylorVals,
      fedVals,
      latestDate: lastTIdx >= 0 ? taylorDates[lastTIdx] : "—",
      latestTaylor,
      latestFed,
      latestCorePce: safeRound(latestCorePce, 2),
      latestUnr: safeRound(latestUnr, 2),
      gapBp,
      stance:
        gapBp === null
          ? "—"
          : gapBp >= 50
          ? `偏紧 +${gapBp}bp`
          : gapBp <= -50
          ? `偏松 ${gapBp}bp`
          : `接近中性 (${gapBp > 0 ? "+" : ""}${gapBp}bp)`,
    },
    gauges: {
      mortgage30y: lastOf("us_mortgage_30y"),
      initialClaims: { date: latestClaims[0], value: safeRound(latestClaims[1], 1), avg4w: claims4w },
      nfci: lastOf("us_nfci"),
      baaSpread: lastOf("us_baa_spread"),
      spread10y3m: lastOf("us_10y3m_spread"),
      sofrEffrBp,
      infl5y5y: lastOf("us_5y5y_infl"),
      jolts: lastOf("us_jolts_openings"),
      ccDelinq: lastOf("us_cc_delinq"),
    },
  };
}

/**
 * 4. 20-Year Empirical Merrill Lynch Clock Asset Playbook:
 * Classifies each of the past ~240 months into Recovery / Overheat / Stagflation / Reflation
 * and backtests 8 investable assets (annualized return %, monthly win rate %, sample N, worst month %).
 * Sovereign 10Y bond returns use duration approximation: US 10Y (-Δy * 8.5 + y/12), CN 10Y (-Δy * 8.0 + y/12).
 */
export function computeEmpiricalClockPlaybook(seriesMap, region = "US") {
  const quads = [
    { id: "recovery", label: "复苏 Recovery", desc: "增长上行 + 通胀回落" },
    { id: "overheat", label: "过热 Overheat", desc: "增长上行 + 通胀上行" },
    { id: "stagflation", label: "滞胀 Stagflation", desc: "增长放缓 + 通胀上行" },
    { id: "reflation", label: "衰退 Reflation", desc: "增长放缓 + 通胀回落" },
  ];

  const assets = [
    { id: "us_sp500", name: "标普 500 (S&P 500)", kind: "price" },
    { id: "us_nasdaq", name: "纳斯达克 (NASDAQ)", kind: "price" },
    { id: "cn_csi300", name: "沪深 300 (CSI 300)", kind: "price" },
    { id: "hk_hsi", name: "恒生指数 (HSI)", kind: "price" },
    { id: "global_gold", name: "伦敦现货黄金 (XAU/USD)", kind: "price" },
    { id: "us_wti_crude", name: "WTI 原油", kind: "price" },
    { id: "global_brent", name: "布伦特原油", kind: "price" },
    { id: "global_copper", name: "全球铜价 (铜博士)", kind: "price" },
    { id: "us_dxy_broad", name: "广义美元指数", kind: "price" },
    { id: "us_10y_yield", name: "美债 10Y (久期≈8.5近似)", kind: "bond", duration: 8.5 },
    { id: "cn_10y_yield", name: "中债 10Y (久期≈8.0近似)", kind: "bond", duration: 8.0 },
  ];

  // Build monthly regime map over last 20 years (240 months)
  const regimeByYm = new Map();
  let currentYm = "—";
  let currentQuad = "recovery";

  if (region === "CN") {
    const mPmi = new Map(resampleToMonthly(seriesMap.get("cn_pmi_mfg")).map((x) => [x.ym, x.value]));
    const mCpi = new Map(resampleToMonthly(seriesMap.get("cn_cpi_yoy")).map((x) => [x.ym, x.value]));
    const common = [...mPmi.keys()].filter((ym) => mCpi.has(ym)).sort().slice(-240);
    for (let i = 3; i < common.length; i++) {
      const ym = common[i];
      const growthUp = mPmi.get(ym) >= 50.0;
      const cpiPrev = (mCpi.get(common[i - 1]) + mCpi.get(common[i - 2]) + mCpi.get(common[i - 3])) / 3;
      const inflUp = mCpi.get(ym) >= cpiPrev;
      const q = growthUp ? (inflUp ? "overheat" : "recovery") : inflUp ? "stagflation" : "reflation";
      regimeByYm.set(ym, q);
      currentYm = ym;
      currentQuad = q;
    }
  } else {
    const mInd = new Map(resampleToMonthly(seriesMap.get("us_indpro_yoy")).map((x) => [x.ym, x.value]));
    const mCpi = new Map(resampleToMonthly(seriesMap.get("us_cpi_yoy")).map((x) => [x.ym, x.value]));
    const common = [...mInd.keys()].filter((ym) => mCpi.has(ym)).sort().slice(-240);
    for (let i = 3; i < common.length; i++) {
      const ym = common[i];
      const growthUp = mInd.get(ym) >= mInd.get(common[i - 3]);
      const inflUp = mCpi.get(ym) >= mCpi.get(common[i - 3]);
      const q = growthUp ? (inflUp ? "overheat" : "recovery") : inflUp ? "stagflation" : "reflation";
      regimeByYm.set(ym, q);
      currentYm = ym;
      currentQuad = q;
    }
  }

  // Monthly return maps for each asset
  const rows = assets.map((asset) => {
    const monthly = resampleToMonthly(seriesMap.get(asset.id), { ffill: false });
    const retMap = new Map();
    for (let i = 1; i < monthly.length; i++) {
      const prev = monthly[i - 1].value;
      const cur = monthly[i].value;
      if (!Number.isFinite(prev) || !Number.isFinite(cur)) continue;
      let r = null;
      if (asset.kind === "price") {
        if (Math.abs(prev) > 1e-6) r = ((cur / prev) - 1) * 100;
      } else {
        // Duration-approximated monthly total return (%): -Δy * D + carry(y/12)
        r = -(cur - prev) * asset.duration + prev / 12;
      }
      if (r !== null && Number.isFinite(r)) retMap.set(monthly[i].ym, r);
    }

    const byQuad = {};
    for (const q of quads) {
      const samples = [];
      for (const [ym, r] of retMap.entries()) {
        if (regimeByYm.get(ym) === q.id) samples.push(r);
      }
      const n = samples.length;
      if (n >= 3) {
        const meanM = samples.reduce((a, b) => a + b, 0) / n;
        const winRate = (samples.filter((v) => v > 0).length / n) * 100;
        const worst = Math.min(...samples);
        byQuad[q.id] = {
          annRet: safeRound(meanM * 12, 1),
          winRate: safeRound(winRate, 0),
          worstMonth: safeRound(worst, 1),
          n,
        };
      } else {
        byQuad[q.id] = { annRet: null, winRate: null, worstMonth: null, n };
      }
    }
    return { ...asset, byQuad };
  });

  const quadCounts = {};
  for (const q of quads) {
    quadCounts[q.id] = [...regimeByYm.values()].filter((v) => v === q.id).length;
  }

  return {
    region,
    quads,
    quadCounts,
    currentYm,
    currentQuad,
    totalMonths: regimeByYm.size,
    rows,
  };
}

/**
 * Simple univariate OLS: y = alpha + beta * x + eps
 * Returns { beta, r2, se, sdX, n } or null if insufficient sample/variance.
 */
function runOls(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 24) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx < 1e-10 || syy < 1e-10) return null;
  const beta = sxy / sxx;
  const alpha = my - beta * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const err = ys[i] - (alpha + beta * xs[i]);
    sse += err * err;
  }
  const r2 = Math.max(0, Math.min(1, (sxy * sxy) / (sxx * syy)));
  const se = Math.sqrt(sse / Math.max(1, n - 2));
  const sdX = Math.sqrt(sxx / n);
  return { beta, r2, se, sdX, n };
}

/**
 * 5. Empirical Macro Shock Transmission & Scenario Simulator:
 * Fits 20-year monthly OLS regressions across 4 exogenous shocks x 6 target assets/macro series,
 * auto-selecting optimal lag L in [0, 6] maximizing R^2, then synthesizes predicted response ± 1 SE.
 */
export function computeMacroShockModel(seriesMap, shocks = {}) {
  const fedBp = Number(shocks.fedBp || 0);       // e.g. +100 bp (+1.00 pct)
  const oilPct = Number(shocks.oilPct || 0);     // e.g. +30%
  const creditSigma = Number(shocks.creditSigma || 0); // e.g. +1.5σ
  const vixPts = Number(shocks.vixPts || 0);     // e.g. +15 pts

  // Build monthly change maps over the past 20 years (240 months)
  const toDiffMap = (series, mode = "diff") => {
    const m = resampleToMonthly(series, { ffill: false }).slice(-245);
    const out = new Map();
    for (let i = 1; i < m.length; i++) {
      const p = m[i - 1].value;
      const c = m[i].value;
      if (!Number.isFinite(p) || !Number.isFinite(c)) continue;
      const d = mode === "pct" ? (Math.abs(p) > 1e-6 ? ((c / p) - 1) * 100 : null) : mode === "bp" ? (c - p) * 100 : c - p;
      if (d !== null && Number.isFinite(d)) out.set(m[i].ym, d);
    }
    return out;
  };

  // China credit impulse monthly delta (in sigma)
  const ciArr = buildRolling12Credit(seriesMap.get("cn_rmb_loan"));
  const ciZMap = rollingZScoreMap(ciArr.map((c) => ({ ym: c.ym, date: c.date, value: c.accel })), 120, false);
  const ciYms = [...ciZMap.keys()].sort().slice(-245);
  const creditDiffMap = new Map();
  for (let i = 1; i < ciYms.length; i++) {
    creditDiffMap.set(ciYms[i], ciZMap.get(ciYms[i]) - ciZMap.get(ciYms[i - 1]));
  }

  const shockDefs = [
    { key: "fed", label: "美联储利率", unit: "bp", inputVal: fedBp, scaleToX: fedBp / 100, map: toDiffMap(seriesMap.get("us_fed_funds"), "diff") },
    { key: "oil", label: "WTI 原油冲击", unit: "%", inputVal: oilPct, scaleToX: oilPct, map: toDiffMap(seriesMap.get("us_wti_crude"), "pct") },
    { key: "credit", label: "中国信贷脉冲", unit: "σ", inputVal: creditSigma, scaleToX: creditSigma, map: creditDiffMap },
    { key: "vix", label: "VIX 恐慌飙升", unit: "点", inputVal: vixPts, scaleToX: vixPts, map: toDiffMap(seriesMap.get("us_vix"), "diff") },
  ];

  const targetDefs = [
    { key: "us_sp500", label: "标普 500", unit: "%", map: toDiffMap(seriesMap.get("us_sp500"), "pct") },
    { key: "us_nasdaq", label: "纳斯达克", unit: "%", map: toDiffMap(seriesMap.get("us_nasdaq"), "pct") },
    { key: "global_copper", label: "全球铜价", unit: "%", map: toDiffMap(seriesMap.get("global_copper"), "pct") },
    { key: "us_10y_yield", label: "美债 10Y 利率", unit: "bp", map: toDiffMap(seriesMap.get("us_10y_yield"), "bp") },
    { key: "us_usdcny", label: "美元/人民币", unit: "%", map: toDiffMap(seriesMap.get("us_usdcny"), "pct") },
    { key: "us_cpi_yoy", label: "美国 CPI 同比", unit: "pct", map: toDiffMap(seriesMap.get("us_cpi_yoy"), "diff") },
  ];

  const edges = [];
  const targetResults = [];

  for (const tgt of targetDefs) {
    let totalImpact = 0;
    let varSum = 0;
    const contribs = [];

    for (const sh of shockDefs) {
      let best = null;
      for (let lag = 0; lag <= 6; lag++) {
        const xs = [];
        const ys = [];
        for (const [ym, xv] of sh.map.entries()) {
          const yv = tgt.map.get(shiftYm(ym, lag));
          if (yv !== undefined && Number.isFinite(yv)) {
            xs.push(xv);
            ys.push(yv);
          }
        }
        const fit = runOls(xs, ys);
        if (fit && (!best || fit.r2 > best.r2)) {
          best = { ...fit, lag };
        }
      }

      if (best) {
        // Clamp extreme linear extrapolation for realism while preserving empirical beta sign/magnitude
        const impact = best.beta * sh.scaleToX;
        const seScaled = sh.scaleToX !== 0 ? (best.se * Math.min(2.5, Math.abs(sh.scaleToX) / Math.max(best.sdX, 1e-4))) * 0.45 : 0;
        totalImpact += impact;
        varSum += seScaled * seScaled;
        const edgeObj = {
          from: sh.key,
          fromLabel: sh.label,
          to: tgt.key,
          toLabel: tgt.label,
          unit: tgt.unit,
          beta: safeRound(best.beta, 3),
          r2: safeRound(best.r2, 3),
          se: safeRound(best.se, 2),
          lag: best.lag,
          n: best.n,
          impact: safeRound(impact, 2),
        };
        edges.push(edgeObj);
        contribs.push(edgeObj);
      }
    }

    const totalSe = safeRound(Math.sqrt(varSum), 2) || 0;
    targetResults.push({
      key: tgt.key,
      label: tgt.label,
      unit: tgt.unit,
      predicted: safeRound(totalImpact, 2) ?? 0,
      se: totalSe,
      low: safeRound(totalImpact - totalSe, 2) ?? 0,
      high: safeRound(totalImpact + totalSe, 2) ?? 0,
      contribs,
    });
  }

  return {
    shocks: shockDefs.map(({ key, label, unit, inputVal }) => ({ key, label, unit, inputVal })),
    targets: targetResults,
    edges,
  };
}

/**
 * 6. Global FX Strength Matrix (10 G10+EM currencies unified vs USD) & 8-Commodity Base=100 Thermometer:
 * - Positive FX % ALWAYS means the currency strengthened against USD (inverted for USD/XXX pairs)
 * - Commodities grouped into Industrial/China-Construction (Copper, Iron Ore, Aluminum, Nickel)
 *   vs Energy/Agri Inflation (WTI, Brent, NatGas, Wheat), normalized to Base=100 over 1Y/3Y/5Y
 */
export function computeFxCommodityRadar(seriesMap, commRange = "3Y") {
  const fxSpecs = [
    { id: "us_usdcny", code: "CNY", name: "人民币", group: "EM/亚洲", invert: true, quote: "USD/CNY" },
    { id: "eu_eurusd", code: "EUR", name: "欧元", group: "G10", invert: false, quote: "EUR/USD" },
    { id: "us_usdjpy", code: "JPY", name: "日元", group: "G10", invert: true, quote: "USD/JPY" },
    { id: "fx_gbpusd", code: "GBP", name: "英镑", group: "G10", invert: false, quote: "GBP/USD" },
    { id: "fx_audusd", code: "AUD", name: "澳元", group: "商品G10", invert: false, quote: "AUD/USD" },
    { id: "fx_usdcad", code: "CAD", name: "加元", group: "商品G10", invert: true, quote: "USD/CAD" },
    { id: "fx_usdkrw", code: "KRW", name: "韩元", group: "EM/亚洲", invert: true, quote: "USD/KRW" },
    { id: "fx_usdinr", code: "INR", name: "印度卢比", group: "EM/亚洲", invert: true, quote: "USD/INR" },
    { id: "fx_usdmxn", code: "MXN", name: "墨西哥比索", group: "EM/拉美", invert: true, quote: "USD/MXN" },
    { id: "fx_usdbrl", code: "BRL", name: "巴西雷亚尔", group: "EM/拉美", invert: true, quote: "USD/BRL" },
  ];

  const getValDaysAgo = (pts, latestDate, days) => {
    const targetTs = parseIsoDate(latestDate) - days * 86400000;
    let best = null;
    for (const [d, v] of pts) {
      if (parseIsoDate(d) <= targetTs) best = v;
      else break;
    }
    return best;
  };

  const strengthPct = (cur, prev, invert) => {
    if (!Number.isFinite(cur) || !Number.isFinite(prev) || Math.abs(cur) < 1e-9 || Math.abs(prev) < 1e-9) return null;
    return safeRound((invert ? (prev / cur - 1) : (cur / prev - 1)) * 100, 2);
  };

  const fxRows = fxSpecs.map((spec) => {
    const s = seriesMap.get(spec.id);
    const pts = (s?.points || []).filter((p) => Number.isFinite(p[1]));
    if (!pts.length) {
      return { ...spec, latest: null, latestDate: "—", chg1m: null, chg3m: null, chg1y: null, pct5y: null };
    }
    const [latestDate, latest] = pts[pts.length - 1];
    const v1m = getValDaysAgo(pts, latestDate, 30);
    const v3m = getValDaysAgo(pts, latestDate, 91);
    const v1y = getValDaysAgo(pts, latestDate, 365);

    const cut5y = parseIsoDate(latestDate) - 5 * 365.25 * 86400000;
    const vals5y = pts.filter(([d]) => parseIsoDate(d) >= cut5y).map(([, v]) => v);
    let pct5y = null;
    if (vals5y.length >= 10) {
      const below = vals5y.filter((v) => v <= latest).length;
      const rawPct = (below / vals5y.length) * 100;
      pct5y = safeRound(spec.invert ? 100 - rawPct : rawPct, 1);
    }

    return {
      ...spec,
      latest: safeRound(latest, latest >= 50 ? 2 : 4),
      latestDate,
      chg1m: strengthPct(latest, v1m, spec.invert),
      chg3m: strengthPct(latest, v3m, spec.invert),
      chg1y: strengthPct(latest, v1y, spec.invert),
      pct5y,
    };
  });

  fxRows.sort((a, b) => (b.chg3m ?? -999) - (a.chg3m ?? -999));

  const commSpecs = [
    { id: "global_copper", name: "全球铜价", bucket: "industrial", unit: "美元/吨" },
    { id: "global_iron_ore", name: "全球铁矿石", bucket: "industrial", unit: "美元/吨" },
    { id: "global_aluminum", name: "全球铝价", bucket: "industrial", unit: "美元/吨" },
    { id: "global_nickel", name: "全球镍价", bucket: "industrial", unit: "美元/吨" },
    { id: "us_wti_crude", name: "WTI 原油", bucket: "energy_agri", unit: "美元/桶" },
    { id: "global_brent", name: "布伦特原油", bucket: "energy_agri", unit: "美元/桶" },
    { id: "global_natgas", name: "北美天然气", bucket: "energy_agri", unit: "美元/MMBtu" },
    { id: "global_wheat", name: "全球小麦", bucket: "energy_agri", unit: "美元/吨" },
  ];

  const monthsBack = commRange === "1Y" ? 12 : commRange === "5Y" ? 60 : 36;
  const monthlyMaps = new Map();
  let maxYm = "";
  for (const c of commSpecs) {
    const mArr = resampleToMonthly(seriesMap.get(c.id), { ffill: false });
    const mp = new Map(mArr.map((x) => [x.ym, x.value]));
    monthlyMaps.set(c.id, mp);
    if (mArr.length && mArr[mArr.length - 1].ym > maxYm) maxYm = mArr[mArr.length - 1].ym;
  }

  const startYm = maxYm ? shiftYm(maxYm, -monthsBack) : "";
  const allYms = [...new Set([...monthlyMaps.values()].flatMap((m) => [...m.keys()]))]
    .filter((ym) => !startYm || ym >= startYm)
    .sort();

  const normMaps = new Map();
  const commCards = [];
  for (const c of commSpecs) {
    const mp = monthlyMaps.get(c.id);
    const validYms = allYms.filter((ym) => mp.has(ym) && Math.abs(mp.get(ym)) > 1e-9);
    const baseVal = validYms.length ? mp.get(validYms[0]) : null;
    const nMap = new Map();
    if (baseVal !== null) {
      for (const ym of validYms) {
        nMap.set(ym, safeRound((mp.get(ym) / baseVal) * 100, 2));
      }
    }
    normMaps.set(c.id, nMap);

    const lastYm = validYms.length ? validYms[validYms.length - 1] : "—";
    const lastVal = validYms.length ? mp.get(lastYm) : null;
    const winRet = baseVal !== null && lastVal !== null ? safeRound(((lastVal / baseVal) - 1) * 100, 1) : null;
    commCards.push({
      ...c,
      latestDate: lastYm,
      latest: safeRound(lastVal, lastVal >= 100 ? 1 : 2),
      windowRet: winRet,
      base100Latest: validYms.length ? nMap.get(lastYm) : null,
    });
  }

  const dates = allYms.map((ym) => `${ym}-01`);
  const timestamps = dates.map(parseIsoDate);
  const avgBucket = (bucketName) =>
    allYms.map((ym) => {
      const vals = commSpecs
        .filter((c) => c.bucket === bucketName)
        .map((c) => normMaps.get(c.id).get(ym))
        .filter((v) => v !== undefined && Number.isFinite(v));
      return vals.length ? safeRound(vals.reduce((a, b) => a + b, 0) / vals.length, 2) : null;
    });

  const industrialBasket = avgBucket("industrial");
  const energyAgriBasket = avgBucket("energy_agri");

  return {
    fxRows,
    commCards,
    commChart: {
      dates,
      timestamps,
      industrialBasket,
      energyAgriBasket,
      range: commRange,
    },
  };
}

/**
 * 7. China Tier-1 Property Cycle (BJ/SH/GZ/SZ) & Trade Dual-Circulation Panel:
 * - Aligns 4 Tier-1 existing-home YoY price indices (100 = flat) + equal-weighted average
 * - Links 5Y LPR & M1 YoY leading anchors
 * - Evaluates Export vs Import YoY + Trade Balance regime ("衰退式顺差" vs "内外需共振")
 */
export function computeCnPropertyTradeCycle(seriesMap) {
  const cities = [
    { id: "cn_house_bj", name: "北京", colorVar: "--mv-series-1" },
    { id: "cn_house_sh", name: "上海", colorVar: "--mv-series-2" },
    { id: "cn_house_gz", name: "广州", colorVar: "--mv-series-3" },
    { id: "cn_house_sz", name: "深圳", colorVar: "--mv-series-4" },
  ];

  const cityMaps = new Map();
  const allYms = new Set();
  const cityCards = [];

  for (const c of cities) {
    const mArr = resampleToMonthly(seriesMap.get(c.id), { ffill: false });
    const mp = new Map(mArr.map((x) => [x.ym, x.value]));
    cityMaps.set(c.id, mp);
    for (const x of mArr) allYms.add(x.ym);

    const last = mArr.length ? mArr[mArr.length - 1] : null;
    const prev = mArr.length >= 2 ? mArr[mArr.length - 2] : null;
    cityCards.push({
      ...c,
      latestDate: last?.ym || "—",
      latest: last ? safeRound(last.value, 1) : null,
      yoyPct: last ? safeRound(last.value - 100, 1) : null,
      momDelta: last && prev ? safeRound(last.value - prev.value, 1) : null,
    });
  }

  const sortedYms = [...allYms].sort();
  const dates = sortedYms.map((ym) => `${ym}-01`);
  const timestamps = dates.map(parseIsoDate);

  const citySeries = cities.map((c) => ({
    ...c,
    values: sortedYms.map((ym) => (cityMaps.get(c.id).has(ym) ? cityMaps.get(c.id).get(ym) : null)),
  }));

  const avgTier1 = sortedYms.map((ym) => {
    const vals = cities.map((c) => cityMaps.get(c.id).get(ym)).filter((v) => v !== undefined && Number.isFinite(v));
    return vals.length ? safeRound(vals.reduce((a, b) => a + b, 0) / vals.length, 2) : null;
  });

  const lastFinite = (arr) => {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] !== null && Number.isFinite(arr[i])) return arr[i];
    return null;
  };
  const avgLatest = lastFinite(avgTier1);

  const expM = resampleToMonthly(seriesMap.get("cn_export_yoy"), { ffill: false });
  const impM = resampleToMonthly(seriesMap.get("cn_import_yoy"), { ffill: false });
  const balM = resampleToMonthly(seriesMap.get("cn_trade_balance"), { ffill: false });
  const lpr5M = resampleToMonthly(seriesMap.get("cn_lpr_5y"), { ffill: true });
  const m1M = resampleToMonthly(seriesMap.get("cn_m1_yoy"), { ffill: false });

  const expLast = expM.length ? expM[expM.length - 1] : { ym: "—", value: null };
  const impLast = impM.length ? impM[impM.length - 1] : { ym: "—", value: null };
  const balLast = balM.length ? balM[balM.length - 1] : { ym: "—", value: null };
  const lpr5Last = lpr5M.length ? lpr5M[lpr5M.length - 1] : { ym: "—", value: null };
  const m1Last = m1M.length ? m1M[m1M.length - 1] : { ym: "—", value: null };

  let tradeRegime = { label: "双循环待观测", cls: "mv-badge-brand", desc: "出口与进口同比交叉验证内外需强弱" };
  if (expLast.value !== null && impLast.value !== null) {
    if (expLast.value > 0 && impLast.value > 0) {
      tradeRegime = { label: "内外需共振扩张", cls: "mv-lamp-safe", desc: "出口与进口同步正增长，外需景气与内需补库共振" };
    } else if (expLast.value > 0 && impLast.value <= 0) {
      tradeRegime = { label: "衰退式顺差特征", cls: "mv-lamp-watch", desc: "出口韧性支撑顺差，但进口偏弱反映内需仍待修复" };
    } else if (expLast.value <= 0 && impLast.value > 0) {
      tradeRegime = { label: "内需拉动进口回暖", cls: "mv-badge-brand", desc: "进口增速转正领先于出口，内需政策传导正在显现" };
    } else {
      tradeRegime = { label: "双循环承压收缩", cls: "mv-lamp-alert", desc: "进出口双双负增长，需关注外需回落与内需托底力度" };
    }
  }

  return {
    property: {
      dates,
      timestamps,
      citySeries,
      avgTier1,
      avgLatest,
      cityCards,
      lpr5Latest: lpr5Last,
      m1Latest: m1Last,
    },
    trade: {
      expLast,
      impLast,
      balLast,
      regime: tradeRegime,
    },
  };
}
