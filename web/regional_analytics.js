/**
 * B4 · China 31-Province Multi-Dimensional PK & 70-City Cumulative Housing Cycle Analytics
 *
 * Pure objective mathematical derivations from verified NBS datasets:
 * - Chains 190-month NBS MoM indices (prev_month = 100) into cumulative price level indices (2011-01 = 100)
 * - Computes cycle peak date, peak-to-latest drawdown (%), MoM consecutive streak, and 4-subtier diffusion
 * - Computes 31-province empirical percentile radar (6 axes) and province-level housing cycle aggregation
 */

export const STRONG_TIER2_SET = new Set([
  "杭州", "南京", "宁波", "厦门", "合肥",
  "成都", "重庆", "武汉", "西安", "天津",
  "青岛", "济南", "郑州", "长沙", "福州",
]);

export const SUBTIER_ORDER = ["一线", "强二线", "普通二线", "三线"];

export const PROV_PK_PRESETS = [
  { key: "top4", label: "经济四强 (粤苏鲁浙)", provinces: ["广东", "江苏", "山东", "浙江"] },
  { key: "muni", label: "四大直辖市 (京沪津渝)", provinces: ["北京", "上海", "天津", "重庆"] },
  { key: "inland", label: "中西部核心 (川鄂豫陕)", provinces: ["四川", "湖北", "河南", "陕西"] },
  { key: "northeast", label: "东北三省 (辽吉黑)", provinces: ["辽宁", "吉林", "黑龙江"] },
];

export function classifyCitySubTier(cityObj) {
  if (!cityObj) return "三线";
  if (cityObj.tier === "一线") return "一线";
  if (cityObj.tier === "二线") {
    return STRONG_TIER2_SET.has(cityObj.city) ? "强二线" : "普通二线";
  }
  return "三线";
}

/**
 * Chain an NBS MoM index series (where 100.0 = 0% MoM change) into a fixed-base level series (t0 = 100.0).
 */
export function chainMomToFixedBase(momSeries, dates = []) {
  const n = Array.isArray(momSeries) ? momSeries.length : 0;
  if (!n) {
    return {
      series: [],
      latestIndex: null,
      peakIndex: null,
      peakDate: "—",
      drawdownPct: null,
      cumChangePct: null,
      streak: 0,
    };
  }
  const out = new Array(n);
  let level = 100.0;
  let peakIndex = 100.0;
  let peakIdx = 0;

  for (let i = 0; i < n; i++) {
    const raw = Number(momSeries[i]);
    if (i === 0) {
      level = Number.isFinite(raw) && raw > 0 ? 100.0 * (raw / 100.0) : 100.0;
    } else if (Number.isFinite(raw) && raw > 0) {
      level = level * (raw / 100.0);
    }
    const rounded = Number(level.toFixed(3));
    out[i] = rounded;
    if (rounded >= peakIndex) {
      peakIndex = rounded;
      peakIdx = i;
    }
  }

  const latestIndex = out[n - 1];
  const drawdownPct = peakIndex > 0 ? Number((((latestIndex / peakIndex) - 1) * 100).toFixed(2)) : null;
  const cumChangePct = Number((latestIndex - 100.0).toFixed(2));
  const peakDate = dates[peakIdx] ? String(dates[peakIdx]).slice(0, 7) : "—";

  // Compute consecutive MoM rising (>100) or falling (<100) streak at the latest tail
  let streak = 0;
  for (let i = n - 1; i >= 0; i--) {
    const m = Number(momSeries[i]);
    if (!Number.isFinite(m) || Math.abs(m - 100.0) < 1e-9) break;
    const dir = m > 100.0 ? 1 : -1;
    if (streak === 0) {
      streak = dir;
    } else if ((streak > 0 && dir > 0) || (streak < 0 && dir < 0)) {
      streak += dir;
    } else {
      break;
    }
  }

  return {
    series: out,
    latestIndex,
    peakIndex: Number(peakIndex.toFixed(2)),
    peakDate,
    drawdownPct,
    cumChangePct,
    streak,
  };
}

/**
 * Build enriched 70-city cycle analytics, 4-subtier cumulative indices, and province-level housing aggregations.
 */
export function buildRegionalHousingAnalytics(citiesHouseData) {
  const dates = Array.isArray(citiesHouseData?.dates) ? citiesHouseData.dates : [];
  const rawCities = Array.isArray(citiesHouseData?.cities) ? citiesHouseData.cities : [];
  const nDates = dates.length;
  const baseYm = dates[0] ? String(dates[0]).slice(0, 7) : "2011-01";
  const latestYm = dates[nDates - 1] ? String(dates[nDates - 1]).slice(0, 7) : "—";

  const enrichedCities = rawCities.map((c) => {
    const subTier = classifyCitySubTier(c);
    const secCycle = chainMomToFixedBase(c.sec_mom_series, dates);
    const newCycle = chainMomToFixedBase(c.new_mom_series, dates);
    return {
      ...c,
      subTier,
      sec_cum_series: secCycle.series,
      sec_cum_latest: secCycle.latestIndex,
      sec_peak_index: secCycle.peakIndex,
      sec_peak_date: secCycle.peakDate,
      sec_drawdown_pct: secCycle.drawdownPct,
      sec_streak: secCycle.streak,
      new_cum_series: newCycle.series,
      new_cum_latest: newCycle.latestIndex,
      new_peak_index: newCycle.peakIndex,
      new_peak_date: newCycle.peakDate,
      new_drawdown_pct: newCycle.drawdownPct,
      new_streak: newCycle.streak,
    };
  });

  // Aggregate 4 subtiers + 70-city equal-weighted cumulative & breadth series
  const subtierGroups = new Map();
  for (const st of [...SUBTIER_ORDER, "70城等权"]) {
    subtierGroups.set(st, []);
  }
  for (const ec of enrichedCities) {
    subtierGroups.get(ec.subTier)?.push(ec);
    subtierGroups.get("70城等权").push(ec);
  }

  const subtierStats = [];
  const subtierSeriesByKey = {};

  for (const [key, list] of subtierGroups.entries()) {
    if (!list.length) continue;
    const secCum = new Array(nDates).fill(null);
    const newCum = new Array(nDates).fill(null);
    const secUpPct = new Array(nDates).fill(null);

    for (let t = 0; t < nDates; t++) {
      let sSum = 0;
      let sCnt = 0;
      let nSum = 0;
      let nCnt = 0;
      let upCnt = 0;
      let momCnt = 0;
      for (const c of list) {
        const sv = c.sec_cum_series[t];
        if (Number.isFinite(sv)) { sSum += sv; sCnt++; }
        const nv = c.new_cum_series[t];
        if (Number.isFinite(nv)) { nSum += nv; nCnt++; }
        const mv = Number(c.sec_mom_series?.[t]);
        if (Number.isFinite(mv)) {
          momCnt++;
          if (mv > 100.0) upCnt++;
        }
      }
      secCum[t] = sCnt ? Number((sSum / sCnt).toFixed(2)) : null;
      newCum[t] = nCnt ? Number((nSum / nCnt).toFixed(2)) : null;
      secUpPct[t] = momCnt ? Number(((upCnt / momCnt) * 100).toFixed(1)) : null;
    }

    let peakVal = -Infinity;
    let peakIdx = 0;
    for (let t = 0; t < nDates; t++) {
      if (Number.isFinite(secCum[t]) && secCum[t] >= peakVal) {
        peakVal = secCum[t];
        peakIdx = t;
      }
    }
    const latestSecCum = secCum[nDates - 1];
    const ddPct = peakVal > 0 && Number.isFinite(latestSecCum)
      ? Number((((latestSecCum / peakVal) - 1) * 100).toFixed(2))
      : null;
    const avgSecYoy = Number(
      (list.reduce((acc, c) => acc + (Number(c.sec_yoy) || 100), 0) / list.length).toFixed(2)
    );
    const avgSecMom = Number(
      (list.reduce((acc, c) => acc + (Number(c.sec_mom) || 100), 0) / list.length).toFixed(2)
    );
    const latestUpPct = secUpPct[nDates - 1];

    const item = {
      key,
      count: list.length,
      secCumSeries: secCum,
      newCumSeries: newCum,
      secUpPctSeries: secUpPct,
      latestSecCum,
      peakSecCum: Number.isFinite(peakVal) ? Number(peakVal.toFixed(2)) : null,
      peakDate: dates[peakIdx] ? String(dates[peakIdx]).slice(0, 7) : "—",
      drawdownPct: ddPct,
      avgSecYoy,
      avgSecMom,
      latestUpPct,
    };
    subtierSeriesByKey[key] = item;
    if (key !== "70城等权") subtierStats.push(item);
  }

  // Province-level housing cycle aggregation (30 sampled provinces)
  const byProvList = new Map();
  for (const ec of enrichedCities) {
    if (!ec.province) continue;
    if (!byProvList.has(ec.province)) byProvList.set(ec.province, []);
    byProvList.get(ec.province).push(ec);
  }

  const provinceHousingMap = new Map();
  for (const [provName, list] of byProvList.entries()) {
    const secCum = new Array(nDates).fill(null);
    for (let t = 0; t < nDates; t++) {
      let sum = 0;
      let cnt = 0;
      for (const c of list) {
        const v = c.sec_cum_series[t];
        if (Number.isFinite(v)) { sum += v; cnt++; }
      }
      secCum[t] = cnt ? Number((sum / cnt).toFixed(2)) : null;
    }
    let peakVal = -Infinity;
    let peakIdx = 0;
    for (let t = 0; t < nDates; t++) {
      if (Number.isFinite(secCum[t]) && secCum[t] >= peakVal) {
        peakVal = secCum[t];
        peakIdx = t;
      }
    }
    const latestVal = secCum[nDates - 1];
    const drawdownPct = peakVal > 0 && Number.isFinite(latestVal)
      ? Number((((latestVal / peakVal) - 1) * 100).toFixed(2))
      : null;
    const upCount = list.filter((c) => Number(c.sec_mom) > 100.0).length;
    provinceHousingMap.set(provName, {
      province: provName,
      cityCount: list.length,
      cities: list.map((c) => c.city),
      secCumSeries: secCum,
      latestSecCum: latestVal,
      peakSecCum: Number.isFinite(peakVal) ? Number(peakVal.toFixed(2)) : null,
      peakDate: dates[peakIdx] ? String(dates[peakIdx]).slice(0, 7) : "—",
      drawdownPct,
      upCityCount: upCount,
      upSharePct: Number(((upCount / list.length) * 100).toFixed(1)),
    });
  }

  return {
    baseYm,
    latestYm,
    dates,
    enrichedCities,
    subtierStats,
    subtierSeriesByKey,
    provinceHousingMap,
  };
}

/**
 * Build a 24-month MoM heatmap rows payload for 4 sub-tiers + representative cities.
 */
export function buildCityMomHeatmap(housingAnalytics, metric = "sec_mom", filterSubTier = "CORE20", months = 24) {
  const allDates = housingAnalytics?.dates || [];
  const winLen = Math.min(months, allDates.length);
  const startIdx = Math.max(0, allDates.length - winLen);
  const cols = allDates.slice(startIdx).map((d) => String(d).slice(0, 7));
  const seriesField = metric === "new_mom" ? "new_mom_series" : "sec_mom_series";

  let targetCities = housingAnalytics?.enrichedCities || [];
  if (filterSubTier === "CORE20") {
    const priority = [
      "北京", "上海", "深圳", "广州",
      "杭州", "南京", "成都", "厦门", "合肥", "武汉",
      "宁波", "西安", "天津", "重庆", "青岛", "长沙",
      "福州", "郑州", "济南", "无锡",
    ];
    const byName = new Map(targetCities.map((c) => [c.city, c]));
    targetCities = priority.map((name) => byName.get(name)).filter(Boolean);
  } else if (SUBTIER_ORDER.includes(filterSubTier)) {
    targetCities = targetCities.filter((c) => c.subTier === filterSubTier).slice(0, 24);
  } else {
    targetCities = targetCities.slice(0, 24);
  }

  // Monthly diffusion breadth (% of all 70 cities with MoM > 100.0 and >= 100.0)
  const all70 = housingAnalytics?.enrichedCities || [];
  const breadthUpPct = [];
  for (let idx = startIdx; idx < allDates.length; idx++) {
    let valid = 0;
    let up = 0;
    for (const c of all70) {
      const v = Number(c[seriesField]?.[idx]);
      if (Number.isFinite(v)) {
        valid++;
        if (v > 100.0) up++;
      }
    }
    breadthUpPct.push(valid ? Number(((up / valid) * 100).toFixed(1)) : null);
  }

  const rows = targetCities.map((c) => {
    const arr = Array.isArray(c[seriesField]) ? c[seriesField].slice(startIdx) : [];
    // Convert NBS 100-base MoM index to monthly % change (e.g., 100.4 -> +0.40%)
    const momPctVals = arr.map((v) => (Number.isFinite(Number(v)) ? Number((Number(v) - 100.0).toFixed(2)) : null));
    return {
      city: c.city,
      province: c.province,
      subTier: c.subTier,
      latestCum: metric === "new_mom" ? c.new_cum_latest : c.sec_cum_latest,
      drawdownPct: metric === "new_mom" ? c.new_drawdown_pct : c.sec_drawdown_pct,
      streak: metric === "new_mom" ? c.new_streak : c.sec_streak,
      momPctVals,
    };
  });

  return { cols, breadthUpPct, rows };
}

/**
 * Compute empirical national percentile (0.12 .. 1.00) across all 31 provinces for 6 objective axes.
 */
export function buildProvincePkRadarModel(provinces, selectedNames, provinceHousingMap) {
  const list = Array.isArray(provinces) ? provinces : [];
  const getRetention = (p) => {
    const h = provinceHousingMap?.get(p.name);
    return h && Number.isFinite(h.drawdownPct) ? 100.0 + h.drawdownPct : null;
  };

  const axes = [
    { key: "gdp", label: "GDP总量", get: (p) => Number(p.gdp_cny_100m) },
    { key: "yoy", label: "实际增速", get: (p) => Number(p.gdp_yoy) },
    { key: "pc", label: "人均GDP", get: (p) => Number(p.gdp_per_capita_cny) },
    { key: "pop_chg", label: "人口增量", get: (p) => Number(p.pop_chg_10k) },
    { key: "house_yoy", label: "二手同比", get: (p) => (Number.isFinite(Number(p.house_sec_yoy_avg)) ? Number(p.house_sec_yoy_avg) : null) },
    { key: "house_ret", label: "峰值留存率", get: (p) => getRetention(p) },
  ];

  const sortedPools = {};
  for (const ax of axes) {
    sortedPools[ax.key] = list
      .map((p) => ax.get(p))
      .filter((v) => v !== null && Number.isFinite(v))
      .sort((a, b) => a - b);
  }

  const pctRank = (axKey, val) => {
    const pool = sortedPools[axKey];
    if (val === null || !Number.isFinite(val) || !pool.length) return 0.5;
    if (pool.length === 1) return 0.5;
    let le = 0;
    for (const v of pool) {
      if (v <= val + 1e-9) le++;
    }
    const raw = (le - 1) / (pool.length - 1);
    return Math.max(0.12, Math.min(1.0, 0.12 + 0.88 * raw));
  };

  const byName = new Map(list.map((p) => [p.name, p]));
  const items = selectedNames
    .map((name) => byName.get(name))
    .filter(Boolean)
    .map((p) => {
      const h = provinceHousingMap?.get(p.name) || null;
      const scores = axes.map((ax) => pctRank(ax.key, ax.get(p)));
      return { province: p, housing: h, scores };
    });

  return { axes, items };
}

export function renderProvincePkRadarSvg(radarModel, colors) {
  const { axes, items } = radarModel;
  const cx = 180;
  const cy = 156;
  const R = 106;
  const N = axes.length;
  const angleOf = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / N;
  const ptAt = (i, ratio) => [
    cx + R * ratio * Math.cos(angleOf(i)),
    cy + R * ratio * Math.sin(angleOf(i)),
  ];

  const rings = [0.25, 0.5, 0.75, 1.0]
    .map((r) => {
      const pts = axes.map((_, i) => ptAt(i, r).map((n) => n.toFixed(1)).join(",")).join(" ");
      return `<polygon points="${pts}" fill="none" stroke="var(--mv-border)" stroke-width="${r === 1 ? "1.2" : "0.8"}" stroke-dasharray="${r === 0.5 ? "3 3" : "none"}" />`;
    })
    .join("");

  const spokes = axes
    .map((ax, i) => {
      const [x, y] = ptAt(i, 1);
      const [lx, ly] = ptAt(i, 1.23);
      const anchor = Math.abs(lx - cx) < 14 ? "middle" : lx > cx ? "start" : "end";
      return (
        `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--mv-border)" stroke-width="1" />` +
        `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" fill="var(--mv-text-2)" font-size="11" font-weight="600">${ax.label}</text>`
      );
    })
    .join("");

  const polys = items
    .map((item, idx) => {
      const col = colors[idx % colors.length];
      const pts = item.scores.map((s, i) => ptAt(i, s).map((n) => n.toFixed(1)).join(",")).join(" ");
      return `<polygon points="${pts}" fill="${col}" fill-opacity="0.16" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" />`;
    })
    .join("");

  return `<svg class="mv-pk-radar-svg" viewBox="0 0 360 312" aria-label="31省6维全国分位对比雷达图">${rings}${spokes}${polys}</svg>`;
}
