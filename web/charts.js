/**
 * MacroView Next High-DPI Canvas Chart Engine & Theme-Aware Palette System v2.2:
 * - Institutional dual-mode (Swiss Mineral Paper Light / Obsidian Graphite Dark) color utilities
 * - WCAG relative-luminance contrast foreground resolver for price tags, heatmaps & tiles
 * - True UTC timestamp X-axis time series (single / dual / multi-series up to 6)
 * - Automatic soft vertical gradient area fill on primary line series
 * - Trailing glow dot + collision-free right-axis current-value tag
 * - Auto peak/trough extrema micro-annotations with edge collision avoidance
 * - Optional MA moving average overlay & ±1σ / ±2σ mean-reversion statistical bands
 * - Crosshair tooltip with period delta & window Z-Score
 * - Mouse drag-to-brush zoom (onBrushZoom) & double-click reset (onResetZoom)
 * - 4-quadrant Macro Cycle Clock 2.0 with progressive trail opacity & animation playback
 * - 2x Retina research card PNG export with title, subtitle, legend & attribution
 */
import { formatNum, parseIsoDate } from "./analytics.js";

const FONT_SANS = '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export function isDarkTheme() {
  const el = document.getElementById("app") || document.documentElement;
  const t = el?.getAttribute("data-theme") || document.documentElement?.dataset?.theme;
  return t === "dark";
}

export function cssVar(name, fallback = "#616670") {
  const el = document.getElementById("app") || document.documentElement;
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
}

export function parseColorToRgb(colStr) {
  const s = String(colStr || "").trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [27, 77, 137];
}

function relativeLuminance([r, g, b]) {
  const chan = (c) => {
    const v = Math.max(0, Math.min(255, c)) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

export function contrastTextForColor(bgStr, lightFg = "#fafaf8", darkFg = "#101318") {
  const lumBg = relativeLuminance(parseColorToRgb(bgStr));
  const lumLight = relativeLuminance(parseColorToRgb(lightFg));
  const lumDark = relativeLuminance(parseColorToRgb(darkFg));
  const crLight = (Math.max(lumLight, lumBg) + 0.05) / (Math.min(lumLight, lumBg) + 0.05);
  const crDark = (Math.max(lumBg, lumDark) + 0.05) / (Math.min(lumBg, lumDark) + 0.05);
  return crLight >= crDark ? lightFg : darkFg;
}

export function getSeriesPalette() {
  const dark = isDarkTheme();
  const fallbacks = dark
    ? ["#63a2f2", "#ef7067", "#36c5ae", "#a68dfa", "#f0ad44", "#4bc1e6", "#e67dad", "#90cc5b"]
    : ["#1e4b8f", "#c93d35", "#0e7c74", "#6545b5", "#c47412", "#13769d", "#ad3970", "#467725"];
  return fallbacks.map((fb, idx) => cssVar(`--mv-series-${idx + 1}`, fb));
}

/**
 * 14-Curve Institutional Fixed-Income Palette (Theme-Aware).
 * Index 0 (CGB Sovereign Benchmark) uses high-contrast structural ink in Light & platinum in Dark.
 */
const YIELD_CURVE_PALETTE_LIGHT = [
  "#181a1f", "#1b4d89", "#0e7468", "#b45b0a", "#b8332e",
  "#5b4699", "#1e6f8f", "#276e4b", "#9e4718", "#8f3965",
  "#3d4d8c", "#566e22", "#7a5230", "#525b68",
];

const YIELD_CURVE_PALETTE_DARK = [
  "#eceff4", "#5b9bd5", "#38b29a", "#dfa03a", "#e06c65",
  "#9e8ce8", "#4db5d6", "#58c28b", "#e58954", "#d67aa6",
  "#7f8ce0", "#98c45e", "#c4956a", "#94a0b2",
];

export function getYieldCurvePalette() {
  return isDarkTheme() ? [...YIELD_CURVE_PALETTE_DARK] : [...YIELD_CURVE_PALETTE_LIGHT];
}

export function getRegionColor(region) {
  const dark = isDarkTheme();
  const neutral = dark ? "#8899b0" : "#4b5563";
  const map = {
    "亚洲": cssVar("--mv-series-1", dark ? "#63a2f2" : "#1e4b8f"),
    "欧洲": cssVar("--mv-series-4", dark ? "#a68dfa" : "#6545b5"),
    "美洲": cssVar("--mv-series-6", dark ? "#4bc1e6" : "#13769d"),
    "非洲": cssVar("--mv-series-5", dark ? "#f0ad44" : "#c47412"),
    "大洋洲": cssVar("--mv-series-3", dark ? "#36c5ae" : "#0e7c74"),
    "东部": cssVar("--mv-series-1", dark ? "#63a2f2" : "#1e4b8f"),
    "中部": cssVar("--mv-series-4", dark ? "#a68dfa" : "#6545b5"),
    "西部": cssVar("--mv-series-6", dark ? "#4bc1e6" : "#13769d"),
    "东北": cssVar("--mv-series-5", dark ? "#f0ad44" : "#c47412"),
    "其他": neutral,
  };
  return map[region] || neutral;
}

const REGION_ATLAS_STOPS = {
  light: {
    "亚洲": [[61, 115, 199], [32, 76, 150]],
    "美洲": [[38, 137, 171], [20, 96, 125]],
    "欧洲": [[120, 96, 194], [77, 56, 150]],
    "非洲": [[196, 109, 47], [143, 70, 22]],
    "大洋洲": [[50, 145, 113], [27, 101, 75]],
    "其他": [[96, 110, 130], [62, 74, 92]],
  },
  dark: {
    "亚洲": [[56, 108, 188], [30, 68, 136]],
    "美洲": [[36, 126, 158], [20, 86, 112]],
    "欧洲": [[110, 88, 182], [68, 50, 134]],
    "非洲": [[182, 100, 44], [130, 64, 21]],
    "大洋洲": [[46, 134, 104], [25, 92, 68]],
    "其他": [[86, 98, 118], [54, 64, 82]],
  },
};

export function getRegionTileColor(region, shadeFactor = 0.5) {
  const table = isDarkTheme() ? REGION_ATLAS_STOPS.dark : REGION_ATLAS_STOPS.light;
  const pair = table[region] || table["其他"];
  return lerpRgb(pair[0], pair[1], Math.max(0, Math.min(1, shadeFactor)));
}

function lerpRgb(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

function lerpMultiStop(stops, t) {
  const k = Math.max(0, Math.min(1, t));
  const maxIdx = stops.length - 1;
  const scaled = k * maxIdx;
  const idx = Math.min(maxIdx - 1, Math.floor(scaled));
  return lerpRgb(stops[idx], stops[idx + 1], scaled - idx);
}

const HEAT_RAMPS = {
  light: {
    warm: [[241, 245, 251], [202, 219, 243], [136, 173, 224], [62, 112, 184], [26, 62, 124]],
    teal: [[240, 247, 250], [196, 225, 237], [122, 183, 209], [48, 126, 163], [20, 77, 112]],
    blue: [[243, 242, 251], [210, 206, 242], [154, 145, 219], [97, 81, 184], [54, 40, 128]],
    growth: [[196, 74, 67], [240, 226, 224], [235, 241, 249], [98, 148, 212], [25, 63, 128]],
    divergingNeg: [196, 64, 57],
    divergingMid: [244, 245, 248],
    divergingPos: [30, 75, 143],
    corrNeg: [22, 112, 138],
    corrMid: [255, 255, 255],
    corrPos: [196, 58, 52],
    empty: "#d5dae2",
  },
  dark: {
    warm: [[20, 28, 42], [31, 49, 78], [48, 82, 134], [76, 125, 196], [118, 168, 236]],
    teal: [[18, 29, 39], [26, 51, 69], [38, 85, 114], [61, 128, 166], [102, 176, 214]],
    blue: [[23, 23, 42], [39, 37, 74], [65, 59, 122], [100, 90, 182], [146, 136, 232]],
    growth: [[188, 72, 66], [76, 46, 50], [30, 41, 60], [60, 110, 178], [104, 160, 234]],
    divergingNeg: [208, 86, 79],
    divergingMid: [24, 30, 40],
    divergingPos: [82, 144, 218],
    corrNeg: [52, 162, 178],
    corrMid: [18, 23, 31],
    corrPos: [214, 88, 82],
    empty: "#252e3d",
  },
};

export function scaleHeatColor(val, min, max, palette = "warm") {
  const ramp = isDarkTheme() ? HEAT_RAMPS.dark : HEAT_RAMPS.light;
  if (val === null || val === undefined || !Number.isFinite(val)) return ramp.empty;
  if (palette === "diverging") {
    const absMax = Math.max(Math.abs(min), Math.abs(max), 1);
    if (val >= 0) return lerpRgb(ramp.divergingMid, ramp.divergingPos, Math.min(1, val / absMax));
    return lerpRgb(ramp.divergingMid, ramp.divergingNeg, Math.min(1, Math.abs(val) / absMax));
  }
  if (palette === "corr") {
    const k = Math.min(0.88, Math.abs(val) * 0.8 + 0.06);
    return val >= 0
      ? lerpRgb(ramp.corrMid, ramp.corrPos, k)
      : lerpRgb(ramp.corrMid, ramp.corrNeg, k);
  }
  const stops = ramp[palette] || ramp.warm;
  const t = (val - min) / Math.max(1e-6, max - min);
  return Array.isArray(stops[0]) && stops.length > 2
    ? lerpMultiStop(stops, t)
    : lerpRgb(stops[0], stops[1], t);
}

export function getHeatLegendGradient(palette = "warm") {
  const ramp = isDarkTheme() ? HEAT_RAMPS.dark : HEAT_RAMPS.light;
  const rgb = (arr) => `rgb(${arr[0]}, ${arr[1]}, ${arr[2]})`;
  if (palette === "diverging") {
    return `linear-gradient(90deg, ${rgb(ramp.divergingNeg)}, ${rgb(ramp.divergingMid)}, ${rgb(ramp.divergingPos)})`;
  }
  const stops = ramp[palette] || ramp.warm;
  return `linear-gradient(90deg, ${stops.map(rgb).join(", ")})`;
}

function niceBounds(values, includeZero = false) {
  const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!valid.length) return { min: 0, max: 1 };
  let min = Math.min(...valid);
  let max = Math.max(...valid);
  if (includeZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (Math.abs(max - min) < 1e-6) {
    const pad = Math.abs(max) * 0.1 || 1;
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.09;
    min -= pad;
    max += pad;
  }
  return { min, max };
}

export function setupHiDpiCanvas(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(260, Math.floor(rect.width));
  const h = Math.max(200, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h, dpr };
}

function drawPillLabel(ctx, text, x, y, bg, border, fg, align = "left", fontSize = 10.5) {
  ctx.save();
  ctx.font = `600 ${fontSize}px ${FONT_SANS}`;
  const tw = ctx.measureText(text).width;
  const padX = 6;
  const pillW = tw + padX * 2;
  const pillH = fontSize + 7;
  let rx = x;
  if (align === "right") rx = x - pillW;
  else if (align === "center") rx = x - pillW / 2;
  const ry = y - pillH / 2;

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(rx, ry, pillW, pillH, 4.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, rx + padX, ry + pillH / 2 + 0.5);
  ctx.restore();
}

function drawRightPriceTag(ctx, text, xStart, y, bgColor, maxW) {
  ctx.save();
  ctx.font = `700 10.5px ${FONT_MONO}`;
  const tw = ctx.measureText(text).width;
  const pillW = Math.min(maxW - 2, Math.max(40, tw + 10));
  const pillH = 18;
  const ry = y - pillH / 2;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(xStart + 2, ry, pillW, pillH, 4.5);
  ctx.fill();

  ctx.fillStyle = contrastTextForColor(bgColor, "#ffffff", "#0d0f12");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, xStart + 2 + pillW / 2, y + 0.5, pillW - 4);
  ctx.restore();
}

function lastFinitePoint(values) {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== null && values[i] !== undefined && Number.isFinite(values[i])) {
      return { idx: i, val: values[i] };
    }
  }
  return null;
}

function prevFiniteValue(values, idx) {
  for (let i = idx - 1; i >= 0; i--) {
    if (values[i] !== null && values[i] !== undefined && Number.isFinite(values[i])) {
      return values[i];
    }
  }
  return null;
}

export function renderTimeSeriesChart(canvas, tooltipEl, config) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const dates = config.dates || [];
  const timestamps = config.timestamps || [];
  const seriesList = config.series || [];

  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridColor = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const recColor = cssVar("--mv-recession", "rgba(97, 102, 112, 0.12)");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const borderStrongCol = cssVar("--mv-border-strong", "#86837a");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const warnCol = cssVar("--mv-warn", "#a45606");
  const brandCol = cssVar("--mv-brand", "#1b4d89");
  const bandOuterCol = cssVar("--mv-band-outer", "rgba(27, 77, 137, 0.055)");
  const bandInnerCol = cssVar("--mv-band-inner", "rgba(27, 77, 137, 0.105)");

  ctx.clearRect(0, 0, w, h);

  if (!dates.length || !seriesList.length) {
    ctx.fillStyle = textMuted;
    ctx.font = `13px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.fillText("当前时间窗口内暂无可绘制数据", w / 2, h / 2);
    return null;
  }

  const hasRightAxis = seriesList.some((s) => s.axis === "right");
  const showPriceTag = config.showPriceTag !== false;
  const padL = w < 460 ? 44 : 56;
  const padR = hasRightAxis
    ? (w < 460 ? 50 : 62)
    : (showPriceTag ? (w < 460 ? 50 : 62) : 28);
  const padT = 22;
  const padB = 32;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);

  const minTs = timestamps[0];
  const maxTs = timestamps[timestamps.length - 1];
  const spanTs = Math.max(1, maxTs - minTs);
  const hasAnyBar = seriesList.some((s) => s.type === "bar");
  const barWEst = hasAnyBar ? Math.max(1.5, Math.min(14, (plotW / Math.max(1, dates.length)) * 0.72)) : 0;
  const barInset = hasAnyBar ? Math.ceil(barWEst / 2) + 4 : 0;
  const xSpanPx = Math.max(1, plotW - barInset * 2);
  const xOfTs = (ts) => padL + barInset + ((ts - minTs) / spanTs) * xSpanPx;

  const leftSeries = seriesList.filter((s) => s.axis !== "right");
  const rightSeries = seriesList.filter((s) => s.axis === "right");

  const leftVals = leftSeries.flatMap((s) => s.values);
  if (config.refLines) {
    for (const r of config.refLines) {
      if (Number.isFinite(r.value)) leftVals.push(r.value);
    }
  }
  if (config.bands && Number.isFinite(config.bands.upper1) && Number.isFinite(config.bands.lower1)) {
    leftVals.push(config.bands.upper1, config.bands.lower1);
  }
  const leftHasBar = leftSeries.some((s) => s.type === "bar");
  const leftScale =
    config.yLeftBounds && Number.isFinite(config.yLeftBounds.min) && Number.isFinite(config.yLeftBounds.max)
      ? { min: config.yLeftBounds.min, max: config.yLeftBounds.max }
      : niceBounds(leftVals, leftHasBar);
  const rightScale = hasRightAxis
    ? config.yRightBounds && Number.isFinite(config.yRightBounds.min) && Number.isFinite(config.yRightBounds.max)
      ? { min: config.yRightBounds.min, max: config.yRightBounds.max }
      : niceBounds(rightSeries.flatMap((s) => s.values), false)
    : null;

  const yLeft = (v) => padT + plotH - ((v - leftScale.min) / (leftScale.max - leftScale.min)) * plotH;
  const yRight = (v) =>
    rightScale
      ? padT + plotH - ((v - rightScale.min) / (rightScale.max - rightScale.min)) * plotH
      : yLeft(v);

  // Compute primary series mean/std for tooltip Z-score
  const primaryVals = (seriesList[0]?.values || []).filter((v) => v !== null && Number.isFinite(v));
  let pMean = null;
  let pStd = null;
  if (primaryVals.length >= 4) {
    pMean = primaryVals.reduce((a, b) => a + b, 0) / primaryVals.length;
    const pVar = primaryVals.reduce((a, b) => a + (b - pMean) ** 2, 0) / primaryVals.length;
    pStd = Math.sqrt(pVar);
  }

  // 1) USREC Recession Shaded Bands
  if (config.showRecessions && Array.isArray(config.recessions)) {
    ctx.fillStyle = recColor;
    for (const rec of config.recessions) {
      const sTs = parseIsoDate(rec.start);
      const eTs = parseIsoDate(rec.end);
      if (eTs < minTs || sTs > maxTs) continue;
      const x1 = xOfTs(Math.max(sTs, minTs));
      const x2 = xOfTs(Math.min(eTs, maxTs));
      ctx.fillRect(x1, padT, Math.max(2, x2 - x1), plotH);
    }
  }

  // 1.5) Optional Statistical ±1σ / ±2σ Mean-Reversion Channel
  if (config.bands && Number.isFinite(config.bands.mean) && config.bands.std > 0) {
    const clampY = (y) => Math.max(padT, Math.min(padT + plotH, y));
    const yU2 = clampY(yLeft(config.bands.upper2));
    const yL2 = clampY(yLeft(config.bands.lower2));
    const yU1 = clampY(yLeft(config.bands.upper1));
    const yL1 = clampY(yLeft(config.bands.lower1));
    const yM = clampY(yLeft(config.bands.mean));

    ctx.save();
    ctx.fillStyle = bandOuterCol;
    ctx.fillRect(padL, yU2, plotW, Math.max(0, yL2 - yU2));
    ctx.fillStyle = bandInnerCol;
    ctx.fillRect(padL, yU1, plotW, Math.max(0, yL1 - yU1));

    ctx.strokeStyle = textMuted;
    ctx.globalAlpha = 0.72;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(padL, yM);
    ctx.lineTo(padL + plotW, yM);
    ctx.stroke();

    ctx.setLineDash([2, 4]);
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(padL, yU1);
    ctx.lineTo(padL + plotW, yU1);
    ctx.moveTo(padL, yL1);
    ctx.lineTo(padL + plotW, yL1);
    ctx.stroke();

    ctx.globalAlpha = 0.94;
    drawPillLabel(
      ctx,
      `均值 ${formatNum(config.bands.mean)} (±1σ)`,
      padL + 6,
      Math.max(padT + 11, yM - 11),
      surfaceCol,
      borderCol,
      textMuted,
      "left",
      10
    );
    ctx.restore();
  }

  // Pre-compute right-axis price pill positions BEFORE drawing Y-axis ticks so ticks avoid collision (<18px)
  const priceTagItems = [];
  const rightTagYs = [];
  if (showPriceTag) {
    const tagCandidates = hasRightAxis
      ? [leftSeries[0], rightSeries[0]].filter(Boolean)
      : [seriesList[0]].filter(Boolean);

    for (const s of tagCandidates) {
      if (s.type === "bar") continue;
      const last = lastFinitePoint(s.values);
      if (!last) continue;
      const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#1b4d89");
      const yFn = s.axis === "right" ? yRight : yLeft;
      const lx = xOfTs(timestamps[last.idx]);
      const ly = yFn(last.val);

      let tagY = Math.max(padT + 10, Math.min(padT + plotH - 10, ly));
      for (const prevY of rightTagYs) {
        if (Math.abs(tagY - prevY) < 21) {
          tagY = tagY <= prevY ? Math.max(padT + 10, prevY - 21) : Math.min(padT + plotH - 10, prevY + 21);
        }
      }
      rightTagYs.push(tagY);
      const valTxt = `${formatNum(last.val, Math.abs(last.val) >= 100 ? 1 : 2)}${s.unit === "%" ? "%" : ""}`;
      priceTagItems.push({ lx, ly, tagY, color, valTxt });
    }
  }

  // 2) Horizontal Grid + Y-axis labels
  const ticks = 5;
  ctx.font = `10.5px ${FONT_MONO}`;
  ctx.lineWidth = 1;
  for (let i = 0; i <= ticks; i++) {
    const ratio = i / ticks;
    const y = padT + plotH - ratio * plotH;
    ctx.save();
    ctx.strokeStyle = i === 0 ? borderCol : gridColor;
    if (i > 0) ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.restore();

    const lv = leftScale.min + ratio * (leftScale.max - leftScale.min);
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(formatNum(lv, Math.abs(lv) >= 100 ? 0 : 2), padL - 6, y);

    if (hasRightAxis && rightScale) {
      const collidesWithPill = rightTagYs.some((py) => Math.abs(y - py) < 18);
      if (!collidesWithPill) {
        const rv = rightScale.min + ratio * (rightScale.max - rightScale.min);
        ctx.textAlign = "left";
        ctx.fillText(formatNum(rv, Math.abs(rv) >= 100 ? 0 : 2), padL + plotW + 6, y);
      }
    }
  }

  // 3) X-axis Date Labels
  const xTicks = w < 460 ? 4 : 6;
  ctx.fillStyle = textMuted;
  ctx.font = `10.5px ${FONT_MONO}`;
  ctx.textBaseline = "top";
  for (let i = 0; i <= xTicks; i++) {
    const ts = minTs + (spanTs * i) / xTicks;
    const x = xOfTs(ts);
    const dt = new Date(ts);
    const lbl = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    ctx.textAlign = i === 0 ? "left" : i === xTicks ? "right" : "center";
    ctx.fillText(lbl, x, padT + plotH + 8);
  }

  // 4) Reference Lines (strokes drawn behind series; labels painted above series below)
  const pendingRefLabels = [];
  for (const ref of config.refLines || []) {
    if (!Number.isFinite(ref.value)) continue;
    const y = yLeft(ref.value);
    if (y < padT || y > padT + plotH) continue;
    const refCol = cssVar(ref.colorVar || "--mv-text-muted", "#86837a");
    ctx.save();
    ctx.strokeStyle = refCol;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.restore();
    if (ref.label) {
      pendingRefLabels.push({ label: ref.label, y, refCol });
    }
  }

  // 5) Vertical Event Markers
  let evRow = 0;
  for (const ev of config.events || []) {
    const ts = parseIsoDate(ev.date);
    if (Number.isNaN(ts) || ts < minTs || ts > maxTs) continue;
    const x = xOfTs(ts);
    ctx.save();
    ctx.strokeStyle = warnCol;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();

    const lbl = ev.label || ev.date;
    const lblY = padT + 12 + (evRow % 3) * 22;
    evRow++;
    const align = x > padL + plotW - 110 ? "right" : "left";
    drawPillLabel(ctx, lbl, align === "right" ? x - 4 : x + 4, lblY, surfaceCol, warnCol, warnCol, align);
    ctx.restore();
  }

  // 6) Plot Series (line / area / bar)
  seriesList.forEach((s, sIdx) => {
    const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#1b4d89");
    const yFn = s.axis === "right" ? yRight : yLeft;

    if (s.type === "bar") {
      const zeroY = Math.max(padT, Math.min(padT + plotH, yFn(0)));
      const barW = Math.max(1.5, Math.min(14, (plotW / Math.max(1, dates.length)) * 0.72));
      ctx.fillStyle = color;
      for (let i = 0; i < dates.length; i++) {
        const v = s.values[i];
        if (v === null || !Number.isFinite(v)) continue;
        const x = xOfTs(timestamps[i]) - barW / 2;
        const y = yFn(v);
        const top = Math.min(y, zeroY);
        const bh = Math.max(1, Math.abs(y - zeroY));
        ctx.globalAlpha = 0.86;
        if (barW >= 4 && bh >= 3) {
          ctx.beginPath();
          ctx.roundRect(x, top, barW, bh, 2);
          ctx.fill();
        } else {
          ctx.fillRect(x, top, barW, bh);
        }
      }
      ctx.globalAlpha = 1;
    } else {
      const shouldFill = s.type === "area" || (sIdx === 0 && seriesList.length <= 2 && s.fill !== false);
      if (shouldFill) {
        const baseY = padT + plotH;
        const [r, g, b] = parseColorToRgb(color);
        const topAlpha = s.type === "area" ? (isDarkTheme() ? 0.24 : 0.19) : (isDarkTheme() ? 0.17 : 0.13);
        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${topAlpha})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.save();
        ctx.fillStyle = grad;
        let segStart = -1;
        for (let i = 0; i <= dates.length; i++) {
          const v = i < dates.length ? s.values[i] : null;
          if (v !== null && Number.isFinite(v)) {
            if (segStart === -1) {
              segStart = i;
              ctx.beginPath();
              ctx.moveTo(xOfTs(timestamps[i]), baseY);
              ctx.lineTo(xOfTs(timestamps[i]), yFn(v));
            } else {
              ctx.lineTo(xOfTs(timestamps[i]), yFn(v));
            }
          } else if (segStart !== -1) {
            ctx.lineTo(xOfTs(timestamps[i - 1]), baseY);
            ctx.closePath();
            ctx.fill();
            segStart = -1;
          }
        }
        ctx.restore();
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = sIdx === 0 ? 2.15 : 1.85;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < dates.length; i++) {
        const v = s.values[i];
        if (v === null || !Number.isFinite(v)) {
          started = false;
          continue;
        }
        const x = xOfTs(timestamps[i]);
        const y = yFn(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
  });

  // 6.5) Optional Moving Average Overlay Line
  if (Array.isArray(config.maValues) && config.maValues.length === dates.length) {
    ctx.save();
    ctx.strokeStyle = warnCol;
    ctx.lineWidth = 1.7;
    ctx.setLineDash([5, 4]);
    ctx.lineJoin = "round";
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < dates.length; i++) {
      const v = config.maValues[i];
      if (v === null || !Number.isFinite(v)) {
        started = false;
        continue;
      }
      const x = xOfTs(timestamps[i]);
      const y = yLeft(v);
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

  // 6.6) Reference Line Labels (drawn above series so curves never obscure pill text)
  for (const rl of pendingRefLabels) {
    ctx.save();
    ctx.globalAlpha = 0.96;
    drawPillLabel(ctx, rl.label, padL + 6, Math.max(padT + 11, rl.y - 12), surfaceCol, rl.refCol, rl.refCol, "left");
    ctx.restore();
  }

  // 7) Trailing Glow Dot + Collision-Free Right-Axis Price Tag
  for (const tag of priceTagItems) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(tag.lx, tag.ly, 7, 0, Math.PI * 2);
    ctx.fillStyle = tag.color;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(tag.lx, tag.ly, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = tag.color;
    ctx.fill();
    ctx.strokeStyle = surfaceCol;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    drawRightPriceTag(ctx, tag.valTxt, padL + plotW, tag.tagY, tag.color, padR);
  }

  // 8) Auto Peak/Trough Extrema Annotations
  if (config.showExtrema && seriesList[0]) {
    const s0 = seriesList[0];
    const color0 = s0.color || cssVar(s0.colorVar || "--mv-series-1", "#1b4d89");
    let maxIdx = -1, minIdx = -1;
    let maxV = -Infinity, minV = Infinity;
    for (let i = 0; i < s0.values.length; i++) {
      const v = s0.values[i];
      if (v === null || !Number.isFinite(v)) continue;
      if (v > maxV) { maxV = v; maxIdx = i; }
      if (v < minV) { minV = v; minIdx = i; }
    }
    const unitSuff = s0.unit === "%" ? "%" : "";
    if (maxIdx >= 0 && minIdx >= 0 && Math.abs(maxV - minV) > 1e-6) {
      const mx = xOfTs(timestamps[maxIdx]);
      const my = yLeft(maxV);
      const alignMax = mx > padL + plotW - 105 ? "right" : mx < padL + 80 ? "left" : "center";
      drawPillLabel(
        ctx,
        `▲ 最高 ${formatNum(maxV, Math.abs(maxV) >= 100 ? 1 : 2)}${unitSuff}`,
        mx,
        Math.max(padT + 11, my - 13),
        surfaceCol,
        color0,
        textCol,
        alignMax,
        10
      );

      const nx = xOfTs(timestamps[minIdx]);
      const ny = yLeft(minV);
      const alignMin = nx > padL + plotW - 105 ? "right" : nx < padL + 80 ? "left" : "center";
      drawPillLabel(
        ctx,
        `▼ 最低 ${formatNum(minV, Math.abs(minV) >= 100 ? 1 : 2)}${unitSuff}`,
        nx,
        Math.min(padT + plotH - 11, ny + 14),
        surfaceCol,
        borderCol,
        textMuted,
        alignMin,
        10
      );
    }
  }

  const baseImage = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const findNearestIndex = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    if (mx < padL - 6 || mx > padL + plotW + 6) return -1;
    const clampedX = Math.max(padL + barInset, Math.min(padL + plotW - barInset, mx));
    const targetTs = minTs + ((clampedX - padL - barInset) / xSpanPx) * spanTs;
    let lo = 0;
    let hi = timestamps.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (timestamps[mid] < targetTs) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && Math.abs(timestamps[lo - 1] - targetTs) < Math.abs(timestamps[lo] - targetTs)) {
      return lo - 1;
    }
    return lo;
  };

  // Drag-to-brush zoom state
  let dragStartIdx = -1;
  let dragStartX = 0;
  let isDragging = false;

  const onDown = (e) => {
    if (!config.onBrushZoom || e.button !== 0) return;
    const idx = findNearestIndex(e.clientX);
    if (idx < 0) return;
    const rect = canvas.getBoundingClientRect();
    dragStartIdx = idx;
    dragStartX = Math.max(padL, Math.min(padL + plotW, e.clientX - rect.left));
    isDragging = true;
    if (tooltipEl) tooltipEl.classList.add("hidden");
  };

  const onUp = (e) => {
    if (!isDragging) return;
    isDragging = false;
    ctx.putImageData(baseImage, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const endX = Math.max(padL, Math.min(padL + plotW, e.clientX - rect.left));
    if (Math.abs(endX - dragStartX) >= 14) {
      const endIdx = findNearestIndex(e.clientX);
      if (endIdx >= 0 && dragStartIdx >= 0 && Math.abs(endIdx - dragStartIdx) >= 2) {
        const lo = Math.min(dragStartIdx, endIdx);
        const hi = Math.max(dragStartIdx, endIdx);
        config.onBrushZoom(dates[lo], dates[hi]);
      }
    }
    dragStartIdx = -1;
  };

  const onMove = (e) => {
    const pt = e.touches ? e.touches[0] : e;
    if (isDragging) {
      const rect = canvas.getBoundingClientRect();
      const curX = Math.max(padL, Math.min(padL + plotW, pt.clientX - rect.left));
      ctx.putImageData(baseImage, 0, 0);
      const rx = Math.min(dragStartX, curX);
      const rw = Math.abs(curX - dragStartX);
      ctx.save();
      ctx.fillStyle = brandCol;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(rx, padT, rw, plotH);
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = brandCol;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(rx, padT, rw, plotH);
      ctx.restore();
      return;
    }

    const idx = findNearestIndex(pt.clientX);
    if (idx < 0) {
      onLeave();
      return;
    }
    ctx.putImageData(baseImage, 0, 0);
    const x = xOfTs(timestamps[idx]);

    ctx.save();
    ctx.strokeStyle = borderStrongCol;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.restore();

    const rowsHtml = [];
    seriesList.forEach((s, sIdx) => {
      const v = s.values[idx];
      const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#1b4d89");
      let deltaTag = "";
      if (v !== null && Number.isFinite(v)) {
        const y = s.axis === "right" ? yRight(v) : yLeft(v);
        ctx.beginPath();
        ctx.arc(x, y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = surfaceCol;
        ctx.lineWidth = 1.7;
        ctx.stroke();

        const pv = prevFiniteValue(s.values, idx);
        if (pv !== null) {
          const d = v - pv;
          const sign = d > 0 ? "+" : "";
          deltaTag = ` <span class="mv-muted" style="font-size:10.5px">(${sign}${formatNum(d, Math.abs(d) >= 100 ? 1 : 2)})</span>`;
        }
      }
      rowsHtml.push(
        `<div class="mv-tooltip-row">` +
          `<span><i class="mv-legend-dot" style="background:${color}"></i>${s.name}</span>` +
          `<strong class="num">${v !== null && Number.isFinite(v) ? `${formatNum(v)} ${s.unit || ""}` : "—"}${deltaTag}</strong>` +
        `</div>`
      );
      if (sIdx === 0 && v !== null && Number.isFinite(v) && pStd && pStd > 1e-6) {
        const z = (v - pMean) / pStd;
        const zSign = z > 0 ? "+" : "";
        rowsHtml.push(
          `<div class="mv-tooltip-row mv-muted" style="font-size:11px">` +
            `<span>窗口 Z-Score 偏离</span>` +
            `<span class="num">${zSign}${z.toFixed(2)}σ</span>` +
          `</div>`
        );
      }
    });

    if (Array.isArray(config.maValues) && Number.isFinite(config.maValues[idx])) {
      rowsHtml.push(
        `<div class="mv-tooltip-row">` +
          `<span><i class="mv-legend-dot" style="background:${warnCol}"></i>${config.maLabel || "移动均线"}</span>` +
          `<strong class="num">${formatNum(config.maValues[idx])}</strong>` +
        `</div>`
      );
    }

    if (tooltipEl) {
      const hintLine = config.onBrushZoom
        ? `<div class="mv-muted" style="font-size:10px;margin-top:4px;opacity:0.82">拖拽框选局部放大 · 双击还原</div>`
        : "";
      tooltipEl.innerHTML = `<div class="mv-tooltip-date num">${dates[idx]}</div>${rowsHtml.join("")}${hintLine}`;
      tooltipEl.classList.remove("hidden");
      const tw = tooltipEl.offsetWidth || 215;
      const th = tooltipEl.offsetHeight || 90;
      let left = x + 14;
      if (left + tw > w - 8) left = Math.max(8, x - tw - 14);
      const top = Math.max(8, Math.min(padT + 14, h - th - 8));
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    }
  };

  const onLeave = () => {
    if (isDragging) {
      isDragging = false;
      dragStartIdx = -1;
    }
    ctx.putImageData(baseImage, 0, 0);
    if (tooltipEl) tooltipEl.classList.add("hidden");
  };

  canvas.style.cursor = config.onBrushZoom ? "crosshair" : "default";
  canvas.onmousedown = onDown;
  canvas.onmouseup = onUp;
  canvas.onmousemove = onMove;
  canvas.onmouseleave = onLeave;
  canvas.ontouchmove = onMove;
  canvas.ontouchend = onLeave;
  canvas.ondblclick = () => {
    if (config.onResetZoom) config.onResetZoom();
  };

  return { padL, padR, padT, padB, plotW, plotH, w, h };
}

/**
 * Draw 4-quadrant Macro Cycle Clock 2.0 with theme-aware quadrant washes & progressive trail opacity.
 */
export function renderCycleClockChart(canvas, tooltipEl, trails, mode = "both", options = {}) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const borderStrongCol = cssVar("--mv-border-strong", "#86837a");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const stepCount = Number.isFinite(options.stepCount) ? options.stepCount : null;

  ctx.clearRect(0, 0, w, h);

  const pad = w < 440 ? 28 : 34;
  const plotW = w - pad * 2;
  const plotH = h - pad * 2;
  const cx = pad + plotW / 2;
  const cy = pad + plotH / 2;
  const maxRange = 2.0;

  const toPx = (x, y) => ({
    px: cx + (Math.max(-maxRange, Math.min(maxRange, x)) / maxRange) * (plotW / 2),
    py: cy - (Math.max(-maxRange, Math.min(maxRange, y)) / maxRange) * (plotH / 2),
  });

  const quads = [
    { x: cx, y: pad, w: plotW / 2, h: plotH / 2, fill: cssVar("--mv-quad-1", "rgba(184, 51, 46, 0.048)"), label: "第一象限 (X≥0, Y≥0)", lx: pad + plotW - 8, ly: pad + 14, align: "right" },
    { x: pad, y: pad, w: plotW / 2, h: plotH / 2, fill: cssVar("--mv-quad-2", "rgba(168, 98, 10, 0.048)"), label: "第二象限 (X<0, Y≥0)", lx: pad + 8, ly: pad + 14, align: "left" },
    { x: pad, y: cy, w: plotW / 2, h: plotH / 2, fill: cssVar("--mv-quad-3", "rgba(27, 77, 137, 0.048)"), label: "第三象限 (X<0, Y<0)", lx: pad + 8, ly: pad + plotH - 10, align: "left" },
    { x: cx, y: cy, w: plotW / 2, h: plotH / 2, fill: cssVar("--mv-quad-4", "rgba(14, 116, 104, 0.048)"), label: "第四象限 (X≥0, Y<0)", lx: pad + plotW - 8, ly: pad + plotH - 10, align: "right" },
  ];

  ctx.font = `600 11px ${FONT_SANS}`;
  for (const q of quads) {
    ctx.fillStyle = q.fill;
    ctx.fillRect(q.x, q.y, q.w, q.h);
    ctx.fillStyle = textMuted;
    ctx.textAlign = q.align;
    ctx.textBaseline = "middle";
    ctx.fillText(q.label, q.lx, q.ly);
  }

  // Subtle ±1.0σ inner architectural grid
  ctx.save();
  ctx.strokeStyle = gridCol;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  for (const unit of [-1, 1]) {
    const gx = cx + (unit / maxRange) * (plotW / 2);
    const gy = cy - (unit / maxRange) * (plotH / 2);
    ctx.beginPath();
    ctx.moveTo(gx, pad);
    ctx.lineTo(gx, pad + plotH);
    ctx.moveTo(pad, gy);
    ctx.lineTo(pad + plotW, gy);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1.15;
  ctx.strokeRect(pad, pad, plotW, plotH);

  ctx.strokeStyle = borderStrongCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, cy);
  ctx.lineTo(pad + plotW, cy);
  ctx.moveTo(cx, pad);
  ctx.lineTo(cx, pad + plotH);
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = `11px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("增长代理指标标准化值 (X) →", cx, pad + plotH + 8);
  ctx.save();
  ctx.translate(12, cy);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = "middle";
  ctx.fillText("通胀指标标准化值 (Y) ↑", 0, 0);
  ctx.restore();

  const activeList = [];
  if ((mode === "both" || mode === "cn") && trails.cn?.length) {
    activeList.push(stepCount ? trails.cn.slice(0, Math.max(1, stepCount)) : trails.cn);
  }
  if ((mode === "both" || mode === "us") && trails.us?.length) {
    activeList.push(stepCount ? trails.us.slice(0, Math.max(1, stepCount)) : trails.us);
  }

  const hitNodes = [];
  const endLabels = [];

  for (const trail of activeList) {
    const color = cssVar(trail[0].colorVar, "#1b4d89");
    const pts = trail.map((node) => ({ ...node, ...toPx(node.x, node.y) }));
    const n = pts.length;

    for (let i = 1; i < n; i++) {
      const progress = i / Math.max(1, n - 1);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.25 + 0.75 * progress;
      ctx.lineWidth = 1.4 + 1.25 * progress;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].px, pts[i - 1].py);
      ctx.lineTo(pts[i].px, pts[i].py);
      ctx.stroke();
      ctx.restore();
    }

    pts.forEach((p, idx) => {
      const isLast = idx === n - 1;
      const progress = (idx + 1) / Math.max(1, n);
      const r = isLast ? 6.2 : n > 16 ? 2.5 : 3.3;

      if (isLast) {
        ctx.beginPath();
        ctx.arc(p.px, p.py, 11.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.2;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.globalAlpha = isLast ? 1 : 0.35 + 0.65 * progress;
      ctx.beginPath();
      ctx.arc(p.px, p.py, r, 0, Math.PI * 2);
      ctx.fillStyle = isLast ? color : surfaceCol;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = isLast ? 2 : 1.5;
      ctx.stroke();
      ctx.restore();

      if (idx === 0 && n >= 2) {
        const align = p.px > cx ? "left" : "right";
        const offsetX = align === "left" ? 12 : -12;
        const offsetY = p.py > cy ? 13 : -13;
        drawPillLabel(
          ctx,
          `${p.country}起 ${p.shortQ}`,
          p.px + offsetX,
          Math.max(pad + 26, Math.min(pad + plotH - 26, p.py + offsetY)),
          surfaceCol,
          borderCol,
          textMuted,
          align,
          10
        );
      }
      if (isLast) {
        endLabels.push({ p, color });
      }
      hitNodes.push({ ...p, color });
    });
  }

  if (endLabels.length === 2) {
    const [a, b] = endLabels;
    const close = Math.hypot(a.p.px - b.p.px, a.p.py - b.p.py) < 70;
    const ay = close ? a.p.py - 18 : a.p.py - 14;
    const by = close ? b.p.py + 18 : b.p.py - 14;
    const aAlign = a.p.px > pad + plotW - 95 ? "right" : "left";
    const bAlign = b.p.px > pad + plotW - 95 ? "right" : "left";
    drawPillLabel(ctx, `${a.p.country} ${a.p.shortQ}`, aAlign === "right" ? a.p.px - 10 : a.p.px + 10, Math.max(pad + 24, Math.min(pad + plotH - 24, ay)), surfaceCol, a.color, textCol, aAlign);
    drawPillLabel(ctx, `${b.p.country} ${b.p.shortQ}`, bAlign === "right" ? b.p.px - 10 : b.p.px + 10, Math.max(pad + 24, Math.min(pad + plotH - 24, by)), surfaceCol, b.color, textCol, bAlign);
  } else if (endLabels.length === 1) {
    const a = endLabels[0];
    const align = a.p.px > pad + plotW - 95 ? "right" : "left";
    drawPillLabel(ctx, `${a.p.country} ${a.p.shortQ}`, align === "right" ? a.p.px - 10 : a.p.px + 10, Math.max(pad + 24, Math.min(pad + plotH - 24, a.p.py - 14)), surfaceCol, a.color, textCol, align);
  }

  const onMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = null;
    let bestD = 22;
    for (const node of hitNodes) {
      const d = Math.hypot(node.px - mx, node.py - my);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    if (!best) {
      if (tooltipEl) tooltipEl.classList.add("hidden");
      return;
    }
    const growthLbl = best.country === "中国" ? "制造业 PMI 季均" : "美国失业率季均";
    const cpiLbl = best.country === "中国" ? "中国 CPI 同比" : "美国 CPI 同比";
    tooltipEl.innerHTML =
      `<div class="mv-tooltip-date"><i class="mv-legend-dot" style="background:${best.color}"></i>${best.country} · ${best.quarter}</div>` +
      `<div class="mv-tooltip-row"><span>${growthLbl}</span><strong class="num">${best.rawX}${best.country === "中国" ? " 点" : "%"}</strong></div>` +
      `<div class="mv-tooltip-row"><span>${cpiLbl}</span><strong class="num">${best.rawY}%</strong></div>` +
      `<div class="mv-tooltip-row"><span>标准化坐标</span><strong class="num">X = ${best.x}, Y = ${best.y}</strong></div>` +
      `<div class="mv-tooltip-row"><span>象限位置</span><strong>${best.quadrant.label}</strong></div>`;
    tooltipEl.classList.remove("hidden");
    const tw = tooltipEl.offsetWidth || 210;
    let left = best.px + 12;
    if (left + tw > w - 8) left = Math.max(8, best.px - tw - 12);
    const top = Math.max(8, Math.min(best.py - 20, h - 110));
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  };

  canvas.onmousemove = onMove;
  canvas.onmouseleave = () => tooltipEl && tooltipEl.classList.add("hidden");
}

/**
 * Export chart Canvas as a crisp 2x Retina Swiss research card PNG.
 */
export function exportCanvasPng(canvas, filename, titleOrOpts = "", watermarkText = "MacroView Next") {
  const opts =
    typeof titleOrOpts === "object" && titleOrOpts !== null
      ? titleOrOpts
      : { title: titleOrOpts, subtitle: "", legendItems: [], watermark: watermarkText };

  const padX = 36;
  const topBarH = 6;
  const titleH = opts.title ? 44 : 16;
  const subH = opts.subtitle ? 26 : 0;
  const legendH = opts.legendItems?.length ? 36 : 0;
  const topH = topBarH + titleH + subH + legendH + 20;
  const footH = 44;

  const out = document.createElement("canvas");
  out.width = canvas.width + padX * 2;
  out.height = canvas.height + topH + footH;
  const ctx = out.getContext("2d");

  ctx.fillStyle = cssVar("--mv-surface", "#ffffff");
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = cssVar("--mv-brand", "#1b4d89");
  ctx.fillRect(0, 0, out.width, topBarH);

  let curY = topBarH + 20;
  if (opts.title) {
    ctx.fillStyle = cssVar("--mv-text", "#141619");
    ctx.font = `700 28px ${FONT_SANS}`;
    ctx.textBaseline = "top";
    ctx.fillText(opts.title, padX, curY);
    curY += titleH;
  }
  if (opts.subtitle) {
    ctx.fillStyle = cssVar("--mv-text-muted", "#616670");
    ctx.font = `500 19px ${FONT_SANS}`;
    ctx.textBaseline = "top";
    ctx.fillText(opts.subtitle, padX, curY);
    curY += subH;
  }
  if (opts.legendItems?.length) {
    let lx = padX;
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.textBaseline = "middle";
    const ly = curY + 14;
    for (const item of opts.legendItems) {
      ctx.fillStyle = item.color || cssVar("--mv-brand", "#1b4d89");
      ctx.fillRect(lx, ly - 6, 12, 12);
      lx += 18;
      ctx.fillStyle = cssVar("--mv-text", "#141619");
      ctx.fillText(item.label, lx, ly);
      lx += ctx.measureText(item.label).width + 24;
    }
  }

  ctx.drawImage(canvas, padX, topH);

  ctx.strokeStyle = cssVar("--mv-border", "#dfddd5");
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, out.height - footH);
  ctx.lineTo(out.width - padX, out.height - footH);
  ctx.stroke();

  ctx.fillStyle = cssVar("--mv-text-muted", "#616670");
  ctx.font = `500 17px ${FONT_SANS}`;
  ctx.textBaseline = "middle";
  ctx.fillText(opts.watermark || "MacroView Next", padX, out.height - footH / 2);

  const link = document.createElement("a");
  link.download = filename;
  link.href = out.toDataURL("image/png");
  link.click();
}

/**
 * Interactive -12M to +12M Lead-Lag Cross-Correlation Bar Chart.
 */
export function renderLeadLagBarChart(canvas, tooltipEl, scanResult, selectedLag, onSelectLag) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const lags = scanResult?.lags || [];
  const bestLag = scanResult?.best?.lag;
  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const brandCol = cssVar("--mv-brand", "#1b4d89");
  const posCol = cssVar("--mv-series-2", "#b8332e");
  const negCol = cssVar("--mv-series-1", "#1b4d89");
  const warnCol = cssVar("--mv-accent-gold", "#a8620a");

  ctx.clearRect(0, 0, w, h);
  if (!lags.length) return;

  const padL = 44;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);
  const yOf = (r) => padT + plotH / 2 - (r * plotH) / 2;
  const zeroY = yOf(0);

  ctx.font = `10.5px ${FONT_MONO}`;
  for (const val of [-1, -0.5, 0, 0.5, 1]) {
    const y = yOf(val);
    ctx.strokeStyle = val === 0 ? textMuted : gridCol;
    ctx.lineWidth = val === 0 ? 1.15 : 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1), padL - 6, y);
  }

  const step = plotW / lags.length;
  const barW = Math.max(6, step * 0.68);
  const hitBoxes = [];

  lags.forEach((item, idx) => {
    const cx = padL + (idx + 0.5) * step;
    const x = cx - barW / 2;
    const isZero = item.lag === 0;
    const isBest = item.lag === bestLag && item.r !== null;
    const isSelected = item.lag === selectedLag;

    if (isZero) {
      ctx.save();
      ctx.strokeStyle = textMuted;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
      ctx.restore();
    }

    if (item.r !== null) {
      const y = yOf(item.r);
      const top = Math.min(y, zeroY);
      const bh = Math.max(2, Math.abs(y - zeroY));
      ctx.fillStyle = isBest ? warnCol : item.r >= 0 ? posCol : negCol;
      ctx.globalAlpha = isSelected ? 1 : isBest ? 0.95 : 0.74;
      ctx.beginPath();
      ctx.roundRect(x, top, barW, bh, 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      if (isSelected) {
        ctx.strokeStyle = brandCol;
        ctx.lineWidth = 1.8;
        ctx.strokeRect(x - 1, top - 1, barW + 2, bh + 2);
      }
      if (isBest) {
        ctx.fillStyle = textCol;
        ctx.font = `700 10px ${FONT_MONO}`;
        ctx.textAlign = "center";
        ctx.textBaseline = item.r >= 0 ? "bottom" : "top";
        ctx.fillText(item.r > 0 ? `+${item.r.toFixed(2)}` : item.r.toFixed(2), cx, item.r >= 0 ? top - 3 : top + bh + 3);
      }
    }

    if (item.lag % 3 === 0) {
      ctx.fillStyle = isZero ? textCol : textMuted;
      ctx.font = `${isZero ? "700" : "500"} 10.5px ${FONT_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const lbl = item.lag > 0 ? `+${item.lag}M` : `${item.lag}M`;
      ctx.fillText(lbl, cx, padT + plotH + 8);
    }

    hitBoxes.push({ x: cx - step / 2, w: step, item, cx });
  });

  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const hit = hitBoxes.find((b) => mx >= b.x && mx <= b.x + b.w);
    if (!hit) {
      if (tooltipEl) tooltipEl.classList.add("hidden");
      return;
    }
    const { lag, r, n } = hit.item;
    const dir = lag > 0 ? `指标 A 领先指标 B ${lag} 个月` : lag < 0 ? `指标 B 领先指标 A ${Math.abs(lag)} 个月` : "同期（无滞后）";
    tooltipEl.innerHTML =
      `<div class="mv-tooltip-date">滞后 ${lag > 0 ? `+${lag}` : lag} 个月</div>` +
      `<div class="mv-muted" style="margin-bottom:4px">${dir}</div>` +
      `<div class="mv-tooltip-row"><span>相关系数 r</span><strong class="num">${r !== null ? (r > 0 ? `+${r.toFixed(3)}` : r.toFixed(3)) : "样本不足"}</strong></div>` +
      `<div class="mv-tooltip-row"><span>有效月数 n</span><strong class="num">${n}</strong></div>` +
      `<div class="mv-muted" style="margin-top:4px">点击该柱按此月数平移下方曲线</div>`;
    tooltipEl.classList.remove("hidden");
    let left = hit.cx + 12;
    if (left + 210 > w) left = Math.max(8, hit.cx - 210);
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `18px`;
  };
  canvas.onmouseleave = () => tooltipEl && tooltipEl.classList.add("hidden");
  canvas.onclick = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const hit = hitBoxes.find((b) => mx >= b.x && mx <= b.x + b.w);
    if (hit && onSelectLag) onSelectLag(hit.item.lag);
  };
}

/**
 * Render T+0..T+12M Historical Analog Paths + Dashed Historical Mean Curve.
 */
export function renderAnalogPathsChart(canvas, tooltipEl, config) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const horizon = config.horizon || 12;
  const paths = config.paths || [];
  const unit = config.unit || "%";
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const borderStrongCol = cssVar("--mv-border-strong", "#86837a");

  ctx.clearRect(0, 0, w, h);
  const allVals = paths.flatMap((p) => p.values).filter((v) => v !== null && Number.isFinite(v));
  allVals.push(0);
  const bounds = niceBounds(allVals, true);

  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 32;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);
  const xOf = (m) => padL + (m / horizon) * plotW;
  const yOf = (v) => padT + plotH - ((v - bounds.min) / (bounds.max - bounds.min)) * plotH;

  ctx.font = `10.5px ${FONT_MONO}`;
  for (let i = 0; i <= 4; i++) {
    const v = bounds.min + ((bounds.max - bounds.min) * i) / 4;
    const y = yOf(v);
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${v > 0 ? "+" : ""}${formatNum(v, 1)}`, padL - 6, y);
  }

  const y0 = yOf(0);
  ctx.save();
  ctx.strokeStyle = textMuted;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, y0);
  ctx.lineTo(padL + plotW, y0);
  ctx.stroke();
  ctx.restore();

  for (let m = 0; m <= horizon; m += 2) {
    ctx.fillStyle = textMuted;
    ctx.textAlign = m === 0 ? "left" : m === horizon ? "right" : "center";
    ctx.textBaseline = "top";
    ctx.fillText(m === 0 ? "T+0" : `T+${m}M`, xOf(m), padT + plotH + 8);
  }

  for (const p of paths) {
    ctx.save();
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.dashed ? 2.6 : 2.05;
    if (p.dashed) ctx.setLineDash([6, 4]);
    ctx.lineJoin = "round";
    ctx.beginPath();
    let started = false;
    for (let m = 0; m <= horizon; m++) {
      const v = p.values[m];
      if (v === null || !Number.isFinite(v)) { started = false; continue; }
      if (!started) { ctx.moveTo(xOf(m), yOf(v)); started = true; }
      else ctx.lineTo(xOf(m), yOf(v));
    }
    ctx.stroke();
    ctx.restore();
  }

  const baseImg = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    if (mx < padL - 6 || mx > padL + plotW + 6) { tooltipEl?.classList.add("hidden"); ctx.putImageData(baseImg, 0, 0); return; }
    const m = Math.max(0, Math.min(horizon, Math.round(((mx - padL) / plotW) * horizon)));
    ctx.putImageData(baseImg, 0, 0);
    const x = xOf(m);
    ctx.save();
    ctx.strokeStyle = borderStrongCol;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
    ctx.restore();

    const rows = paths.map((p) => {
      const v = p.values[m];
      if (v !== null && Number.isFinite(v)) {
        ctx.beginPath(); ctx.arc(x, yOf(v), 4, 0, Math.PI * 2); ctx.fillStyle = p.color; ctx.fill();
        ctx.strokeStyle = surfaceCol; ctx.lineWidth = 1.6; ctx.stroke();
      }
      return `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${p.color}"></i>${p.name}</span><strong class="num">${v !== null && Number.isFinite(v) ? `${v > 0 ? "+" : ""}${formatNum(v, 2)} ${unit}` : "—"}</strong></div>`;
    });
    if (tooltipEl) {
      tooltipEl.innerHTML = `<div class="mv-tooltip-date">锚点后 ${m === 0 ? "当月 (T+0)" : `第 ${m} 个月 (T+${m}M)`}</div>${rows.join("")}`;
      tooltipEl.classList.remove("hidden");
      let left = x + 12;
      if (left + 210 > w) left = Math.max(8, x - 210);
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `16px`;
    }
  };
  canvas.onmouseleave = () => { ctx.putImageData(baseImg, 0, 0); tooltipEl?.classList.add("hidden"); };
}

/**
 * Render Sovereign & Credit Yield Curve Snapshot across tenor nodes.
 */
export function renderYieldCurveChart(canvas, tooltipEl, config) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const tenors = config.tenors || ["隔夜利率", "2年期", "10年期", "30年期"];
  const curves = config.curves || [];
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const borderStrongCol = cssVar("--mv-border-strong", "#86837a");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");

  ctx.clearRect(0, 0, w, h);
  const allVals = curves.flatMap((c) => c.values).filter((v) => v !== null && Number.isFinite(v));
  const bounds = niceBounds(allVals, false);

  const padL = 48;
  const padR = 28;
  const padT = 18;
  const padB = 32;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);
  const xOf = (idx) => padL + (idx / Math.max(1, tenors.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - bounds.min) / (bounds.max - bounds.min)) * plotH;

  ctx.font = `10.5px ${FONT_MONO}`;
  for (let i = 0; i <= 4; i++) {
    const v = bounds.min + ((bounds.max - bounds.min) * i) / 4;
    const y = yOf(v);
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textMuted; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    ctx.fillText(`${v.toFixed(2)}%`, padL - 6, y);
  }
  ctx.font = `10.5px ${FONT_SANS}`;
  tenors.forEach((lbl, idx) => {
    const x = xOf(idx);
    ctx.strokeStyle = gridCol;
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = idx === 0 ? "left" : idx === tenors.length - 1 ? "right" : "center";
    ctx.textBaseline = "top";
    ctx.fillText(lbl, x, padT + plotH + 8);
  });

  for (const curve of curves) {
    ctx.save();
    ctx.strokeStyle = curve.color;
    ctx.lineWidth = curve.dash ? 1.75 : (curve.primary ? 2.6 : 2.15);
    if (curve.dash) ctx.setLineDash(curve.dash);
    ctx.lineJoin = "round";
    ctx.beginPath();
    let started = false;
    curve.values.forEach((v, idx) => {
      if (v === null || !Number.isFinite(v)) { started = false; return; }
      if (!started) { ctx.moveTo(xOf(idx), yOf(v)); started = true; }
      else ctx.lineTo(xOf(idx), yOf(v));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    curve.values.forEach((v, idx) => {
      if (v === null || !Number.isFinite(v)) return;
      ctx.beginPath();
      ctx.arc(xOf(idx), yOf(v), curve.dash ? 3.2 : 4.2, 0, Math.PI * 2);
      ctx.fillStyle = curve.dash ? surfaceCol : curve.color;
      ctx.fill();
      ctx.strokeStyle = curve.dash ? curve.color : surfaceCol;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });
    ctx.restore();
  }

  const baseImg = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    if (mx < padL - 10 || mx > padL + plotW + 10) {
      ctx.putImageData(baseImg, 0, 0);
      tooltipEl?.classList.add("hidden");
      return;
    }
    const idx = Math.max(0, Math.min(tenors.length - 1, Math.round(((mx - padL) / plotW) * (tenors.length - 1))));
    const x = xOf(idx);
    ctx.putImageData(baseImg, 0, 0);
    ctx.save();
    ctx.strokeStyle = borderStrongCol;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.restore();

    const rows = curves.map((c) => {
      const v = c.values[idx];
      return `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${c.color}"></i>${c.name}</span><strong class="num">${v !== null && Number.isFinite(v) ? `${v.toFixed(2)}%` : "—"}</strong></div>`;
    });
    if (tooltipEl) {
      tooltipEl.innerHTML = `<div class="mv-tooltip-date">期限节点：${tenors[idx]}</div>${rows.join("")}`;
      tooltipEl.classList.remove("hidden");
      let left = x + 12;
      if (left + 220 > w) left = Math.max(8, x - 220);
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `16px`;
    }
  };
  canvas.onmouseleave = () => {
    ctx.putImageData(baseImg, 0, 0);
    tooltipEl?.classList.add("hidden");
  };
}
