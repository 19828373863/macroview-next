/**
 * MacroView Next High-DPI Canvas Chart Engine v2.0 (TradingView / FT Grade):
 * - True UTC timestamp X-axis time series (single / dual / multi-series up to 4)
 * - Automatic 16% -> 0% vertical gradient area fill on primary line series
 * - TradingView-style trailing glow dot + right-axis colored current-value tag
 * - Auto peak/trough extrema micro-annotations with smart edge/tag collision avoidance
 * - Optional MA moving average overlay & ±1σ / ±2σ mean-reversion statistical bands
 * - Glassmorphic crosshair tooltip with period delta & window Z-Score
 * - Mouse drag-to-brush zoom (onBrushZoom) & double-click reset (onResetZoom)
 * - 4-quadrant Macro Cycle Clock 2.0 with progressive trail opacity & animation playback
 * - 2x Retina research card PNG export with title, subtitle, legend & attribution
 */
import { formatNum, parseIsoDate } from "./analytics.js";

export function cssVar(name, fallback = "#64748b") {
  const el = document.getElementById("app") || document.documentElement;
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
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
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  const tw = ctx.measureText(text).width;
  const padX = 6;
  const pillW = tw + padX * 2;
  const pillH = fontSize + 8;
  let rx = x;
  if (align === "right") rx = x - pillW;
  else if (align === "center") rx = x - pillW / 2;
  const ry = y - pillH / 2;

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(rx, ry, pillW, pillH, 5);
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
  ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
  const tw = ctx.measureText(text).width;
  const pillW = Math.min(maxW - 2, Math.max(40, tw + 10));
  const pillH = 19;
  const ry = y - pillH / 2;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(xStart + 2, ry, pillW, pillH, 4);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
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

  const textCol = cssVar("--mv-text", "#0f172a");
  const textMuted = cssVar("--mv-text-muted", "#64748b");
  const gridColor = cssVar("--mv-grid", "rgba(148,163,184,0.22)");
  const recColor = cssVar("--mv-recession", "rgba(148,163,184,0.2)");
  const borderCol = cssVar("--mv-border", "#e2e8f0");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const warnCol = cssVar("--mv-warn", "#b45309");
  const brandCol = cssVar("--mv-brand", "#0f172a");

  ctx.clearRect(0, 0, w, h);

  if (!dates.length || !seriesList.length) {
    ctx.fillStyle = textMuted;
    ctx.font = "13px sans-serif";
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
  const xOfTs = (ts) => padL + ((ts - minTs) / spanTs) * plotW;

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
  const leftScale = niceBounds(leftVals, leftHasBar);
  const rightScale = hasRightAxis ? niceBounds(rightSeries.flatMap((s) => s.values), false) : null;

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
    ctx.fillStyle = "rgba(100, 116, 139, 0.07)";
    ctx.fillRect(padL, yU2, plotW, Math.max(0, yL2 - yU2));
    ctx.fillStyle = "rgba(100, 116, 139, 0.12)";
    ctx.fillRect(padL, yU1, plotW, Math.max(0, yL1 - yU1));

    ctx.strokeStyle = textMuted;
    ctx.globalAlpha = 0.7;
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

    ctx.globalAlpha = 0.92;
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

  // Pre-compute TradingView right-axis price pill positions BEFORE drawing Y-axis ticks so ticks can avoid collision (<18px)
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
      const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#c2410c");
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

  // 2) Horizontal Grid + Y-axis labels (skip right-axis tick text within 18px of any right-axis price pill)
  const ticks = 5;
  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.lineWidth = 1;
  for (let i = 0; i <= ticks; i++) {
    const ratio = i / ticks;
    const y = padT + plotH - ratio * plotH;
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();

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
  ctx.textBaseline = "top";
  for (let i = 0; i <= xTicks; i++) {
    const ts = minTs + (spanTs * i) / xTicks;
    const x = xOfTs(ts);
    const dt = new Date(ts);
    const lbl = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    ctx.textAlign = i === 0 ? "left" : i === xTicks ? "right" : "center";
    ctx.fillText(lbl, x, padT + plotH + 8);
  }

  // 4) Reference Lines
  for (const ref of config.refLines || []) {
    if (!Number.isFinite(ref.value)) continue;
    const y = yLeft(ref.value);
    if (y < padT || y > padT + plotH) continue;
    const refCol = cssVar(ref.colorVar || "--mv-text-muted", "#94a3b8");
    ctx.save();
    ctx.strokeStyle = refCol;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    if (ref.label) {
      ctx.globalAlpha = 0.94;
      drawPillLabel(ctx, ref.label, padL + 6, Math.max(padT + 11, y - 12), surfaceCol, refCol, refCol, "left");
    }
    ctx.restore();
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
    ctx.lineWidth = 1.3;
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

  // 6) Plot Series (line / area / bar) with automatic 16% -> 0% soft gradient fill on primary line
  seriesList.forEach((s, sIdx) => {
    const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#c2410c");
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
        ctx.globalAlpha = 0.84;
        ctx.fillRect(x, Math.min(y, zeroY), barW, Math.max(1, Math.abs(y - zeroY)));
      }
      ctx.globalAlpha = 1;
    } else {
      const shouldFill = s.type === "area" || (sIdx === 0 && seriesList.length <= 2 && s.fill !== false);
      if (shouldFill) {
        const baseY = padT + plotH;
        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.save();
        ctx.globalAlpha = s.type === "area" ? 0.22 : 0.15;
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
      ctx.lineWidth = sIdx === 0 ? 2.2 : 1.9;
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
    ctx.lineWidth = 1.75;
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

  // 7) Trailing Glow Dot + TradingView Right-Axis Colored Price Tag (using pre-computed collision-free Y)
  for (const tag of priceTagItems) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(tag.lx, tag.ly, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = tag.color;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(tag.lx, tag.ly, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = tag.color;
    ctx.fill();
    ctx.strokeStyle = surfaceCol;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    drawRightPriceTag(ctx, tag.valTxt, padL + plotW, tag.tagY, tag.color, padR);
  }

  // 8) Auto Peak/Trough Extrema Annotations (when showExtrema: true)
  if (config.showExtrema && seriesList[0]) {
    const s0 = seriesList[0];
    const color0 = s0.color || cssVar(s0.colorVar || "--mv-series-1", "#c2410c");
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
    const clampedX = Math.max(padL, Math.min(padL + plotW, mx));
    const targetTs = minTs + ((clampedX - padL) / plotW) * spanTs;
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
      ctx.globalAlpha = 0.75;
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
    ctx.strokeStyle = borderCol;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.restore();

    const rowsHtml = [];
    seriesList.forEach((s, sIdx) => {
      const v = s.values[idx];
      const color = s.color || cssVar(s.colorVar || "--mv-series-1", "#c2410c");
      let deltaTag = "";
      if (v !== null && Number.isFinite(v)) {
        const y = s.axis === "right" ? yRight(v) : yLeft(v);
        ctx.beginPath();
        ctx.arc(x, y, 4.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = surfaceCol;
        ctx.lineWidth = 1.8;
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
        ? `<div class="mv-muted" style="font-size:10px;margin-top:4px;opacity:0.8">拖拽框选局部放大 · 双击还原</div>`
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
 * Draw 4-quadrant Macro Cycle Clock 2.0 with progressive trail opacity & animation playback.
 */
export function renderCycleClockChart(canvas, tooltipEl, trails, mode = "both", options = {}) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const textCol = cssVar("--mv-text", "#0f172a");
  const textMuted = cssVar("--mv-text-muted", "#64748b");
  const borderCol = cssVar("--mv-border", "#e2e8f0");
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
    { x: cx, y: pad, w: plotW / 2, h: plotH / 2, fill: "rgba(194, 65, 12, 0.05)", label: "第一象限 (X≥0, Y≥0)", lx: pad + plotW - 8, ly: pad + 14, align: "right" },
    { x: pad, y: pad, w: plotW / 2, h: plotH / 2, fill: "rgba(180, 83, 9, 0.05)", label: "第二象限 (X<0, Y≥0)", lx: pad + 8, ly: pad + 14, align: "left" },
    { x: pad, y: cy, w: plotW / 2, h: plotH / 2, fill: "rgba(29, 78, 216, 0.05)", label: "第三象限 (X<0, Y<0)", lx: pad + 8, ly: pad + plotH - 10, align: "left" },
    { x: cx, y: cy, w: plotW / 2, h: plotH / 2, fill: "rgba(15, 118, 110, 0.05)", label: "第四象限 (X≥0, Y<0)", lx: pad + plotW - 8, ly: pad + plotH - 10, align: "right" },
  ];

  ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, sans-serif";
  for (const q of quads) {
    ctx.fillStyle = q.fill;
    ctx.fillRect(q.x, q.y, q.w, q.h);
    ctx.fillStyle = textMuted;
    ctx.textAlign = q.align;
    ctx.textBaseline = "middle";
    ctx.fillText(q.label, q.lx, q.ly);
  }

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(pad, pad, plotW, plotH);
  ctx.beginPath();
  ctx.moveTo(pad, cy);
  ctx.lineTo(pad + plotW, cy);
  ctx.moveTo(cx, pad);
  ctx.lineTo(cx, pad + plotH);
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = "11px sans-serif";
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
    const color = cssVar(trail[0].colorVar, "#c2410c");
    const pts = trail.map((node) => ({ ...node, ...toPx(node.x, node.y) }));
    const n = pts.length;

    // Progressive comet-tail segments (older quarters softer, recent quarters vivid)
    for (let i = 1; i < n; i++) {
      const progress = i / Math.max(1, n - 1);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.25 + 0.75 * progress;
      ctx.lineWidth = 1.4 + 1.3 * progress;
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
      const r = isLast ? 6.5 : n > 16 ? 2.5 : 3.4;

      if (isLast) {
        ctx.beginPath();
        ctx.arc(p.px, p.py, 12, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.22;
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
 * Export chart Canvas as a crisp 2x Retina research card PNG.
 */
export function exportCanvasPng(canvas, filename, titleOrOpts = "", watermarkText = "MacroView Next") {
  const opts =
    typeof titleOrOpts === "object" && titleOrOpts !== null
      ? titleOrOpts
      : { title: titleOrOpts, subtitle: "", legendItems: [], watermark: watermarkText };

  const padX = 36;
  const titleH = opts.title ? 44 : 16;
  const subH = opts.subtitle ? 26 : 0;
  const legendH = opts.legendItems?.length ? 36 : 0;
  const topH = titleH + subH + legendH + 16;
  const footH = 44;

  const out = document.createElement("canvas");
  out.width = canvas.width + padX * 2;
  out.height = canvas.height + topH + footH;
  const ctx = out.getContext("2d");

  ctx.fillStyle = cssVar("--mv-surface", "#ffffff");
  ctx.fillRect(0, 0, out.width, out.height);

  let curY = 24;
  if (opts.title) {
    ctx.fillStyle = cssVar("--mv-text", "#0f172a");
    ctx.font = "700 30px Georgia, 'Songti SC', serif";
    ctx.textBaseline = "top";
    ctx.fillText(opts.title, padX, curY);
    curY += titleH;
  }
  if (opts.subtitle) {
    ctx.fillStyle = cssVar("--mv-text-muted", "#64748b");
    ctx.font = "500 20px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(opts.subtitle, padX, curY);
    curY += subH;
  }
  if (opts.legendItems?.length) {
    let lx = padX;
    ctx.font = "600 18px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "middle";
    const ly = curY + 14;
    for (const item of opts.legendItems) {
      ctx.fillStyle = item.color || "#1d4ed8";
      ctx.fillRect(lx, ly - 7, 14, 14);
      lx += 20;
      ctx.fillStyle = cssVar("--mv-text", "#0f172a");
      ctx.fillText(item.label, lx, ly);
      lx += ctx.measureText(item.label).width + 26;
    }
  }

  ctx.drawImage(canvas, padX, topH);

  ctx.strokeStyle = cssVar("--mv-border", "#e2e8f0");
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, out.height - footH);
  ctx.lineTo(out.width - padX, out.height - footH);
  ctx.stroke();

  ctx.fillStyle = cssVar("--mv-text-muted", "#64748b");
  ctx.font = "500 18px -apple-system, BlinkMacSystemFont, sans-serif";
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
  const textCol = cssVar("--mv-text", "#0f172a");
  const textMuted = cssVar("--mv-text-muted", "#64748b");
  const gridCol = cssVar("--mv-grid", "rgba(148,163,184,0.22)");
  const brandCol = cssVar("--mv-brand", "#0f172a");
  const posCol = cssVar("--mv-series-1", "#c2410c");
  const negCol = cssVar("--mv-series-2", "#1d4ed8");
  const warnCol = cssVar("--mv-warn", "#b45309");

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

  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
  for (const val of [-1, -0.5, 0, 0.5, 1]) {
    const y = yOf(val);
    ctx.strokeStyle = val === 0 ? textMuted : gridCol;
    ctx.lineWidth = val === 0 ? 1.2 : 1;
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
      ctx.globalAlpha = isSelected ? 1 : isBest ? 0.95 : 0.72;
      ctx.beginPath();
      ctx.roundRect(x, top, barW, bh, 3);
      ctx.fill();
      ctx.globalAlpha = 1;

      if (isSelected) {
        ctx.strokeStyle = brandCol;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1, top - 1, barW + 2, bh + 2);
      }
      if (isBest) {
        ctx.fillStyle = textCol;
        ctx.font = "700 10.5px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = item.r >= 0 ? "bottom" : "top";
        ctx.fillText(item.r > 0 ? `+${item.r.toFixed(2)}` : item.r.toFixed(2), cx, item.r >= 0 ? top - 3 : top + bh + 3);
      }
    }

    if (item.lag % 3 === 0) {
      ctx.fillStyle = isZero ? textCol : textMuted;
      ctx.font = isZero ? "700 11px sans-serif" : "10.5px sans-serif";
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
  const textMuted = cssVar("--mv-text-muted", "#64748b");
  const gridCol = cssVar("--mv-grid", "rgba(148,163,184,0.22)");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const borderCol = cssVar("--mv-border", "#e2e8f0");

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

  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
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
    ctx.lineWidth = p.dashed ? 2.8 : 2.1;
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
    ctx.strokeStyle = borderCol;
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
 * Render US & China Sovereign Yield Curve Snapshot across tenor nodes (O/N, 2Y, 10Y, 30Y).
 */
export function renderYieldCurveChart(canvas, tooltipEl, config) {
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const tenors = config.tenors || ["隔夜利率", "2年期", "10年期", "30年期"];
  const curves = config.curves || [];
  const textMuted = cssVar("--mv-text-muted", "#64748b");
  const gridCol = cssVar("--mv-grid", "rgba(148,163,184,0.22)");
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

  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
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
    ctx.lineWidth = curve.dash ? 1.8 : 2.6;
    if (curve.dash) ctx.setLineDash(curve.dash);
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
      ctx.arc(xOf(idx), yOf(v), curve.dash ? 3.5 : 5, 0, Math.PI * 2);
      ctx.fillStyle = curve.dash ? surfaceCol : curve.color;
      ctx.fill();
      ctx.strokeStyle = curve.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    ctx.restore();
  }

  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const idx = Math.max(0, Math.min(tenors.length - 1, Math.round(((mx - padL) / plotW) * (tenors.length - 1))));
    const rows = curves.map((c) => {
      const v = c.values[idx];
      return `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${c.color}"></i>${c.name}</span><strong class="num">${v !== null && Number.isFinite(v) ? `${v.toFixed(2)}%` : "—"}</strong></div>`;
    });
    if (tooltipEl) {
      tooltipEl.innerHTML = `<div class="mv-tooltip-date">期限节点：${tenors[idx]}</div>${rows.join("")}`;
      tooltipEl.classList.remove("hidden");
      let left = xOf(idx) + 12;
      if (left + 210 > w) left = Math.max(8, xOf(idx) - 210);
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `16px`;
    }
  };
  canvas.onmouseleave = () => tooltipEl?.classList.add("hidden");
}
