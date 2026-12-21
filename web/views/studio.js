/**
 * View 4: Chart Studio Pro — Publication-Grade Poster Exporter & C1 Multi-Series AST Formula Workshop
 * - Supports up to 4 raw macro series + up to 4 C1 AST formula tracks (2-5 variables A..E or direct indicator IDs)
 * - 16 verified institutional objective formula templates + statistical ±1σ/2σ band overlay + CSV & 2x Retina Poster export
 * - Backward-compatible shareable URL hash (?view=studio&cfg=...) & cloud/local saved presets
 */
import { computeRangeCutoff, computeStatsBands, formatNum, parseIsoDate } from "../analytics.js";
import { getSeriesPalette, renderTimeSeriesChart } from "../charts.js";
import {
  FORMULA_FUNCTIONS_DOC,
  FORMULA_LIBRARY,
  VAR_SLOTS,
  alignNamedSeriesMap,
  describeFormulaExpression,
  evaluateFormulaOnAligned,
  extractFormulaRefs,
  parseFormulaAst,
} from "../formula_engine.js";
import { icon } from "../icons.js";
import { bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { buildHierarchicalBuckets, store } from "../store.js";

const STUDIO_COLORS = ["#1e4b8f", "#c93d35", "#0e7c74", "#6545b5", "#c47412", "#13769d"];

const MAX_FORMULAS = 4;

const LEGACY_OP_TO_EXPR = {
  diff: "A - B",
  ratio: "A / B",
  pct_diff: "((A - B) / abs(B)) * 100",
  sum: "A + B",
  zscore: "zscore(A)",
  base100: "base100(A)",
};

const POSTER_THEMES = {
  ft: {
    key: "ft",
    label: "画廊瓷白刊物版",
    bg: "#f5f6f8",
    cardBg: "#ffffff",
    titleCol: "#111827",
    subCol: "#4b5563",
    accentCol: "#1e4b8f",
    borderCol: "#e3e6ed",
    kicker: "MACROVIEW NEXT · EDITORIAL MACRO BRIEF",
  },
  bloomberg: {
    key: "bloomberg",
    label: "黑曜石量化终端版",
    bg: "#090c10",
    cardBg: "#11161f",
    titleCol: "#f1f5f9",
    subCol: "#94a3b8",
    accentCol: "#63a2f2",
    borderCol: "#202938",
    kicker: "MACROVIEW NEXT · OBSIDIAN STUDIO",
  },
  print: {
    key: "print",
    label: "纯白数据研报版",
    bg: "#ffffff",
    cardBg: "#ffffff",
    titleCol: "#0f172a",
    subCol: "#475569",
    accentCol: "#1e4b8f",
    borderCol: "#cbd5e1",
    kicker: "MACROVIEW NEXT · DATA SHEET",
  },
};

const STUDIO_TEMPLATES = [
  {
    key: "cn_us_rates_fx",
    label: "中美利率与汇率共振",
    title: "中美 10 年期国债收益率与美元兑人民币共振周期",
    subtitle: "左轴：中美国债收益率 (%) · 右轴：美元兑人民币即期汇率",
    range: "5Y",
    items: [
      { id: "cn_10y_yield", axis: "left", type: "line", color: "#b8332e", visible: true },
      { id: "us_10y_yield", axis: "left", type: "line", color: "#1b4d89", visible: true },
      { id: "us_usdcny", axis: "right", type: "area", color: "#0e7468", visible: true },
    ],
  },
  {
    key: "cn_growth_inflation",
    label: "中国增长与通胀差值",
    title: "中国官方制造业 PMI 与 CPI / PPI 同比走势",
    subtitle: "左轴：CPI / PPI 同比 (%) · 右轴：官方制造业 PMI (点)",
    range: "5Y",
    items: [
      { id: "cn_cpi_yoy", axis: "left", type: "line", color: "#b8332e", visible: true },
      { id: "cn_ppi_yoy", axis: "left", type: "area", color: "#1b4d89", visible: true },
      { id: "cn_pmi_mfg", axis: "right", type: "line", color: "#5b4699", visible: true },
    ],
  },
  {
    key: "us_cycle_oil",
    label: "美国通胀、利率与油价周期",
    title: "美国 CPI 通胀、联邦基金利率与 WTI 原油周期",
    subtitle: "左轴：美国 CPI 与联邦基金利率 (%) · 右轴：WTI 原油 (美元/桶)",
    range: "10Y",
    items: [
      { id: "us_cpi_yoy", axis: "left", type: "line", color: "#b8332e", visible: true },
      { id: "us_fed_funds", axis: "left", type: "line", color: "#1b4d89", visible: true },
      { id: "us_wti_crude", axis: "right", type: "area", color: "#a8620a", visible: true },
    ],
  },
  {
    key: "g2_m2_liquidity",
    label: "中美 G2 M2 流动性对比",
    title: "中美 G2 广义货币供应量（M2 同比）流动性周期",
    subtitle: "左轴：中国 M2 同比 (%) · 右轴：美国 M2 同比 (%)",
    range: "10Y",
    items: [
      { id: "cn_m2_yoy", axis: "left", type: "line", color: "#b8332e", visible: true },
      { id: "us_m2_yoy", axis: "right", type: "area", color: "#1b4d89", visible: true },
    ],
  },
  {
    key: "tips_vs_sp500",
    label: "美债 TIPS 实际利率 vs 标普 500",
    title: "美国 10Y TIPS 实际利率与标普 500 走势对照",
    subtitle: "左轴：10Y TIPS 实际利率 (%) · 右轴：标普 500 指数 (点)",
    range: "5Y",
    items: [
      { id: "us_real_10y_tips", axis: "left", type: "line", color: "#1b4d89", visible: true },
      { id: "us_sp500", axis: "right", type: "area", color: "#0e7468", visible: true },
    ],
  },
];

const BUILTIN_EVENTS = [
  { id: "ev_lehman", date: "2008-09-15", label: "雷曼危机", enabled: false },
  { id: "ev_811", date: "2015-08-11", label: "811汇改", enabled: false },
  { id: "ev_covid", date: "2020-03-01", label: "全球疫情", enabled: true },
  { id: "ev_fed22", date: "2022-03-16", label: "美联储启动加息", enabled: true },
  { id: "ev_924", date: "2024-09-24", label: "924政策组合拳", enabled: true },
];

const FREQ_STALE_MS = { D: 12 * 86400000, W: 21 * 86400000, M: 46 * 86400000, Q: 125 * 86400000, Y: 400 * 86400000 };

function alignMultiSeries(loadedList, range) {
  const validList = loadedList.filter((x) => x.series?.points?.length);
  if (!validList.length) return { dates: [], timestamps: [], alignedValues: [] };

  const latestDate = validList.map((x) => x.series.points[x.series.points.length - 1][0]).sort().pop();
  const minDate = computeRangeCutoff(latestDate, range);

  const dateSet = new Set();
  for (const item of validList) {
    for (const [d] of item.series.points) {
      if (!minDate || d >= minDate) dateSet.add(d);
    }
  }
  const dates = [...dateSet].sort();
  const timestamps = dates.map(parseIsoDate);

  const alignedValues = loadedList.map((item) => {
    const pts = item.series?.points || [];
    if (!pts.length) return dates.map(() => null);
    const maxStale = FREQ_STALE_MS[item.series.freq || "M"] || FREQ_STALE_MS.M;
    const firstTs = parseIsoDate(pts[0][0]);
    const lastAllowed = parseIsoDate(pts[pts.length - 1][0]) + maxStale;
    const out = new Array(dates.length).fill(null);
    let idx = 0;
    let lastVal = null;
    for (let i = 0; i < dates.length; i++) {
      const ts = timestamps[i];
      if (ts < firstTs || ts > lastAllowed) continue;
      while (idx < pts.length && parseIsoDate(pts[idx][0]) <= ts) {
        lastVal = pts[idx][1];
        idx++;
      }
      out[i] = lastVal;
    }
    return out;
  });

  return { dates, timestamps, alignedValues };
}

function readFormulaValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Preserved backward-compatible helper for legacy unit callers.
 */
export function computeFormulaValues(op, valsA, valsB) {
  const a = Array.isArray(valsA) ? valsA : [];
  const b = Array.isArray(valsB) ? valsB : [];
  const out = new Array(a.length).fill(null);

  if (op === "zscore") {
    const sample = a.map(readFormulaValue).filter((v) => v !== null);
    if (!sample.length) return out;
    const mean = sample.reduce((sum, v) => sum + v, 0) / sample.length;
    const variance = sample.reduce((sum, v) => sum + (v - mean) ** 2, 0) / sample.length;
    const std = Math.sqrt(variance);
    if (!(std > 0)) return out;
    for (let i = 0; i < a.length; i++) {
      const v = readFormulaValue(a[i]);
      out[i] = v === null ? null : (v - mean) / std;
    }
    return out;
  }

  if (op === "base100") {
    let base = null;
    for (let i = 0; i < a.length; i++) {
      const v = readFormulaValue(a[i]);
      if (v !== null && v !== 0) {
        base = v;
        break;
      }
    }
    if (base === null) return out;
    for (let i = 0; i < a.length; i++) {
      const v = readFormulaValue(a[i]);
      out[i] = v === null ? null : (v / base) * 100;
    }
    return out;
  }

  for (let i = 0; i < a.length; i++) {
    const va = readFormulaValue(a[i]);
    const vb = readFormulaValue(b[i]);
    if (va === null || vb === null) continue;
    if (op === "diff") out[i] = va - vb;
    else if (op === "ratio") out[i] = vb !== 0 ? va / vb : null;
    else if (op === "pct_diff") out[i] = vb !== 0 ? ((va - vb) / Math.abs(vb)) * 100 : null;
    else if (op === "sum") out[i] = va + vb;
  }
  return out;
}

function escapeStudioHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeBindings(rawBindings) {
  const out = {};
  if (!rawBindings || typeof rawBindings !== "object") return out;
  for (const slot of VAR_SLOTS) {
    const v = String(rawBindings[slot] || "").trim();
    if (v) out[slot] = v;
  }
  return out;
}

/**
 * Normalize either legacy 8-element tuple [idA, op, idB, name, axis, type, vis, unit]
 * OR AST formula object { e/expr, b/bindings, n/name, a/axis, t/type, v/visible, u/unit, c/color }.
 */
function normalizeFormulaTrack(raw, idx) {
  const defaultColor = STUDIO_COLORS[(idx + 2) % STUDIO_COLORS.length];
  if (Array.isArray(raw)) {
    const idA = String(raw[0] || "").trim();
    const op = String(raw[1] || "").trim();
    const idB = String(raw[2] || "").trim();
    const expr = LEGACY_OP_TO_EXPR[op];
    if (!idA || !expr) return null;
    const bindings = { A: idA };
    if (idB) bindings.B = idB;
    return {
      id: `fm_shared_${idx}`,
      expr,
      bindings,
      name: String(raw[3] || "").slice(0, 48),
      axis: raw[4] === "right" ? "right" : "left",
      type: ["line", "area", "bar"].includes(raw[5]) ? raw[5] : "line",
      visible: raw[6] !== 0,
      unit: String(raw[7] || "").slice(0, 16),
      color: defaultColor,
    };
  }
  if (!raw || typeof raw !== "object") return null;

  // Legacy saved object { idA, op, idB, ... }
  if (!raw.expr && !raw.e && raw.idA && raw.op && LEGACY_OP_TO_EXPR[raw.op]) {
    const bindings = { A: String(raw.idA) };
    if (raw.idB) bindings.B = String(raw.idB);
    return {
      id: raw.id || `fm_legacy_${idx}`,
      expr: LEGACY_OP_TO_EXPR[raw.op],
      bindings,
      name: String(raw.name || "").slice(0, 48),
      axis: raw.axis === "right" ? "right" : "left",
      type: ["line", "area", "bar"].includes(raw.type) ? raw.type : "line",
      visible: raw.visible !== false && raw.visible !== 0,
      unit: String(raw.unit || "").slice(0, 16),
      color: raw.color || defaultColor,
    };
  }

  const expr = String(raw.expr ?? raw.e ?? "").trim();
  if (!expr) return null;
  try {
    parseFormulaAst(expr);
  } catch {
    return null;
  }
  return {
    id: raw.id || `fm_ast_${idx}_${Date.now().toString(36)}`,
    expr,
    bindings: sanitizeBindings(raw.bindings ?? raw.b),
    name: String(raw.name ?? raw.n ?? "").slice(0, 48),
    axis: (raw.axis ?? raw.a) === "right" ? "right" : "left",
    type: ["line", "area", "bar"].includes(raw.type ?? raw.t) ? (raw.type ?? raw.t) : "line",
    visible: (raw.visible ?? raw.v) !== false && (raw.visible ?? raw.v) !== 0,
    unit: String(raw.unit ?? raw.u ?? "").slice(0, 16),
    color: String(raw.color ?? raw.c ?? defaultColor),
  };
}

function encodeStudioConfig(state) {
  const payload = {
    t: state.title,
    s: state.subtitle,
    r: state.range,
    p: state.posterTheme,
    rec: state.showRecessions ? 1 : 0,
    sb: state.showBands ? 1 : 0,
    mev: state.showMacroEvents ? 1 : 0,
    it: state.items.map((x) => [x.id, x.axis, x.type, x.color, x.visible ? 1 : 0]),
    f: (state.formulas || []).map((x) => ({
      e: x.expr,
      b: sanitizeBindings(x.bindings),
      n: x.name || "",
      a: x.axis,
      t: x.type,
      v: x.visible ? 1 : 0,
      u: x.unit || "",
      c: x.color || "",
    })),
    ev: state.events.filter((e) => e.enabled).map((e) => [e.date, e.label]),
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function decodeStudioConfig(routeCfg = "") {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = routeCfg || params.get("cfg");
    if (!raw) return null;
    const bin = atob(raw);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const p = JSON.parse(json);
    const formulas = Array.isArray(p.f) ? p.f.slice(0, MAX_FORMULAS).map(normalizeFormulaTrack).filter(Boolean) : [];
    if ((!Array.isArray(p.it) || !p.it.length) && !formulas.length) return null;
    let events = null;
    if (Array.isArray(p.ev)) {
      const enabledSet = new Set(p.ev.map(([d, l]) => `${d}|${l}`));
      events = BUILTIN_EVENTS.map((e) => ({ ...e, enabled: enabledSet.has(`${e.date}|${e.label}`) }));
      for (const [d, l] of p.ev) {
        if (!BUILTIN_EVENTS.some((b) => b.date === d && b.label === l) && d && l) {
          events.push({ id: `ev_shared_${d}`, date: String(d), label: String(l).slice(0, 16), enabled: true });
        }
      }
    }
    return {
      title: String(p.t || ""),
      subtitle: String(p.s || ""),
      range: ["1Y", "3Y", "5Y", "10Y", "MAX"].includes(p.r) ? p.r : "5Y",
      posterTheme: POSTER_THEMES[p.p] ? p.p : "ft",
      showRecessions: p.rec !== 0,
      showBands: p.sb === 1,
      showMacroEvents: p.mev === 1,
      items: Array.isArray(p.it)
        ? p.it.slice(0, 4).map(([id, axis, type, color, vis]) => ({
            id,
            axis: axis === "right" ? "right" : "left",
            type: ["line", "area", "bar"].includes(type) ? type : "line",
            color: color || "#c2410c",
            visible: vis !== 0,
          }))
        : [],
      formulas,
      events,
    };
  } catch {
    return null;
  }
}

function exportPublicationPoster(canvas, filename, opts) {
  const th = POSTER_THEMES[opts.posterTheme] || POSTER_THEMES.ft;
  const padX = 48;
  const topBarH = 10;
  const kickerH = 34;
  const titleH = opts.title ? 46 : 12;
  const subH = opts.subtitle ? 30 : 0;
  const legendH = opts.legendItems?.length ? 40 : 0;
  const topH = topBarH + kickerH + titleH + subH + legendH + 22;
  const footH = 56;

  const out = document.createElement("canvas");
  out.width = canvas.width + padX * 2;
  out.height = canvas.height + topH + footH;
  const ctx = out.getContext("2d");

  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = th.accentCol;
  ctx.fillRect(0, 0, out.width, topBarH);

  ctx.fillStyle = th.accentCol;
  ctx.font = "700 18px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText(th.kicker, padX, topBarH + 18);

  let curY = topBarH + kickerH + 14;
  if (opts.title) {
    ctx.fillStyle = th.titleCol;
    ctx.font = "700 34px Georgia, 'Songti SC', serif";
    ctx.fillText(opts.title, padX, curY);
    curY += titleH;
  }
  if (opts.subtitle) {
    ctx.fillStyle = th.subCol;
    ctx.font = "500 20px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(opts.subtitle, padX, curY);
    curY += subH;
  }
  if (opts.legendItems?.length) {
    let lx = padX;
    const ly = curY + 18;
    ctx.font = "600 18px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "middle";
    for (const item of opts.legendItems) {
      ctx.fillStyle = item.color || th.accentCol;
      ctx.fillRect(lx, ly - 7, 14, 14);
      lx += 20;
      ctx.fillStyle = th.titleCol;
      ctx.fillText(item.label, lx, ly);
      lx += ctx.measureText(item.label).width + 26;
    }
  }

  ctx.fillStyle = th.cardBg;
  ctx.strokeStyle = th.borderCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(padX - 10, topH - 10, canvas.width + 20, canvas.height + 20, 4);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(canvas, padX, topH);

  const footY = out.height - footH;
  ctx.strokeStyle = th.borderCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footY);
  ctx.lineTo(out.width - padX, footY);
  ctx.stroke();

  ctx.fillStyle = th.subCol;
  ctx.font = "500 18px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(opts.watermark || "MacroView Next", padX, footY + footH / 2);

  ctx.fillStyle = th.accentCol;
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.textAlign = "right";
  ctx.fillText("MacroView Next", out.width - padX, footY + footH / 2);

  const link = document.createElement("a");
  link.download = filename;
  link.href = out.toDataURL("image/png");
  link.click();
}

export async function mountStudioView(container, ctx, routeState = {}) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();

  const firstTpl = STUDIO_TEMPLATES[0];
  const decoded = decodeStudioConfig(routeState?.cfg);
  const state = {
    title: decoded ? decoded.title : firstTpl.title,
    subtitle: decoded ? decoded.subtitle : firstTpl.subtitle,
    range: decoded ? decoded.range : firstTpl.range,
    posterTheme: decoded ? decoded.posterTheme : "ft",
    showRecessions: decoded ? decoded.showRecessions : true,
    showBands: decoded ? Boolean(decoded.showBands) : false,
    showMacroEvents: decoded ? Boolean(decoded.showMacroEvents) : false,
    items: decoded ? decoded.items : firstTpl.items.map((x) => ({ ...x })),
    formulas: decoded ? decoded.formulas : [],
    events: decoded?.events ? decoded.events : BUILTIN_EVENTS.map((e) => ({ ...e })),
    showExtraFormulaVars: false,
  };

  let lastRendered = null;
  let resizeObs = null;
  let macroEventsArchive = null;
  const ensureStudioMacroEvents = async () => {
    if (Array.isArray(macroEventsArchive)) return macroEventsArchive;
    try {
      const res = await fetch("./data/macro_events.json");
      const doc = res.ok ? await res.json() : null;
      macroEventsArchive = Array.isArray(doc?.events) ? doc.events : [];
    } catch {
      macroEventsArchive = [];
    }
    return macroEventsArchive;
  };

  const groupedOptionsHtml = (emptyLabel = "") => {
    const emptyOpt = emptyLabel ? `<option value="">${escapeStudioHtml(emptyLabel)}</option>` : "";
    const body = buildHierarchicalBuckets(indicators)
      .flatMap((gb) =>
        gb.subBuckets.map((sb) => {
          const opts = sb.items
            .map((i) => `<option value="${i.id}">${escapeStudioHtml(i.name)} (${escapeStudioHtml(i.unit)})</option>`)
            .join("");
          return `<optgroup label="${escapeStudioHtml(`${gb.groupNum} ${gb.group} · ${sb.code} ${sb.subGroup} (${sb.items.length})`)}">${opts}</optgroup>`;
        })
      )
      .join("");
    return emptyOpt + body;
  };

  const fullIndicatorOptions = groupedOptionsHtml("");
  const optionalIndicatorOptions = groupedOptionsHtml("未绑定（可选）");

  const availableFormulaPresets = FORMULA_LIBRARY.filter((tpl) =>
    Object.values(tpl.bindings || {}).every((id) => Boolean(store.getIndicatorMeta(id)))
  );

  container.innerHTML = `
    <div class="mv-preset-bar" id="studioTemplates" style="margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--mv-border)">
      <span class="mv-muted" style="font-weight:600;margin-right:2px">灵感模板</span>
      ${STUDIO_TEMPLATES.map((t) => `<button type="button" class="mv-preset-chip" data-tpl="${t.key}">${escapeStudioHtml(t.label)}</button>`).join("")}
    </div>

    <div class="mv-workspace-shell mv-workspace-wide mv-fade-in" id="studioShell">
      <!-- Left Config Panel -->
      <aside class="mv-vrail">
        <div class="mv-rail-head">
          <span class="mv-rail-title">STUDIO · CONFIG</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body" id="studioRailBody">
          <details class="mv-rail-acc" ${state.formulas.length && !state.items.length ? "" : "open"}>
            <summary><span>01 · 组合序列（最多 4 条）</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <div style="display:flex;gap:6px">
                <select id="selAddSeries" class="mv-select" style="flex:1;min-width:0">
                  ${fullIndicatorOptions}
                </select>
                <button type="button" id="btnAddSeries" class="mv-btn mv-btn-primary">+ 添加</button>
              </div>
              <div id="studioSeriesList" class="mv-studio-list"></div>
            </div>
          </details>

          <details class="mv-rail-acc" id="studioFormulaAcc" open>
            <summary><span>01B · 合成公式轨道 (C1 AST)</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <select id="selFormulaLibrary" class="mv-select" style="width:100%;margin-bottom:6px" aria-label="内置 16 项客观公式模板">
                <option value="">一键添加内置客观公式模板 (${availableFormulaPresets.length}项)…</option>
                ${availableFormulaPresets
                  .map(
                    (p) =>
                      `<option value="${p.key}">[${escapeStudioHtml(p.category)}] ${escapeStudioHtml(p.label)} (${escapeStudioHtml(p.unit)})</option>`
                  )
                  .join("")}
              </select>

              <div class="mv-studio-var-row">
                <span class="mv-formula-slot mono">A</span>
                <select id="selFormulaA" class="mv-select" style="flex:1;min-width:0" aria-label="变量 A 指标">
                  ${fullIndicatorOptions}
                </select>
              </div>
              <div class="mv-studio-var-row" style="margin-top:5px">
                <span class="mv-formula-slot mono">B</span>
                <select id="selFormulaB" class="mv-select" style="flex:1;min-width:0" aria-label="变量 B 指标">
                  ${optionalIndicatorOptions}
                </select>
                <button type="button" id="btnToggleStudioExtraVars" class="mv-btn mv-btn-sm" style="flex-shrink:0;white-space:nowrap;padding:4px 7px" title="展开变量 C / D / E">+C/D/E</button>
              </div>

              <div id="studioExtraVarsWrap" class="hidden" style="margin-top:5px;display:flex;flex-direction:column;gap:5px">
                <div class="mv-studio-var-row">
                  <span class="mv-formula-slot mono">C</span>
                  <select id="selFormulaC" class="mv-select" style="flex:1;min-width:0" aria-label="变量 C 指标">${optionalIndicatorOptions}</select>
                </div>
                <div class="mv-studio-var-row">
                  <span class="mv-formula-slot mono">D</span>
                  <select id="selFormulaD" class="mv-select" style="flex:1;min-width:0" aria-label="变量 D 指标">${optionalIndicatorOptions}</select>
                </div>
                <div class="mv-studio-var-row">
                  <span class="mv-formula-slot mono">E</span>
                  <select id="selFormulaE" class="mv-select" style="flex:1;min-width:0" aria-label="变量 E 指标">${optionalIndicatorOptions}</select>
                </div>
              </div>

              <div style="margin-top:6px">
                <input
                  id="inpStudioFormulaExpr"
                  type="text"
                  class="mv-input mono"
                  style="width:100%"
                  value="A - B"
                  placeholder="表达式: A - B, (A-B)*100, zscore(A,60)-zscore(B,60), yoy(A) 或指标ID"
                  spellcheck="false"
                />
              </div>
              <div id="studioFnChips" class="mv-preset-bar" style="margin-top:5px;gap:4px">
                ${FORMULA_FUNCTIONS_DOC.slice(0, 7)
                  .map(
                    (fn) =>
                      `<button type="button" class="mv-preset-chip mono" style="font-size:10.5px;padding:2px 6px" data-sfn="${escapeStudioHtml(fn.insert)}">${escapeStudioHtml(fn.token)}</button>`
                  )
                  .join("")}
              </div>

              <div style="display:flex;gap:6px;margin-top:6px">
                <input id="inpFormulaName" type="text" class="mv-input" style="flex:1;min-width:0" placeholder="轨道名称（留空自动生成）" maxlength="48" />
                <input id="inpFormulaUnit" type="text" class="mv-input mono" style="width:74px" placeholder="单位" maxlength="16" />
              </div>

              <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
                <select id="selFormulaAxis" class="mv-select" style="width:72px" aria-label="合成序列轴向">
                  <option value="left">左轴</option>
                  <option value="right">右轴</option>
                </select>
                <select id="selFormulaType" class="mv-select" style="width:78px" aria-label="合成序列形态">
                  <option value="line">折线</option>
                  <option value="area">面积</option>
                  <option value="bar">柱状</option>
                </select>
                <button type="button" id="btnAddFormula" class="mv-btn mv-btn-primary" style="flex:1;min-width:96px">+ 添加公式轨道</button>
              </div>
              <div id="studioFormulaErr" class="mv-formula-err hidden" style="margin-top:6px"></div>
              <div id="studioFormulaList" class="mv-studio-list"></div>
            </div>
          </details>

          <details class="mv-rail-acc" id="studioStyleAcc">
            <summary><span>02 · 海报标题与出版风格</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <input id="inpStudioTitle" type="text" class="mv-input" style="width:100%" value="${escapeStudioHtml(state.title)}" placeholder="主标题" />
              <input id="inpStudioSub" type="text" class="mv-input" style="width:100%;margin-top:6px" value="${escapeStudioHtml(state.subtitle)}" placeholder="副标题 / 轴说明" />
              <div class="mv-seg" id="posterThemeSeg" style="margin-top:6px;width:100%">
                ${Object.values(POSTER_THEMES)
                  .map(
                    (pt) =>
                      `<button type="button" class="mv-seg-btn ${pt.key === state.posterTheme ? "active" : ""}" data-ptheme="${pt.key}" style="flex:1;font-size:11px;padding:5px 4px">${pt.label.split(" ")[0]}</button>`
                  )
                  .join("")}
              </div>
            </div>
          </details>

          <details class="mv-rail-acc">
            <summary><span>03 · 政策与历史事件标注线</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <div id="studioEventChecks" class="mv-event-chips"></div>
              <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
                <input id="inpCustomEvDate" type="date" class="mv-input num" style="flex:1;min-width:120px" />
                <input id="inpCustomEvLabel" type="text" class="mv-input" style="flex:1;min-width:100px" placeholder="事件短标签" maxlength="16" />
                <button type="button" id="btnAddCustomEv" class="mv-btn mv-btn-sm">+ 标注</button>
              </div>
            </div>
          </details>

          <details class="mv-rail-acc" id="studioSavedAcc">
            <summary><span>04 · 我的云端方案</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <div id="studioSavedList" class="mv-studio-saved-list"></div>
            </div>
          </details>
        </div>
      </aside>

      <!-- Right Preview Canvas -->
      <section class="mv-card mv-studio-preview">
        <div class="mv-kpi-header" style="margin-bottom:10px">
          <div>
            <h1 id="previewTitle" style="margin:0;font-size:20px;font-family:var(--mv-font-serif)">${escapeStudioHtml(state.title)}</h1>
            <p id="previewSub" class="mv-muted" style="margin:4px 0 0">${escapeStudioHtml(state.subtitle)}</p>
          </div>
          <div class="mv-btn-group" style="flex-wrap:wrap">
            <div class="mv-seg" id="studioRangeSeg">
              ${["1Y", "3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === state.range ? "active" : ""}" data-srange="${r}">${r}</button>`).join("")}
            </div>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer" title="对首条主序列或合成公式轨道叠加 ±1σ/2σ 历史统计带">
              <input id="chkStudioBands" type="checkbox" ${state.showBands ? "checked" : ""} style="margin:0" /> ±1σ/2σ 带
            </label>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer">
              <input id="chkStudioRec" type="checkbox" ${state.showRecessions ? "checked" : ""} style="margin:0" /> 衰退带
            </label>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer" title="叠加 1971-2026 官方历史政经与危机里程碑锚点线 (macro_events.json)">
              <input id="chkStudioMacroEvents" type="checkbox" ${state.showMacroEvents ? "checked" : ""} style="margin:0" /> 历史事件锚点
            </label>
            <button type="button" id="btnExportStudioCsv" class="mv-btn mv-btn-sm">↓ 导出 CSV</button>
            <button type="button" id="btnSaveStudioPreset" class="mv-btn mv-btn-sm">${icon("save", 13)} 保存方案</button>
            <button type="button" id="btnShareStudio" class="mv-btn mv-btn-sm">${icon("link", 13)} 复制分享链接</button>
            <button type="button" id="btnExportStudioPng" class="mv-btn mv-btn-primary">${icon("image", 13)} 导出 2× 海报</button>
          </div>
        </div>

        <div id="studioLegend" class="mv-chart-legend"></div>
        <div id="studioCanvasWrap" class="mv-chart-wrap" style="height:430px">
          <canvas id="studioCanvas"></canvas>
          <div id="studioTooltip" class="mv-tooltip hidden"></div>
        </div>
        <div class="mv-muted" style="margin-top:10px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
          <span>MacroView Next · 数据来源：国家统计局、人民银行、美联储 (FRED)、欧洲央行、国际清算银行 (BIS)、美国财政部</span>
          <span id="posterThemeHint" class="num">当前导出风格：${POSTER_THEMES[state.posterTheme].label}</span>
        </div>
      </section>
    </div>
  `;

  const seriesListEl = container.querySelector("#studioSeriesList");
  const eventChecksEl = container.querySelector("#studioEventChecks");
  const formulaListEl = container.querySelector("#studioFormulaList");
  const formulaErrEl = container.querySelector("#studioFormulaErr");
  const formulaAEl = container.querySelector("#selFormulaA");
  const formulaBEl = container.querySelector("#selFormulaB");
  const formulaCEl = container.querySelector("#selFormulaC");
  const formulaDEl = container.querySelector("#selFormulaD");
  const formulaEEl = container.querySelector("#selFormulaE");
  const extraVarsWrap = container.querySelector("#studioExtraVarsWrap");
  const formulaExprEl = container.querySelector("#inpStudioFormulaExpr");
  const formulaNameEl = container.querySelector("#inpFormulaName");
  const formulaUnitEl = container.querySelector("#inpFormulaUnit");
  const formulaAxisEl = container.querySelector("#selFormulaAxis");
  const formulaTypeEl = container.querySelector("#selFormulaType");
  const studioCanvas = container.querySelector("#studioCanvas");
  const studioTooltip = container.querySelector("#studioTooltip");

  // Default B to a distinct 2nd indicator so "A - B" works out of the box
  if (indicators.length > 1) {
    formulaBEl.value = indicators[1].id;
  }

  bindCollapsibleRail(container.querySelector("#studioShell"), "studio");
  container.querySelector("#studioStyleAcc")?.addEventListener("toggle", () => {
    requestAnimationFrame(() => syncGlidersIn(container));
  });
  container.querySelector("#studioFormulaAcc")?.addEventListener("toggle", () => {
    requestAnimationFrame(() => syncGlidersIn(container));
  });
  requestAnimationFrame(() => syncGlidersIn(container));

  const renderControls = () => {
    seriesListEl.innerHTML = state.items
      .map((item, idx) => {
        const meta = store.getIndicatorMeta(item.id);
        return `
          <div class="mv-studio-row" data-idx="${idx}">
            <div class="mv-studio-row-top">
              <label style="display:flex;align-items:center;gap:6px;min-width:0;cursor:pointer">
                <input type="checkbox" data-act="vis" ${item.visible ? "checked" : ""} />
                <span class="mv-tree-item-name" style="font-weight:600;font-size:12.5px">${escapeStudioHtml(meta?.name || item.id)}</span>
              </label>
              <button type="button" class="mv-icon-btn" style="min-inline-size:24px;min-block-size:24px;padding:2px" data-act="rm" aria-label="移除">${icon("close", 12)}</button>
            </div>
            <div class="mv-studio-row-opts">
              <input type="color" value="${item.color}" data-act="color" style="width:26px;height:24px;border:0;background:transparent;cursor:pointer" />
              <select class="mv-select" style="padding:3px 6px;font-size:12px" data-act="axis">
                <option value="left" ${item.axis === "left" ? "selected" : ""}>左轴</option>
                <option value="right" ${item.axis === "right" ? "selected" : ""}>右轴</option>
              </select>
              <select class="mv-select" style="padding:3px 6px;font-size:12px" data-act="type">
                <option value="line" ${item.type === "line" ? "selected" : ""}>折线</option>
                <option value="area" ${item.type === "area" ? "selected" : ""}>面积</option>
                <option value="bar" ${item.type === "bar" ? "selected" : ""}>柱状</option>
              </select>
            </div>
          </div>
        `;
      })
      .join("");

    eventChecksEl.innerHTML = state.events
      .map(
        (ev, idx) => `
        <label class="mv-preset-chip ${ev.enabled ? "active" : ""}" style="display:inline-flex;align-items:center;gap:5px">
          <input type="checkbox" data-evidx="${idx}" ${ev.enabled ? "checked" : ""} style="display:none" />
          <span>${escapeStudioHtml(ev.date.slice(0, 7))} ${escapeStudioHtml(ev.label)}</span>
        </label>`
      )
      .join("");
  };

  const renderFormulaList = () => {
    if (!formulaListEl) return;
    if (!state.formulas.length) {
      formulaListEl.innerHTML = `<div class="mv-muted" style="font-size:0.75rem;padding:4px 2px">尚未添加公式轨道（支持最多 ${MAX_FORMULAS} 条 AST 多变量合成轨道）。</div>`;
      return;
    }
    formulaListEl.innerHTML = state.formulas
      .map((formula, idx) => {
        const autoName = describeFormulaExpression(formula.expr, formula.bindings, (id) => store.getIndicatorMeta(id));
        const name = formula.name || autoName;
        return `
          <div class="mv-studio-row" data-fidx="${idx}">
            <div class="mv-studio-row-top">
              <label style="display:flex;align-items:center;gap:6px;min-width:0;cursor:pointer">
                <input type="checkbox" data-fact="vis" ${formula.visible ? "checked" : ""} />
                <span class="mv-tree-item-name" style="font-weight:600;font-size:12.5px" title="${escapeStudioHtml(name)}">${escapeStudioHtml(name)}</span>
              </label>
              <button type="button" class="mv-icon-btn" style="min-inline-size:24px;min-block-size:24px;padding:2px" data-fact="rm" aria-label="移除合成序列">${icon("close", 12)}</button>
            </div>
            <div class="mv-muted mono" style="font-size:10.5px;padding:1px 0 3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeStudioHtml(formula.expr)}">f = ${escapeStudioHtml(formula.expr)}</div>
            <div class="mv-studio-row-opts">
              <input type="color" value="${formula.color || "#0e7468"}" data-fact="color" style="width:26px;height:24px;border:0;background:transparent;cursor:pointer" />
              <select class="mv-select" style="padding:3px 6px;font-size:12px" data-fact="axis">
                <option value="left" ${formula.axis === "left" ? "selected" : ""}>左轴</option>
                <option value="right" ${formula.axis === "right" ? "selected" : ""}>右轴</option>
              </select>
              <select class="mv-select" style="padding:3px 6px;font-size:12px" data-fact="type">
                <option value="line" ${formula.type === "line" ? "selected" : ""}>折线</option>
                <option value="area" ${formula.type === "area" ? "selected" : ""}>面积</option>
                <option value="bar" ${formula.type === "bar" ? "selected" : ""}>柱状</option>
              </select>
              <span class="mv-muted mono" style="font-size:11px;margin-left:auto">${escapeStudioHtml(formula.unit || "")}</span>
            </div>
          </div>
        `;
      })
      .join("");
  };

  const addFormulaTrack = (spec = null) => {
    formulaErrEl.classList.add("hidden");
    if (state.formulas.length >= MAX_FORMULAS) {
      ctx.toast(`最多支持 ${MAX_FORMULAS} 条合成公式轨道`);
      return;
    }

    const expr = (spec?.expr ?? formulaExprEl.value).trim();
    const bindings = spec?.bindings
      ? sanitizeBindings(spec.bindings)
      : sanitizeBindings({
          A: formulaAEl.value,
          B: formulaBEl.value,
          C: formulaCEl.value,
          D: formulaDEl.value,
          E: formulaEEl.value,
        });

    let ast;
    try {
      ast = parseFormulaAst(expr);
    } catch (err) {
      formulaErrEl.textContent = err.message;
      formulaErrEl.classList.remove("hidden");
      return;
    }

    const refs = extractFormulaRefs(ast, bindings);
    if (refs.unboundSlots.length) {
      formulaErrEl.textContent = `请先为变量 ${refs.unboundSlots.join(", ")} 选择绑定指标`;
      formulaErrEl.classList.remove("hidden");
      if (refs.unboundSlots.some((s) => s === "C" || s === "D" || s === "E")) {
        state.showExtraFormulaVars = true;
        extraVarsWrap.classList.remove("hidden");
      }
      return;
    }
    const unknownIds = refs.directIds.filter((id) => !store.getIndicatorMeta(id));
    if (unknownIds.length) {
      formulaErrEl.textContent = `未识别指标 ID：${unknownIds.join(", ")}`;
      formulaErrEl.classList.remove("hidden");
      return;
    }
    if (!refs.requiredIndicatorIds.length) {
      formulaErrEl.textContent = "公式至少需要引用 1 条指标变量（A..E 或指标 ID）";
      formulaErrEl.classList.remove("hidden");
      return;
    }

    // Keep only slots actually referenced in AST so URL payload stays minimal
    const compactBindings = {};
    for (const s of refs.usedSlots) compactBindings[s] = bindings[s];

    const usedColors = new Set([...state.items.map((x) => x.color), ...state.formulas.map((x) => x.color)]);
    const nextColor =
      STUDIO_COLORS.find((c) => !usedColors.has(c)) ||
      STUDIO_COLORS[(state.items.length + state.formulas.length) % STUDIO_COLORS.length];

    const typedName = spec?.label || formulaNameEl.value.trim();
    const autoName = describeFormulaExpression(expr, compactBindings, (id) => store.getIndicatorMeta(id));
    const unit = (spec?.unit ?? formulaUnitEl.value.trim()).slice(0, 16);

    state.formulas.push({
      id: `fm_${Date.now().toString(36)}_${state.formulas.length}`,
      expr,
      bindings: compactBindings,
      name: (typedName || autoName).slice(0, 48),
      axis: spec?.axis || (formulaAxisEl.value === "right" ? "right" : "left"),
      type: spec?.type || (["line", "area", "bar"].includes(formulaTypeEl.value) ? formulaTypeEl.value : "line"),
      visible: true,
      unit,
      color: nextColor,
    });

    if (!spec) {
      formulaNameEl.value = "";
      formulaUnitEl.value = "";
    }
    renderFormulaList();
    renderChart();
  };

  const renderChart = async () => {
    const activeItems = state.items.filter((x) => x.visible);
    const activeFormulas = state.formulas.filter((x) => x.visible).slice(0, MAX_FORMULAS);
    const legendEl = container.querySelector("#studioLegend");

    if (!activeItems.length && !activeFormulas.length) {
      renderTimeSeriesChart(studioCanvas, studioTooltip, { dates: [], timestamps: [], series: [] });
      legendEl.innerHTML = `<span class="mv-muted">请至少勾选或添加 1 条序列或合成公式轨道</span>`;
      lastRendered = null;
      return;
    }

    // Gather union of all required indicator IDs across raw items & formula ASTs
    const allNeededIds = new Set(activeItems.map((x) => x.id));
    const parsedFormulas = [];
    for (const fm of activeFormulas) {
      try {
        const ast = parseFormulaAst(fm.expr);
        const refs = extractFormulaRefs(ast, fm.bindings);
        if (!refs.unboundSlots.length && refs.directIds.every((id) => store.getIndicatorMeta(id))) {
          refs.requiredIndicatorIds.forEach((id) => allNeededIds.add(id));
          parsedFormulas.push({ fm, ast });
        }
      } catch {
        // Skip invalid track
      }
    }

    const pairs = await Promise.all(
      [...allNeededIds].map(async (id) => [id, await store.loadSeries(id)])
    );
    const seriesById = Object.fromEntries(pairs);

    // Build unified date grid across raw series + evaluated formula series
    const alignedBundle = alignNamedSeriesMap(seriesById, state.range);
    const { fullDates, fullTimestamps, fullVectors, windowMinDate, windowMaxDate } = alignedBundle;

    const dates = [];
    const timestamps = [];
    const winIdx = [];
    for (let i = 0; i < fullDates.length; i++) {
      const d = fullDates[i];
      if ((windowMinDate && d < windowMinDate) || (windowMaxDate && d > windowMaxDate)) continue;
      dates.push(d);
      timestamps.push(fullTimestamps[i]);
      winIdx.push(i);
    }

    const seriesCfg = [];
    for (const item of activeItems) {
      const meta = store.getIndicatorMeta(item.id);
      const fullVec = fullVectors[item.id] || [];
      const values = winIdx.map((idx) => fullVec[idx] ?? null);
      let latest = meta?.latest_value ?? null;
      for (let k = values.length - 1; k >= 0; k--) {
        if (values[k] !== null && Number.isFinite(values[k])) {
          latest = values[k];
          break;
        }
      }
      seriesCfg.push({
        name: meta?.name || item.id,
        values,
        unit: meta?.unit || "",
        color: item.color,
        axis: item.axis,
        type: item.type,
        latest,
      });
    }

    const palette = getSeriesPalette();
    parsedFormulas.forEach(({ fm, ast }, fi) => {
      const evaluated = evaluateFormulaOnAligned(ast, alignedBundle, fm.bindings);
      // Map evaluated dates onto unified `dates` grid
      const valByDate = new Map(evaluated.dates.map((d, i) => [d, evaluated.values[i]]));
      const values = dates.map((d) => (valByDate.has(d) ? valByDate.get(d) : null));
      const autoName = describeFormulaExpression(fm.expr, fm.bindings, (id) => store.getIndicatorMeta(id));
      seriesCfg.push({
        name: fm.name || autoName,
        values,
        unit: fm.unit || "",
        color: fm.color || palette[(activeItems.length + fi) % palette.length],
        axis: fm.axis === "right" ? "right" : "left",
        type: ["line", "area", "bar"].includes(fm.type) ? fm.type : "line",
        latest: evaluated.stats.latest,
        formulaId: fm.id,
        expr: fm.expr,
      });
    });

    const manualEvents = state.events.filter((e) => e.enabled);
    let archiveMarkers = [];
    if (state.showMacroEvents && dates.length >= 2) {
      const evPool = await ensureStudioMacroEvents();
      const minD = dates[0];
      const maxD = dates[dates.length - 1];
      const inWin = evPool
        .filter((ev) => ev?.date && ev.date >= minD && ev.date <= maxD)
        .map((ev) => ({ date: String(ev.date).slice(0, 10), label: String(ev.title || ev.label || "").slice(0, 14) }))
        .filter((ev) => ev.label);
      if (inWin.length <= 8) {
        archiveMarkers = inWin;
      } else {
        const step = (inWin.length - 1) / 7;
        for (let k = 0; k < 8; k++) archiveMarkers.push(inWin[Math.round(k * step)]);
      }
    }
    const seenEvDates = new Set(manualEvents.map((e) => e.date.slice(0, 7)));
    const activeEvents = [
      ...manualEvents,
      ...archiveMarkers.filter((e) => !seenEvDates.has(e.date.slice(0, 7))),
    ];
    const leftFirst = seriesCfg.find((s) => s.axis !== "right") || seriesCfg[0];
    const bands = state.showBands && leftFirst ? computeStatsBands(leftFirst.values) : null;

    lastRendered = { seriesCfg, activeEvents, dates };

    legendEl.innerHTML =
      `<div class="mv-legend-items">` +
      seriesCfg
        .map(
          (s) =>
            `<span><i class="mv-legend-dot" style="background:${s.color}"></i>${escapeStudioHtml(s.name)} (${s.axis === "right" ? "右" : "左"} · 最新 <strong class="num">${formatNum(s.latest)}${s.unit ? ` ${escapeStudioHtml(s.unit)}` : ""}</strong>)</span>`
        )
        .join("") +
      (bands ? `<span><i class="mv-legend-dot" style="background:var(--mv-text-muted)"></i>±1σ/2σ 统计通道</span>` : "") +
      `</div>`;

    renderTimeSeriesChart(studioCanvas, studioTooltip, {
      dates,
      timestamps,
      series: seriesCfg,
      recessions: manifest.recessions_us || [],
      showRecessions: state.showRecessions,
      events: activeEvents,
      bands,
    });
  };

  // Saved presets
  const savedListEl = container.querySelector("#studioSavedList");
  const renderSavedPresets = () => {
    if (!savedListEl) return;
    const list = store.getStudioPresets();
    if (!list.length) {
      savedListEl.innerHTML = `<div class="mv-muted" style="font-size:0.75rem;padding:4px 2px">暂无已存方案，点击右上角「保存方案」可本地保存并在登录后自动云同步。</div>`;
      return;
    }
    savedListEl.innerHTML = list
      .map(
        (p) => `
          <div class="mv-studio-saved-row" data-pid="${escapeStudioHtml(p.id)}">
            <button type="button" class="mv-studio-saved-load" data-load-preset="${escapeStudioHtml(p.id)}" title="${escapeStudioHtml(p.title || "")}">
              <span>${escapeStudioHtml(p.title || "未命名方案")}</span>
              <span class="mv-muted mono">${(p.items || []).length} 条${(p.formulas || []).length ? ` · ${(p.formulas || []).length} 公式` : ""} · ${escapeStudioHtml(p.range || "5Y")}</span>
            </button>
            <button type="button" class="mv-icon-btn" data-del-preset="${escapeStudioHtml(p.id)}" aria-label="删除方案" title="删除方案">${icon("trash", 12)}</button>
          </div>
        `
      )
      .join("");
  };
  renderSavedPresets();

  container.querySelector("#btnSaveStudioPreset")?.addEventListener("click", () => {
    if (!state.items.length && !state.formulas.length) {
      ctx.toast("请先至少添加 1 条指标或公式轨道");
      return;
    }
    const preset = {
      id: `st_${Date.now().toString(36)}`,
      title: (state.title || "自定义宏观画布").trim().slice(0, 60),
      subtitle: (state.subtitle || "").trim().slice(0, 100),
      range: state.range,
      posterTheme: state.posterTheme,
      showRecessions: Boolean(state.showRecessions),
      showBands: Boolean(state.showBands),
      items: state.items.map((x) => ({ ...x })),
      formulas: state.formulas.map((x) => ({ ...x, bindings: { ...x.bindings } })),
      events: state.events.map((e) => ({ ...e })),
      updated_at: new Date().toISOString(),
    };
    store.saveStudioPreset(preset);
    renderSavedPresets();
    const acc = container.querySelector("#studioSavedAcc");
    if (acc) acc.open = true;
    ctx.toast("已保存至「我的云端方案」");
  });

  savedListEl?.addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-del-preset]");
    if (delBtn) {
      store.deleteStudioPreset(delBtn.dataset.delPreset);
      renderSavedPresets();
      ctx.toast("已删除该方案");
      return;
    }
    const loadBtn = e.target.closest("[data-load-preset]");
    if (!loadBtn) return;
    const preset = store.getStudioPresets().find((p) => p.id === loadBtn.dataset.loadPreset);
    if (!preset) return;
    state.title = preset.title || state.title;
    state.subtitle = preset.subtitle || "";
    state.range = preset.range || "5Y";
    state.posterTheme = POSTER_THEMES[preset.posterTheme] ? preset.posterTheme : state.posterTheme;
    state.showRecessions = Boolean(preset.showRecessions);
    state.showBands = Boolean(preset.showBands);
    state.items = (preset.items || []).map((x) => ({ ...x }));
    state.formulas = (Array.isArray(preset.formulas) ? preset.formulas : [])
      .slice(0, MAX_FORMULAS)
      .map(normalizeFormulaTrack)
      .filter(Boolean);
    if (Array.isArray(preset.events) && preset.events.length) {
      state.events = preset.events.map((ev) => ({ ...ev }));
    }
    container.querySelector("#inpStudioTitle").value = state.title;
    container.querySelector("#inpStudioSub").value = state.subtitle;
    container.querySelector("#previewTitle").textContent = state.title;
    container.querySelector("#previewSub").textContent = state.subtitle;
    container.querySelector("#chkStudioRec").checked = state.showRecessions;
    container.querySelector("#chkStudioBands").checked = state.showBands;
    container.querySelectorAll("#studioRangeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.srange === state.range));
    container.querySelectorAll("#posterThemeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.ptheme === state.posterTheme));
    container.querySelector("#posterThemeHint").textContent = `当前导出风格：${POSTER_THEMES[state.posterTheme].label}`;
    renderControls();
    renderFormulaList();
    renderChart();
    ctx.toast(`已载入方案：${state.title}`);
  });

  container.querySelector("#studioTemplates").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tpl]");
    if (!btn) return;
    const tpl = STUDIO_TEMPLATES.find((t) => t.key === btn.dataset.tpl);
    if (!tpl) return;
    state.title = tpl.title;
    state.subtitle = tpl.subtitle;
    state.range = tpl.range;
    state.items = tpl.items.map((x) => ({ ...x }));
    container.querySelector("#inpStudioTitle").value = state.title;
    container.querySelector("#inpStudioSub").value = state.subtitle;
    container.querySelector("#previewTitle").textContent = state.title;
    container.querySelector("#previewSub").textContent = state.subtitle;
    container.querySelectorAll("#studioRangeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.srange === state.range));
    renderControls();
    renderChart();
  });

  container.querySelector("#posterThemeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ptheme]");
    if (!b) return;
    state.posterTheme = b.dataset.ptheme;
    container.querySelectorAll("#posterThemeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    container.querySelector("#posterThemeHint").textContent = `当前导出风格：${POSTER_THEMES[state.posterTheme].label}`;
  });

  container.querySelector("#btnAddSeries").addEventListener("click", () => {
    if (state.items.length >= 4) {
      ctx.toast("最多支持同时叠加 4 条原始宏观序列");
      return;
    }
    const id = container.querySelector("#selAddSeries").value;
    if (state.items.some((x) => x.id === id)) {
      ctx.toast("该指标已在画布序列中");
      return;
    }
    const usedColors = new Set(state.items.map((x) => x.color));
    const nextColor = STUDIO_COLORS.find((c) => !usedColors.has(c)) || STUDIO_COLORS[state.items.length % STUDIO_COLORS.length];
    state.items.push({ id, axis: state.items.length >= 2 ? "right" : "left", type: "line", color: nextColor, visible: true });
    renderControls();
    renderChart();
  });

  seriesListEl.addEventListener("click", (e) => {
    const rm = e.target.closest('[data-act="rm"]');
    if (!rm) return;
    const idx = Number(rm.closest("[data-idx]").dataset.idx);
    state.items.splice(idx, 1);
    renderControls();
    renderChart();
  });

  seriesListEl.addEventListener("change", (e) => {
    const row = e.target.closest("[data-idx]");
    if (!row) return;
    const idx = Number(row.dataset.idx);
    const act = e.target.dataset.act;
    if (!act || !state.items[idx]) return;
    if (act === "vis") state.items[idx].visible = e.target.checked;
    else if (act === "axis") state.items[idx].axis = e.target.value;
    else if (act === "type") state.items[idx].type = e.target.value;
    else if (act === "color") state.items[idx].color = e.target.value;
    renderChart();
  });

  // C1 AST Formula bindings
  container.querySelector("#btnToggleStudioExtraVars").addEventListener("click", (e) => {
    state.showExtraFormulaVars = !state.showExtraFormulaVars;
    extraVarsWrap.classList.toggle("hidden", !state.showExtraFormulaVars);
    e.currentTarget.textContent = state.showExtraFormulaVars ? "收起" : "+C/D/E";
  });

  container.querySelector("#selFormulaLibrary").addEventListener("change", (e) => {
    const key = e.target.value;
    if (!key) return;
    e.target.value = "";
    const preset = availableFormulaPresets.find((p) => p.key === key);
    if (!preset) return;
    addFormulaTrack({
      expr: preset.expr,
      bindings: preset.bindings,
      label: preset.label,
      unit: preset.unit,
    });
  });

  container.querySelector("#studioFnChips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sfn]");
    if (!btn) return;
    formulaExprEl.value = btn.dataset.sfn;
    formulaExprEl.focus();
  });

  container.querySelector("#btnAddFormula").addEventListener("click", () => addFormulaTrack());
  formulaExprEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      addFormulaTrack();
    }
  });

  formulaListEl?.addEventListener("click", (e) => {
    const rm = e.target.closest('[data-fact="rm"]');
    if (!rm) return;
    const idx = Number(rm.closest("[data-fidx]").dataset.fidx);
    state.formulas.splice(idx, 1);
    renderFormulaList();
    renderChart();
  });

  formulaListEl?.addEventListener("change", (e) => {
    const row = e.target.closest("[data-fidx]");
    if (!row) return;
    const idx = Number(row.dataset.fidx);
    const act = e.target.dataset.fact;
    if (!act || !state.formulas[idx]) return;
    if (act === "vis") state.formulas[idx].visible = e.target.checked;
    else if (act === "axis") state.formulas[idx].axis = e.target.value;
    else if (act === "type") state.formulas[idx].type = e.target.value;
    else if (act === "color") state.formulas[idx].color = e.target.value;
    renderChart();
  });

  eventChecksEl.addEventListener("change", (e) => {
    const idx = e.target.dataset.evidx;
    if (idx === undefined) return;
    state.events[Number(idx)].enabled = e.target.checked;
    renderControls();
    renderChart();
  });

  container.querySelector("#btnAddCustomEv").addEventListener("click", () => {
    const d = container.querySelector("#inpCustomEvDate").value;
    const l = container.querySelector("#inpCustomEvLabel").value.trim();
    if (!d || !l) {
      ctx.toast("请填写完整的事件日期与短标签");
      return;
    }
    state.events.push({ id: `ev_${Date.now()}`, date: d, label: l, enabled: true });
    container.querySelector("#inpCustomEvLabel").value = "";
    renderControls();
    renderChart();
  });

  container.querySelector("#inpStudioTitle").addEventListener("input", (e) => {
    state.title = e.target.value;
    container.querySelector("#previewTitle").textContent = state.title || "未命名图表";
  });
  container.querySelector("#inpStudioSub").addEventListener("input", (e) => {
    state.subtitle = e.target.value;
    container.querySelector("#previewSub").textContent = state.subtitle;
  });

  container.querySelector("#studioRangeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-srange]");
    if (!btn) return;
    state.range = btn.dataset.srange;
    container.querySelectorAll("#studioRangeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderChart();
  });

  container.querySelector("#chkStudioRec").addEventListener("change", (e) => {
    state.showRecessions = e.target.checked;
    renderChart();
  });

  container.querySelector("#chkStudioMacroEvents")?.addEventListener("change", async (e) => {
    state.showMacroEvents = e.target.checked;
    if (state.showMacroEvents) await ensureStudioMacroEvents();
    renderChart();
  });

  container.querySelector("#chkStudioBands").addEventListener("change", (e) => {
    state.showBands = e.target.checked;
    renderChart();
  });

  container.querySelector("#btnExportStudioCsv").addEventListener("click", () => {
    if (!lastRendered || !lastRendered.dates.length) {
      ctx.toast("当前画布无有效序列可导出");
      return;
    }
    const headers = [
      "Date",
      ...lastRendered.seriesCfg.map((s) => `"${s.name.replace(/"/g, '""')}${s.unit ? `(${s.unit})` : ""}"`),
    ];
    const lines = [headers.join(",")];
    for (let i = 0; i < lastRendered.dates.length; i++) {
      const row = [
        lastRendered.dates[i],
        ...lastRendered.seriesCfg.map((s) => (s.values[i] !== null && s.values[i] !== undefined ? s.values[i] : "")),
      ];
      lines.push(row.join(","));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const today = new Date().toISOString().slice(0, 10);
    a.download = `macroview-studio-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    ctx.toast("已导出制图工坊多轨道 UTF-8 BOM CSV");
  });

  container.querySelector("#btnShareStudio").addEventListener("click", async () => {
    const encoded = encodeStudioConfig(state);
    const shareUrl = `${window.location.origin}${window.location.pathname}?view=studio&cfg=${encodeURIComponent(encoded)}#studio`;
    window.history.replaceState(null, "", `?view=studio&cfg=${encodeURIComponent(encoded)}#studio`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      ctx.toast("已复制制图工坊分享链接（打开自动还原原始与合成公式配置）");
    } catch {
      ctx.toast("已将配置编码至地址栏，可直接复制链接");
    }
  });

  container.querySelector("#btnExportStudioPng").addEventListener("click", () => {
    if (!lastRendered) return;
    const legendItems = lastRendered.seriesCfg.map((s) => ({
      color: s.color,
      label: `${s.name} (${formatNum(s.latest)}${s.unit ? ` ${s.unit}` : ""})`,
    }));
    const today = new Date().toISOString().slice(0, 10);
    exportPublicationPoster(studioCanvas, `macroview-poster-${state.posterTheme}-${today}.png`, {
      title: state.title || "MacroView Next 多序列宏观数据图卡",
      subtitle: state.subtitle,
      posterTheme: state.posterTheme,
      legendItems,
      watermark: `数据来源：国家统计局 / 人民银行 / 美联储 (FRED) / 欧央行 / BIS / World Bank · ${today}`,
    });
    ctx.toast(`已导出 2x 出版级海报（${POSTER_THEMES[state.posterTheme].label}）`);
  });

  renderControls();
  renderFormulaList();
  await renderChart();

  resizeObs = new ResizeObserver(() => renderChart());
  resizeObs.observe(container.querySelector("#studioCanvasWrap"));

  const onTheme = () => renderChart();
  window.addEventListener("mv-theme-change", onTheme);

  return {
    destroy: () => {
      resizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
