/**
 * View 1: Editorial Macro Front Page (v2.0)
 * - Editorial Masthead Hero with live dynamically synthesized macro headline
 * - 4 Hero Macro Gauge Bento Cards (SVG semi-circular gauges + live signals)
 * - China-US Macro Cycle Clock 2.0 (8/16/32 quarters + Play/Pause trail animation + active quadrant highlights)
 * - Compact Anomaly Ticker Strip (Top 4 Highs + Top 4 Lows)
 * - 72-Indicator Matrix with Core-Only toggle, Card/Compact Table switch & area-filled sparklines
 */
import {
  computeCycleClock,
  computeFinancialStressIndex,
  computeSahmRule,
  formatDelta,
  formatNum,
  freqLabel,
} from "../analytics.js";
import { renderCycleClockChart } from "../charts.js";
import { icon } from "../icons.js";
import { animateStageSwap, syncGlidersIn } from "../motion.js";
import { buildHierarchicalBuckets, sortSubGroups, store } from "../store.js";

let sparkUid = 0;

function renderSparklineSvg(values, colorVar) {
  if (!Array.isArray(values) || values.length < 2) {
    return `<svg class="mv-spark-svg" viewBox="0 0 96 34"></svg>`;
  }
  const gid = `mvSpk${++sparkUid}`;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-6, max - min);
  const coords = values.map((v, i) => {
    const x = Number(((i / (values.length - 1)) * 90 + 2).toFixed(1));
    const y = Number((30 - ((v - min) / span) * 24).toFixed(1));
    return [x, y];
  });
  const linePts = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const areaPts = `${coords[0][0]},33 ${linePts} ${coords[coords.length - 1][0]},33`;
  const [lastX, lastY] = coords[coords.length - 1];
  return (
    `<svg class="mv-spark-svg" viewBox="0 0 96 34" aria-hidden="true">` +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="var(${colorVar})" stop-opacity="0.24"/>` +
    `<stop offset="100%" stop-color="var(${colorVar})" stop-opacity="0.01"/>` +
    `</linearGradient></defs>` +
    `<polygon fill="url(#${gid})" points="${areaPts}" />` +
    `<polyline fill="none" stroke="var(${colorVar})" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" points="${linePts}" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="4.2" fill="var(${colorVar})" opacity="0.18" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="2.1" fill="var(${colorVar})" />` +
    `</svg>`
  );
}

/**
 * Swiss Quantitative Horizontal Tick & Threshold Ruler (replaces toy semi-circular gauges).
 */
function renderSwissRulerHtml(value, min, max, threshold = null, leftLabel = "", rightLabel = "") {
  const clamped = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  const pct = Math.max(2, Math.min(98, ((clamped - min) / Math.max(1e-6, max - min)) * 100));
  const tPct =
    threshold !== null && Number.isFinite(threshold)
      ? Math.max(2, Math.min(98, ((threshold - min) / Math.max(1e-6, max - min)) * 100))
      : null;
  return (
    `<div class="mv-ruler-wrap" aria-hidden="true">` +
    `<div class="mv-ruler-track">` +
    `<span class="mv-ruler-fill" style="width:${pct.toFixed(1)}%"></span>` +
    `<span class="mv-ruler-mid"></span>` +
    (tPct !== null ? `<span class="mv-ruler-thresh" style="left:${tPct.toFixed(1)}%"></span>` : "") +
    `<span class="mv-ruler-tick" style="left:${pct.toFixed(1)}%"></span>` +
    `</div>` +
    (leftLabel || rightLabel
      ? `<div class="mv-ruler-labels"><span>${leftLabel}</span><span>${rightLabel}</span></div>`
      : "") +
    `</div>`
  );
}

export async function mountPulseView(container, ctx) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();
  const byId = new Map(indicators.map((i) => [i.id, i]));
  const totalObs = indicators.reduce((acc, i) => acc + (i.count || 0), 0);

  const coreCount = indicators.filter((i) => i.important).length;
  let activeGroup = "全部";
  let activeSubGroup = "ALL";
  let onlyCore = true;
  let groupedMode = true;
  let listViewMode = "cards"; // cards | table
  let searchQuery = "";
  let isDestroyed = false;

  let clockMode = "both";
  let clockQuarters = 8;
  let clockSeriesCache = null;
  let clockTrails = null;
  let clockAnimStep = null;
  let clockAnimTimer = null;
  let clockResizeObs = null;

  const highAlerts = indicators.filter((i) => i.percentile_5y !== null && i.percentile_5y >= 85).slice(0, 4);
  const lowAlerts = indicators.filter((i) => i.percentile_5y !== null && i.percentile_5y <= 15).slice(0, 4);

  // Instant readouts from manifest for immediate first-paint Hero Cards
  const cnPmi = byId.get("cn_pmi_mfg");
  const cnCpi = byId.get("cn_cpi_yoy");
  const cnM1 = byId.get("cn_m1_yoy");
  const cnM2 = byId.get("cn_m2_yoy");
  const cn10y = byId.get("cn_10y_yield");
  const us10y = byId.get("us_10y_yield");
  const usTips = byId.get("us_real_10y_tips");
  const usCny = byId.get("us_usdcny");
  const us10y3m = byId.get("us_10y3m_spread");
  const us10y2y = byId.get("us_10y2y_spread");
  const usNfci = byId.get("us_nfci");

  const cnUsSpread =
    cn10y && us10y ? Number((cn10y.latest_value - us10y.latest_value).toFixed(2)) : null;
  const m1m2Spread =
    cnM1 && cnM2 ? Number((cnM1.latest_value - cnM2.latest_value).toFixed(2)) : null;

  container.innerHTML = `
    <!-- 1. Quiet Editorial Masthead -->
    <section class="mv-regime-bar mv-fade-in">
      <div class="mv-regime-left">
        <h1 id="mastheadHeadline" class="mv-regime-headline">全球宏观脉搏</h1>
      </div>
      <div class="mv-regime-right">
        <span id="mastheadSub" class="mv-regime-stat num">${indicators.length} 项官方序列 · 更新 ${(manifest.generated_at || "").slice(0, 10)}</span>
      </div>
    </section>

    <!-- 2. 4-Cell Flush 1px Swiss KPI Grid -->
    <section class="mv-gauges-grid mv-fade-in">
      <article class="mv-gauge-card" id="gaugeCardCn" title="进入中国三组核心差值数据">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">中国制造业 PMI</span>
          <span id="gaugeCnQuad" class="mv-muted num" style="font-size:0.74rem">${cnPmi?.latest_date?.slice(0, 7) || ""}</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div class="mv-gauge-num">${cnPmi ? formatNum(cnPmi.latest_value, 1) : "—"}</div>
          </div>
          <span id="gaugeCnSparkHost" style="display:contents">${renderSparklineSvg(cnPmi?.sparkline || [], "--mv-series-1")}</span>
        </div>
        ${renderSwissRulerHtml(cnPmi?.latest_value ?? 50, 45, 55, 50, "45", "55")}
        <div class="mv-gauge-foot">
          <span class="num">CPI ${cnCpi ? `${formatNum(cnCpi.latest_value, 1)}%` : "—"} · M1−M2 ${m1m2Spread !== null ? `${m1m2Spread > 0 ? "+" : ""}${m1m2Spread}%` : "—"}</span>
          <span>差值 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardSahm" title="进入萨姆规则与期限利差模型">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">美国萨姆规则</span>
          <span id="gaugeSahmBadge" class="mv-badge">—</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div id="gaugeSahmVal" class="mv-gauge-num">—</div>
          </div>
          <span id="gaugeSahmSparkHost" style="display:contents"></span>
        </div>
        <div id="gaugeSahmRuler">${renderSwissRulerHtml(0, 0, 1.0, 0.5, "0%", "1%")}</div>
        <div class="mv-gauge-foot">
          <span id="gaugeSahmDate" class="num">失业率 3M 均值偏离</span>
          <span>详情 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardStress" title="进入 6 因子综合分值模型">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">6 因子综合分值</span>
          <span id="gaugeStressBadge" class="mv-badge">—</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div id="gaugeStressVal" class="mv-gauge-num">—</div>
          </div>
          <span id="gaugeStressSparkHost" style="display:contents"></span>
        </div>
        <div id="gaugeStressRuler">${renderSwissRulerHtml(50, 0, 100, 60, "0", "100")}</div>
        <div class="mv-gauge-foot">
          <span id="gaugeStressDrivers">NFCI ${usNfci ? formatNum(usNfci.latest_value, 2) : "—"}</span>
          <span>明细 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardAnchors" title="对比美债 TIPS 实际利率与标普 500">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">美债 10Y TIPS 实际利率</span>
          <span class="mv-muted num" style="font-size:0.74rem">P${usTips?.percentile_5y ?? 50}</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div class="mv-gauge-num">${usTips ? `${formatNum(usTips.latest_value)}%` : "—"}</div>
          </div>
          <span id="gaugeTipsSparkHost" style="display:contents">${renderSparklineSvg(usTips?.sparkline || [], "--mv-series-4")}</span>
        </div>
        ${renderSwissRulerHtml(usTips?.percentile_5y ?? 50, 0, 100, null, "P0", "P100")}
        <div class="mv-gauge-foot">
          <span class="num">中美 10Y ${cnUsSpread !== null ? `${cnUsSpread > 0 ? "+" : ""}${cnUsSpread}%` : "—"} · 汇率 ${usCny ? formatNum(usCny.latest_value, 2) : "—"}</span>
          <span>对比 →</span>
        </div>
      </article>
    </section>

    <!-- 3. China-US Macro Cycle Clock 2.0 -->
    <section class="mv-clock-section mv-fade-in">
      <div class="mv-card">
        <div class="mv-clock-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <h2 id="clockTitle">中美增长 × 通胀季度轨迹</h2>
            <button type="button" class="mv-btn mv-btn-sm mv-btn-ghost" id="btnClockGuide">${icon("book", 12)} 方法说明</button>
          </div>
          <div class="mv-clock-controls">
            <div class="mv-seg" id="clockModeSeg">
              <button type="button" class="mv-seg-btn active" data-cmode="both">中美同框</button>
              <button type="button" class="mv-seg-btn" data-cmode="cn">中国</button>
              <button type="button" class="mv-seg-btn" data-cmode="us">美国</button>
            </div>
            <select id="selClockSpan" class="mv-select" aria-label="周期跨度">
              <option value="8" selected>近 8 季度</option>
              <option value="16">近 16 季度</option>
              <option value="32">近 32 季度</option>
            </select>
            <button type="button" id="btnClockPlay" class="mv-btn mv-btn-sm">${icon("play", 11)} 播放</button>
          </div>
        </div>
        <div class="mv-clock-canvas-wrap" id="clockWrap">
          <canvas id="clockCanvas"></canvas>
          <div id="clockTooltip" class="mv-tooltip hidden"></div>
        </div>
      </div>

      <div class="mv-card mv-clock-side">
        <h2 class="mv-section-title">象限坐标定位</h2>
        <div id="clockReadings" class="mv-clock-reading">
          <span class="mv-muted">正在加载中美季度周期序列…</span>
        </div>
        <div class="mv-quad-grid" id="clockQuadGrid">
          <div class="mv-quad-box" data-quad="overheat">
            <div class="mv-quad-tags" data-qtags="overheat"></div>
            <strong>第一象限</strong>
            <span>增长 ≥ 基准 · 通胀 ≥ 基准</span>
          </div>
          <div class="mv-quad-box" data-quad="stagflation">
            <div class="mv-quad-tags" data-qtags="stagflation"></div>
            <strong>第二象限</strong>
            <span>增长 &lt; 基准 · 通胀 ≥ 基准</span>
          </div>
          <div class="mv-quad-box" data-quad="reflation">
            <div class="mv-quad-tags" data-qtags="reflation"></div>
            <strong>第三象限</strong>
            <span>增长 &lt; 基准 · 通胀 &lt; 基准</span>
          </div>
          <div class="mv-quad-box" data-quad="recovery">
            <div class="mv-quad-tags" data-qtags="recovery"></div>
            <strong>第四象限</strong>
            <span>增长 ≥ 基准 · 通胀 &lt; 基准</span>
          </div>
        </div>
        <p class="mv-muted num" style="margin:2px 0 0;font-size:0.75rem">基准线：中国 PMI 50 / CPI 1.2% · 美国失业率 4.2% / CPI 2.5%</p>
      </div>
    </section>

    <!-- 4. Compact Anomaly Ticker Strip -->
    <section class="mv-card mv-ticker-strip" aria-label="近5年历史极值提示">
      <span class="mv-ticker-label">近 5 年极值</span>
      <div class="mv-ticker-scroll" id="pulseAlerts">
        ${highAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-high" data-jump="${i.id}" title="近5年高位 · 分位 ${i.percentile_5y}%">` +
              `${i.name} <span class="num">P${i.percentile_5y}</span></button>`
          )
          .join("")}
        ${lowAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-low" data-jump="${i.id}" title="近5年低位 · 分位 ${i.percentile_5y}%">` +
              `${i.name} <span class="num">P${i.percentile_5y}</span></button>`
          )
          .join("")}
      </div>
      <div class="mv-ticker-nav" id="pulseTickerNav" aria-label="横向滚动极值条">
        <button type="button" class="mv-ticker-nav-btn" id="btnTickerPrev" aria-label="向左滚动极值条" title="向左滚动">‹</button>
        <button type="button" class="mv-ticker-nav-btn" id="btnTickerNext" aria-label="向右滚动极值条" title="向右滚动">›</button>
      </div>
    </section>

    <!-- 5. 100-Indicator Matrix (Breathable Gliding Underline Tabs + Clean Filter Row) -->
    <section>
      <div class="mv-underline-tabs" id="pulseGroupSeg" style="margin-bottom:14px">
        <button type="button" class="mv-utab active" data-group="全部">全部 (${indicators.length})</button>
        ${groups
          .map((g) => {
            const cnt = indicators.filter((i) => i.group === g).length;
            return `<button type="button" class="mv-utab" data-group="${g}">${g} (${cnt})</button>`;
          })
          .join("")}
        <button type="button" class="mv-utab" data-group="__FAV__">收藏</button>
      </div>
      <div id="pulseSubGroupBar" class="mv-subfilter-bar" style="display:none" aria-label="二级专题筛选"></div>
      <div class="mv-radar-toolbar">
        <span class="mv-muted" id="pulseHierarchyMeta">指标目录</span>
        <div class="mv-btn-group" style="flex-wrap:wrap">
          <button type="button" id="btnOnlyCore" class="mv-toggle-chip active">仅看核心 (${coreCount})</button>
          <button type="button" id="btnGroupedMode" class="mv-toggle-chip active">分层归组</button>
          <div class="mv-seg" id="listViewSeg">
            <button type="button" class="mv-seg-btn active" data-lview="cards">卡片</button>
            <button type="button" class="mv-seg-btn" data-lview="table">紧凑表</button>
          </div>
          <input id="pulseSearch" type="search" class="mv-input" placeholder="检索指标 / 二级专题 / 地区 (/)" style="min-width:215px" />
        </div>
      </div>
      <div id="pulseRadarHost"></div>
    </section>
  `;

  const hostEl = container.querySelector("#pulseRadarHost");
  const subBarEl = container.querySelector("#pulseSubGroupBar");
  const metaHintEl = container.querySelector("#pulseHierarchyMeta");
  const searchEl = container.querySelector("#pulseSearch");
  const clockCanvas = container.querySelector("#clockCanvas");
  const clockTip = container.querySelector("#clockTooltip");
  const readingsEl = container.querySelector("#clockReadings");
  const btnClockPlay = container.querySelector("#btnClockPlay");

  const renderSubGroupBar = () => {
    if (!subBarEl) return;
    if (activeGroup === "全部" || activeGroup === "__FAV__") {
      subBarEl.style.display = "none";
      subBarEl.replaceChildren();
      return;
    }
    const gIdx = Math.max(0, groups.indexOf(activeGroup));
    const pool = indicators.filter((ind) => {
      if (ind.group !== activeGroup) return false;
      if (onlyCore && !ind.important) return false;
      return true;
    });
    const counts = new Map();
    for (const ind of pool) {
      const sg = ind.sub_group || "其他";
      counts.set(sg, (counts.get(sg) || 0) + 1);
    }
    const orderedSgs = sortSubGroups(activeGroup, [...counts.keys()]);
    if (activeSubGroup !== "ALL" && !counts.has(activeSubGroup)) {
      activeSubGroup = "ALL";
    }
    subBarEl.style.display = orderedSgs.length ? "flex" : "none";
    subBarEl.innerHTML =
      `<button type="button" class="mv-subfilter-pill ${activeSubGroup === "ALL" ? "active" : ""}" data-subgroup="ALL">全部专题 <span class="mono">(${pool.length})</span></button>` +
      orderedSgs
        .map(
          (sg, si) =>
            `<button type="button" class="mv-subfilter-pill ${activeSubGroup === sg ? "active" : ""}" data-subgroup="${sg}"><span class="mono">${gIdx + 1}.${si + 1}</span> ${sg} <span class="mono">(${counts.get(sg)})</span></button>`
        )
        .join("");
  };

  const filterIndicators = () => {
    const q = searchQuery.trim().toLowerCase();
    return indicators.filter((ind) => {
      if (onlyCore && !ind.important) return false;
      if (activeGroup === "__FAV__" && !store.isFavorite(ind.id)) return false;
      if (activeGroup !== "全部" && activeGroup !== "__FAV__") {
        if (ind.group !== activeGroup) return false;
        if (activeSubGroup !== "ALL" && (ind.sub_group || "其他") !== activeSubGroup) return false;
      }
      if (q) {
        const hay = ind._searchHay || `${ind.name} ${ind.region} ${ind.group} ${ind.sub_group || ""} ${ind.source} ${ind.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const renderSingleCardHtml = (ind) => {
    const isFav = store.isFavorite(ind.id);
    const chg = ind.chg;
    const chgCls = chg > 0 ? "mv-badge-up" : chg < 0 ? "mv-badge-down" : "";
    const pct = ind.percentile_5y !== null && ind.percentile_5y !== undefined ? ind.percentile_5y : 50;
    const sparkColor = ind.region === "美国" ? "--mv-series-2" : "--mv-series-1";
    return `
      <article class="mv-ind-card" data-open-id="${ind.id}">
        <div class="mv-ind-card-top">
          <div>
            <div class="mv-ind-card-title">${ind.name}</div>
            <div class="mv-muted" style="margin-top:4px;font-size:0.76rem">${ind.region} · ${freqLabel(ind.freq)} · <span class="num">${ind.latest_date}</span></div>
          </div>
          <div class="mv-card-corner-btns">
            <button type="button" class="mv-help-dot" data-know="${ind.id}" title="读懂该指标" aria-label="读懂该指标">?</button>
            <button type="button" class="mv-star-btn ${isFav ? "active" : ""}" data-fav="${ind.id}" aria-label="收藏指标">${icon(isFav ? "starFill" : "star", 13)}</button>
          </div>
        </div>
        <div class="mv-ind-card-mid">
          <div>
            <div class="mv-card-val">${formatNum(ind.latest_value)}<span class="mv-card-unit">${ind.unit}</span></div>
            <span class="mv-delta-inline ${chg > 0 ? "is-up" : chg < 0 ? "is-down" : ""} num">较上期 ${formatDelta(chg, ind.unit)}</span>
          </div>
          ${renderSparklineSvg(ind.sparkline, sparkColor)}
        </div>
        <div class="mv-pct-bar-wrap">
          <div class="mv-pct-label">
            <span>5Y 分位</span>
            <strong class="num">${pct}%</strong>
          </div>
          <div class="mv-pct-track">
            <span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, pct))}%"></span>
          </div>
        </div>
      </article>
    `;
  };

  const renderTableHtml = (rows) => `
    <div class="mv-table-scroll" style="border:0;border-radius:0">
      <table class="mv-table">
        <thead>
          <tr>
            <th style="text-align:left">指标名称</th>
            <th>二级专题</th>
            <th>地区</th>
            <th>频次</th>
            <th>最新期</th>
            <th>最新读数</th>
            <th>较上期</th>
            <th>5年分位</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((ind) => {
              const isFav = store.isFavorite(ind.id);
              const chgCls = ind.chg > 0 ? "mv-cell-pos" : ind.chg < 0 ? "mv-cell-neg" : "";
              const pct = ind.percentile_5y !== null && ind.percentile_5y !== undefined ? `${ind.percentile_5y}%` : "—";
              return `
                <tr class="mv-clickable-row" data-open-id="${ind.id}">
                  <td style="text-align:left"><strong>${ind.name}</strong> ${ind.important ? `<span class="mv-badge mv-badge-brand" style="font-size:10px;padding:1px 5px">核心</span>` : ""}</td>
                  <td><span class="mv-badge">${ind.sub_group || "—"}</span></td>
                  <td>${ind.region}</td>
                  <td>${freqLabel(ind.freq)}</td>
                  <td class="mv-muted">${ind.latest_date}</td>
                  <td><strong>${formatNum(ind.latest_value)}</strong> <span class="mv-muted">${ind.unit}</span></td>
                  <td class="${chgCls}">${formatDelta(ind.chg, ind.unit)}</td>
                  <td>${pct}</td>
                  <td>
                    <button type="button" class="mv-help-dot" data-know="${ind.id}" title="读懂该指标">?</button>
                    <button type="button" class="mv-star-btn ${isFav ? "active" : ""}" data-fav="${ind.id}" title="收藏">${icon(isFav ? "starFill" : "star", 13)}</button>
                  </td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;

  const renderIndicators = () => {
    renderSubGroupBar();
    const list = filterIndicators();
    const buckets = buildHierarchicalBuckets(list);
    const subTotal = buckets.reduce((acc, b) => acc + b.subBuckets.length, 0);
    if (metaHintEl) {
      metaHintEl.textContent = `共 ${list.length} 项指标`;
    }
    if (!list.length) {
      hostEl.innerHTML = `<div class="mv-card" style="text-align:center;color:var(--mv-text-muted)">暂无匹配指标，请清空搜索词、关闭「仅看核心」或切换分类。</div>`;
      return;
    }

    if (!groupedMode) {
      if (listViewMode === "table") {
        hostEl.innerHTML = `<div class="mv-card" style="padding:0;overflow:hidden">${renderTableHtml(list)}</div>`;
        return;
      }
      hostEl.innerHTML = `<div class="mv-radar-grid">${list.map(renderSingleCardHtml).join("")}</div>`;
      return;
    }

    // Single-group view: render Level-2 sub-group collapsible shelves directly
    if (buckets.length === 1 && activeGroup !== "全部") {
      const gb = buckets[0];
      hostEl.innerHTML = `<div class="mv-hier-stack">${gb.subBuckets
        .map(
          (sb) => `
            <details class="mv-hier-group" open>
              <summary>
                <div style="display:flex;align-items:baseline;gap:8px">
                  <span class="mv-hier-code">${sb.code}</span>
                  <strong style="font-size:0.92rem">${sb.subGroup}</strong>
                </div>
                <span class="mv-badge mono">${sb.items.length} 项 ▾</span>
              </summary>
              <div class="mv-hier-group-body" style="${listViewMode === "table" ? "padding:0" : ""}">
                ${listViewMode === "table" ? renderTableHtml(sb.items) : `<div class="mv-radar-grid">${sb.items.map(renderSingleCardHtml).join("")}</div>`}
              </div>
            </details>
          `
        )
        .join("")}</div>`;
      return;
    }

    // Multi-group view ("全部" or "__FAV__"): expand first group by default to avoid an overwhelming wall of cards; auto-expand all when searching
    const expandAllGroups = Boolean(searchQuery.trim()) || activeGroup === "__FAV__";
    hostEl.innerHTML = `<div class="mv-hier-stack">${buckets
      .map(
        (gb, gi) => `
          <details class="mv-hier-group" ${expandAllGroups || gi === 0 ? "open" : ""}>
            <summary>
              <div style="display:flex;align-items:baseline;gap:9px;flex-wrap:wrap">
                <span class="mv-hier-code">${gb.groupNum}</span>
                <strong style="font-size:0.94rem">${gb.group}</strong>
                <span class="mv-muted" style="font-size:0.75rem">${gb.subBuckets.length} 个二级专题</span>
              </div>
              <span class="mv-muted mono" style="font-size:0.74rem">${gb.total} 项 ▾</span>
            </summary>
            <div class="mv-hier-group-body">
              ${gb.subBuckets
                .map(
                  (sb) => `
                    <div class="mv-hier-sub-block">
                      <div class="mv-hier-sub-head">
                        <span class="mv-hier-sub-title"><span class="mv-hier-code">${sb.code}</span> ${sb.subGroup}</span>
                        <span class="mv-muted mono" style="font-size:0.72rem">${sb.items.length} 项</span>
                      </div>
                      ${listViewMode === "table" ? `<div class="mv-card" style="padding:0;overflow:hidden">${renderTableHtml(sb.items)}</div>` : `<div class="mv-radar-grid">${sb.items.map(renderSingleCardHtml).join("")}</div>`}
                    </div>
                  `
                )
                .join("")}
            </div>
          </details>
        `
      )
      .join("")}</div>`;
  };

  const stopClockAnim = () => {
    if (clockAnimTimer) {
      clearInterval(clockAnimTimer);
      clockAnimTimer = null;
    }
    clockAnimStep = null;
    if (btnClockPlay) btnClockPlay.innerHTML = `${icon("play", 11)} 播放演进`;
  };

  const updateQuadHighlights = (cnNode, usNode) => {
    container.querySelectorAll("#clockQuadGrid .mv-quad-box").forEach((box) => {
      const qid = box.dataset.quad;
      const isCn = cnNode?.quadrant?.id === qid;
      const isUs = usNode?.quadrant?.id === qid;
      box.classList.toggle("mv-quad-active-both", isCn && isUs);
      box.classList.toggle("mv-quad-active-cn", isCn && !isUs);
      box.classList.toggle("mv-quad-active-us", isUs && !isCn);
      const tagHost = box.querySelector(`[data-qtags="${qid}"]`);
      if (tagHost) {
        tagHost.innerHTML =
          (isCn ? `<span class="mv-quad-tag-cn">中国当前 · ${cnNode.shortQ}</span>` : "") +
          (isUs ? `<span class="mv-quad-tag-us">美国当前 · ${usNode.shortQ}</span>` : "");
      }
    });
  };

  const drawClock = () => {
    if (!clockTrails) return;
    renderCycleClockChart(clockCanvas, clockTip, clockTrails, clockMode, {
      stepCount: clockAnimStep,
    });
    const cnArr = clockTrails.cn || [];
    const usArr = clockTrails.us || [];
    const cnIdx = clockAnimStep ? Math.min(clockAnimStep, cnArr.length) - 1 : cnArr.length - 1;
    const usIdx = clockAnimStep ? Math.min(clockAnimStep, usArr.length) - 1 : usArr.length - 1;
    const cnNode = cnIdx >= 0 ? cnArr[cnIdx] : null;
    const usNode = usIdx >= 0 ? usArr[usIdx] : null;
    updateQuadHighlights(cnNode, usNode);
  };

  const rebuildClockTrails = () => {
    if (!clockSeriesCache) return;
    const { cnPmiS, cnCpiS, usUnrateS, usCpiS } = clockSeriesCache;
    clockTrails = computeCycleClock(cnPmiS, cnCpiS, usUnrateS, usCpiS, clockQuarters);
    const cnLast = clockTrails.cn[clockTrails.cn.length - 1];
    const usLast = clockTrails.us[clockTrails.us.length - 1];
    const titleEl = container.querySelector("#clockTitle");
    if (titleEl) titleEl.textContent = `中美增长 × 通胀季度轨迹（近 ${clockQuarters} 季度）`;
    readingsEl.innerHTML = [
      cnLast
        ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i><strong>中国 ${cnLast.shortQ}</strong> · PMI <span class="num">${cnLast.rawX}</span> / CPI <span class="num">${cnLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${cnLast.quadrant.label.split(" ")[0]}</span></div>`
        : "",
      usLast
        ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i><strong>美国 ${usLast.shortQ}</strong> · 失业率 <span class="num">${usLast.rawX}%</span> / CPI <span class="num">${usLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${usLast.quadrant.label.split(" ")[0]}</span></div>`
        : "",
    ].join("");
    drawClock();
  };

  const loadCommandCenterData = async () => {
    try {
      const [cnPmiS, cnCpiS, usUnrateS, usCpiS, usVixS, usHyS, usDxyS, usTipsS, usNfciS, usBaaS] = await Promise.all([
        store.loadSeries("cn_pmi_mfg"),
        store.loadSeries("cn_cpi_yoy"),
        store.loadSeries("us_unrate"),
        store.loadSeries("us_cpi_yoy"),
        store.loadSeries("us_vix"),
        store.loadSeries("us_hy_oas"),
        store.loadSeries("us_dxy_broad"),
        store.loadSeries("us_real_10y_tips"),
        store.loadSeries("us_nfci"),
        store.loadSeries("us_baa_spread"),
      ]);

      // 1) Cycle Clock
      clockSeriesCache = { cnPmiS, cnCpiS, usUnrateS, usCpiS };
      rebuildClockTrails();
      const cnLast = clockTrails.cn[clockTrails.cn.length - 1];
      const usLast = clockTrails.us[clockTrails.us.length - 1];

      // 2) Sahm Rule Ruler
      const sahmRes = computeSahmRule(usUnrateS);
      const sahmLat = sahmRes.latest;
      if (sahmLat) {
        const sahmLbl = sahmLat.sahm >= 0.5 ? "≥ 0.50%" : "< 0.50%";
        const sahmValEl = container.querySelector("#gaugeSahmVal");
        if (sahmValEl) sahmValEl.innerHTML = `${sahmLat.sahm.toFixed(2)}<span class="mv-card-unit">%</span>`;
        const sahmRulerEl = container.querySelector("#gaugeSahmRuler");
        if (sahmRulerEl) {
          sahmRulerEl.innerHTML = renderSwissRulerHtml(sahmLat.sahm, 0, 1.0, 0.5, "0%", "1%");
        }
        const sahmSparkEl = container.querySelector("#gaugeSahmSparkHost");
        const sahmPts = (sahmRes.sahm || []).filter((v) => v !== null && Number.isFinite(v)).slice(-24);
        if (sahmSparkEl && sahmPts.length >= 2) {
          sahmSparkEl.innerHTML = renderSparklineSvg(sahmPts, "--mv-series-2");
        }
        const b = container.querySelector("#gaugeSahmBadge");
        b.textContent = sahmLbl;
        b.className = "mv-badge mv-badge-brand";
        container.querySelector("#gaugeSahmDate").textContent = `失业率 ${sahmLat.unrate.toFixed(1)}% · 10Y−2Y ${us10y2y ? `${formatNum(us10y2y.latest_value)}%` : "—"}`;
      }

      // 3) Financial Stress Ruler (6-Factor)
      const stressMap = new Map([
        ["us_vix", usVixS],
        ["us_hy_oas", usHyS],
        ["us_dxy_broad", usDxyS],
        ["us_real_10y_tips", usTipsS],
        ["us_nfci", usNfciS],
        ["us_baa_spread", usBaaS],
      ]);
      const stressRes = computeFinancialStressIndex(stressMap);
      const stressLat = stressRes.latest;
      if (stressLat) {
        const sc = stressLat.score;
        const stValEl = container.querySelector("#gaugeStressVal");
        if (stValEl) stValEl.innerHTML = `${sc.toFixed(1)}<span class="mv-card-unit">/100</span>`;
        const stRulerEl = container.querySelector("#gaugeStressRuler");
        if (stRulerEl) {
          stRulerEl.innerHTML = renderSwissRulerHtml(sc, 0, 100, 60, "0", "100");
        }
        const stSparkEl = container.querySelector("#gaugeStressSparkHost");
        const stPts = (stressRes.history || []).slice(-24).map((p) => p.score).filter((v) => Number.isFinite(v));
        if (stSparkEl && stPts.length >= 2) {
          stSparkEl.innerHTML = renderSparklineSvg(stPts, "--mv-series-3");
        } else if (stSparkEl && usNfciS?.points?.length >= 2) {
          stSparkEl.innerHTML = renderSparklineSvg(usNfciS.points.slice(-24).map(([, v]) => v), "--mv-series-3");
        }
        const sb = container.querySelector("#gaugeStressBadge");
        sb.textContent = stressLat.regime.label;
        sb.className = `mv-badge ${stressLat.regime.cls}`;
        const driversEl = container.querySelector("#gaugeStressDrivers");
        if (driversEl) {
          const hiN = (stressRes.factors || []).filter((f) => f.score !== null && f.score >= 70).length;
          const loN = (stressRes.factors || []).filter((f) => f.score !== null && f.score < 45).length;
          driversEl.textContent = `NFCI ${usNfci ? formatNum(usNfci.latest_value, 2) : "—"} · 高分 ${hiN} / 低分 ${loN}`;
          driversEl.title = stressRes.driverSummary;
        }
      }

      // 4) Objective Numeric Masthead Metadata (no duplicate KPI dump)
      const subEl = container.querySelector("#mastheadSub");
      if (subEl) {
        subEl.textContent = `${indicators.length} 项官方序列 · 更新 ${(manifest.generated_at || "").slice(0, 10)}`;
      }
    } catch (err) {
      readingsEl.innerHTML = `<span class="mv-muted">指挥舱模型加载失败：${err.message}</span>`;
    }
  };

  // Hero card navigation
  container.querySelector("#gaugeCardCn")?.addEventListener("click", () => ctx.navigate("lab", { tab: "scissors" }));
  container.querySelector("#gaugeCardSahm")?.addEventListener("click", () => ctx.navigate("lab", { tab: "recession" }));
  container.querySelector("#gaugeCardStress")?.addEventListener("click", () => ctx.navigate("lab", { tab: "stress" }));
  container.querySelector("#gaugeCardAnchors")?.addEventListener("click", () =>
    ctx.navigate("explorer", { id: "us_real_10y_tips", cmp: "us_sp500", mode: "dual", range: "5Y" })
  );

  // Masthead buttons
  container.querySelector("#btnPulseReport")?.addEventListener("click", () => ctx.openReport?.());
  container.querySelector("#btnPulseEnc")?.addEventListener("click", () => ctx.openEncyclopedia?.());
  container.querySelector("#btnClockGuide")?.addEventListener("click", () => ctx.openKnowledge("cycle_clock"));

  // Ticker strip
  container.querySelector("#pulseAlerts")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-jump]");
    if (btn) ctx.navigate("explorer", { id: btn.dataset.jump });
  });

  // Cycle clock controls
  container.querySelector("#clockModeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmode]");
    if (!btn) return;
    clockMode = btn.dataset.cmode;
    container.querySelectorAll("#clockModeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    drawClock();
  });

  container.querySelector("#selClockSpan").addEventListener("change", (e) => {
    stopClockAnim();
    clockQuarters = Number(e.target.value);
    rebuildClockTrails();
  });

  btnClockPlay.addEventListener("click", () => {
    if (!clockTrails) return;
    if (clockAnimTimer) {
      stopClockAnim();
      drawClock();
      return;
    }
    const maxLen = Math.max(clockTrails.cn?.length || 0, clockTrails.us?.length || 0);
    if (maxLen < 2) return;
    clockAnimStep = 1;
    btnClockPlay.innerHTML = `${icon("pause", 11)} 暂停`;
    drawClock();
    const intervalMs = clockQuarters >= 32 ? 220 : clockQuarters >= 16 ? 320 : 450;
    clockAnimTimer = setInterval(() => {
      clockAnimStep++;
      if (clockAnimStep >= maxLen) {
        stopClockAnim();
        drawClock();
        return;
      }
      drawClock();
    }, intervalMs);
  });

  // Radar toolbar controls
  const tickerEl = container.querySelector("#pulseAlerts");
  const btnTickerPrev = container.querySelector("#btnTickerPrev");
  const btnTickerNext = container.querySelector("#btnTickerNext");
  const syncTickerNav = () => {
    if (!tickerEl || !btnTickerPrev || !btnTickerNext) return;
    const maxScroll = Math.max(0, tickerEl.scrollWidth - tickerEl.clientWidth);
    const navWrap = container.querySelector("#pulseTickerNav");
    if (navWrap) navWrap.style.display = maxScroll > 4 ? "inline-flex" : "none";
    btnTickerPrev.disabled = tickerEl.scrollLeft <= 2;
    btnTickerNext.disabled = tickerEl.scrollLeft >= maxScroll - 2;
  };
  btnTickerPrev?.addEventListener("click", () => {
    tickerEl?.scrollBy({ left: -280, behavior: "smooth" });
  });
  btnTickerNext?.addEventListener("click", () => {
    tickerEl?.scrollBy({ left: 280, behavior: "smooth" });
  });
  tickerEl?.addEventListener("scroll", syncTickerNav, { passive: true });
  tickerEl?.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && tickerEl.scrollWidth > tickerEl.clientWidth) {
        e.preventDefault();
        tickerEl.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );
  requestAnimationFrame(syncTickerNav);

  container.querySelector("#pulseGroupSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-group]");
    if (!btn) return;
    activeGroup = btn.dataset.group;
    activeSubGroup = "ALL";
    // When switching into a specific group tab or favorites, auto-show all items in that group unless user re-toggles
    if (activeGroup !== "全部" && onlyCore) {
      onlyCore = false;
      container.querySelector("#btnOnlyCore")?.classList.remove("active");
    }
    container.querySelectorAll("#pulseGroupSeg .mv-utab").forEach((b) => b.classList.toggle("active", b === btn));
    requestAnimationFrame(() => syncGlidersIn(container));
    renderIndicators();
  });

  subBarEl?.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-subgroup]");
    if (!pill) return;
    activeSubGroup = pill.dataset.subgroup;
    renderIndicators();
  });

  container.querySelector("#btnOnlyCore").addEventListener("click", (e) => {
    onlyCore = !onlyCore;
    e.currentTarget.classList.toggle("active", onlyCore);
    renderIndicators();
  });

  container.querySelector("#btnGroupedMode")?.addEventListener("click", (e) => {
    groupedMode = !groupedMode;
    e.currentTarget.classList.toggle("active", groupedMode);
    renderIndicators();
  });

  container.querySelector("#listViewSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-lview]");
    if (!btn) return;
    listViewMode = btn.dataset.lview;
    container.querySelectorAll("#listViewSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderIndicators();
  });

  searchEl.addEventListener("input", () => {
    searchQuery = searchEl.value;
    renderIndicators();
  });

  hostEl.addEventListener("click", (e) => {
    const knowBtn = e.target.closest("[data-know]");
    if (knowBtn) {
      e.stopPropagation();
      ctx.openKnowledge(knowBtn.dataset.know);
      return;
    }
    const favBtn = e.target.closest("[data-fav]");
    if (favBtn) {
      e.stopPropagation();
      const added = store.toggleFavorite(favBtn.dataset.fav);
      ctx.toast(added ? "已加入我的收藏" : "已取消收藏");
      renderIndicators();
      return;
    }
    const card = e.target.closest("[data-open-id]");
    if (card) ctx.navigate("explorer", { id: card.dataset.openId, cmp: "", mode: "dual" });
  });

  renderIndicators();
  loadCommandCenterData();
  if (!store.hasSparklines()) {
    store.loadSparklines().then(() => {
      if (isDestroyed) return;
      const sparkHost = container.querySelector("#gaugeCnSparkHost");
      if (sparkHost && cnPmi?.sparkline?.length) {
        sparkHost.innerHTML = renderSparklineSvg(cnPmi.sparkline, "--mv-series-1");
      }
      const tipsSparkHost = container.querySelector("#gaugeTipsSparkHost");
      if (tipsSparkHost && usTips?.sparkline?.length) {
        tipsSparkHost.innerHTML = renderSparklineSvg(usTips.sparkline, "--mv-series-4");
      }
      if (listViewMode === "cards") {
        renderIndicators();
      }
    });
  }
  requestAnimationFrame(() => syncGlidersIn(container));

  container.addEventListener("click", (e) => {
    if (e.target.closest(".mv-seg-btn")) {
      requestAnimationFrame(() => syncGlidersIn(container));
    }
    if (e.target.closest("#pulseGroupSeg .mv-utab") || e.target.closest("#listViewSeg .mv-seg-btn")) {
      animateStageSwap(hostEl);
    }
  });

  clockResizeObs = new ResizeObserver(() => drawClock());
  clockResizeObs.observe(container.querySelector("#clockWrap"));

  const onTheme = () => drawClock();
  window.addEventListener("mv-theme-change", onTheme);

  return {
    focusSearch: () => searchEl.focus(),
    getKnowledgeKey: () => "cycle_clock",
    destroy: () => {
      isDestroyed = true;
      stopClockAnim();
      clockResizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
