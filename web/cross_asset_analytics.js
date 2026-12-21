/**
 * C2 / C5 · Cross-Asset Dynamic Rolling Correlation, Volatility Percentile Matrix
 *           & 18-Month Macro Momentum Diffusion Heatmap Engine
 *
 * Pure objective mathematical statistics — zero subjective verdicts, zero eval/Function, zero external URLs.
 */

export const CROSS_ASSET_DAILY_SPECS = [
  { id: "us_sp500", short: "标普500", name: "标普 500 指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "us_ndx100", short: "纳指100", name: "纳斯达克 100 指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "cn_csi300", short: "沪深300", name: "沪深 300 指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "hk_hsi", short: "恒生指数", name: "香港恒生指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "eu_stoxx50", short: "欧洲50", name: "欧洲斯托克 50 指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "jp_nikkei225", short: "日经225", name: "日经 225 指数", assetClass: "股票", mode: "log_ret", volUnit: "%" },
  { id: "us_10y_yield", short: "美债10Y", name: "美国 10Y 国债收益率", assetClass: "利率", mode: "diff_bp", volUnit: "bp" },
  { id: "us_real_10y_tips", short: "美10Y实际", name: "美国 10Y TIPS 实际利率", assetClass: "利率", mode: "diff_bp", volUnit: "bp" },
  { id: "cn_10y_yield", short: "中债10Y", name: "中国 10Y 国债收益率", assetClass: "利率", mode: "diff_bp", volUnit: "bp" },
  { id: "us_dxy_ice", short: "美元DXY", name: "ICE 美元指数", assetClass: "外汇", mode: "log_ret", volUnit: "%" },
  { id: "us_usdcny", short: "美元人民币", name: "美元兑人民币即期", assetClass: "外汇", mode: "log_ret", volUnit: "%" },
  { id: "global_gold", short: "伦敦黄金", name: "伦敦现货黄金", assetClass: "大宗", mode: "log_ret", volUnit: "%" },
  { id: "us_wti_crude", short: "WTI原油", name: "WTI 原油现货", assetClass: "大宗", mode: "log_ret", volUnit: "%" },
  { id: "global_copper_comex", short: "COMEX铜", name: "COMEX 精铜期货", assetClass: "大宗", mode: "log_ret", volUnit: "%" },
];

export const IMPLIED_VOL_SPECS = [
  { id: "us_vix", short: "VIX 美股隐波", name: "CBOE VIX 标普隐含波动率", assetClass: "隐波", mode: "implied_level", volUnit: "pt" },
  { id: "us_gvz", short: "GVZ 黄金隐波", name: "CBOE GVZ 黄金隐含波动率", assetClass: "隐波", mode: "implied_level", volUnit: "pt" },
  { id: "us_ovx", short: "OVX 原油隐波", name: "CBOE OVX 原油隐含波动率", assetClass: "隐波", mode: "implied_level", volUnit: "pt" },
];

export const CROSS_ASSET_REGIMES = [
  { key: "60D", label: "60D (近3月)", days: 60 },
  { key: "252D", label: "252D (近1年)", days: 252 },
  { key: "5Y", label: "5Y (常态基线)", days: 1260 },
  { key: "COVID_2020", label: "2020冲击期", start: "2020-02-01", end: "2020-07-31" },
  { key: "HIKE_2022", label: "2022紧缩期", start: "2022-01-01", end: "2022-12-31" },
];

function extractCleanDailyPoints(seriesDoc) {
  const raw = Array.isArray(seriesDoc?.points) ? seriesDoc.points : [];
  const out = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const d = String(pt[0] || "").slice(0, 10);
    const v = Number(pt[1]);
    if (d.length === 10 && Number.isFinite(v)) {
      out.push([d, v]);
    }
  }
  return out;
}

function pearsonCorr(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 8) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx <= 1e-15 || vy <= 1e-15) return null;
  const r = cov / Math.sqrt(vx * vy);
  return Math.max(-1, Math.min(1, r));
}

function fisherZ(r) {
  const clamped = Math.max(-0.999, Math.min(0.999, r));
  return 0.5 * Math.log((1 + clamped) / (1 - clamped));
}

/**
 * Build 5-trading-day rolling innovation series for each asset to eliminate
 * Asia / Europe / US nonsynchronous market close bias in global correlation estimation.
 */
export function buildDailyInnovationMap(seriesById, specs = CROSS_ASSET_DAILY_SPECS) {
  const map = new Map();
  for (const sp of specs) {
    const pts = extractCleanDailyPoints(seriesById.get(sp.id));
    const ret1d = [];
    const ret5dByDate = new Map();
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1][1];
      const cur = pts[i][1];
      let d1 = null;
      if (sp.mode === "log_ret") {
        if (prev > 0 && cur > 0) d1 = Math.log(cur / prev) * 100.0;
      } else {
        d1 = (cur - prev) * 100.0;
      }
      if (d1 !== null && Number.isFinite(d1)) {
        ret1d.push([pts[i][0], d1]);
      }
      if (i >= 5) {
        const p5 = pts[i - 5][1];
        let d5 = null;
        if (sp.mode === "log_ret") {
          if (p5 > 0 && cur > 0) d5 = Math.log(cur / p5) * 100.0;
        } else {
          d5 = (cur - p5) * 100.0;
        }
        if (d5 !== null && Number.isFinite(d5)) {
          ret5dByDate.set(pts[i][0], d5);
        }
      }
    }
    map.set(sp.id, { spec: sp, points: pts, ret1d, ret5dByDate });
  }
  return map;
}

function filterAlignedPairsForRegime(innovA, innovB, regimeObj) {
  if (!innovA || !innovB) return [];
  const mapB = innovB.ret5dByDate;
  const common = [];
  for (const [d, va] of innovA.ret5dByDate.entries()) {
    const vb = mapB.get(d);
    if (vb !== undefined) common.push([d, va, vb]);
  }
  common.sort((a, b) => a[0].localeCompare(b[0]));
  if (!common.length) return [];
  if (regimeObj.start && regimeObj.end) {
    return common.filter((row) => row[0] >= regimeObj.start && row[0] <= regimeObj.end);
  }
  const days = regimeObj.days || 252;
  return common.slice(-days);
}

/**
 * Compute 14x14 innovation correlation matrix for active regime AND 5Y baseline delta + Fisher-z shifts.
 */
export function buildCrossAssetRegimeMatrix(innovMap, regimeKey = "60D", specs = CROSS_ASSET_DAILY_SPECS) {
  const regime = CROSS_ASSET_REGIMES.find((r) => r.key === regimeKey) || CROSS_ASSET_REGIMES[0];
  const baseRegime = CROSS_ASSET_REGIMES.find((r) => r.key === "5Y") || { key: "5Y", days: 1260 };
  const n = specs.length;

  const corrMatrix = Array.from({ length: n }, () => new Array(n).fill(null));
  const baseMatrix = Array.from({ length: n }, () => new Array(n).fill(null));
  const deltaMatrix = Array.from({ length: n }, () => new Array(n).fill(null));
  const countMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
  const pairRows = [];

  for (let i = 0; i < n; i++) {
    corrMatrix[i][i] = 1.0;
    baseMatrix[i][i] = 1.0;
    deltaMatrix[i][i] = 0.0;
    for (let j = i + 1; j < n; j++) {
      const spA = specs[i];
      const spB = specs[j];
      const inA = innovMap.get(spA.id);
      const inB = innovMap.get(spB.id);

      const winRows = filterAlignedPairsForRegime(inA, inB, regime);
      const baseRows = filterAlignedPairsForRegime(inA, inB, baseRegime);

      const rWin = pearsonCorr(
        winRows.map((x) => x[1]),
        winRows.map((x) => x[2])
      );
      const rBase = pearsonCorr(
        baseRows.map((x) => x[1]),
        baseRows.map((x) => x[2])
      );
      const delta = rWin !== null && rBase !== null ? rWin - rBase : null;

      const effWin = Math.max(5, Math.floor(winRows.length / 5));
      const effBase = Math.max(5, Math.floor(baseRows.length / 5));
      let fisherShiftZ = null;
      if (rWin !== null && rBase !== null && effWin > 4 && effBase > 4) {
        const se = Math.sqrt(1 / (effWin - 3) + 1 / (effBase - 3));
        fisherShiftZ = se > 0 ? (fisherZ(rWin) - fisherZ(rBase)) / se : null;
      }
      const signFlipped = rWin !== null && rBase !== null && Math.abs(rWin) >= 0.15 && Math.abs(rBase) >= 0.15 && rWin * rBase < 0;

      corrMatrix[i][j] = corrMatrix[j][i] = rWin;
      baseMatrix[i][j] = baseMatrix[j][i] = rBase;
      deltaMatrix[i][j] = deltaMatrix[j][i] = delta;
      countMatrix[i][j] = countMatrix[j][i] = winRows.length;

      if (rWin !== null && rBase !== null) {
        pairRows.push({
          idA: spA.id,
          idB: spB.id,
          shortA: spA.short,
          shortB: spB.short,
          rWin,
          rBase,
          delta,
          absDelta: Math.abs(delta),
          fisherShiftZ,
          signFlipped,
          nWin: winRows.length,
          nBase: baseRows.length,
        });
      }
    }
  }

  const topShifts = pairRows.toSorted((a, b) => b.absDelta - a.absDelta || b.nWin - a.nWin);
  const topPositive = pairRows.toSorted((a, b) => b.rWin - a.rWin).slice(0, 4);
  const topNegative = pairRows.toSorted((a, b) => a.rWin - b.rWin).slice(0, 4);

  return {
    regime,
    specs,
    corrMatrix,
    baseMatrix,
    deltaMatrix,
    countMatrix,
    pairRows,
    topShifts,
    topPositive,
    topNegative,
  };
}

/**
 * Compute 60D & 252D dual-window rolling innovation correlation series + 5Y baseline & +-1.5 sigma band.
 */
export function buildDualRollingCorrelationSeries(innovMap, idA, idB, maxDays = 1500) {
  const inA = innovMap.get(idA);
  const inB = innovMap.get(idB);
  if (!inA || !inB) return null;
  const common = [];
  for (const [d, va] of inA.ret5dByDate.entries()) {
    const vb = inB.ret5dByDate.get(d);
    if (vb !== undefined) common.push([d, va, vb]);
  }
  common.sort((a, b) => a[0].localeCompare(b[0]));
  const tail = common.slice(-(maxDays + 260));
  if (tail.length < 65) return null;

  const dates = [];
  const corr60 = [];
  const corr252 = [];

  for (let t = 59; t < tail.length; t++) {
    const sub60 = tail.slice(t - 59, t + 1);
    const r60 = pearsonCorr(
      sub60.map((x) => x[1]),
      sub60.map((x) => x[2])
    );
    let r252 = null;
    if (t >= 251) {
      const sub252 = tail.slice(t - 251, t + 1);
      r252 = pearsonCorr(
        sub252.map((x) => x[1]),
        sub252.map((x) => x[2])
      );
    }
    dates.push(tail[t][0]);
    corr60.push(r60 !== null ? Number(r60.toFixed(3)) : null);
    corr252.push(r252 !== null ? Number(r252.toFixed(3)) : null);
  }

  const valid60 = corr60.filter((v) => v !== null && Number.isFinite(v));
  const mean60 = valid60.length ? valid60.reduce((a, b) => a + b, 0) / valid60.length : 0;
  const std60 = valid60.length > 2
    ? Math.sqrt(valid60.reduce((acc, v) => acc + (v - mean60) ** 2, 0) / valid60.length)
    : 0;

  return {
    idA,
    idB,
    shortA: inA.spec.short,
    shortB: inB.spec.short,
    dates: dates.slice(-maxDays),
    corr60: corr60.slice(-maxDays),
    corr252: corr252.slice(-maxDays),
    mean5y: Number(mean60.toFixed(3)),
    std5y: Number(std60.toFixed(3)),
    upper15Sigma: Number(Math.min(1, mean60 + 1.5 * std60).toFixed(3)),
    lower15Sigma: Number(Math.max(-1, mean60 - 1.5 * std60).toFixed(3)),
  };
}

function sampleStd(arr) {
  const n = arr.length;
  if (n < 5) return null;
  const mean = arr.reduce((a, b) => a + b, 0) / n;
  const variance = arr.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  return Math.sqrt(Math.max(0, variance));
}

/**
 * Compute 20D / 60D / 252D annualized realized volatility + 3 CBOE implied volatility indices,
 * with 5-year empirical percentile (0-100%) and 5-year Z-Score.
 */
export function buildCrossAssetVolatilityMatrix(seriesById) {
  const rows = [];
  const ANN = Math.sqrt(252);

  for (const sp of CROSS_ASSET_DAILY_SPECS) {
    const pts = extractCleanDailyPoints(seriesById.get(sp.id));
    const ret1d = [];
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1][1];
      const cur = pts[i][1];
      let d1 = null;
      if (sp.mode === "log_ret") {
        if (prev > 0 && cur > 0) d1 = Math.log(cur / prev) * 100.0;
      } else {
        d1 = (cur - prev) * 100.0;
      }
      if (d1 !== null && Number.isFinite(d1)) ret1d.push([pts[i][0], d1]);
    }
    if (ret1d.length < 65) continue;

    const latestDate = ret1d[ret1d.length - 1][0];
    const v20 = sampleStd(ret1d.slice(-20).map((x) => x[1]));
    const v60 = sampleStd(ret1d.slice(-60).map((x) => x[1]));
    const v252 = ret1d.length >= 252 ? sampleStd(ret1d.slice(-252).map((x) => x[1])) : sampleStd(ret1d.map((x) => x[1]));

    const ann20 = v20 !== null ? v20 * ANN : null;
    const ann60 = v60 !== null ? v60 * ANN : null;
    const ann252 = v252 !== null ? v252 * ANN : null;

    const start5y = Math.max(19, ret1d.length - 1260);
    const hist20 = [];
    for (let t = start5y; t < ret1d.length; t++) {
      const s = sampleStd(ret1d.slice(t - 19, t + 1).map((x) => x[1]));
      if (s !== null) hist20.push(s * ANN);
    }

    let pct5y = null;
    let z5y = null;
    if (ann20 !== null && hist20.length >= 30) {
      pct5y = (hist20.filter((v) => v <= ann20).length / hist20.length) * 100.0;
      const mean = hist20.reduce((a, b) => a + b, 0) / hist20.length;
      const std = Math.sqrt(hist20.reduce((acc, v) => acc + (v - mean) ** 2, 0) / hist20.length);
      if (std > 1e-9) z5y = (ann20 - mean) / std;
    }

    rows.push({
      id: sp.id,
      short: sp.short,
      name: sp.name,
      assetClass: sp.assetClass,
      volType: "实现波动率",
      unit: sp.volUnit,
      latestDate,
      vol20: ann20 !== null ? Number(ann20.toFixed(2)) : null,
      vol60: ann60 !== null ? Number(ann60.toFixed(2)) : null,
      vol252: ann252 !== null ? Number(ann252.toFixed(2)) : null,
      termRatio: ann20 !== null && ann252 && ann252 > 1e-9 ? Number((ann20 / ann252).toFixed(2)) : null,
      pct5y: pct5y !== null ? Number(pct5y.toFixed(1)) : null,
      z5y: z5y !== null ? Number(z5y.toFixed(2)) : null,
      n5y: hist20.length,
    });
  }

  for (const sp of IMPLIED_VOL_SPECS) {
    const pts = extractCleanDailyPoints(seriesById.get(sp.id));
    if (pts.length < 30) continue;
    const latestDate = pts[pts.length - 1][0];
    const latestVal = pts[pts.length - 1][1];
    const meanOf = (slice) => (slice.length ? slice.reduce((a, b) => a + b[1], 0) / slice.length : null);
    const avg60 = meanOf(pts.slice(-60));
    const avg252 = meanOf(pts.slice(-252));
    const win5y = pts.slice(-1260).map((x) => x[1]);
    const pct5y = win5y.length >= 30 ? (win5y.filter((v) => v <= latestVal).length / win5y.length) * 100.0 : null;
    let z5y = null;
    if (win5y.length >= 30) {
      const m = win5y.reduce((a, b) => a + b, 0) / win5y.length;
      const s = Math.sqrt(win5y.reduce((acc, v) => acc + (v - m) ** 2, 0) / win5y.length);
      if (s > 1e-9) z5y = (latestVal - m) / s;
    }
    rows.push({
      id: sp.id,
      short: sp.short,
      name: sp.name,
      assetClass: sp.assetClass,
      volType: "CBOE隐含波动率",
      unit: sp.volUnit,
      latestDate,
      vol20: Number(latestVal.toFixed(2)),
      vol60: avg60 !== null ? Number(avg60.toFixed(2)) : null,
      vol252: avg252 !== null ? Number(avg252.toFixed(2)) : null,
      termRatio: avg252 && avg252 > 1e-9 ? Number((latestVal / avg252).toFixed(2)) : null,
      pct5y: pct5y !== null ? Number(pct5y.toFixed(1)) : null,
      z5y: z5y !== null ? Number(z5y.toFixed(2)) : null,
      n5y: win5y.length,
    });
  }

  return rows;
}

const INVERSE_SLACK_STRESS_IDS = new Set([
  "us_unrate",
  "us_initial_claims",
  "us_hy_oas",
  "us_vix",
]);

/**
 * C2 · Build 18-Month Rolling Z-Score Heatmap + 10-Year Objective Breadth Diffusion Series (%).
 */
export function buildMacroMomentumTimelineMatrix(c2Defs, seriesMap, metaGetter, monthsCols = 18) {
  const monthlyById = new Map();
  const ymSet = new Set();

  for (const def of c2Defs) {
    const doc = seriesMap.get(def.id);
    const pts = extractCleanDailyPoints(doc);
    const mMap = new Map();
    for (const [d, v] of pts) {
      mMap.set(d.slice(0, 7), v);
    }
    for (const ym of mMap.keys()) ymSet.add(ym);
    monthlyById.set(def.id, mMap);
  }

  const allYms = [...ymSet].sort();
  if (!allYms.length) {
    return { cols: [], rows: [], diffusionDates: [], diffusionZPosPct: [], diffusionMom3mPct: [] };
  }

  const zGridById = new Map();
  const d3GridById = new Map();

  for (const def of c2Defs) {
    const mMap = monthlyById.get(def.id) || new Map();
    const vals = new Array(allYms.length).fill(null);
    let lastVal = null;
    let staleCount = 0;
    for (let t = 0; t < allYms.length; t++) {
      const ym = allYms[t];
      if (mMap.has(ym)) {
        lastVal = mMap.get(ym);
        staleCount = 0;
        vals[t] = lastVal;
      } else if (lastVal !== null && staleCount < 2) {
        staleCount++;
        vals[t] = lastVal;
      }
    }

    const zArr = new Array(allYms.length).fill(null);
    const d3Arr = new Array(allYms.length).fill(null);
    for (let t = 0; t < allYms.length; t++) {
      const cur = vals[t];
      if (cur === null) continue;
      if (t >= 3 && vals[t - 3] !== null) {
        d3Arr[t] = cur - vals[t - 3];
      }
      const win = [];
      for (let k = Math.max(0, t - 59); k <= t; k++) {
        if (vals[k] !== null) win.push(vals[k]);
      }
      if (win.length >= 18) {
        const mean = win.reduce((a, b) => a + b, 0) / win.length;
        const std = Math.sqrt(win.reduce((acc, v) => acc + (v - mean) ** 2, 0) / win.length);
        if (std > 1e-12) zArr[t] = (cur - mean) / std;
      }
    }
    zGridById.set(def.id, zArr);
    d3GridById.set(def.id, d3Arr);
  }

  let endIdx = allYms.length - 1;
  while (endIdx > 0) {
    let activeCnt = 0;
    for (const def of c2Defs) {
      if (zGridById.get(def.id)?.[endIdx] !== null) activeCnt++;
    }
    if (activeCnt >= Math.max(4, Math.floor(c2Defs.length * 0.45))) break;
    endIdx--;
  }

  const trimmedYms = allYms.slice(0, endIdx + 1);
  const colStart = Math.max(0, trimmedYms.length - monthsCols);
  const cols = trimmedYms.slice(colStart);

  const diffStart = Math.max(0, trimmedYms.length - 120);
  const diffusionDates = [];
  const diffusionZPosPct = [];
  const diffusionMom3mPct = [];

  for (let t = diffStart; t < trimmedYms.length; t++) {
    let zValid = 0;
    let zPos = 0;
    let mValid = 0;
    let mPos = 0;
    for (const def of c2Defs) {
      const sign = INVERSE_SLACK_STRESS_IDS.has(def.id) ? -1 : 1;
      const zv = zGridById.get(def.id)?.[t];
      if (zv !== null && Number.isFinite(zv)) {
        zValid++;
        if (zv * sign > 0) zPos++;
      }
      const dv = d3GridById.get(def.id)?.[t];
      if (dv !== null && Number.isFinite(dv)) {
        mValid++;
        if (dv * sign > 0) mPos++;
      }
    }
    if (zValid >= 6) {
      diffusionDates.push(`${trimmedYms[t]}-01`);
      diffusionZPosPct.push(Number(((zPos / zValid) * 100).toFixed(1)));
      diffusionMom3mPct.push(mValid >= 6 ? Number(((mPos / mValid) * 100).toFixed(1)) : null);
    }
  }

  const rows = c2Defs.map((def, order) => {
    const meta = metaGetter ? metaGetter(def.id) : null;
    const zFull = (zGridById.get(def.id) || []).slice(0, endIdx + 1);
    const zSlice = zFull.slice(colStart).map((v) => (v !== null ? Number(v.toFixed(2)) : null));
    const latestZ = zSlice.findLast((v) => v !== null) ?? null;
    const inverse = INVERSE_SLACK_STRESS_IDS.has(def.id);
    return {
      ...def,
      order,
      name: meta?.name || def.id,
      unit: meta?.unit || "",
      inverse,
      latestZ,
      zSlice,
    };
  });

  return {
    cols,
    rows,
    diffusionDates,
    diffusionZPosPct,
    diffusionMom3mPct,
  };
}
