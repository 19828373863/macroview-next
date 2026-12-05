/**
 * View 1: Macro Pulse Overview & China-US Macro Cycle Clock
 */
import { computeCycleClock, formatDelta, formatNum, freqLabel } from "../analytics.js";
import { renderCycleClockChart } from "../charts.js";
import { store } from "../store.js";

function renderSparklineSvg(values, colorVar) {
  if (!Array.isArray(values) || values.length < 2) {
    return `<svg class="mv-spark-svg" viewBox="0 0 92 32"></svg>`;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-6, max - min);
  const pts = values
    .map((v, i) => {
      const x = ((i / (values.length - 1)) * 88 + 2).toFixed(1);
      const y = (29 - ((v - min) / span) * 24).toFixed(1);
      return `${x},${y}`;
    })
    .join(" ");
  const lastX = 90;
  const lastY = (29 - ((values[values.length - 1] - min) / span) * 24).toFixed(1);
  return (
    `<svg class="mv-spark-svg" viewBox="0 0 92 32" aria-hidden="true">` +
    `<polyline fill="none" stroke="var(${colorVar})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />` +
    `<circle cx="${lastX}" cy="${lastY}" r="2.6" fill="var(${colorVar})" />` +
    `</svg>`
  );
}

export async function mountPulseView(container, ctx) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];
  const groups = store.getGroups();

  let activeGroup = "全部";
  let searchQuery = "";
  let clockMode = "both";
  let clockTrails = null;
  let clockResizeObs = null;

  const highAlerts = indicators.filter((i) => i.percentile_5y !== null && i.percentile_5y >= 85).slice(0, 5);
  const lowAlerts = indicators.filter((i) => i.percentile_5y !== null && i.percentile_5y <= 15).slice(0, 5);

  container.innerHTML = `
    <section class="mv-card mv-status-strip">
      <div class="mv-status-meta">
        <span class="mv-badge mv-badge-brand num">已收录 ${indicators.length} 项官方真实指标</span>
        <span class="num">数据更新：${(manifest.generated_at || "").replace("T", " ").replace("Z", " UTC")}</span>
        <button type="button" id="btnPulseReport" class="mv-btn mv-btn-sm mv-btn-primary">📄 生成今日宏观研报</button>
      </div>
      <div class="mv-alert-pills" id="pulseAlerts">
        ${highAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-high" data-jump="${i.id}" title="5年历史分位 ${i.percentile_5y}%">` +
              `▲ ${i.name} <span class="num">${i.percentile_5y}%</span></button>`
          )
          .join("")}
        ${lowAlerts
          .map(
            (i) =>
              `<button type="button" class="mv-alert-pill mv-alert-low" data-jump="${i.id}" title="5年历史分位 ${i.percentile_5y}%">` +
              `▼ ${i.name} <span class="num">${i.percentile_5y}%</span></button>`
          )
          .join("")}
      </div>
    </section>

    <section class="mv-clock-section">
      <div class="mv-card">
        <div class="mv-clock-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2>中美宏观周期时钟（近 8 季度真实轨迹）</h2>
              <button type="button" class="mv-btn mv-btn-sm" id="btnClockGuide">📖 看懂周期时钟</button>
            </div>
            <span class="mv-muted">横轴：增长景气动量 · 纵轴：通胀压力 · 悬停节点查看季度读数</span>
          </div>
          <div class="mv-seg" id="clockModeSeg">
            <button type="button" class="mv-seg-btn active" data-cmode="both">中美同框</button>
            <button type="button" class="mv-seg-btn" data-cmode="cn">中国周期</button>
            <button type="button" class="mv-seg-btn" data-cmode="us">美国周期</button>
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
        <div class="mv-quad-grid">
          <div class="mv-quad-box"><strong>右上 · 过热 Overheat</strong><span>增长偏强、通胀上行，大宗商品与顺周期板块相对占优。</span></div>
          <div class="mv-quad-box"><strong>左上 · 滞胀 Stagflation</strong><span>增长放缓、通胀粘性，现金类与抗通胀防御资产占优。</span></div>
          <div class="mv-quad-box"><strong>左下 · 衰退 Reflation</strong><span>增长承压、通胀回落，长久期利率债与宽松政策受益。</span></div>
          <div class="mv-quad-box"><strong>右下 · 复苏 Recovery</strong><span>增长修复、通胀温和，权益与成长风格具备高赔率。</span></div>
        </div>
      </div>
    </section>

    <section>
      <div class="mv-radar-toolbar">
        <div class="mv-seg" id="pulseGroupSeg">
          <button type="button" class="mv-seg-btn active" data-group="全部">全部 (${indicators.length})</button>
          ${groups
            .map((g) => {
              const cnt = indicators.filter((i) => i.group === g).length;
              return `<button type="button" class="mv-seg-btn" data-group="${g}">${g} (${cnt})</button>`;
            })
            .join("")}
          <button type="button" class="mv-seg-btn" data-group="__FAV__">★ 我的收藏</button>
        </div>
        <input id="pulseSearch" type="search" class="mv-input" placeholder="搜指标 / 地区 / 来源 (按 /)" style="min-width:240px" />
      </div>
      <div id="pulseRadarGrid" class="mv-radar-grid"></div>
    </section>
  `;

  const gridEl = container.querySelector("#pulseRadarGrid");
  const searchEl = container.querySelector("#pulseSearch");
  const clockCanvas = container.querySelector("#clockCanvas");
  const clockTip = container.querySelector("#clockTooltip");
  const readingsEl = container.querySelector("#clockReadings");

  const renderCards = () => {
    const q = searchQuery.trim().toLowerCase();
    const list = indicators.filter((ind) => {
      if (activeGroup === "__FAV__" && !store.isFavorite(ind.id)) return false;
      if (activeGroup !== "全部" && activeGroup !== "__FAV__" && ind.group !== activeGroup) return false;
      if (q) {
        const hay = `${ind.name} ${ind.region} ${ind.group} ${ind.source} ${ind.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!list.length) {
      gridEl.innerHTML = `<div class="mv-card" style="grid-column:1/-1;text-align:center;color:var(--mv-text-muted)">暂无匹配指标，请清空搜索词或先点击卡片右上角 ★ 收藏指标。</div>`;
      return;
    }

    gridEl.innerHTML = list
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
                <button type="button" class="mv-star-btn ${isFav ? "active" : ""}" data-fav="${ind.id}" aria-label="收藏指标">${isFav ? "★" : "☆"}</button>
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
      .join("");
  };

  const drawClock = () => {
    if (!clockTrails) return;
    renderCycleClockChart(clockCanvas, clockTip, clockTrails, clockMode);
  };

  const loadClockData = async () => {
    try {
      const [cnPmi, cnCpi, usUnrate, usCpi] = await Promise.all([
        store.loadSeries("cn_pmi_mfg"),
        store.loadSeries("cn_cpi_yoy"),
        store.loadSeries("us_unrate"),
        store.loadSeries("us_cpi_yoy"),
      ]);
      clockTrails = computeCycleClock(cnPmi, cnCpi, usUnrate, usCpi, 8);
      const cnLast = clockTrails.cn[clockTrails.cn.length - 1];
      const usLast = clockTrails.us[clockTrails.us.length - 1];
      readingsEl.innerHTML = [
        cnLast
          ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i><strong>中国 (${cnLast.quarter})</strong>：PMI <span class="num">${cnLast.rawX}</span> / CPI <span class="num">${cnLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${cnLast.quadrant.label}</span></div>`
          : "",
        usLast
          ? `<div class="mv-clock-reading-row"><span><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i><strong>美国 (${usLast.quarter})</strong>：失业率 <span class="num">${usLast.rawX}%</span> / CPI <span class="num">${usLast.rawY}%</span></span><span class="mv-badge mv-badge-brand">${usLast.quadrant.label}</span></div>`
          : "",
      ].join("");
      drawClock();
    } catch (err) {
      readingsEl.innerHTML = `<span class="mv-muted">周期时钟加载失败：${err.message}</span>`;
    }
  };

  // Event listeners
  container.querySelector("#pulseAlerts").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-jump]");
    if (btn) ctx.navigate("explorer", { id: btn.dataset.jump });
  });

  container.querySelector("#clockModeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmode]");
    if (!btn) return;
    clockMode = btn.dataset.cmode;
    container.querySelectorAll("#clockModeSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    drawClock();
  });

  container.querySelector("#pulseGroupSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-group]");
    if (!btn) return;
    activeGroup = btn.dataset.group;
    container.querySelectorAll("#pulseGroupSeg .mv-seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderCards();
  });

  searchEl.addEventListener("input", () => {
    searchQuery = searchEl.value;
    renderCards();
  });

  container.querySelector("#btnClockGuide")?.addEventListener("click", () => ctx.openKnowledge("cycle_clock"));
  container.querySelector("#btnPulseReport")?.addEventListener("click", () => ctx.openReport?.());

  gridEl.addEventListener("click", (e) => {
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
      renderCards();
      return;
    }
    const card = e.target.closest("[data-open-id]");
    if (card) ctx.navigate("explorer", { id: card.dataset.openId, cmp: "", mode: "dual" });
  });

  renderCards();
  loadClockData();

  clockResizeObs = new ResizeObserver(() => drawClock());
  clockResizeObs.observe(container.querySelector("#clockWrap"));

  const onTheme = () => drawClock();
  window.addEventListener("mv-theme-change", onTheme);

  return {
    focusSearch: () => searchEl.focus(),
    getKnowledgeKey: () => "cycle_clock",
    destroy: () => {
      clockResizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
