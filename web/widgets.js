/**
 * Interactive Embeddable Widget Builder Modal for Notion, Obsidian, Craft & HTML iframes.
 * Generates live preview iframes + 1-click Notion /embed URLs and HTML iframe snippets.
 * Strictly zero external URL literals (uses runtime origin or user-entered deploy origin).
 */
import { icon } from "./icons.js";
import { syncGlidersIn } from "./motion.js";
import { buildHierarchicalBuckets, store } from "./store.js";

const ORIGIN_PREF_KEY = "mv_embed_origin_v1";

const TICKER_PRESETS = [
  { key: "cn_us_core", label: "中美核心 4 项", ids: "cn_pmi_mfg,cn_cpi_yoy,us_unrate,us_cpi_yoy", title: "中美宏观核心脉搏" },
  { key: "rates_fx", label: "利率与汇率 4 项", ids: "cn_10y_yield,us_10y_yield,us_real_10y_tips,us_usdcny", title: "中美利率与汇率锚" },
  { key: "risk_comm", label: "风险与大宗 4 项", ids: "us_vix,us_hy_oas,global_gold,us_wti_crude", title: "全球风险与大宗商品" },
  { key: "cn_credit", label: "中国信贷与地产 4 项", ids: "cn_m1_yoy,cn_m2_yoy,cn_house_sh,cn_export_yoy", title: "中国货币地产与外贸" },
];

const WIDGET_TYPES = [
  { key: "kpi", label: "单指标 KPI 卡", height: 185 },
  { key: "chart", label: "交互趋势图", height: 350 },
  { key: "ticker", label: "多指标看板条", height: 210 },
  { key: "clock", label: "中美周期象限", height: 380 },
  { key: "curve", label: "国债收益率曲线", height: 340 },
];

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function openWidgetBuilderModal(dialogEl, showToast, preset = {}) {
  if (!dialogEl) return;
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];

  const buckets = buildHierarchicalBuckets(indicators);
  const buildOptions = (selectedId, emptyLabel = "") => {
    const head = emptyLabel ? `<option value="">${esc(emptyLabel)}</option>` : "";
    const groups = buckets
      .flatMap((gb) =>
        gb.subBuckets.map((sb) => {
          const opts = sb.items
            .map(
              (i) =>
                `<option value="${esc(i.id)}" ${i.id === selectedId ? "selected" : ""}>${esc(i.name)} (${esc(i.unit)})</option>`
            )
            .join("");
          return `<optgroup label="${esc(`${gb.group} · ${sb.subGroup}`)}">${opts}</optgroup>`;
        })
      )
      .join("");
    return head + groups;
  };

  let savedOrigin = "";
  try {
    savedOrigin = localStorage.getItem(ORIGIN_PREF_KEY) || "";
  } catch {}

  const state = {
    type: WIDGET_TYPES.some((w) => w.key === preset.type) ? preset.type : "chart",
    id: preset.id || "cn_pmi_mfg",
    cmp: preset.cmp || "",
    range: preset.range || "5Y",
    tickerPreset: "cn_us_core",
    ids: TICKER_PRESETS[0].ids,
    tickerTitle: TICKER_PRESETS[0].title,
    clockMode: "both",
    clockSpan: "8",
    curveMarket: "cn",
    theme: document.documentElement.dataset.theme === "dark" ? "notion-dark" : "light",
    transparent: false,
    borderless: false,
    customBase: savedOrigin,
  };

  const defaultBase = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, "")}`.replace(/\/+$/, "");

  dialogEl.innerHTML = `
    <div class="mv-modal-head">
      <div>
        <h3>嵌入小组件工坊（Notion / Obsidian / 网页）</h3>
        <p class="mv-muted">生成免登录、自动同步最新数据的纯静态 iframe 小组件，支持画廊瓷白与 Notion 暗黑主题</p>
      </div>
      <button type="button" class="mv-icon-btn" id="btnCloseWidgetDlg" aria-label="关闭小组件工坊">${icon("close", 14)}</button>
    </div>
    <div class="mv-modal-body mv-health-scroll" style="display:flex;flex-direction:column;gap:12px">
      <div class="mv-seg" id="wbTypeSeg" style="width:fit-content;flex-shrink:0">
        ${WIDGET_TYPES.map(
          (w) => `<button type="button" class="mv-seg-btn ${w.key === state.type ? "active" : ""}" data-wtype="${w.key}">${w.label}</button>`
        ).join("")}
      </div>

      <div id="wbControls" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;flex-shrink:0"></div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;flex-shrink:0">
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.8rem">
          <span class="mv-muted">主题</span>
          <select id="wbThemeSel" class="mv-select">
            <option value="light" ${state.theme === "light" ? "selected" : ""}>画廊瓷白</option>
            <option value="notion-dark" ${state.theme === "notion-dark" ? "selected" : ""}>Notion 暗黑 (#191919)</option>
            <option value="dark" ${state.theme === "dark" ? "selected" : ""}>黑曜石暗色</option>
            <option value="auto" ${state.theme === "auto" ? "selected" : ""}>跟随系统</option>
          </select>
        </label>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.8rem;cursor:pointer">
          <input type="checkbox" id="wbTransparent" /> 透明背景
        </label>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.8rem;cursor:pointer">
          <input type="checkbox" id="wbBorderless" /> 无外边框
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.8rem;flex:1;min-width:220px">
          <span class="mv-muted" style="white-space:nowrap">部署域名(可选)</span>
          <input id="wbCustomBase" type="text" class="mv-input mono" style="flex:1;min-width:0;font-size:0.75rem" value="${esc(state.customBase)}" placeholder="留空使用当前地址；嵌 Notion 请填线上站点地址" />
        </label>
      </div>

      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
          <strong style="font-size:0.82rem">实时嵌入预览</strong>
          <a id="wbOpenDirect" class="mv-btn mv-btn-sm mv-btn-ghost" href="./embed.html" target="_blank" rel="noopener noreferrer">新窗口打开 ↗</a>
        </div>
        <div style="padding:12px;border-radius:8px;background:var(--mv-surface-2);border:1px solid var(--mv-border)">
          <iframe id="wbPreviewFrame" title="MacroView 小组件实时预览" style="width:100%;border:0;display:block;border-radius:8px"></iframe>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <strong style="font-size:0.82rem">Notion / 第三方软件嵌入地址与 iframe 代码</strong>
          <div class="mv-btn-group">
            <button type="button" class="mv-btn mv-btn-sm mv-btn-primary" id="wbCopyUrl">${icon("copy", 12)} 复制 Notion 链接</button>
            <button type="button" class="mv-btn mv-btn-sm" id="wbCopyIframe">${icon("copy", 12)} 复制 iframe HTML</button>
          </div>
        </div>
        <pre id="wbCodeOut" class="mv-api-code" style="white-space:pre-wrap;word-break:break-all"></pre>
        <p class="mv-muted" style="margin:0">
          Notion 使用方式：在页面输入 <code>/embed</code> 粘贴上方链接即可。若在本地 <code>127.0.0.1</code> 预览，可用于 Obsidian / 本地网页；嵌入云端 Notion 需先部署站点（GitHub Pages / Cloudflare / EdgeOne）并填入线上地址。
        </p>
      </div>
    </div>
  `;

  const controlsEl = dialogEl.querySelector("#wbControls");
  const frameEl = dialogEl.querySelector("#wbPreviewFrame");
  const codeOutEl = dialogEl.querySelector("#wbCodeOut");
  const openDirectEl = dialogEl.querySelector("#wbOpenDirect");

  const buildQuery = () => {
    const params = new URLSearchParams();
    params.set("type", state.type);
    if (state.type === "kpi") {
      params.set("id", state.id);
    } else if (state.type === "chart") {
      params.set("id", state.id);
      if (state.cmp) params.set("cmp", state.cmp);
      if (state.range !== "5Y") params.set("range", state.range);
    } else if (state.type === "ticker") {
      params.set("ids", state.ids);
      if (state.tickerTitle) params.set("title", state.tickerTitle);
    } else if (state.type === "clock") {
      if (state.clockMode !== "both") params.set("mode", state.clockMode);
      if (state.clockSpan !== "8") params.set("span", state.clockSpan);
    } else if (state.type === "curve") {
      params.set("market", state.curveMarket);
    }
    if (state.theme !== "auto") params.set("theme", state.theme);
    if (state.transparent) params.set("bg", "transparent");
    if (state.borderless) params.set("border", "0");
    return params.toString();
  };

  let currentExternalUrl = "";
  let currentIframeCode = "";

  const syncOutput = () => {
    const q = buildQuery();
    const relUrl = `./embed.html?${q}`;
    const base = (state.customBase.trim() || defaultBase).replace(/\/+$/, "");
    currentExternalUrl = `${base}/embed.html?${q}`;
    const h = WIDGET_TYPES.find((w) => w.key === state.type)?.height || 340;
    const previewH = Math.min(h, 300);
    currentIframeCode = `<iframe src="${currentExternalUrl}" width="100%" height="${h}" style="border:0;border-radius:10px;overflow:hidden;" loading="lazy"></iframe>`;
    frameEl.style.height = `${previewH}px`;
    if (frameEl.getAttribute("src") !== relUrl) frameEl.src = relUrl;
    openDirectEl.href = relUrl;
    codeOutEl.textContent = `${currentExternalUrl}\n\n${currentIframeCode}`;
  };

  const renderControls = () => {
    if (state.type === "kpi") {
      controlsEl.innerHTML = `
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">选择指标</span>
          <select id="wbSelId" class="mv-select">${buildOptions(state.id)}</select>
        </label>
      `;
      controlsEl.querySelector("#wbSelId").onchange = (e) => {
        state.id = e.target.value;
        syncOutput();
      };
    } else if (state.type === "chart") {
      controlsEl.innerHTML = `
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">主指标（左轴）</span>
          <select id="wbSelId" class="mv-select">${buildOptions(state.id)}</select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">对比指标（右轴，可选）</span>
          <select id="wbSelCmp" class="mv-select">${buildOptions(state.cmp, "不叠加对比指标")}</select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">默认时间窗口</span>
          <select id="wbSelRange" class="mv-select">
            ${["1Y", "3Y", "5Y", "10Y", "MAX"].map((r) => `<option value="${r}" ${r === state.range ? "selected" : ""}>${r}</option>`).join("")}
          </select>
        </label>
      `;
      controlsEl.querySelector("#wbSelId").onchange = (e) => { state.id = e.target.value; syncOutput(); };
      controlsEl.querySelector("#wbSelCmp").onchange = (e) => { state.cmp = e.target.value; syncOutput(); };
      controlsEl.querySelector("#wbSelRange").onchange = (e) => { state.range = e.target.value; syncOutput(); };
    } else if (state.type === "ticker") {
      controlsEl.innerHTML = `
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">快速组合预设</span>
          <select id="wbTickerPreset" class="mv-select">
            ${TICKER_PRESETS.map((p) => `<option value="${p.key}" ${p.key === state.tickerPreset ? "selected" : ""}>${p.label}</option>`).join("")}
          </select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">指标 ID 列表（逗号分隔，最多 6 项）</span>
          <input id="wbTickerIds" type="text" class="mv-input mono" value="${esc(state.ids)}" />
        </label>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">看板标题</span>
          <input id="wbTickerTitle" type="text" class="mv-input" value="${esc(state.tickerTitle)}" />
        </label>
      `;
      controlsEl.querySelector("#wbTickerPreset").onchange = (e) => {
        const p = TICKER_PRESETS.find((x) => x.key === e.target.value);
        if (!p) return;
        state.tickerPreset = p.key;
        state.ids = p.ids;
        state.tickerTitle = p.title;
        controlsEl.querySelector("#wbTickerIds").value = p.ids;
        controlsEl.querySelector("#wbTickerTitle").value = p.title;
        syncOutput();
      };
      controlsEl.querySelector("#wbTickerIds").oninput = (e) => { state.ids = e.target.value; syncOutput(); };
      controlsEl.querySelector("#wbTickerTitle").oninput = (e) => { state.tickerTitle = e.target.value; syncOutput(); };
    } else if (state.type === "clock") {
      controlsEl.innerHTML = `
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">展示经济体</span>
          <select id="wbClockMode" class="mv-select">
            <option value="both" ${state.clockMode === "both" ? "selected" : ""}>中美同框</option>
            <option value="cn" ${state.clockMode === "cn" ? "selected" : ""}>仅中国</option>
            <option value="us" ${state.clockMode === "us" ? "selected" : ""}>仅美国</option>
          </select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">轨迹跨度</span>
          <select id="wbClockSpan" class="mv-select">
            <option value="8" ${state.clockSpan === "8" ? "selected" : ""}>近 8 季度</option>
            <option value="16" ${state.clockSpan === "16" ? "selected" : ""}>近 16 季度</option>
            <option value="32" ${state.clockSpan === "32" ? "selected" : ""}>近 32 季度</option>
          </select>
        </label>
      `;
      controlsEl.querySelector("#wbClockMode").onchange = (e) => { state.clockMode = e.target.value; syncOutput(); };
      controlsEl.querySelector("#wbClockSpan").onchange = (e) => { state.clockSpan = e.target.value; syncOutput(); };
    } else if (state.type === "curve") {
      controlsEl.innerHTML = `
        <label style="display:flex;flex-direction:column;gap:4px">
          <span class="mv-muted">国债市场</span>
          <select id="wbCurveMarket" class="mv-select">
            <option value="cn" ${state.curveMarket === "cn" ? "selected" : ""}>中国国债收益率曲线 (中债)</option>
            <option value="us" ${state.curveMarket === "us" ? "selected" : ""}>美国国债收益率曲线 (FRED)</option>
          </select>
        </label>
      `;
      controlsEl.querySelector("#wbCurveMarket").onchange = (e) => { state.curveMarket = e.target.value; syncOutput(); };
    }
    syncOutput();
  };

  dialogEl.querySelector("#btnCloseWidgetDlg").onclick = () => dialogEl.close();
  dialogEl.querySelector("#wbTypeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-wtype]");
    if (!b) return;
    state.type = b.dataset.wtype;
    dialogEl.querySelectorAll("#wbTypeSeg .mv-seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    requestAnimationFrame(() => syncGlidersIn(dialogEl));
    renderControls();
  });
  dialogEl.querySelector("#wbThemeSel").onchange = (e) => { state.theme = e.target.value; syncOutput(); };
  dialogEl.querySelector("#wbTransparent").onchange = (e) => { state.transparent = e.target.checked; syncOutput(); };
  dialogEl.querySelector("#wbBorderless").onchange = (e) => { state.borderless = e.target.checked; syncOutput(); };
  dialogEl.querySelector("#wbCustomBase").oninput = (e) => {
    state.customBase = e.target.value;
    try {
      localStorage.setItem(ORIGIN_PREF_KEY, state.customBase.trim());
    } catch {}
    syncOutput();
  };
  dialogEl.querySelector("#wbCopyUrl").onclick = async () => {
    try {
      await navigator.clipboard.writeText(currentExternalUrl);
      showToast("已复制 Notion 嵌入链接（在 Notion 输入 /embed 粘贴）");
    } catch {
      showToast("剪贴板权限受限");
    }
  };
  dialogEl.querySelector("#wbCopyIframe").onclick = async () => {
    try {
      await navigator.clipboard.writeText(currentIframeCode);
      showToast("已复制 HTML iframe 嵌入代码");
    } catch {
      showToast("剪贴板权限受限");
    }
  };

  renderControls();
  setTimeout(() => {
    if (!dialogEl.open && typeof dialogEl.showModal === "function") dialogEl.showModal();
    requestAnimationFrame(() => syncGlidersIn(dialogEl));
  }, 0);
}
