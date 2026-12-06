/**
 * View 4: Chart Studio Pro — Publication-Grade Poster Exporter (3 Editorial Themes + Shareable URL Hash)
 * Supports up to 4 real macro series + policy event markers + 2x Retina themed poster PNG export
 */
import { computeRangeCutoff, formatNum, parseIsoDate } from "../analytics.js";
import { renderTimeSeriesChart } from "../charts.js";
import { icon } from "../icons.js";
import { bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { store } from "../store.js";

const STUDIO_COLORS = ["#2563eb", "#d94848", "#0d9488", "#6366f1", "#ca8a04", "#64748b"];

const POSTER_THEMES = {
  ft: {
    key: "ft",
    label: "极简冷白机构版",
    bg: "#f6f8fb",
    cardBg: "#ffffff",
    titleCol: "#0f172a",
    subCol: "#475569",
    accentCol: "#2563eb",
    borderCol: "#e2e8f0",
    kicker: "MACROVIEW NEXT · INSTITUTIONAL BRIEF",
  },
  bloomberg: {
    key: "bloomberg",
    label: "纯碳黑终端版",
    bg: "#09090b",
    cardBg: "#111114",
    titleCol: "#f4f4f5",
    subCol: "#a1a1aa",
    accentCol: "#60a5fa",
    borderCol: "#27272a",
    kicker: "MACROVIEW NEXT · CARBON TERMINAL",
  },
  print: {
    key: "print",
    label: "纯白研报打印版",
    bg: "#ffffff",
    cardBg: "#ffffff",
    titleCol: "#0f172a",
    subCol: "#64748b",
    accentCol: "#2563eb",
    borderCol: "#cbd5e1",
    kicker: "MACROVIEW NEXT · RESEARCH REPORT",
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
      { id: "cn_10y_yield", axis: "left", type: "line", color: "#d94848", visible: true },
      { id: "us_10y_yield", axis: "left", type: "line", color: "#2563eb", visible: true },
      { id: "us_usdcny", axis: "right", type: "area", color: "#0d9488", visible: true },
    ],
  },
  {
    key: "cn_growth_inflation",
    label: "中国增长与通胀剪刀差",
    title: "中国官方制造业 PMI 与 CPI / PPI 通胀剪刀差",
    subtitle: "左轴：CPI / PPI 同比 (%) · 右轴：官方制造业 PMI (点)",
    range: "5Y",
    items: [
      { id: "cn_cpi_yoy", axis: "left", type: "line", color: "#d94848", visible: true },
      { id: "cn_ppi_yoy", axis: "left", type: "area", color: "#2563eb", visible: true },
      { id: "cn_pmi_mfg", axis: "right", type: "line", color: "#6366f1", visible: true },
    ],
  },
  {
    key: "us_cycle_oil",
    label: "美国通胀、就业与油价周期",
    title: "美国 CPI 通胀、联邦基金利率与 WTI 原油周期",
    subtitle: "左轴：美国 CPI 与联邦基金利率 (%) · 右轴：WTI 原油 (美元/桶)",
    range: "10Y",
    items: [
      { id: "us_cpi_yoy", axis: "left", type: "line", color: "#d94848", visible: true },
      { id: "us_fed_funds", axis: "left", type: "line", color: "#2563eb", visible: true },
      { id: "us_wti_crude", axis: "right", type: "area", color: "#ca8a04", visible: true },
    ],
  },
  {
    key: "g2_m2_liquidity",
    label: "中美 G2 M2 流动性对比",
    title: "中美 G2 广义货币供应量（M2 同比）流动性周期",
    subtitle: "左轴：中国 M2 同比 (%) · 右轴：美国 M2 同比 (%)",
    range: "10Y",
    items: [
      { id: "cn_m2_yoy", axis: "left", type: "line", color: "#d94848", visible: true },
      { id: "us_m2_yoy", axis: "right", type: "area", color: "#2563eb", visible: true },
    ],
  },
  {
    key: "tips_vs_sp500",
    label: "美债 TIPS 实际利率 vs 标普 500",
    title: "美国 10Y TIPS 实际利率与标普 500 估值锚",
    subtitle: "左轴：10Y TIPS 实际利率 (%) · 右轴：标普 500 指数 (点)",
    range: "5Y",
    items: [
      { id: "us_real_10y_tips", axis: "left", type: "line", color: "#2563eb", visible: true },
      { id: "us_sp500", axis: "right", type: "area", color: "#0d9488", visible: true },
    ],
  },
];

const BUILTIN_EVENTS = [
  { id: "ev_lehman", date: "2008-09-15", label: "雷曼危机", enabled: false },
  { id: "ev_811", date: "2015-08-11", label: "811汇改", enabled: false },
  { id: "ev_covid", date: "2020-03-01", label: "全球疫情", enabled: true },
  { id: "ev_fed22", date: "2022-03-16", label: "美联储激进加息", enabled: true },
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

function encodeStudioConfig(state) {
  const payload = {
    t: state.title,
    s: state.subtitle,
    r: state.range,
    p: state.posterTheme,
    rec: state.showRecessions ? 1 : 0,
    it: state.items.map((x) => [x.id, x.axis, x.type, x.color, x.visible ? 1 : 0]),
    ev: state.events.filter((e) => e.enabled).map((e) => [e.date, e.label]),
  };
  const json = JSON.stringify(payload);
  return btoa(unescape(encodeURIComponent(json)));
}

function decodeStudioConfig(routeCfg = "") {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = routeCfg || params.get("cfg");
    if (!raw) return null;
    const json = decodeURIComponent(escape(atob(raw)));
    const p = JSON.parse(json);
    if (!Array.isArray(p.it) || !p.it.length) return null;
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
      items: p.it.slice(0, 4).map(([id, axis, type, color, vis]) => ({
        id,
        axis: axis === "right" ? "right" : "left",
        type: ["line", "area", "bar"].includes(type) ? type : "line",
        color: color || "#c2410c",
        visible: vis !== 0,
      })),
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

  // Full poster background
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, out.width, out.height);

  // Editorial top accent rule
  ctx.fillStyle = th.accentCol;
  ctx.fillRect(0, 0, out.width, topBarH);

  // Kicker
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

  // Subtle chart frame
  ctx.fillStyle = th.cardBg;
  ctx.strokeStyle = th.borderCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(padX - 10, topH - 10, canvas.width + 20, canvas.height + 20, 12);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(canvas, padX, topH);

  // Editorial Footer & Stamp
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
  ctx.font = "700 18px Georgia, serif";
  ctx.textAlign = "right";
  ctx.fillText("MacroView Next · v2.1", out.width - padX, footY + footH / 2);

  const link = document.createElement("a");
  link.download = filename;
  link.href = out.toDataURL("image/png");
  link.click();
}

export async function mountStudioView(container, ctx, routeState = {}) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];

  const firstTpl = STUDIO_TEMPLATES[0];
  const decoded = decodeStudioConfig(routeState?.cfg);
  const state = {
    title: decoded ? decoded.title : firstTpl.title,
    subtitle: decoded ? decoded.subtitle : firstTpl.subtitle,
    range: decoded ? decoded.range : firstTpl.range,
    posterTheme: decoded ? decoded.posterTheme : "ft",
    showRecessions: decoded ? decoded.showRecessions : true,
    items: decoded ? decoded.items : firstTpl.items.map((x) => ({ ...x })),
    events: decoded?.events ? decoded.events : BUILTIN_EVENTS.map((e) => ({ ...e })),
  };

  let lastRendered = null;
  let resizeObs = null;

  container.innerHTML = `
    <div class="mv-preset-bar" id="studioTemplates" style="margin-bottom:14px">
      <span class="mv-muted" style="font-weight:600">一键灵感模板：</span>
      ${STUDIO_TEMPLATES.map((t) => `<button type="button" class="mv-preset-chip" data-tpl="${t.key}">${t.label}</button>`).join("")}
    </div>

    <div class="mv-workspace-shell mv-workspace-wide mv-fade-in" id="studioShell">
      <!-- Left Config Panel -->
      <aside class="mv-vrail">
        <div class="mv-rail-head">
          <span class="mv-rail-title">STUDIO · CONFIG</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body" id="studioRailBody">
          <details class="mv-rail-acc" open>
            <summary><span>01 · 组合序列（最多 4 条）</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <div style="display:flex;gap:6px">
                <select id="selAddSeries" class="mv-select" style="flex:1;min-width:0">
                  ${indicators.map((i) => `<option value="${i.id}">${i.name} (${i.unit})</option>`).join("")}
                </select>
                <button type="button" id="btnAddSeries" class="mv-btn mv-btn-primary">+ 添加</button>
              </div>
              <div id="studioSeriesList" class="mv-studio-list"></div>
            </div>
          </details>

          <details class="mv-rail-acc" id="studioStyleAcc">
            <summary><span>02 · 海报标题与出版风格</span><span class="mv-drawer-caret">▾</span></summary>
            <div class="mv-studio-block" style="padding-top:8px">
              <input id="inpStudioTitle" type="text" class="mv-input" style="width:100%" value="${state.title.replace(/"/g, "&quot;")}" placeholder="主标题" />
              <input id="inpStudioSub" type="text" class="mv-input" style="width:100%;margin-top:6px" value="${state.subtitle.replace(/"/g, "&quot;")}" placeholder="副标题 / 轴说明" />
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
            <h1 id="previewTitle" style="margin:0;font-size:20px;font-family:var(--mv-font-serif)">${state.title}</h1>
            <p id="previewSub" class="mv-muted" style="margin:4px 0 0">${state.subtitle}</p>
          </div>
          <div class="mv-btn-group">
            <div class="mv-seg" id="studioRangeSeg">
              ${["1Y", "3Y", "5Y", "10Y", "MAX"].map((r) => `<button type="button" class="mv-seg-btn ${r === state.range ? "active" : ""}" data-srange="${r}">${r}</button>`).join("")}
            </div>
            <label class="mv-btn mv-btn-sm" style="cursor:pointer">
              <input id="chkStudioRec" type="checkbox" ${state.showRecessions ? "checked" : ""} style="margin:0" /> 衰退带
            </label>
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
          <span>MacroView Next · 数据来源：国家统计局、人民银行、美联储 (FRED)、欧洲央行、美国财政部</span>
          <span id="posterThemeHint" class="num">当前导出风格：${POSTER_THEMES[state.posterTheme].label}</span>
        </div>
      </section>
    </div>
  `;

  const seriesListEl = container.querySelector("#studioSeriesList");
  const eventChecksEl = container.querySelector("#studioEventChecks");
  const studioCanvas = container.querySelector("#studioCanvas");
  const studioTooltip = container.querySelector("#studioTooltip");
  bindCollapsibleRail(container.querySelector("#studioShell"), "studio");
  container.querySelector("#studioStyleAcc")?.addEventListener("toggle", () => {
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
                <span class="mv-tree-item-name" style="font-weight:600;font-size:12.5px">${meta?.name || item.id}</span>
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
          <span>${ev.date.slice(0, 7)} ${ev.label}</span>
        </label>`
      )
      .join("");
  };

  const renderChart = async () => {
    const activeItems = state.items.filter((x) => x.visible);
    if (!activeItems.length) {
      renderTimeSeriesChart(studioCanvas, studioTooltip, { dates: [], timestamps: [], series: [] });
      container.querySelector("#studioLegend").innerHTML = `<span class="mv-muted">请至少勾选或添加 1 条序列</span>`;
      return;
    }

    const loaded = await Promise.all(
      activeItems.map(async (item) => ({
        item,
        meta: store.getIndicatorMeta(item.id),
        series: await store.loadSeries(item.id),
      }))
    );

    const { dates, timestamps, alignedValues } = alignMultiSeries(loaded, state.range);
    const seriesCfg = loaded.map((entry, i) => ({
      name: entry.meta?.name || entry.item.id,
      values: alignedValues[i],
      unit: entry.meta?.unit || "",
      color: entry.item.color,
      axis: entry.item.axis,
      type: entry.item.type,
      latest: entry.meta?.latest_value,
    }));

    const activeEvents = state.events.filter((e) => e.enabled);
    lastRendered = { seriesCfg, activeEvents, dates };

    container.querySelector("#studioLegend").innerHTML =
      `<div class="mv-legend-items">` +
      seriesCfg
        .map(
          (s) =>
            `<span><i class="mv-legend-dot" style="background:${s.color}"></i>${s.name} (${s.axis === "right" ? "右" : "左"} · 最新 <strong class="num">${formatNum(s.latest)} ${s.unit}</strong>)</span>`
        )
        .join("") +
      `</div>`;

    renderTimeSeriesChart(studioCanvas, studioTooltip, {
      dates,
      timestamps,
      series: seriesCfg,
      recessions: manifest.recessions_us || [],
      showRecessions: state.showRecessions,
      events: activeEvents,
    });
  };

  // Event bindings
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
          <div class="mv-studio-saved-row" data-pid="${p.id}">
            <button type="button" class="mv-studio-saved-load" data-load-preset="${p.id}" title="${(p.title || "").replace(/"/g, "&quot;")}">
              <span>${p.title || "未命名方案"}</span>
              <span class="mv-muted mono">${(p.items || []).length} 条 · ${p.range || "5Y"}</span>
            </button>
            <button type="button" class="mv-icon-btn" data-del-preset="${p.id}" aria-label="删除方案" title="删除方案">${icon("trash", 12)}</button>
          </div>
        `
      )
      .join("");
  };
  renderSavedPresets();

  container.querySelector("#btnSaveStudioPreset")?.addEventListener("click", () => {
    if (!state.items.length) {
      ctx.toast("请先至少添加 1 条指标序列");
      return;
    }
    const preset = {
      id: `st_${Date.now().toString(36)}`,
      title: (state.title || "自定义宏观画布").trim().slice(0, 60),
      subtitle: (state.subtitle || "").trim().slice(0, 100),
      range: state.range,
      posterTheme: state.posterTheme,
      showRecessions: Boolean(state.showRecessions),
      items: state.items.map((x) => ({ ...x })),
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
    state.items = (preset.items || []).map((x) => ({ ...x }));
    if (Array.isArray(preset.events) && preset.events.length) {
      state.events = preset.events.map((ev) => ({ ...ev }));
    }
    container.querySelector("#inpStudioTitle").value = state.title;
    container.querySelector("#inpStudioSub").value = state.subtitle;
    container.querySelector("#previewTitle").textContent = state.title;
    container.querySelector("#previewSub").textContent = state.subtitle;
    container.querySelector("#chkStudioRec").checked = state.showRecessions;
    container.querySelectorAll("#studioRangeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.srange === state.range));
    container.querySelectorAll("#posterThemeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.ptheme === state.posterTheme));
    container.querySelector("#posterThemeHint").textContent = `当前导出风格：${POSTER_THEMES[state.posterTheme].label}`;
    renderControls();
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
      ctx.toast("最多支持同时叠加 4 条宏观序列");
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

  container.querySelector("#btnShareStudio").addEventListener("click", async () => {
    const encoded = encodeStudioConfig(state);
    const shareUrl = `${window.location.origin}${window.location.pathname}?view=studio&cfg=${encodeURIComponent(encoded)}#studio`;
    window.history.replaceState(null, "", `?view=studio&cfg=${encodeURIComponent(encoded)}#studio`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      ctx.toast("已复制制图工坊分享链接（打开自动还原配置）");
    } catch {
      ctx.toast("已将配置编码至地址栏，可直接复制链接");
    }
  });

  container.querySelector("#btnExportStudioPng").addEventListener("click", () => {
    if (!lastRendered) return;
    const legendItems = lastRendered.seriesCfg.map((s) => ({
      color: s.color,
      label: `${s.name} (${formatNum(s.latest)} ${s.unit})`,
    }));
    const today = new Date().toISOString().slice(0, 10);
    exportPublicationPoster(studioCanvas, `macroview-poster-${state.posterTheme}-${today}.png`, {
      title: state.title || "MacroView Next 多序列宏观研报图卡",
      subtitle: state.subtitle,
      posterTheme: state.posterTheme,
      legendItems,
      watermark: `数据来源：国家统计局 / 人民银行 / 美联储 (FRED) / 欧央行 / World Bank · ${today}`,
    });
    ctx.toast(`已导出 2x 出版级海报（${POSTER_THEMES[state.posterTheme].label}）`);
  });

  renderControls();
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
