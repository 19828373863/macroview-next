/**
 * MacroView Next Embeddable Widget Runtime (Notion / Obsidian / Craft / HTML iframe)
 * URL params:
 *   type=kpi|chart|ticker|clock|curve
 *   id=<indicator_id>           (kpi / chart)
 *   cmp=<indicator_id>          (chart optional dual-axis compare)
 *   ids=<id1,id2,...>           (ticker, up to 6)
 *   range=1Y|3Y|5Y|10Y|MAX      (chart)
 *   mode=both|cn|us             (clock)
 *   span=8|16|32                (clock)
 *   market=cn|us                (curve)
 *   theme=light|dark|notion-dark|auto
 *   bg=transparent              (optional)
 *   border=0                    (optional)
 */
import {
  alignSeriesWindow,
  computeCycleClock,
  formatDelta,
  formatNum,
  freqLabel,
} from "./analytics.js";
import {
  renderCycleClockChart,
  renderTimeSeriesChart,
  renderYieldCurveChart,
} from "./charts.js";
import { store } from "./store.js";

const root = document.getElementById("embedRoot");
const sp = new URLSearchParams(window.location.search);

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let ewSparkSeq = 0;

function renderSparkSvg(values, colorVar = "--mv-series-1", w = 96, h = 34) {
  if (!Array.isArray(values) || values.length < 2) return "";
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (nums.length < 2) return "";
  const gid = `ewSpk${++ewSparkSeq}`;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const coords = nums.map((v, i) => [
    ((i / (nums.length - 1)) * (w - 6) + 3).toFixed(1),
    (h - 4 - ((v - min) / span) * (h - 8)).toFixed(1),
  ]);
  const pts = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const areaPts = `${coords[0][0]},${h - 1} ${pts} ${coords.at(-1)[0]},${h - 1}`;
  const last = coords.at(-1);
  return (
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" style="flex-shrink:0;overflow:visible">` +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="var(${colorVar})" stop-opacity="0.22"/>` +
    `<stop offset="100%" stop-color="var(${colorVar})" stop-opacity="0.01"/>` +
    `</linearGradient></defs>` +
    `<polygon fill="url(#${gid})" points="${areaPts}" />` +
    `<polyline fill="none" stroke="var(${colorVar})" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" points="${pts}" />` +
    `<circle cx="${last[0]}" cy="${last[1]}" r="4.2" fill="var(${colorVar})" opacity="0.18" />` +
    `<circle cx="${last[0]}" cy="${last[1]}" r="2.1" fill="var(${colorVar})" />` +
    `</svg>`
  );
}

function explorerUrl(id, extra = "") {
  return `./index.html?view=explorer&id=${encodeURIComponent(id)}${extra}#explorer`;
}

async function mountKpiWidget(manifest) {
  const id = (sp.get("id") || "cn_pmi_mfg").trim();
  const meta = store.getIndicatorMeta(id) || (manifest.indicators || [])[0];
  if (!meta) throw new Error("未找到指定宏观指标");
  await store.loadSparklines();
  const fresh = store.getIndicatorMeta(meta.id) || meta;
  const chg = fresh.chg;
  const deltaCls = chg > 0 ? "is-up" : chg < 0 ? "is-down" : "";
  const pct = fresh.percentile_5y ?? 50;
  const sparkCol = fresh.region === "美国" ? "--mv-series-2" : "--mv-series-1";

  root.innerHTML = `
    <div class="mv-ew-head">
      <div style="min-width:0">
        <h1 class="mv-ew-title">${esc(fresh.name)}</h1>
        <div class="mv-ew-sub">${esc(fresh.region)} · ${freqLabel(fresh.freq)} · ${esc(fresh.source)}</div>
      </div>
      <span class="mv-muted num" style="font-size:0.74rem;white-space:nowrap">${esc(fresh.latest_date)}</span>
    </div>
    <div class="mv-ew-kpi-mid">
      <div>
        <div class="mv-ew-val-row">
          <span class="mv-ew-big num">${formatNum(fresh.latest_value)}</span>
          <span class="mv-card-unit">${esc(fresh.unit)}</span>
        </div>
        <span class="mv-delta-inline ${deltaCls} num">较上期 ${formatDelta(chg, fresh.unit)}</span>
      </div>
      ${renderSparkSvg(fresh.sparkline || [], sparkCol, 108, 38)}
    </div>
    <div class="mv-pct-bar-wrap" style="margin-top:8px">
      <div class="mv-pct-label">
        <span>近 5 年分位</span>
        <strong class="num">${pct}%</strong>
      </div>
      <div class="mv-pct-track">
        <span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, pct))}%"></span>
      </div>
    </div>
    <div class="mv-ew-foot">
      <span class="num">更新 ${esc((manifest.generated_at || "").slice(0, 10))}</span>
      <a class="mv-ew-brand" href="${explorerUrl(fresh.id)}" target="_blank" rel="noopener noreferrer">MacroView 详情 ↗</a>
    </div>
  `;
}

async function mountTickerWidget(manifest) {
  await store.loadSparklines();
  const defaultIds = ["cn_pmi_mfg", "cn_cpi_yoy", "us_unrate", "us_cpi_yoy"];
  const raw = (sp.get("ids") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ids = (raw.length ? raw : defaultIds).slice(0, 6);
  const items = ids.map((id) => store.getIndicatorMeta(id)).filter(Boolean);
  if (!items.length) throw new Error("未找到有效指标 ID");

  root.innerHTML = `
    <div class="mv-ew-head" style="margin-bottom:8px">
      <h1 class="mv-ew-title">${esc(sp.get("title") || "宏观核心指标看板")}</h1>
      <span class="mv-muted num" style="font-size:0.73rem">${items.length} 项 · 更新 ${esc((manifest.generated_at || "").slice(0, 10))}</span>
    </div>
    <div class="mv-ew-ticker-grid">
      ${items
        .map((ind) => {
          const chg = ind.chg;
          const dCls = chg > 0 ? "is-up" : chg < 0 ? "is-down" : "";
          const sCol = ind.region === "美国" ? "--mv-series-2" : "--mv-series-1";
          return `
            <a class="mv-ew-ticker-cell" href="${explorerUrl(ind.id)}" target="_blank" rel="noopener noreferrer">
              <div style="display:flex;justify-content:space-between;gap:6px;align-items:baseline">
                <strong style="font-size:0.8rem;line-height:1.35">${esc(ind.name)}</strong>
                <span class="mv-muted num" style="font-size:0.69rem;white-space:nowrap">P${ind.percentile_5y ?? "—"}</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:8px">
                <div>
                  <div class="num" style="font-size:1.18rem;font-weight:700;line-height:1.1">${formatNum(ind.latest_value)}<span class="mv-card-unit">${esc(ind.unit)}</span></div>
                  <span class="mv-delta-inline ${dCls} num" style="font-size:0.7rem">${formatDelta(chg, ind.unit)}</span>
                </div>
                ${renderSparkSvg(ind.sparkline || [], sCol, 72, 26)}
              </div>
            </a>
          `;
        })
        .join("")}
    </div>
    <div class="mv-ew-foot">
      <span>点击任意卡片查看完整历史与统计口径</span>
      <a class="mv-ew-brand" href="./index.html#pulse" target="_blank" rel="noopener noreferrer">MacroView ↗</a>
    </div>
  `;
}

async function mountChartWidget(manifest) {
  const id = (sp.get("id") || "us_cpi_yoy").trim();
  const cmpId = (sp.get("cmp") || "").trim();
  const validRanges = ["1Y", "3Y", "5Y", "10Y", "MAX"];
  let range = validRanges.includes((sp.get("range") || "5Y").toUpperCase())
    ? (sp.get("range") || "5Y").toUpperCase()
    : "5Y";

  const pMeta = store.getIndicatorMeta(id) || (manifest.indicators || [])[0];
  if (!pMeta) throw new Error("未找到指定指标");
  const cMeta = cmpId && cmpId !== pMeta.id ? store.getIndicatorMeta(cmpId) : null;

  const [pSeries, cSeries] = await Promise.all([
    store.loadSeries(pMeta.id),
    cMeta ? store.loadSeries(cMeta.id) : Promise.resolve(null),
  ]);

  const chgCls = pMeta.chg > 0 ? "is-up" : pMeta.chg < 0 ? "is-down" : "";
  root.innerHTML = `
    <div class="mv-ew-head">
      <div style="min-width:0">
        <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap">
          <h1 class="mv-ew-title">${esc(pMeta.name)}${cMeta ? ` × ${esc(cMeta.name)}` : ""}</h1>
          <span class="num" style="font-weight:700;font-size:1.05rem">${formatNum(pMeta.latest_value)}<span class="mv-card-unit">${esc(pMeta.unit)}</span></span>
          <span class="mv-delta-inline ${chgCls} num" style="margin:0;font-size:0.74rem">${formatDelta(pMeta.chg, pMeta.unit)}</span>
        </div>
        <div class="mv-ew-sub">${esc(pMeta.region)} · ${freqLabel(pMeta.freq)} · ${esc(pMeta.source)} · 最新 ${esc(pMeta.latest_date)}</div>
      </div>
      <div class="mv-ew-range-bar" id="ewRangeBar" role="group" aria-label="时间窗口">
        ${validRanges.map((r) => `<button type="button" class="mv-ew-range-btn ${r === range ? "active" : ""}" data-ewr="${r}">${r}</button>`).join("")}
      </div>
    </div>
    <div class="mv-ew-canvas-box" id="ewChartWrap">
      <canvas id="ewChartCanvas"></canvas>
      <div id="ewChartTip" class="mv-tooltip hidden"></div>
    </div>
    <div class="mv-ew-foot">
      <span>${cMeta ? `左轴：${esc(pMeta.name)} · 右轴：${esc(cMeta.name)}` : `5Y 分位 ${pMeta.percentile_5y ?? "—"}% · 悬停查看历史读数`}</span>
      <a class="mv-ew-brand" href="${explorerUrl(pMeta.id, cMeta ? `&cmp=${encodeURIComponent(cMeta.id)}&mode=dual` : "")}" target="_blank" rel="noopener noreferrer">MacroView 完整分析 ↗</a>
    </div>
  `;

  const canvas = root.querySelector("#ewChartCanvas");
  const tip = root.querySelector("#ewChartTip");
  const draw = () => {
    const aligned = alignSeriesWindow(pSeries, cSeries, range);
    const series = [
      {
        name: pMeta.name,
        values: aligned.primary,
        unit: pMeta.unit,
        colorVar: "--mv-series-1",
        axis: "left",
        type: pMeta.default_chart || "line",
      },
    ];
    if (cMeta && aligned.compare) {
      series.push({
        name: cMeta.name,
        values: aligned.compare,
        unit: cMeta.unit,
        colorVar: "--mv-series-2",
        axis: "right",
        type: "line",
        fill: false,
      });
    }
    renderTimeSeriesChart(canvas, tip, {
      dates: aligned.dates,
      timestamps: aligned.timestamps,
      series,
      recessions: manifest.recessions_us || [],
      showRecessions: true,
      showExtrema: !cMeta,
    });
  };

  root.querySelector("#ewRangeBar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ewr]");
    if (!b) return;
    range = b.dataset.ewr;
    root.querySelectorAll("[data-ewr]").forEach((x) => x.classList.toggle("active", x === b));
    draw();
  });
  draw();
  new ResizeObserver(() => draw()).observe(root.querySelector("#ewChartWrap"));
}

async function mountClockWidget() {
  const mode = ["both", "cn", "us"].includes(sp.get("mode")) ? sp.get("mode") : "both";
  const span = [8, 16, 32].includes(Number(sp.get("span"))) ? Number(sp.get("span")) : 8;
  const [cnPmi, cnCpi, usUnrate, usCpi] = await Promise.all([
    store.loadSeries("cn_pmi_mfg"),
    store.loadSeries("cn_cpi_yoy"),
    store.loadSeries("us_unrate"),
    store.loadSeries("us_cpi_yoy"),
  ]);
  const trails = computeCycleClock(cnPmi, cnCpi, usUnrate, usCpi, span);
  const cnLast = trails.cn.at(-1);
  const usLast = trails.us.at(-1);

  root.innerHTML = `
    <div class="mv-ew-head">
      <div>
        <h1 class="mv-ew-title">中美增长 × 通胀季度轨迹（近 ${span} 季度）</h1>
        <div class="mv-ew-sub">
          ${cnLast ? `中国 ${esc(cnLast.shortQ)} · ${esc(cnLast.quadrant.label.split(" ")[0])}` : ""}
          ${cnLast && usLast ? " · " : ""}
          ${usLast ? `美国 ${esc(usLast.shortQ)} · ${esc(usLast.quadrant.label.split(" ")[0])}` : ""}
        </div>
      </div>
      <span class="mv-badge mv-badge-brand">CYCLE CLOCK</span>
    </div>
    <div class="mv-ew-canvas-box" id="ewClockWrap">
      <canvas id="ewClockCanvas"></canvas>
      <div id="ewClockTip" class="mv-tooltip hidden"></div>
    </div>
    <div class="mv-ew-foot">
      <span>基准：中国 PMI 50 / CPI 1.2% · 美国失业率 4.2% / CPI 2.5%</span>
      <a class="mv-ew-brand" href="./index.html#pulse" target="_blank" rel="noopener noreferrer">MacroView ↗</a>
    </div>
  `;

  const canvas = root.querySelector("#ewClockCanvas");
  const tip = root.querySelector("#ewClockTip");
  const draw = () => renderCycleClockChart(canvas, tip, trails, mode);
  draw();
  new ResizeObserver(() => draw()).observe(root.querySelector("#ewClockWrap"));
}

async function mountCurveWidget() {
  const market = (sp.get("market") || "cn").toLowerCase() === "us" ? "us" : "cn";
  let title = "";
  let sub = "";
  let tenors = [];
  let curves = [];
  let spreadTxt = "";

  if (market === "cn") {
    const doc = await store.loadCnRatesCurves();
    const cgb = (doc?.curves || []).find((c) => c.key === "cgb") || (doc?.curves || [])[0];
    if (!cgb) throw new Error("中债曲线数据缺失");
    tenors = (doc.tenors || []).map((t) => t.label);
    const lat = cgb.snapshots?.latest || [];
    const y1 = cgb.snapshots?.y1 || [];
    curves = [
      { name: `中债国债最新 (${doc.latest_date || ""})`, values: lat, colorVar: "--mv-series-1" },
      { name: "1 年前", values: y1, colorVar: "--mv-text-muted", dashed: true },
    ];
    const i2 = tenors.indexOf("2Y");
    const i10 = tenors.indexOf("10Y");
    if (i2 >= 0 && i10 >= 0 && Number.isFinite(lat[i10]) && Number.isFinite(lat[i2])) {
      spreadTxt = `10Y−2Y: ${((lat[i10] - lat[i2]) * 100).toFixed(0)}bp`;
    }
    title = "中国国债收益率曲线 (中债估值)";
    sub = `数据截至 ${doc.latest_date || "—"} · 实线为最新，虚线为 1 年前`;
  } else {
    const specs = [
      ["3M", "us_3m_yield"], ["6M", "us_6m_yield"], ["1Y", "us_1y_yield"],
      ["2Y", "us_2y_yield"], ["5Y", "us_5y_yield"], ["10Y", "us_10y_yield"],
      ["20Y", "us_20y_yield"], ["30Y", "us_30y_yield"],
    ];
    const loaded = await Promise.all(specs.map(([, id]) => store.loadSeries(id)));
    tenors = specs.map(([lbl]) => lbl);
    const lat = loaded.map((s) => s?.points?.at(-1)?.[1] ?? null);
    const prev = loaded.map((s) => {
      const pts = s?.points || [];
      return pts.length > 252 ? pts[pts.length - 253][1] : pts[0]?.[1] ?? null;
    });
    const latestD = loaded[5]?.points?.at(-1)?.[0] || "";
    curves = [
      { name: `美债最新 (${latestD})`, values: lat, colorVar: "--mv-series-2" },
      { name: "约 1 年前", values: prev, colorVar: "--mv-text-muted", dashed: true },
    ];
    if (Number.isFinite(lat[5]) && Number.isFinite(lat[3])) {
      spreadTxt = `10Y−2Y: ${((lat[5] - lat[3]) * 100).toFixed(0)}bp`;
    }
    title = "美国国债收益率曲线 (FRED)";
    sub = `数据截至 ${latestD || "—"} · 实线为最新，虚线为 1 年前`;
  }

  root.innerHTML = `
    <div class="mv-ew-head">
      <div>
        <h1 class="mv-ew-title">${esc(title)}</h1>
        <div class="mv-ew-sub">${esc(sub)}</div>
      </div>
      ${spreadTxt ? `<span class="mv-badge mv-badge-brand num">${esc(spreadTxt)}</span>` : ""}
    </div>
    <div class="mv-ew-canvas-box" id="ewCurveWrap">
      <canvas id="ewCurveCanvas"></canvas>
      <div id="ewCurveTip" class="mv-tooltip hidden"></div>
    </div>
    <div class="mv-ew-foot">
      <span>悬停曲线节点查看各期限收益率</span>
      <a class="mv-ew-brand" href="./index.html?view=lab&tab=${market === "cn" ? "cnrates" : "yieldcurve"}#lab" target="_blank" rel="noopener noreferrer">MacroView 曲线台 ↗</a>
    </div>
  `;

  const canvas = root.querySelector("#ewCurveCanvas");
  const tip = root.querySelector("#ewCurveTip");
  const draw = () => renderYieldCurveChart(canvas, tip, { tenors, curves });
  draw();
  new ResizeObserver(() => draw()).observe(root.querySelector("#ewCurveWrap"));
}

async function boot() {
  try {
    const manifest = await store.loadManifest();
    const type = (sp.get("type") || "chart").toLowerCase();
    if (type === "kpi") await mountKpiWidget(manifest);
    else if (type === "ticker") await mountTickerWidget(manifest);
    else if (type === "clock") await mountClockWidget();
    else if (type === "curve") await mountCurveWidget();
    else await mountChartWidget(manifest);
  } catch (err) {
    root.innerHTML = `<div class="mv-loading-screen" style="min-height:100%"><p class="mv-muted">小组件加载失败：${esc(err?.message || err)}</p></div>`;
  }
}

boot();
