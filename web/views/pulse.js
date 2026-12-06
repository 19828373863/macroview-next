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
import { store } from "../store.js";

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
    `<polyline fill="none" stroke="var(${colorVar})" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" points="${linePts}" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="2.2" fill="var(${colorVar})" />` +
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

  let activeGroup = "全部";
  let onlyCore = false;
  let listViewMode = "cards"; // cards | table
  let searchQuery = "";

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
    <!-- 1. Swiss Regime Synthesis Strip -->
    <section class="mv-regime-bar mv-fade-in">
      <div class="mv-regime-left">
        <div class="mv-regime-kicker">
          <span class="mv-regime-tag">REGIME</span>
          <span>GLOBAL MACRO DESK</span>
          <span>UPDATED ${(manifest.generated_at || "").slice(0, 10)}</span>
        </div>
        <h1 id="mastheadHeadline" class="mv-regime-headline">正在合成中美周期时钟、萨姆规则与全球金融压力基准…</h1>
        <p id="mastheadSub" class="mv-regime-sub num">覆盖中美欧日英 ${indicators.length} 项官方时间序列 · 按发布日对齐</p>
      </div>
      <div class="mv-regime-right">
        <span class="mv-regime-stat">${indicators.length} SERIES · ${(totalObs / 10000).toFixed(1)}W+ OBS</span>
        <div class="mv-btn-group">
          <button type="button" id="btnPulseReport" class="mv-btn mv-btn-sm mv-btn-ink">${icon("doc", 13)} 投研简报</button>
          <button type="button" id="btnPulseEnc" class="mv-btn mv-btn-sm">${icon("book", 13)} 指标词典</button>
        </div>
      </div>
    </section>

    <!-- 2. 4-Cell Flush 1px Swiss KPI Grid -->
    <section class="mv-gauges-grid mv-fade-in">
      <article class="mv-gauge-card" id="gaugeCardCn" title="进入中国三大剪刀差模型">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">中国制造业景气</span>
          <span id="gaugeCnQuad" class="mv-badge mv-badge-brand">CN.PMI</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div class="mv-gauge-num">${cnPmi ? formatNum(cnPmi.latest_value, 1) : "—"}<span class="mv-card-unit">PMI</span></div>
            <div class="mono" style="font-size:0.72rem">CPI <strong>${cnCpi ? `${formatNum(cnCpi.latest_value, 1)}%` : "—"}</strong> · M1−M2 <strong>${m1m2Spread !== null ? `${m1m2Spread > 0 ? "+" : ""}${m1m2Spread}%` : "—"}</strong></div>
          </div>
          ${renderSparklineSvg(cnPmi?.sparkline || [], "--mv-series-1")}
        </div>
        ${renderSwissRulerHtml(cnPmi?.latest_value ?? 50, 45, 55, 50, "45.0", "荣枯 50.0 / 55.0")}
        <div class="mv-gauge-foot">
          <span>国家统计局月度读数</span>
          <span>剪刀差 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardSahm" title="进入萨姆规则衰退预警模型">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">美国萨姆规则</span>
          <span id="gaugeSahmBadge" class="mv-badge">US.SAHM</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div id="gaugeSahmVal" class="mv-gauge-num">—</div>
            <div class="mono" style="font-size:0.72rem">10Y−3M <strong>${us10y3m ? `${formatNum(us10y3m.latest_value)}%` : "—"}</strong> · 10Y−2Y <strong>${us10y2y ? `${formatNum(us10y2y.latest_value)}%` : "—"}</strong></div>
          </div>
        </div>
        <div id="gaugeSahmRuler">${renderSwissRulerHtml(0, 0, 1.0, 0.5, "0.00%", "阈值 0.50% / 1.00%")}</div>
        <div class="mv-gauge-foot">
          <span id="gaugeSahmDate" class="num">失业率 3M 均值偏离</span>
          <span>衰退雷达 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardStress" title="进入 6 因子金融压力模型">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">全球6维金融压力</span>
          <span id="gaugeStressBadge" class="mv-badge">GL.FSI</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div id="gaugeStressVal" class="mv-gauge-num">—</div>
            <div class="mono" style="font-size:0.72rem">NFCI <strong>${usNfci ? formatNum(usNfci.latest_value, 2) : "—"}</strong> · ${usNfci && usNfci.latest_value < 0 ? "条件偏松" : "条件偏紧"}</div>
          </div>
        </div>
        <div id="gaugeStressRuler">${renderSwissRulerHtml(50, 0, 100, 60, "0", "警戒 60 / 100")}</div>
        <div class="mv-gauge-foot">
          <span id="gaugeStressDrivers">VIX · HY · NFCI · Baa · DXY · TIPS</span>
          <span>压力拆解 →</span>
        </div>
      </article>

      <article class="mv-gauge-card" id="gaugeCardAnchors" title="对比美债 TIPS 实际利率与标普 500">
        <div class="mv-gauge-head">
          <span class="mv-gauge-kicker">全球久期与汇率双锚</span>
          <span class="mv-badge">US.TIPS10</span>
        </div>
        <div class="mv-gauge-body">
          <div class="mv-gauge-meta">
            <div class="mv-gauge-num">${usTips ? `${formatNum(usTips.latest_value)}%` : "—"}<span class="mv-card-unit">TIPS</span></div>
            <div class="mono" style="font-size:0.72rem">中美10Y <strong>${cnUsSpread !== null ? `${cnUsSpread > 0 ? "+" : ""}${cnUsSpread}%` : "—"}</strong> · USD/CNY <strong>${usCny ? formatNum(usCny.latest_value, 2) : "—"}</strong></div>
          </div>
        </div>
        ${renderSwissRulerHtml(usTips?.percentile_5y ?? 50, 0, 100, null, "5Y P0", `P${usTips?.percentile_5y ?? 50}`)}
        <div class="mv-gauge-foot">
          <span class="num">UST10Y ${us10y ? `${formatNum(us10y.latest_value)}%` : "—"} / CN10Y ${cn10y ? `${formatNum(cn10y.latest_value)}%` : "—"}</span>
          <span>浏览器 →</span>
        </div>
      </article>
    </section>

    <!-- 3. China-US Macro Cycle Clock 2.0 -->
    <section class="mv-clock-section mv-fade-in">
      <div class="mv-card">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2 id="clockTitle">中美宏观周期时钟 2.0</h2>
              <button type="button" class="mv-btn mv-btn-sm" id="btnClockGuide">${icon("book", 12)} 方法说明</button>
            </div>
            <span class="mv-muted">横轴：增长景气动量 · 纵轴：通胀压力 · 悬停节点查看季度读数</span>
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
            <button type="button" id="btnClockPlay" class="mv-btn mv-btn-sm mv-btn-primary">${icon("play", 11)} 播放演进</button>
          </div>
        </div>
        <div class="mv-clock-canvas-wrap" id="clockWrap">
          <canvas id="clockCanvas"></canvas>
          <div id="clockTooltip" class="mv-tooltip hidden"></div>
        </div>
      </div>

      <div class="mv-card mv-clock-side">
        <h2 class="mv-section-title">最新象限定位与大类资产参考</h2>
        <div id="clockReadings" class="mv-clock-reading">
          <span class="mv-muted">正在加载中美季度周期序列…</span>
        </div>
        <div class="mv-quad-grid" id="clockQuadGrid">
          <div class="mv-quad-box" data-quad="overheat">
            <div class="mv-quad-tags" data-qtags="overheat"></div>
            <strong>右上 · 过热 Overheat</strong>
            <span>增长偏强、通胀上行，大宗商品与顺周期板块相对占优。</span>
          </div>
          <div class="mv-quad-box" data-quad="stagflation">
            <div class="mv-quad-tags" data-qtags="stagflation"></div>
            <strong>左上 · 滞胀 Stagflation</strong>
            <span>增长放缓、通胀粘性，现金类与抗通胀防御资产占优。</span>
          </div>
          <div class="mv-quad-box" data-quad="reflation">
            <div class="mv-quad-tags" data-qtags="reflation"></div>
            <strong>左下 · 衰退 Reflation</strong>
            <span>增长承压、通胀回落，长久期利率债与宽松政策受益。</span>
          </div>
          <div class="mv-quad-box" data-quad="recovery">
            <div class="mv-quad-tags" data-qtags="recovery"></div>
            <strong>右下 · 复苏 Recovery</strong>
            <span>增长修复、通胀温和，权益与成长风格具备高赔率。</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. Compact Anomaly Ticker Strip -->
    <section class="mv-card mv-ticker-strip">
      <span class="mv-ticker-label">5Y EXTREMES</span>
      <div class="mv-ticker-scroll" id="pulseAlerts">
        ${highAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-high" data-jump="${i.id}" title="近5年历史分位 ${i.percentile_5y}%">` +
              `HIGH · ${i.name} <span class="num">P${i.percentile_5y}</span></button>`
          )
          .join("")}
        ${lowAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-low" data-jump="${i.id}" title="近5年历史分位 ${i.percentile_5y}%">` +
              `LOW · ${i.name} <span class="num">P${i.percentile_5y}</span></button>`
          )
          .join("")}
      </div>
    </section>

    <!-- 5. 100-Indicator Matrix (Breathable Gliding Underline Tabs + Clean Filter Row) -->
    <section>
      <div class="mv-underline-tabs" id="pulseGroupSeg" style="margin-bottom:12px">
        <button type="button" class="mv-utab active" data-group="全部">全部 (${indicators.length})</button>
        ${groups
          .map((g) => {
            const cnt = indicators.filter((i) => i.group === g).length;
            return `<button type="button" class="mv-utab" data-group="${g}">${g} (${cnt})</button>`;
          })
          .join("")}
        <button type="button" class="mv-utab" data-group="__FAV__">自选收藏</button>
      </div>
      <div class="mv-radar-toolbar">
        <span class="mv-muted">点击任意卡片进入数据浏览器深度拆解</span>
        <div class="mv-btn-group">
          <button type="button" id="btnOnlyCore" class="mv-toggle-chip">仅看核心</button>
          <div class="mv-seg" id="listViewSeg">
            <button type="button" class="mv-seg-btn active" data-lview="cards">卡片</button>
            <button type="button" class="mv-seg-btn" data-lview="table">紧凑表</button>
          </div>
          <input id="pulseSearch" type="search" class="mv-input" placeholder="检索指标 / 地区 / 来源 (/)" style="min-width:210px" />
        </div>
      </div>
      <div id="pulseRadarHost"></div>
    </section>
  `;

  const hostEl = container.querySelector("#pulseRadarHost");
  const searchEl = container.querySelector("#pulseSearch");
  const clockCanvas = container.querySelector("#clockCanvas");
  const clockTip = container.querySelector("#clockTooltip");
  const readingsEl = container.querySelector("#clockReadings");
  const btnClockPlay = container.querySelector("#btnClockPlay");

  const filterIndicators = () => {
    const q = searchQuery.trim().toLowerCase();
    return indicators.filter((ind) => {
      if (onlyCore && !ind.important) return false;
      if (activeGroup === "__FAV__" && !store.isFavorite(ind.id)) return false;
      if (activeGroup !== "全部" && activeGroup !== "__FAV__" && ind.group !== activeGroup) return false;
      if (q) {
        const hay = `${ind.name} ${ind.region} ${ind.group} ${ind.source} ${ind.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const renderIndicators = () => {
    const list = filterIndicators();
    if (!list.length) {
      hostEl.innerHTML = `<div class="mv-card" style="text-align:center;color:var(--mv-text-muted)">暂无匹配指标，请清空搜索词、关闭「仅看核心」或先收藏指标。</div>`;
      return;
    }

    if (listViewMode === "table") {
      hostEl.innerHTML = `
        <div class="mv-card" style="padding:0;overflow:hidden">
          <div class="mv-table-scroll" style="border:0;border-radius:0">
            <table class="mv-table">
              <thead>
                <tr>
                  <th style="text-align:left">指标名称</th>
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
                ${list
                  .map((ind) => {
                    const isFav = store.isFavorite(ind.id);
                    const chgCls = ind.chg > 0 ? "mv-cell-pos" : ind.chg < 0 ? "mv-cell-neg" : "";
                    const pct = ind.percentile_5y !== null && ind.percentile_5y !== undefined ? `${ind.percentile_5y}%` : "—";
                    return `
                      <tr class="mv-clickable-row" data-open-id="${ind.id}">
                        <td style="text-align:left"><strong>${ind.name}</strong> ${ind.important ? `<span class="mv-badge mv-badge-brand" style="font-size:10px;padding:1px 5px">核心</span>` : ""}</td>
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
        </div>
      `;
      return;
    }

    hostEl.innerHTML = `<div class="mv-radar-grid">${list
      .map((ind) => {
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
                <div class="mv-muted" style="margin-top:3px">${ind.region} · ${freqLabel(ind.freq)} · <span class="num">${ind.latest_date}</span></div>
              </div>
              <div class="mv-card-corner-btns">
                <button type="button" class="mv-help-dot" data-know="${ind.id}" title="读懂该指标" aria-label="读懂该指标">?</button>
                <button type="button" class="mv-star-btn ${isFav ? "active" : ""}" data-fav="${ind.id}" aria-label="收藏指标">${icon(isFav ? "starFill" : "star", 13)}</button>
              </div>
            </div>
            <div class="mv-ind-card-mid">
              <div>
                <div class="mv-card-val">${formatNum(ind.latest_value)}<span class="mv-card-unit">${ind.unit}</span></div>
                <span class="mv-badge ${chgCls} num" style="margin-top:6px">较上期 ${formatDelta(chg, ind.unit)}</span>
              </div>
              ${renderSparklineSvg(ind.sparkline, sparkColor)}
            </div>
            <div class="mv-pct-bar-wrap">
              <div class="mv-pct-label">
                <span>近 5 年历史分位</span>
                <strong class="num">${pct}%</strong>
              </div>
              <div class="mv-pct-track">
                <span class="mv-pct-dot" style="left:${Math.max(3, Math.min(97, pct))}%"></span>
              </div>
            </div>
          </article>
        `;
      })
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
    if (titleEl) titleEl.textContent = `中美宏观周期时钟 2.0（近 ${clockQuarters} 季度）`;
    readingsEl.innerHTML = [
      cnLast
        ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i><strong>中国 (${cnLast.quarter})</strong>：PMI <span class="num">${cnLast.rawX}</span> / CPI <span class="num">${cnLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${cnLast.quadrant.label}</span></div>`
        : "",
      usLast
        ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i><strong>美国 (${usLast.quarter})</strong>：失业率 <span class="num">${usLast.rawX}%</span> / CPI <span class="num">${usLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${usLast.quadrant.label}</span></div>`
        : "",
    ].join("");
    if (cnLast) {
      const qEl = container.querySelector("#gaugeCnQuad");
      if (qEl) qEl.textContent = cnLast.quadrant.label.split(" ")[0];
    }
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
        const sahmLbl =
          sahmLat.status === "alert" ? "衰退预警" : sahmLat.status === "watch" ? "边际警戒" : "安全扩张";
        const sahmCls =
          sahmLat.status === "alert" ? "mv-lamp-alert" : sahmLat.status === "watch" ? "mv-lamp-watch" : "mv-lamp-safe";
        const sahmValEl = container.querySelector("#gaugeSahmVal");
        if (sahmValEl) sahmValEl.innerHTML = `${sahmLat.sahm.toFixed(2)}<span class="mv-card-unit">%</span>`;
        const sahmRulerEl = container.querySelector("#gaugeSahmRuler");
        if (sahmRulerEl) {
          sahmRulerEl.innerHTML = renderSwissRulerHtml(sahmLat.sahm, 0, 1.0, 0.5, "0.00%", "阈值 0.50% / 1.00%");
        }
        const b = container.querySelector("#gaugeSahmBadge");
        b.textContent = sahmLbl;
        b.className = `mv-badge ${sahmCls}`;
        container.querySelector("#gaugeSahmDate").textContent = `失业率 ${sahmLat.unrate.toFixed(1)}% (${sahmLat.date.slice(0, 7)})`;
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
          stRulerEl.innerHTML = renderSwissRulerHtml(sc, 0, 100, 60, "0", "警戒 60 / 100");
        }
        const sb = container.querySelector("#gaugeStressBadge");
        sb.textContent = stressLat.regime.label;
        sb.className = `mv-badge ${stressLat.regime.cls}`;
        container.querySelector("#gaugeStressDrivers").textContent = stressRes.driverSummary;
      }

      // 4) Dynamic Editorial Headline Synthesis (100% live-grounded)
      const cnQuadShort = cnLast ? cnLast.quadrant.label.split(" ")[0] : "温和修复";
      const usQuadShort = usLast ? usLast.quadrant.label.split(" ")[0] : "高位博弈";
      const stressPhrase = stressLat
        ? `全球金融压力 ${stressLat.score.toFixed(1)}（${stressLat.regime.label}）`
        : "全球流动性温和分化";
      const sahmPhrase = sahmLat
        ? sahmLat.sahm >= 0.5
          ? `美国萨姆规则触及 ${sahmLat.sahm.toFixed(2)}% 警戒`
          : `美国萨姆规则 ${sahmLat.sahm.toFixed(2)}% 暂未触发衰退`
        : "";
      const spreadPhrase = cnUsSpread !== null ? `中美 10Y 利差 ${cnUsSpread > 0 ? "+" : ""}${cnUsSpread}%` : "";

      const headlineEl = container.querySelector("#mastheadHeadline");
      if (headlineEl) {
        headlineEl.textContent = `中国处于「${cnQuadShort}」与美国「${usQuadShort}」周期错位，${stressPhrase}`;
      }
      const subEl = container.querySelector("#mastheadSub");
      if (subEl) {
        subEl.textContent = [sahmPhrase, spreadPhrase, `实时同步 ${(manifest.generated_at || "").replace("T", " ").replace("Z", " UTC")}`]
          .filter(Boolean)
          .join(" · ");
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
  container.querySelector("#pulseGroupSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-group]");
    if (!btn) return;
    activeGroup = btn.dataset.group;
    container.querySelectorAll("#pulseGroupSeg .mv-utab").forEach((b) => b.classList.toggle("active", b === btn));
    requestAnimationFrame(() => syncGlidersIn(container));
    renderIndicators();
  });

  container.querySelector("#btnOnlyCore").addEventListener("click", (e) => {
    onlyCore = !onlyCore;
    e.currentTarget.classList.toggle("active", onlyCore);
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
      stopClockAnim();
      clockResizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
