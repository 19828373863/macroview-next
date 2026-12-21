/**
 * MacroView Next C4 Inflation & GDP Contribution Decomposition Engine:
 * - Orthogonal additive contribution decomposition (percentage points, pp)
 * - Exact accounting closure against official headline YoY series (explicit chain-weight / base residual)
 * - Positive/negative zero-axis diverging stacked bar + headline total curve HiDPI Canvas renderer
 * - Pure objective empirical statistics — zero subjective verdicts, zero external URLs
 */
import { computeRangeCutoff, formatNum } from "./analytics.js";
import { cssVar, exportCanvasPng, getSeriesPalette, isDarkTheme, setupHiDpiCanvas } from "./charts.js";

const FONT_SANS = '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function esc(v) {
  return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);
}

export const C4_DECOMP_TEMPLATES = [
  {
    key: "us_cpi_6way",
    label: "美国 CPI 六分项拉动 (月频)",
    title: "美国 CPI 同比六分项正交拉动贡献度拆解（百分点 pp）",
    subtitle: "按 BLS CPI-U 相对重要度权重正交拆分：居住 (36.2%) + 核心服务除居住 (24.6%) + 耐用品 (10.6%) + 核心非耐用品 (8.5%) + 食品 (13.5%) + 能源 (6.6%) + 链式残差",
    freq: "M",
    headlineId: "us_cpi_yoy",
    headlineLabel: "美国 CPI 同比总增速",
    targetAnchor: { value: 2.0, label: "2.0% 通胀参考锚" },
    requiredIds: [
      "us_cpi_yoy",
      "us_core_cpi_yoy",
      "us_cpi_shelter_yoy",
      "us_cpi_core_services_yoy",
      "us_cpi_durables_yoy",
      "us_cpi_food_yoy",
      "us_cpi_energy_yoy",
    ],
    components: [
      {
        key: "shelter",
        label: "居住 (Shelter)",
        weightPct: 36.2,
        refId: "us_cpi_shelter_yoy",
        colorIdx: 0,
        compute: (row) => 0.362 * row.us_cpi_shelter_yoy,
      },
      {
        key: "supercore",
        label: "核心服务除居住 (Supercore)",
        weightPct: 24.6,
        refId: "us_cpi_core_services_yoy",
        colorIdx: 3,
        compute: (row) => 0.608 * row.us_cpi_core_services_yoy - 0.362 * row.us_cpi_shelter_yoy,
      },
      {
        key: "durables",
        label: "核心商品 · 耐用品",
        weightPct: 10.6,
        refId: "us_cpi_durables_yoy",
        colorIdx: 2,
        compute: (row) => 0.106 * row.us_cpi_durables_yoy,
      },
      {
        key: "core_nondur",
        label: "核心商品 · 非耐用品(除食能)",
        weightPct: 8.5,
        refId: "us_core_cpi_yoy",
        colorIdx: 5,
        compute: (row) =>
          0.799 * row.us_core_cpi_yoy -
          0.608 * row.us_cpi_core_services_yoy -
          0.106 * row.us_cpi_durables_yoy,
      },
      {
        key: "food",
        label: "食品 (Food)",
        weightPct: 13.5,
        refId: "us_cpi_food_yoy",
        colorIdx: 4,
        compute: (row) => 0.135 * row.us_cpi_food_yoy,
      },
      {
        key: "energy",
        label: "能源 (Energy)",
        weightPct: 6.6,
        refId: "us_cpi_energy_yoy",
        colorIdx: 1,
        compute: (row) => 0.066 * row.us_cpi_energy_yoy,
      },
    ],
    residualLabel: "链式权重与季调残差",
    residualWeightPct: null,
  },
  {
    key: "cn_gdp_3ind",
    label: "中国 GDP 三次产业拉动 (季频)",
    title: "中国实际 GDP 同比三次产业拉动贡献度拆解（百分点 pp）",
    subtitle: "按国家统计局三次产业增加值权重拆分：第一产业 (7.1%) + 第二产业 (38.3%) + 第三产业 (54.6%) + 不变价基期残差",
    freq: "Q",
    headlineId: "cn_gdp_yoy",
    headlineLabel: "中国实际 GDP 同比增速",
    targetAnchor: { value: 5.0, label: "5.0% 增长参考线" },
    requiredIds: [
      "cn_gdp_yoy",
      "cn_gdp_primary_yoy",
      "cn_gdp_secondary_yoy",
      "cn_gdp_tertiary_yoy",
    ],
    components: [
      {
        key: "tertiary",
        label: "第三产业（服务业）",
        weightPct: 54.6,
        refId: "cn_gdp_tertiary_yoy",
        colorIdx: 0,
        compute: (row) => 0.546 * row.cn_gdp_tertiary_yoy,
      },
      {
        key: "secondary",
        label: "第二产业（工业与建筑业）",
        weightPct: 38.3,
        refId: "cn_gdp_secondary_yoy",
        colorIdx: 1,
        compute: (row) => 0.383 * row.cn_gdp_secondary_yoy,
      },
      {
        key: "primary",
        label: "第一产业（农林牧渔）",
        weightPct: 7.1,
        refId: "cn_gdp_primary_yoy",
        colorIdx: 2,
        compute: (row) => 0.071 * row.cn_gdp_primary_yoy,
      },
    ],
    residualLabel: "不变价基期与舍入残差",
    residualWeightPct: null,
  },
  {
    key: "ea20_gdp_regions",
    label: "欧元区 GDP 成员国拉动 (季频)",
    title: "欧元区 (EA20) 实际 GDP 同比成员国拉动贡献度拆解（百分点 pp）",
    subtitle: "按 Eurostat 欧元区名义 GDP 份额拆分：德国 (28.8%) + 法国 (19.6%) + 意大利 (14.5%) + 西班牙 (10.4%) + 荷兰 (7.3%) + 其余 15 国合计 (19.4%)",
    freq: "Q",
    headlineId: "est_gdp_yoy_ea20",
    headlineLabel: "欧元区 EA20 实际 GDP 同比",
    targetAnchor: { value: 0.0, label: "0.0% 零增长线" },
    requiredIds: [
      "est_gdp_yoy_ea20",
      "est_gdp_yoy_de",
      "est_gdp_yoy_fr",
      "est_gdp_yoy_it",
      "est_gdp_yoy_es",
      "est_gdp_yoy_nl",
    ],
    components: [
      {
        key: "de",
        label: "德国 (DE)",
        weightPct: 28.8,
        refId: "est_gdp_yoy_de",
        colorIdx: 0,
        compute: (row) => 0.288 * row.est_gdp_yoy_de,
      },
      {
        key: "fr",
        label: "法国 (FR)",
        weightPct: 19.6,
        refId: "est_gdp_yoy_fr",
        colorIdx: 2,
        compute: (row) => 0.196 * row.est_gdp_yoy_fr,
      },
      {
        key: "it",
        label: "意大利 (IT)",
        weightPct: 14.5,
        refId: "est_gdp_yoy_it",
        colorIdx: 4,
        compute: (row) => 0.145 * row.est_gdp_yoy_it,
      },
      {
        key: "es",
        label: "西班牙 (ES)",
        weightPct: 10.4,
        refId: "est_gdp_yoy_es",
        colorIdx: 1,
        compute: (row) => 0.104 * row.est_gdp_yoy_es,
      },
      {
        key: "nl",
        label: "荷兰 (NL)",
        weightPct: 7.3,
        refId: "est_gdp_yoy_nl",
        colorIdx: 3,
        compute: (row) => 0.073 * row.est_gdp_yoy_nl,
      },
    ],
    residualLabel: "其余 15 个成员国合计拉动",
    residualWeightPct: 19.4,
  },
  {
    key: "ea20_hicp_regions",
    label: "欧元区 HICP 成员国拉动 (月频)",
    title: "欧元区 (EA20) HICP 调和通胀成员国拉动贡献度拆解（百分点 pp）",
    subtitle: "按 Eurostat HICP 居民消费支出权重拆分：德国 (28.2%) + 法国 (20.1%) + 意大利 (16.5%) + 西班牙 (11.4%) + 其余 16 国合计 (23.8%)",
    freq: "M",
    headlineId: "est_hicp_ea20",
    headlineLabel: "欧元区 HICP 调和通胀同比",
    targetAnchor: { value: 2.0, label: "2.0% 欧央行通胀锚" },
    requiredIds: [
      "est_hicp_ea20",
      "est_hicp_de",
      "est_hicp_fr",
      "est_hicp_it",
      "est_hicp_es",
    ],
    components: [
      {
        key: "de",
        label: "德国 HICP 拉动",
        weightPct: 28.2,
        refId: "est_hicp_de",
        colorIdx: 0,
        compute: (row) => 0.282 * row.est_hicp_de,
      },
      {
        key: "fr",
        label: "法国 HICP 拉动",
        weightPct: 20.1,
        refId: "est_hicp_fr",
        colorIdx: 2,
        compute: (row) => 0.201 * row.est_hicp_fr,
      },
      {
        key: "it",
        label: "意大利 HICP 拉动",
        weightPct: 16.5,
        refId: "est_hicp_it",
        colorIdx: 4,
        compute: (row) => 0.165 * row.est_hicp_it,
      },
      {
        key: "es",
        label: "西班牙 HICP 拉动",
        weightPct: 11.4,
        refId: "est_hicp_es",
        colorIdx: 1,
        compute: (row) => 0.114 * row.est_hicp_es,
      },
    ],
    residualLabel: "其余 16 个成员国合计拉动",
    residualWeightPct: 23.8,
  },
];

export function getRequiredSeriesIdsForDecomp(templateKey) {
  const tpl = C4_DECOMP_TEMPLATES.find((t) => t.key === templateKey) || C4_DECOMP_TEMPLATES[0];
  return [...tpl.requiredIds];
}

function toYmMap(seriesObj) {
  const pts = Array.isArray(seriesObj?.points) ? seriesObj.points : [];
  const byYm = new Map();
  for (const pt of pts) {
    const d = String(pt?.[0] || "").slice(0, 10);
    const v = Number(pt?.[1]);
    if (d.length >= 7 && Number.isFinite(v)) {
      byYm.set(d.slice(0, 7), { date: d, value: v });
    }
  }
  return byYm;
}

/**
 * Build aligned additive contribution matrix across periods where headline and all required
 * sub-series have valid observations, guaranteeing exact closure:
 *   sum_k(contributions[k][t]) === headlineValues[t]
 */
export function buildContributionDecomposition(templateKey, seriesById, range = "5Y") {
  const tpl = C4_DECOMP_TEMPLATES.find((t) => t.key === templateKey) || C4_DECOMP_TEMPLATES[0];
  const getSeries = (id) => (seriesById instanceof Map ? seriesById.get(id) : seriesById?.[id]);

  const ymMaps = new Map(tpl.requiredIds.map((id) => [id, toYmMap(getSeries(id))]));
  const headMap = ymMaps.get(tpl.headlineId) || new Map();

  const commonYms = [...headMap.keys()]
    .filter((ym) => tpl.requiredIds.every((id) => ymMaps.get(id)?.has(ym)))
    .sort();

  if (!commonYms.length) {
    return {
      ok: false,
      template: tpl,
      periods: [],
      dates: [],
      headlineValues: [],
      tracks: [],
      summaryRows: [],
      latestPeriod: "",
      latestHeadline: null,
    };
  }

  const latestFullDate = headMap.get(commonYms[commonYms.length - 1]).date;
  const cutoff = range === "ALL" || range === "MAX" ? "" : computeRangeCutoff(latestFullDate, range);
  const cutoffYm = cutoff ? cutoff.slice(0, 7) : "";
  const activeYms = cutoffYm ? commonYms.filter((ym) => ym >= cutoffYm) : commonYms;
  const periods = activeYms.length ? activeYms : commonYms.slice(-12);
  const dates = periods.map((ym) => headMap.get(ym)?.date || `${ym}-01`);

  const palette = getSeriesPalette();
  const residualColor = isDarkTheme() ? "#7d8899" : "#8b887f";

  const compValues = tpl.components.map(() => new Array(periods.length).fill(0));
  const residualValues = new Array(periods.length).fill(0);
  const headlineValues = new Array(periods.length).fill(0);

  for (let t = 0; t < periods.length; t++) {
    const ym = periods[t];
    const row = {};
    for (const id of tpl.requiredIds) {
      row[id] = ymMaps.get(id).get(ym).value;
    }
    const hVal = row[tpl.headlineId];
    headlineValues[t] = hVal;
    let partialSum = 0;
    for (let k = 0; k < tpl.components.length; k++) {
      const cVal = Number(tpl.components[k].compute(row));
      const cleanC = Number.isFinite(cVal) ? cVal : 0;
      compValues[k][t] = cleanC;
      partialSum += cleanC;
    }
    residualValues[t] = hVal - partialSum;
  }

  const tracks = [
    ...tpl.components.map((c, idx) => ({
      key: c.key,
      label: c.label,
      weightPct: c.weightPct,
      refId: c.refId,
      color: palette[c.colorIdx % palette.length],
      isResidual: false,
      values: compValues[idx],
    })),
    {
      key: "residual",
      label: tpl.residualLabel,
      weightPct: tpl.residualWeightPct,
      refId: tpl.headlineId,
      color: residualColor,
      isResidual: true,
      values: residualValues,
    },
  ];

  const lastIdx = periods.length - 1;
  const latestHeadline = headlineValues[lastIdx];
  const stepBack1 = Math.max(0, lastIdx - 1);
  const stepBackYoY = tpl.freq === "Q" ? 4 : 12;
  const idxYoY = lastIdx >= stepBackYoY ? lastIdx - stepBackYoY : null;

  const summaryRows = tracks.map((tr) => {
    const latestPp = tr.values[lastIdx];
    const prevPp = lastIdx >= 1 ? tr.values[stepBack1] : null;
    const yoyPp = idxYoY !== null ? tr.values[idxYoY] : null;
    const sharePct =
      Math.abs(latestHeadline) > 0.05 ? (latestPp / latestHeadline) * 100 : null;
    const meanPp =
      tr.values.reduce((acc, v) => acc + v, 0) / Math.max(1, tr.values.length);
    return {
      key: tr.key,
      label: tr.label,
      weightPct: tr.weightPct,
      refId: tr.refId,
      color: tr.color,
      isResidual: tr.isResidual,
      latestPp,
      deltaPrevPp: prevPp !== null ? latestPp - prevPp : null,
      delta1yPp: yoyPp !== null ? latestPp - yoyPp : null,
      sharePct,
      meanWindowPp: meanPp,
    };
  });

  return {
    ok: true,
    template: tpl,
    periods,
    dates,
    headlineValues,
    tracks,
    summaryRows,
    latestPeriod: periods[lastIdx],
    latestDate: dates[lastIdx],
    latestHeadline,
    prevHeadline: lastIdx >= 1 ? headlineValues[stepBack1] : null,
    yoyHeadline: idxYoY !== null ? headlineValues[idxYoY] : null,
  };
}

export function buildContributionCsv(model) {
  if (!model?.ok) return "";
  const cols = [
    "period",
    "date",
    `${model.template.headlineId}_pct`,
    ...model.tracks.map((tr) => `${tr.key}_pp`),
  ];
  const lines = [cols.join(",")];
  for (let i = 0; i < model.periods.length; i++) {
    const row = [
      model.periods[i],
      model.dates[i],
      model.headlineValues[i].toFixed(4),
      ...model.tracks.map((tr) => tr.values[i].toFixed(4)),
    ];
    lines.push(row.join(","));
  }
  return lines.join("\n");
}

/**
 * Render HiDPI zero-axis diverging stacked bar chart + bold headline YoY curve.
 */
export function renderStackedContributionChart(canvas, tooltipEl, model) {
  if (!canvas) return null;
  let setup = null;
  try {
    setup = setupHiDpiCanvas(canvas);
  } catch {
    return null;
  }
  const { ctx, w, h } = setup;
  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const borderStrongCol = cssVar("--mv-border-strong", "#86837a");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const inkStrongCol = cssVar("--mv-ink-strong", isDarkTheme() ? "#f3f5f8" : "#111317");
  const warnCol = cssVar("--mv-warn", "#a45606");

  ctx.clearRect(0, 0, w, h);
  if (tooltipEl) tooltipEl.classList.add("hidden");

  if (!model?.ok || !model.periods.length) {
    ctx.fillStyle = textMuted;
    ctx.font = `13px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("当前时间窗口内暂无可拆解的分项对齐数据", w / 2, h / 2);
    return null;
  }

  const n = model.periods.length;
  const padL = w < 480 ? 46 : 56;
  const padR = w < 480 ? 20 : 30;
  const padT = 22;
  const padB = 34;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  let minVal = 0;
  let maxVal = 0;
  for (let i = 0; i < n; i++) {
    let posSum = 0;
    let negSum = 0;
    for (const tr of model.tracks) {
      const v = tr.values[i];
      if (v >= 0) posSum += v;
      else negSum += v;
    }
    const hVal = model.headlineValues[i];
    maxVal = Math.max(maxVal, posSum, hVal);
    minVal = Math.min(minVal, negSum, hVal);
  }
  if (model.template.targetAnchor && Number.isFinite(model.template.targetAnchor.value)) {
    maxVal = Math.max(maxVal, model.template.targetAnchor.value);
    minVal = Math.min(minVal, model.template.targetAnchor.value);
  }
  const rawSpan = Math.max(1.0, maxVal - minVal);
  const padY = rawSpan * 0.11;
  const yMin = minVal < -1e-4 ? minVal - padY : Math.min(0, minVal - padY * 0.25);
  const yMax = maxVal + padY;
  const ySpan = Math.max(1e-6, yMax - yMin);

  const stepPx = plotW / n;
  const barW = Math.max(2, Math.min(24, stepPx * 0.72));
  const xCenter = (i) => padL + (i + 0.5) * stepPx;
  const yOf = (v) => padT + plotH - ((v - yMin) / ySpan) * plotH;
  const zeroY = yOf(0);

  // 1) Horizontal Grid + Y-axis labels
  const ticks = 5;
  ctx.font = `10.5px ${FONT_MONO}`;
  for (let t = 0; t <= ticks; t++) {
    const ratio = t / ticks;
    const y = padT + plotH - ratio * plotH;
    const val = yMin + ratio * ySpan;
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${formatNum(val, 1)}`, padL - 6, y);
  }

  ctx.fillStyle = textMuted;
  ctx.font = `600 10px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("拉动贡献 (pp) / 同比 (%)", padL, 4);

  // 2) Stacked Positive & Negative Contribution Bars
  for (let i = 0; i < n; i++) {
    const xc = xCenter(i);
    const xLeft = xc - barW / 2;
    let posAcc = 0;
    let negAcc = 0;
    for (const tr of model.tracks) {
      const v = tr.values[i];
      if (!Number.isFinite(v) || Math.abs(v) < 1e-6) continue;
      if (v >= 0) {
        const y0 = yOf(posAcc);
        const y1 = yOf(posAcc + v);
        posAcc += v;
        ctx.fillStyle = tr.color;
        ctx.globalAlpha = tr.isResidual ? 0.62 : 0.86;
        ctx.fillRect(xLeft, y1, barW, Math.max(0.8, y0 - y1));
      } else {
        const y0 = yOf(negAcc);
        const y1 = yOf(negAcc + v);
        negAcc += v;
        ctx.fillStyle = tr.color;
        ctx.globalAlpha = tr.isResidual ? 0.62 : 0.86;
        ctx.fillRect(xLeft, y0, barW, Math.max(0.8, y1 - y0));
      }
    }
  }
  ctx.globalAlpha = 1;

  // 3) Zero Axis & Target Reference Anchor
  ctx.save();
  ctx.strokeStyle = borderStrongCol;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(padL + plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  const anchor = model.template.targetAnchor;
  if (anchor && Number.isFinite(anchor.value) && Math.abs(anchor.value) > 1e-6) {
    const ay = yOf(anchor.value);
    if (ay >= padT && ay <= padT + plotH) {
      ctx.save();
      ctx.strokeStyle = warnCol;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, ay);
      ctx.lineTo(padL + plotW, ay);
      ctx.stroke();
      ctx.fillStyle = warnCol;
      ctx.font = `600 10px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(anchor.label, padL + 4, Math.max(padT + 11, ay - 3));
      ctx.restore();
    }
  }

  // 4) Headline Total YoY Line Overlay
  ctx.save();
  ctx.strokeStyle = inkStrongCol;
  ctx.lineWidth = 2.25;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = xCenter(i);
    const y = yOf(model.headlineValues[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const lx = xCenter(n - 1);
  const ly = yOf(model.headlineValues[n - 1]);
  ctx.beginPath();
  ctx.arc(lx, ly, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = inkStrongCol;
  ctx.fill();
  ctx.strokeStyle = surfaceCol;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // 5) X-axis Period Labels & Bottom Border
  ctx.fillStyle = textMuted;
  ctx.font = `10.5px ${FONT_MONO}`;
  ctx.textBaseline = "top";
  const xTicks = Math.min(n - 1, w < 480 ? 4 : 6);
  if (xTicks <= 0) {
    ctx.textAlign = "center";
    ctx.fillText(model.periods[0], xCenter(0), padT + plotH + 8);
  } else {
    for (let t = 0; t <= xTicks; t++) {
      const idx = Math.round((t / xTicks) * (n - 1));
      ctx.textAlign = t === 0 ? "left" : t === xTicks ? "right" : "center";
      ctx.fillText(model.periods[idx], xCenter(idx), padT + plotH + 8);
    }
  }

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.stroke();

  const baseImage = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const clearHover = () => {
    ctx.putImageData(baseImage, 0, 0);
    if (tooltipEl) tooltipEl.classList.add("hidden");
  };

  const onMove = (event) => {
    const pt = event.touches ? event.touches[0] : event;
    if (!pt) return;
    const rect = canvas.getBoundingClientRect();
    const mx = pt.clientX - rect.left;
    if (mx < padL - 4 || mx > padL + plotW + 4) {
      clearHover();
      return;
    }
    const idx = Math.max(0, Math.min(n - 1, Math.floor((mx - padL) / stepPx)));
    const x = xCenter(idx);

    ctx.putImageData(baseImage, 0, 0);
    ctx.save();
    ctx.strokeStyle = borderStrongCol;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, yOf(model.headlineValues[idx]), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = inkStrongCol;
    ctx.fill();
    ctx.strokeStyle = surfaceCol;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    if (tooltipEl) {
      const hVal = model.headlineValues[idx];
      const rows = [
        `<div class="mv-tooltip-row" style="border-bottom:1px solid var(--mv-border);padding-bottom:3px;margin-bottom:3px"><span><i class="mv-legend-dot" style="background:${esc(inkStrongCol)}"></i><strong>${esc(model.template.headlineLabel)}</strong></span><strong class="num">${formatNum(hVal, 2)}%</strong></div>`,
      ];
      for (const tr of model.tracks) {
        const v = tr.values[idx];
        const sign = v > 0 ? "+" : "";
        const share =
          Math.abs(hVal) > 0.08 ? ` <span class="mv-muted">(${Math.round((v / hVal) * 100)}%)</span>` : "";
        rows.push(
          `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${esc(tr.color)}"></i>${esc(tr.label)}</span><strong class="num">${sign}${v.toFixed(2)} pp${share}</strong></div>`
        );
      }
      tooltipEl.innerHTML = `<div class="mv-tooltip-date num">${esc(model.periods[idx])} (${esc(model.dates[idx])})</div>${rows.join("")}`;
      tooltipEl.classList.remove("hidden");
      const tw = tooltipEl.offsetWidth || 240;
      const th = tooltipEl.offsetHeight || 160;
      let left = x + 14;
      if (left + tw > w - 8) left = Math.max(8, x - tw - 14);
      const top = Math.max(8, Math.min(padT + 10, h - th - 8));
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    }
  };

  canvas.onmousemove = onMove;
  canvas.onmouseleave = clearHover;
  canvas.ontouchmove = onMove;
  canvas.ontouchend = clearHover;

  return { padL, padR, padT, padB, plotW, plotH, w, h, inkStrongCol };
}

export function exportContributionPng(canvas, model) {
  if (!canvas || !model?.ok) return;
  const inkStrongCol = cssVar("--mv-ink-strong", isDarkTheme() ? "#f3f5f8" : "#111317");
  exportCanvasPng(canvas, `c4-contribution-${model.template.key}.png`, {
    title: model.template.title,
    subtitle: `${model.template.subtitle} · 最新期 ${model.latestPeriod} (${formatNum(model.latestHeadline, 2)}%)`,
    legendItems: [
      { label: model.template.headlineLabel, color: inkStrongCol },
      ...model.tracks.map((tr) => ({ label: tr.label, color: tr.color })),
    ],
  });
}
