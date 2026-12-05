/**
 * MacroView Next quantitative analytics engine:
 * - True UTC timestamp parsing & range filtering
 * - Cross-frequency restricted LOCF alignment (no tail distortion)
 * - Derived spread (A - B) & ratio (A / B) synthesis
 * - Pearson correlation, zero-API instant insights & AI prompt builder
 * - 8-quarter Macro Cycle Clock (China & US) coordinate engine
 */

const DAY_MS = 86400000;
const FREQ_MAX_STALE_DAYS = {
  D: 12,
  W: 21,
  M: 46,
  Q: 125,
  Y: 400,
};

export function parseIsoDate(dateStr) {
  if (!dateStr) return NaN;
  const parts = String(dateStr).slice(0, 10).split("-");
  if (parts.length < 3) return NaN;
  return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
}

export function formatNum(val, decimals = 2) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  if (Math.abs(num) >= 1000) {
    const d = decimals === 0 ? 0 : 1;
    return num.toLocaleString("zh-CN", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  return num.toFixed(decimals);
}

export function formatDelta(val, unit = "") {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : "";
  const dec = Math.abs(num) >= 100 ? 1 : 2;
  return `${sign}${num.toFixed(dec)}${unit === "%" ? " pct" : ""}`;
}

export function freqLabel(freq) {
  return { D: "日频", W: "周频", M: "月频", Q: "季频", Y: "年频" }[freq] || freq || "";
}

export function computeRangeCutoff(latestDateStr, range) {
  if (!latestDateStr || range === "MAX") return "";
  const yearsMap = { "1Y": 1, "3Y": 3, "5Y": 5, "10Y": 10, "20Y": 20 };
  const years = yearsMap[range];
  if (!years) return "";
  const dt = new Date(parseIsoDate(latestDateStr));
  if (Number.isNaN(dt.getTime())) return "";
  dt.setUTCFullYear(dt.getUTCFullYear() - years);
  return dt.toISOString().slice(0, 10);
}

/**
 * Align primary & optional compare series using ordered date union + restricted LOCF.
 * Never extrapolates past (lastObs + 1 standard period) for lower-frequency series.
 */
export function alignSeriesWindow(primarySeries, compareSeries, range = "5Y", fromDate = "", toDate = "") {
  const pPts = (primarySeries?.points || []).filter((p) => Number.isFinite(p[1]));
  const cPts = (compareSeries?.points || []).filter((p) => Number.isFinite(p[1]));

  if (!pPts.length) {
    return { dates: [], timestamps: [], primary: [], compare: [] };
  }

  const latestP = pPts[pPts.length - 1][0];
  const latestC = cPts.length ? cPts[cPts.length - 1][0] : "";
  const anchorLatest = latestC && latestC > latestP ? latestC : latestP;

  let minDate = fromDate || computeRangeCutoff(anchorLatest, range);
  let maxDate = toDate || anchorLatest;
  if (minDate && maxDate && minDate > maxDate) {
    const tmp = minDate;
    minDate = maxDate;
    maxDate = tmp;
  }

  const dateSet = new Set();
  for (const [d] of pPts) {
    if ((!minDate || d >= minDate) && (!maxDate || d <= maxDate)) dateSet.add(d);
  }
  if (cPts.length) {
    for (const [d] of cPts) {
      if ((!minDate || d >= minDate) && (!maxDate || d <= maxDate)) dateSet.add(d);
    }
  }

  const dates = [...dateSet].sort();
  const timestamps = dates.map(parseIsoDate);

  const fillRestricted = (pts, freq) => {
    if (!pts.length) return dates.map(() => null);
    const maxStaleMs = (FREQ_MAX_STALE_DAYS[freq] || 46) * DAY_MS;
    const firstTs = parseIsoDate(pts[0][0]);
    const lastTs = parseIsoDate(pts[pts.length - 1][0]);
    const lastAllowedTs = lastTs + maxStaleMs;

    const out = new Array(dates.length).fill(null);
    let idx = 0;
    let lastKnown = null;
    for (let i = 0; i < dates.length; i++) {
      const ts = timestamps[i];
      if (ts < firstTs || ts > lastAllowedTs) {
        out[i] = null;
        continue;
      }
      while (idx < pts.length && parseIsoDate(pts[idx][0]) <= ts) {
        lastKnown = pts[idx][1];
        idx++;
      }
      out[i] = lastKnown;
    }
    return out;
  };

  return {
    dates,
    timestamps,
    primary: fillRestricted(pPts, primarySeries.freq || "M"),
    compare: cPts.length ? fillRestricted(cPts, compareSeries.freq || "M") : dates.map(() => null),
  };
}

export function computeDerivedSeries(aligned, mode) {
  if (mode !== "spread" && mode !== "ratio") return null;
  const values = aligned.dates.map((_, i) => {
    const a = aligned.primary[i];
    const b = aligned.compare[i];
    if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (mode === "spread") return Number((a - b).toFixed(4));
    if (Math.abs(b) < 1e-9) return null;
    return Number((a / b).toFixed(4));
  });
  return values;
}

export function computePearson(xs, ys) {
  const pairs = [];
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] !== null && ys[i] !== null && Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      pairs.push([xs[i], ys[i]]);
    }
  }
  const n = pairs.length;
  if (n < 3) return { r: null, n };

  let sx = 0, sy = 0;
  for (const [x, y] of pairs) {
    sx += x;
    sy += y;
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (const [x, y] of pairs) {
    const dx = x - mx;
    const dy = y - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom < 1e-12) return { r: null, n };
  return { r: Number((num / denom).toFixed(3)), n };
}

export function computeSeriesStats(values) {
  const valid = values.filter((v) => v !== null && Number.isFinite(v));
  if (!valid.length) return null;
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const latest = valid[valid.length - 1];
  const prev = valid.length >= 2 ? valid[valid.length - 2] : null;

  let streak = 0;
  let direction = "平";
  if (valid.length >= 2) {
    const diff0 = valid[valid.length - 1] - valid[valid.length - 2];
    if (Math.abs(diff0) > 1e-9) {
      direction = diff0 > 0 ? "回升" : "回落";
      streak = 1;
      for (let i = valid.length - 2; i >= 1; i--) {
        const d = valid[i] - valid[i - 1];
        if ((diff0 > 0 && d > 1e-9) || (diff0 < 0 && d < -1e-9)) streak++;
        else break;
      }
    }
  }
  return { mean, min, max, latest, prev, streak, direction, count: valid.length };
}

/**
 * Simple moving average over the last `period` finite observations.
 */
export function computeMovingAverage(values, period = 6) {
  const n = Math.max(2, Number(period) || 6);
  const out = new Array(values.length).fill(null);
  const win = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || v === undefined || !Number.isFinite(Number(v))) {
      out[i] = null;
      continue;
    }
    const num = Number(v);
    win.push(num);
    sum += num;
    if (win.length > n) sum -= win.shift();
    if (win.length >= Math.min(n, 3)) {
      out[i] = Number((sum / win.length).toFixed(4));
    }
  }
  return out;
}

/**
 * Compute mean & standard deviation bands (±1σ, ±2σ) for a window of values.
 */
export function computeStatsBands(values) {
  const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v))).map(Number);
  if (valid.length < 3) return null;
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance = valid.reduce((a, b) => a + (b - mean) ** 2, 0) / valid.length;
  const std = Math.sqrt(variance);
  return {
    mean: Number(mean.toFixed(4)),
    std: Number(std.toFixed(4)),
    upper1: Number((mean + std).toFixed(4)),
    lower1: Number((mean - std).toFixed(4)),
    upper2: Number((mean + 2 * std).toFixed(4)),
    lower2: Number((mean - 2 * std).toFixed(4)),
  };
}

/**
 * Normalize a series so its first finite non-zero value in the window equals 100.
 */
export function normalizeBase100(values) {
  let base = null;
  for (const v of values) {
    if (v !== null && v !== undefined && Number.isFinite(Number(v)) && Math.abs(Number(v)) > 1e-9) {
      base = Number(v);
      break;
    }
  }
  if (base === null) return values.map(() => null);
  return values.map((v) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return null;
    return Number(((Number(v) / base) * 100).toFixed(2));
  });
}

export function computeInstantInsights(primaryMeta, compareMeta, aligned, mode, derivedValues) {
  const activeVals = (mode === "spread" || mode === "ratio") && derivedValues ? derivedValues : aligned.primary;
  const stats = computeSeriesStats(activeVals);
  if (!stats) {
    return [
      { kicker: "数据不足", body: "当前时间窗口内暂无足够有效观测值，请切换更长区间（如 5Y 或 MAX）。" },
    ];
  }

  const isDerived = (mode === "spread" || mode === "ratio") && compareMeta;
  const unit = mode === "ratio" ? "倍" : (primaryMeta.unit || "");
  const label = isDerived
    ? `${primaryMeta.name} ${mode === "spread" ? "-" : "/"} ${compareMeta.name}`
    : primaryMeta.name;

  // Card 1: Percentile & mean deviation
  const dev = stats.latest - stats.mean;
  const devDir = dev >= 0 ? "高于" : "低于";
  const pctStr = !isDerived && primaryMeta.percentile_5y !== null && primaryMeta.percentile_5y !== undefined
    ? `处于近 5 年 <strong>${primaryMeta.percentile_5y}%</strong> 历史分位`
    : `窗口极值区间 [${formatNum(stats.min)}, ${formatNum(stats.max)}]`;
  const card1 = {
    kicker: "① 历史分位与均值偏离",
    body: `${label}最新读数 <strong>${formatNum(stats.latest)} ${unit}</strong>，${pctStr}；${devDir}当前窗口均值（${formatNum(stats.mean)}）约 <strong>${formatNum(Math.abs(dev))}</strong>。`,
  };

  // Card 2: Momentum & reference line
  const ref = mode === "spread" ? 0 : (isDerived ? null : primaryMeta.ref_line);
  let refText = "";
  if (ref !== null && ref !== undefined) {
    const gap = stats.latest - ref;
    refText = gap >= 0
      ? `，位于参考线（${ref}）上方 <strong>+${formatNum(gap)}</strong>`
      : `，位于参考线（${ref}）下方 <strong>${formatNum(gap)}</strong>`;
  }
  const streakText = stats.streak >= 2
    ? `已连续 <strong>${stats.streak}</strong> 期${stats.direction}`
    : (stats.prev !== null ? `较上期变动 <strong>${formatDelta(stats.latest - stats.prev)}</strong>` : "暂无上期对照");
  const card2 = {
    kicker: "② 边际动量与阈值状态",
    body: `边际上${streakText}${refText}。窗口期内最高触及 ${formatNum(stats.max)}，最低探至 ${formatNum(stats.min)}。`,
  };

  // Card 3: Correlation or Regime summary
  let card3;
  if (compareMeta) {
    const { r, n } = computePearson(aligned.primary, aligned.compare);
    if (r !== null) {
      const absR = Math.abs(r);
      const strength = absR >= 0.7 ? "强" : absR >= 0.4 ? "中等" : "弱";
      const signText = r >= 0 ? "正相关" : "负相关";
      card3 = {
        kicker: "③ 跨指标相关性诊断",
        body: `在当前 ${n} 个对齐观测点内，${primaryMeta.name}与${compareMeta.name}的 Pearson 相关系数 <strong>r = ${r}</strong>，呈现<strong>${strength}${signText}</strong>关系。`,
      };
    } else {
      card3 = {
        kicker: "③ 跨指标相关性诊断",
        body: `当前窗口内双指标有效重叠期数不足 3 期，建议切换 5Y 或 MAX 窗口查看相关性。`,
      };
    }
  } else {
    const pct = primaryMeta.percentile_5y;
    let regime = "处于历史中性常态区间，趋势相对平稳。";
    if (pct >= 85) regime = "已进入近 5 年高位预警区（≥85%），需关注政策收敛或均值回归风险。";
    else if (pct <= 15) regime = "已进入近 5 年低位磨底区（≤15%），可密切追踪逆周期政策与拐点信号。";
    card3 = {
      kicker: "③ 周期状态与联动建议",
      body: `${regime} 可在上方一键选择对比指标或点击「中美利差 / 剪刀差」预设进行联动验证。`,
    };
  }

  return [card1, card2, card3];
}

export function buildAiPrompt(primaryMeta, compareMeta, aligned, mode, derivedValues) {
  const isDerived = (mode === "spread" || mode === "ratio") && compareMeta;
  const activeVals = isDerived && derivedValues ? derivedValues : aligned.primary;
  const rows = [];
  for (let i = 0; i < aligned.dates.length; i++) {
    if (activeVals[i] !== null) rows.push([aligned.dates[i], activeVals[i]]);
  }
  const recent = rows.slice(-12);
  const stats = computeSeriesStats(activeVals);
  const corr = compareMeta ? computePearson(aligned.primary, aligned.compare) : null;

  const title = isDerived
    ? `${primaryMeta.name} ${mode === "spread" ? "-" : "/"} ${compareMeta.name}`
    : primaryMeta.name;
  const lines = [
    `请作为资深宏观经济与大类资产配置分析师，基于以下来自官方口径的真实时间序列数据进行深度解读：`,
    ``,
    `【核心指标】${title}（频率：${freqLabel(primaryMeta.freq)}，单位：${mode === "ratio" ? "倍" : primaryMeta.unit}，来源：${primaryMeta.source}）`,
  ];
  if (primaryMeta.percentile_5y !== null && primaryMeta.percentile_5y !== undefined && !isDerived) {
    lines.push(`【历史分位】当前处于近 5 年 ${primaryMeta.percentile_5y}% 历史分位`);
  }
  if (stats) {
    lines.push(`【窗口统计】均值 ${formatNum(stats.mean)} | 最高 ${formatNum(stats.max)} | 最低 ${formatNum(stats.min)} | 最新 ${formatNum(stats.latest)}`);
  }
  if (corr && corr.r !== null && compareMeta) {
    lines.push(`【对比联动】与「${compareMeta.name}」窗口内 Pearson 相关系数 r = ${corr.r}（n = ${corr.n}）`);
  }
  lines.push(``, `【最近 ${recent.length} 期真实读数】`);
  for (const [d, v] of recent) {
    lines.push(`- ${d}: ${formatNum(v)}`);
  }
  lines.push(
    ``,
    `请从以下 4 个维度给出结构化研判：`,
    `1. 当前读数与近期边际趋势所处的宏观周期阶段（复苏/过热/滞胀/衰退）；`,
    `2. 背后的核心驱动因素与潜在风险拐点；`,
    `3. 对货币政策/财政政策节奏的可能影响；`,
    `4. 对债券收益率、权益风格与汇率/大宗商品的资产配置含义。`
  );
  return lines.join("\n");
}

/**
 * Aggregate series points to quarterly averages { "YYYYQ1": avgVal }
 */
function toQuarterlyMap(points) {
  const buckets = new Map();
  for (const [d, v] of points || []) {
    if (!Number.isFinite(v)) continue;
    const year = d.slice(0, 4);
    const m = Number(d.slice(5, 7));
    const q = Math.ceil(m / 3);
    const key = `${year}Q${q}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(v);
  }
  const out = new Map();
  for (const [k, arr] of buckets.entries()) {
    out.set(k, arr.reduce((a, b) => a + b, 0) / arr.length);
  }
  return out;
}

function classifyQuadrant(x, y) {
  if (x >= 0 && y >= 0) return { id: "overheat", label: "过热 Overheat", hint: "增长偏强 + 通胀上行，利好大宗商品与顺周期" };
  if (x < 0 && y >= 0) return { id: "stagflation", label: "滞胀 Stagflation", hint: "增长放缓 + 通胀偏高，现金与抗通胀资产占优" };
  if (x < 0 && y < 0) return { id: "reflation", label: "衰退 Reflation", hint: "增长承压 + 通胀下行，长久期利率债通常占优" };
  return { id: "recovery", label: "复苏 Recovery", hint: "增长修复 + 通胀温和，权益资产与成长风格占优" };
}

/**
 * Compute standardized 8-quarter Macro Cycle Clock trails for China & US.
 * China: X = cn_pmi_mfg centered at 50 (std-scaled), Y = cn_cpi_yoy centered at 1.5%
 * US:    X = inverted us_unrate momentum (centered at 4.2%, lower unrate = stronger growth), Y = us_cpi_yoy centered at 2.5%
 */
export function computeCycleClock(cnPmiSeries, cnCpiSeries, usUnrateSeries, usCpiSeries, quarters = 8) {
  const buildTrail = (xPts, yPts, xAnchor, xScale, xInvert, yAnchor, yScale, country, colorVar) => {
    const qx = toQuarterlyMap(xPts);
    const qy = toQuarterlyMap(yPts);
    const common = [...qx.keys()].filter((k) => qy.has(k)).sort();
    const recent = common.slice(-quarters);

    return recent.map((q) => {
      const rawX = qx.get(q);
      const rawY = qy.get(q);
      let x = ((rawX - xAnchor) / xScale) * (xInvert ? -1 : 1);
      let y = (rawY - yAnchor) / yScale;
      x = Math.max(-2.2, Math.min(2.2, Number(x.toFixed(3))));
      y = Math.max(-2.2, Math.min(2.2, Number(y.toFixed(3))));
      return {
        quarter: q,
        shortQ: `${q.slice(2, 4)}${q.slice(4)}`,
        x,
        y,
        rawX: Number(rawX.toFixed(2)),
        rawY: Number(rawY.toFixed(2)),
        quadrant: classifyQuadrant(x, y),
        country,
        colorVar,
      };
    });
  };

  return {
    cn: buildTrail(cnPmiSeries?.points, cnCpiSeries?.points, 50.0, 1.2, false, 1.2, 1.2, "中国", "--mv-series-1"),
    us: buildTrail(usUnrateSeries?.points, usCpiSeries?.points, 4.2, 0.7, true, 2.5, 1.2, "美国", "--mv-series-2"),
  };
}

/**
 * Resample any daily/monthly/quarterly series to sorted monthly observations [{ ym, date, value }].
 * opts may be boolean (legacy ffillQuarterly) or { ffillQuarterly?: boolean, ffill?: boolean }.
 * When ffill=true, builds a continuous calendar-month grid carrying forward the last valid value
 * (ideal for step-wise policy rates like ECB, LPR, BOE, BOJ).
 */
export function resampleToMonthly(series, opts = false) {
  const ffillQuarterly = typeof opts === "boolean" ? opts : Boolean(opts?.ffillQuarterly);
  const ffill = typeof opts === "object" && opts !== null ? Boolean(opts.ffill) : false;

  const pts = (series?.points || []).filter((p) => p && p[0] && Number.isFinite(Number(p[1])));
  if (!pts.length) return [];

  const byYm = new Map();
  for (const [d, v] of pts) {
    const ym = String(d).slice(0, 7);
    if (ym.length !== 7) continue;
    byYm.set(ym, { ym, date: `${ym}-01`, value: Number(v) });
  }

  let sorted = [...byYm.values()].sort((a, b) => a.ym.localeCompare(b.ym));
  if (!sorted.length) return [];

  if (ffill) {
    const out = [];
    let curYm = sorted[0].ym;
    const endYm = sorted[sorted.length - 1].ym;
    let lastVal = sorted[0].value;
    let guard = 0;
    while (curYm <= endYm && guard < 2400) {
      if (byYm.has(curYm)) lastVal = byYm.get(curYm).value;
      out.push({ ym: curYm, date: `${curYm}-01`, value: lastVal });
      curYm = shiftYm(curYm, 1);
      guard++;
    }
    return out;
  }

  if (!ffillQuarterly || series?.freq !== "Q") return sorted;

  const expanded = new Map();
  for (const item of sorted) {
    const y = Number(item.ym.slice(0, 4));
    const m = Number(item.ym.slice(5, 7));
    for (let offset = 0; offset < 3; offset++) {
      const nm = m + offset;
      const ny = y + Math.floor((nm - 1) / 12);
      const mm = ((nm - 1) % 12) + 1;
      const k = `${ny}-${String(mm).padStart(2, "0")}`;
      if (!expanded.has(k)) {
        expanded.set(k, { ym: k, date: `${k}-01`, value: item.value });
      }
    }
  }
  return [...expanded.values()].sort((a, b) => a.ym.localeCompare(b.ym));
}

function shiftYm(ym, deltaMonths) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1;
  const total = y * 12 + m + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

/**
 * Official Claudia Sahm Rule recession indicator:
 * ma3[i] = avg(unrate[i-2..i])
 * min12[i] = min(ma3[i-12..i-1])
 * sahm[i] = ma3[i] - min12[i]
 */
export function computeSahmRule(unrateSeries) {
  const monthly = resampleToMonthly(unrateSeries, false);
  const dates = [];
  const timestamps = [];
  const sahm = [];
  const ma3 = [];
  const unrate = [];

  const rawMa3 = new Array(monthly.length).fill(null);
  for (let i = 2; i < monthly.length; i++) {
    rawMa3[i] = (monthly[i].value + monthly[i - 1].value + monthly[i - 2].value) / 3.0;
  }

  for (let i = 14; i < monthly.length; i++) {
    const prev12 = rawMa3.slice(i - 12, i).filter((v) => v !== null);
    if (prev12.length < 12) continue;
    const min12 = Math.min(...prev12);
    const sVal = Number((rawMa3[i] - min12).toFixed(3));
    dates.push(monthly[i].date);
    timestamps.push(parseIsoDate(monthly[i].date));
    sahm.push(sVal);
    ma3.push(Number(rawMa3[i].toFixed(3)));
    unrate.push(monthly[i].value);
  }

  if (!dates.length) {
    return { dates: [], timestamps: [], sahm: [], ma3: [], unrate: [], latest: null };
  }
  const lastIdx = dates.length - 1;
  const lastSahm = sahm[lastIdx];
  const status = lastSahm >= 0.5 ? "alert" : lastSahm >= 0.3 ? "watch" : "safe";
  return {
    dates,
    timestamps,
    sahm,
    ma3,
    unrate,
    latest: {
      date: dates[lastIdx],
      sahm: lastSahm,
      unrate: unrate[lastIdx],
      ma3: ma3[lastIdx],
      status,
    },
  };
}

/**
 * Lead-lag cross-correlation scan across k in [-maxLag, +maxLag].
 * k > 0 means A leads B by k months: corr(A[t], B[t + k]).
 */
export function computeLeadLagScan(seriesA, seriesB, maxLag = 12, windowYears = 10) {
  const ffilled = seriesA?.freq === "Q" || seriesB?.freq === "Q";
  let mA = resampleToMonthly(seriesA, ffilled);
  let mB = resampleToMonthly(seriesB, ffilled);

  if (windowYears > 0 && mA.length && mB.length) {
    const maxYm = mA[mA.length - 1].ym > mB[mB.length - 1].ym ? mA[mA.length - 1].ym : mB[mB.length - 1].ym;
    const minYm = shiftYm(maxYm, -windowYears * 12);
    mA = mA.filter((x) => x.ym >= minYm);
    mB = mB.filter((x) => x.ym >= minYm);
  }

  const mapB = new Map(mB.map((x) => [x.ym, x.value]));
  const lags = [];
  let zeroLag = { lag: 0, r: null, n: 0 };
  let best = { lag: 0, r: null, n: 0 };

  for (let k = -maxLag; k <= maxLag; k++) {
    const xs = [];
    const ys = [];
    for (const a of mA) {
      const targetYm = shiftYm(a.ym, k);
      if (mapB.has(targetYm)) {
        xs.push(a.value);
        ys.push(mapB.get(targetYm));
      }
    }
    const { r, n } = xs.length >= 18 ? computePearson(xs, ys) : { r: null, n: xs.length };
    const entry = { lag: k, r, n };
    lags.push(entry);
    if (k === 0) zeroLag = entry;
    if (r !== null && (best.r === null || Math.abs(r) > Math.abs(best.r))) {
      best = entry;
    }
  }

  const deltaAbsR =
    best.r !== null && zeroLag.r !== null
      ? Number((Math.abs(best.r) - Math.abs(zeroLag.r)).toFixed(3))
      : null;

  return {
    lags,
    zeroLag,
    best,
    deltaAbsR,
    monthlyA: mA,
    monthlyB: mB,
    ffilled,
  };
}

/**
 * Symmetric N x N monthly correlation matrix across selected indicator IDs.
 */
export function computeCorrelationMatrix(seriesMap, ids, windowYears = 5) {
  const monthlyMaps = new Map();
  let latestYm = "";

  for (const id of ids) {
    const s = seriesMap.get(id);
    const m = resampleToMonthly(s, s?.freq === "Q");
    if (m.length && m[m.length - 1].ym > latestYm) latestYm = m[m.length - 1].ym;
    monthlyMaps.set(id, m);
  }

  const minYm = windowYears > 0 && latestYm ? shiftYm(latestYm, -windowYears * 12) : "";
  const dictById = new Map();
  for (const id of ids) {
    const arr = (monthlyMaps.get(id) || []).filter((x) => !minYm || x.ym >= minYm);
    dictById.set(id, new Map(arr.map((x) => [x.ym, x.value])));
  }

  const nIds = ids.length;
  const matrix = Array.from({ length: nIds }, () => new Array(nIds).fill(null));
  const counts = Array.from({ length: nIds }, () => new Array(nIds).fill(0));
  const pairs = [];

  for (let i = 0; i < nIds; i++) {
    matrix[i][i] = 1.0;
    counts[i][i] = dictById.get(ids[i]).size;
    const mapI = dictById.get(ids[i]);
    for (let j = i + 1; j < nIds; j++) {
      const mapJ = dictById.get(ids[j]);
      const xs = [];
      const ys = [];
      for (const [ym, vi] of mapI.entries()) {
        if (mapJ.has(ym)) {
          xs.push(vi);
          ys.push(mapJ.get(ym));
        }
      }
      const { r, n } = xs.length >= 12 ? computePearson(xs, ys) : { r: null, n: xs.length };
      matrix[i][j] = r;
      matrix[j][i] = r;
      counts[i][j] = n;
      counts[j][i] = n;
      if (r !== null) {
        pairs.push({ idA: ids[i], idB: ids[j], i, j, r, n });
      }
    }
  }

  const topPositive = [...pairs].filter((p) => p.r > 0).sort((a, b) => b.r - a.r).slice(0, 3);
  const topNegative = [...pairs].filter((p) => p.r < 0).sort((a, b) => a.r - b.r).slice(0, 3);

  return { ids, matrix, counts, topPositive, topNegative };
}

const PRICE_INDEX_IDS = new Set(["us_sp500", "us_wti_crude", "global_copper", "us_usdcny", "us_dxy_broad", "us_usdjpy", "eu_eurusd", "cn_house_sh"]);

/**
 * Historical Analog Matcher:
 * Standardizes 5 macro dimensions via Z-Score over common monthly history, finds Top-K
 * historical anchors (>= minGapMonths apart, <= T_now - 18M), and traces T+0..T+12M target paths.
 */
export function computeHistoricalAnalogs(dimSeriesMap, dimIds, targetSeries, options = {}) {
  const topK = options.topK || 3;
  const minGapMonths = options.minGapMonths || 18;
  const horizon = options.horizon || 12;
  const targetId = options.targetId || targetSeries?.id || "";
  const isPctReturn = options.isPctReturn !== undefined ? options.isPctReturn : PRICE_INDEX_IDS.has(targetId);

  const dimMaps = new Map();
  for (const id of dimIds) {
    const s = dimSeriesMap.get(id);
    const m = resampleToMonthly(s, { ffill: true });
    dimMaps.set(id, new Map(m.map((x) => [x.ym, x.value])));
  }

  // Common months where all 5 dimensions exist
  const firstMap = dimMaps.get(dimIds[0]) || new Map();
  const commonYms = [...firstMap.keys()]
    .filter((ym) => dimIds.every((id) => dimMaps.get(id)?.has(ym)))
    .sort();

  if (commonYms.length < 30) {
    return { nowYm: null, nowRaw: {}, analogs: [], meanPath: [], isPctReturn, horizon };
  }

  // Z-Score stats per dimension
  const stats = {};
  for (const id of dimIds) {
    const vals = commonYms.map((ym) => dimMaps.get(id).get(ym));
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance) || 1;
    stats[id] = { mean, std };
  }

  const zVec = (ym) => dimIds.map((id) => (dimMaps.get(id).get(ym) - stats[id].mean) / stats[id].std);
  const nowYm = commonYms[commonYms.length - 1];
  const nowZ = zVec(nowYm);
  const nowRaw = Object.fromEntries(dimIds.map((id) => [id, dimMaps.get(id).get(ymOr(nowYm))]));

  function ymOr(x) { return x; }

  const maxAnchorYm = shiftYm(nowYm, -minGapMonths);
  const candidates = [];
  for (const ym of commonYms) {
    if (ym > maxAnchorYm) continue;
    const zv = zVec(ym);
    let sumSq = 0;
    for (let i = 0; i < dimIds.length; i++) sumSq += (nowZ[i] - zv[i]) ** 2;
    const dist = Math.sqrt(sumSq / dimIds.length);
    const score = Number((100 * Math.exp(-0.55 * dist)).toFixed(1));
    candidates.push({ ym, dist, score, raw: Object.fromEntries(dimIds.map((id) => [id, dimMaps.get(id).get(ym)])) });
  }
  candidates.sort((a, b) => b.score - a.score);

  const ymDiff = (a, b) => (Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + (Number(a.slice(5, 7)) - Number(b.slice(5, 7)));
  const selected = [];
  for (const cand of candidates) {
    if (selected.every((s) => Math.abs(ymDiff(cand.ym, s.ym)) >= minGapMonths)) {
      selected.push(cand);
      if (selected.length >= topK) break;
    }
  }

  // Trace T+0..T+horizon target asset paths
  const targetMonthly = new Map(resampleToMonthly(targetSeries, { ffill: true }).map((x) => [x.ym, x.value]));
  const analogs = selected.map((a) => {
    const baseVal = targetMonthly.get(a.ym);
    const path = [];
    for (let h = 0; h <= horizon; h++) {
      const ymh = shiftYm(a.ym, h);
      const v = targetMonthly.get(ymh);
      if (baseVal === undefined || v === undefined || (isPctReturn && Math.abs(baseVal) < 1e-9)) {
        path.push(null);
      } else if (isPctReturn) {
        path.push(Number((((v / baseVal) - 1) * 100).toFixed(2)));
      } else {
        path.push(Number((v - baseVal).toFixed(3)));
      }
    }
    return { ...a, baseVal, path, endChange: path[horizon] };
  });

  const meanPath = [];
  for (let h = 0; h <= horizon; h++) {
    const vals = analogs.map((a) => a.path[h]).filter((v) => v !== null && Number.isFinite(v));
    meanPath.push(vals.length ? Number((vals.reduce((x, y) => x + y, 0) / vals.length).toFixed(2)) : null);
  }

  return { nowYm, nowRaw, analogs, meanPath, isPctReturn, horizon };
}

/**
 * Map US High Yield OAS (%) onto a calibrated 0-100 credit stress scale based on
 * ICE BofA 1997-2026 30-year credit cycle distribution (long-run median ~4.5% = 50).
 */
function mapHyOasToStressScore(oas) {
  const knots = [
    [2.5, 10],
    [3.5, 28],
    [4.5, 50],
    [6.0, 75],
    [8.5, 95],
    [10.0, 100],
  ];
  if (oas <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [x0, y0] = knots[i - 1];
    const [x1, y1] = knots[i];
    if (oas <= x1) {
      const ratio = (oas - x0) / (x1 - x0);
      return Number((y0 + ratio * (y1 - y0)).toFixed(1));
    }
  }
  return 100.0;
}

/**
 * Map Chicago Fed NFCI onto a 0-100 stress scale around its 0.0 historical mean:
 * -0.8 -> 10 (loose), -0.4 -> 25, 0.0 -> 50 (neutral), +0.5 -> 72, +1.5 -> 92, >=2.5 -> 100.
 */
function mapNfciToStressScore(nfci) {
  const knots = [
    [-0.8, 10],
    [-0.4, 25],
    [0.0, 50],
    [0.5, 72],
    [1.5, 92],
    [2.5, 100],
  ];
  if (nfci <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [x0, y0] = knots[i - 1];
    const [x1, y1] = knots[i];
    if (nfci <= x1) {
      const ratio = (nfci - x0) / (x1 - x0);
      return Number((y0 + ratio * (y1 - y0)).toFixed(1));
    }
  }
  return 100.0;
}

/**
 * Institutional 6-Factor Global Financial Stress Index (0-100):
 * - us_vix: CBOE VIX (full-history percentile)
 * - us_hy_oas: ICE BofA High Yield OAS (30-year long-run credit cycle absolute scale, 4.5% = 50)
 * - us_dxy_broad: Broad Trade-Weighted USD (full-history percentile)
 * - us_real_10y_tips: 10Y TIPS Real Yield (full-history percentile)
 * - us_nfci: Chicago Fed NFCI (calibrated absolute scale around 0.0 mean = 50)
 * - us_baa_spread: Moody's Baa 73-year Corporate Credit Spread (full-history 73Y percentile)
 */
export function computeFinancialStressIndex(factorSeriesMap) {
  const allDefs = [
    { id: "us_vix", name: "CBOE VIX 股市恐慌", unit: "点", scaleMode: "pct", scaleNote: "历史分位" },
    { id: "us_hy_oas", name: "高收益债信用利差", unit: "%", scaleMode: "hy_abs", scaleNote: "30年信用刻度 (4.5%=50)" },
    { id: "us_dxy_broad", name: "广义美元指数", unit: "指数", scaleMode: "pct", scaleNote: "历史分位" },
    { id: "us_real_10y_tips", name: "10Y TIPS 实际利率", unit: "%", scaleMode: "pct", scaleNote: "历史分位" },
    { id: "us_nfci", name: "芝加哥联储 NFCI", unit: "指数", scaleMode: "nfci_abs", scaleNote: "官方均值刻度 (0.0=50)" },
    { id: "us_baa_spread", name: "穆迪 Baa 信用利差", unit: "%", scaleMode: "pct", scaleNote: "73年历史分位" },
  ];
  const factorDefs = allDefs.filter((d) => factorSeriesMap.has(d.id) && factorSeriesMap.get(d.id));
  const activeDefs = factorDefs.length >= 2 ? factorDefs : allDefs.slice(0, 4);

  const factorScoreMaps = new Map();
  const factorLatestYm = new Map();
  const factorLatest = [];
  const allYmSet = new Set();

  for (const def of activeDefs) {
    const s = factorSeriesMap.get(def.id);
    const monthly = resampleToMonthly(s, { ffill: false });
    const vals = monthly.map((x) => x.value);
    const sorted = [...vals].sort((a, b) => a - b);
    const n = sorted.length;
    const scoreMap = new Map();

    for (const item of monthly) {
      allYmSet.add(item.ym);
      let sc;
      if (def.scaleMode === "hy_abs") {
        sc = mapHyOasToStressScore(item.value);
      } else if (def.scaleMode === "nfci_abs") {
        sc = mapNfciToStressScore(item.value);
      } else {
        let below = 0;
        let equal = 0;
        for (const sv of sorted) {
          if (sv < item.value) below++;
          else if (sv === item.value) equal++;
        }
        const pct = n <= 1 ? 50 : ((below + 0.5 * (equal - 1)) / (n - 1)) * 100;
        sc = Number(Math.max(0, Math.min(100, pct)).toFixed(1));
      }
      scoreMap.set(item.ym, sc);
    }
    factorScoreMaps.set(def.id, scoreMap);
    const lastItem = monthly[monthly.length - 1];
    if (lastItem) factorLatestYm.set(def.id, lastItem.ym);
    const latestScore = lastItem ? scoreMap.get(lastItem.ym) : null;
    factorLatest.push({
      ...def,
      weight: Number((100 / activeDefs.length).toFixed(1)),
      latestDate: lastItem?.date || "—",
      latestValue: lastItem?.value ?? null,
      percentile: latestScore,
      score: latestScore,
      scoreBadge:
        latestScore !== null
          ? def.scaleMode === "pct"
            ? `${latestScore}% 分位`
            : `${latestScore} 分`
          : "—",
      startYm: monthly[0]?.ym || "—",
    });
  }

  const allYms = [...allYmSet].sort();
  const dates = [];
  const timestamps = [];
  const values = [];
  const counts = [];

  for (const ym of allYms) {
    const prevYm = shiftYm(ym, -1);
    const active = [];
    for (const def of activeDefs) {
      const m = factorScoreMaps.get(def.id);
      let v = m?.get(ym);
      if (v === undefined && factorLatestYm.get(def.id) === prevYm) {
        v = m?.get(prevYm);
      }
      if (v !== undefined) active.push(v);
    }
    if (active.length >= 2) {
      const d = `${ym}-01`;
      dates.push(d);
      timestamps.push(parseIsoDate(d));
      values.push(Number((active.reduce((a, b) => a + b, 0) / active.length).toFixed(1)));
      counts.push(active.length);
    }
  }

  const lastIdx = dates.length - 1;
  const score = lastIdx >= 0 ? values[lastIdx] : null;
  let regime = { id: "normal", label: "中性常态", cls: "mv-badge-brand" };
  if (score !== null) {
    if (score < 35) regime = { id: "loose", label: "宽松低压力", cls: "mv-lamp-safe" };
    else if (score >= 80) regime = { id: "crisis", label: "危机高压", cls: "mv-lamp-alert" };
    else if (score >= 60) regime = { id: "tight", label: "警戒偏紧", cls: "mv-lamp-watch" };
  }

  const highDrivers = factorLatest.filter((f) => f.score !== null && f.score >= 70).map((f) => f.name);
  const mildDrivers = factorLatest.filter((f) => f.score !== null && f.score < 45).map((f) => f.name);
  const summaryParts = [];
  if (highDrivers.length) summaryParts.push(`主要压力源：${highDrivers.join("、")}`);
  if (mildDrivers.length) summaryParts.push(`${mildDrivers.join("、")}处于温和低压力区间`);
  const driverSummary = summaryParts.length ? summaryParts.join("；") : "六项风险因子分布均衡，未见极端单边施压。";

  return {
    dates,
    timestamps,
    values,
    counts,
    factors: factorLatest,
    driverSummary,
    latest: lastIdx >= 0 ? { date: dates[lastIdx], score, factorCount: counts[lastIdx], regime } : null,
  };
}
