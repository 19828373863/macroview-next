/**
 * View B5: 全球宏观历史周期档案与常规发布日历工作台
 * - 官方统计发布节奏：按自然月发布日序排列，覆盖中国、美国、欧元区、日本与韩国。
 * - 历史档案：读取 ./data/macro_events.json，按区域、类型与关键词筛选。
 * - 新鲜度概览：轻量读取 ./data/ops_digest.json，失败时隐藏。
 */

import { formatNum } from "../analytics.js";
import { store } from "../store.js";

const RELEASE_REGIONS = ["全部", "中国", "美国", "国际"];
const EVENT_REGIONS = ["全部", "全球", "美国", "中国", "欧洲", "日本"];
const EVENT_CATEGORIES = ["全部", "金融危机", "货币周期", "制度改革", "外部冲击", "财政政策"];
const EVENT_REVIEW_PAD_YEARS = 2;

/**
 * 固定官方发布制度节点。sortDay 为自然月内的排序锚点，seq 用于同一天内的稳定排序。
 * 时间为北京时间；夏令时与冬令时之间存在 1 小时差异。
 */
const RELEASE_NODES = [
  {
    key: "kr_export",
    sortDay: 1,
    seq: 1,
    when: "每月 1 日",
    time: "08:00",
    region: "国际",
    area: "韩国",
    agency: "韩国产业通商资源部",
    title: "韩国出口贸易金丝雀（月度初步数据）",
    detail: "韩国产业通商资源部按月发布月度进出口初步数据。",
    indicators: ["kr_export_yoy", "kr_export_usd"],
  },
  {
    key: "us_claims",
    sortDay: 4,
    seq: 2,
    when: "每周四",
    time: "20:30 / 21:30",
    region: "美国",
    area: "美国",
    agency: "美国劳工部 (DOL)",
    title: "初请与续请失业金人数",
    detail: "美国劳工部按周发布首次申请与持续申请失业金人数。",
    indicators: ["us_initial_claims", "us_cont_claims"],
  },
  {
    key: "us_nfp",
    sortDay: 5,
    seq: 3,
    when: "每月首周五",
    time: "20:30 / 21:30",
    region: "美国",
    area: "美国",
    agency: "美国劳工统计局 (BLS)",
    title: "非农就业与失业率 (NFP)",
    detail: "美国劳工统计局按月发布非农就业人数变动与失业率。",
    indicators: ["us_payems_chg", "us_unrate"],
  },
  {
    key: "us_cot",
    sortDay: 5,
    seq: 4,
    when: "每周五",
    time: "美东周五 15:30",
    region: "美国",
    area: "美国",
    agency: "美国商品期货交易委员会 (CFTC)",
    title: "CFTC COT 持仓报告",
    detail: "美国商品期货交易委员会按周发布交易者持仓报告，披露期货与期权市场的分类持仓。",
    indicators: ["cot_gold_mm_net", "cot_wti_mm_net"],
  },
  {
    key: "cn_trade",
    sortDay: 7,
    seq: 5,
    when: "每月 7 日",
    time: "上午",
    region: "中国",
    area: "中国",
    agency: "海关总署 / 国家外汇管理局",
    title: "进出口贸易与外汇储备",
    detail: "海关总署按月发布货物贸易进出口数据，国家外汇管理局公布官方外汇储备（外储）。",
    indicators: ["cn_export_yoy", "cn_import_yoy", "cn_fx_reserve"],
  },
  {
    key: "cn_cpi_ppi",
    sortDay: 9,
    seq: 6,
    when: "每月 9–10 日",
    time: "09:30",
    region: "中国",
    area: "中国",
    agency: "国家统计局 (NBS)",
    title: "CPI/PPI",
    detail: "国家统计局按月发布居民消费价格指数与工业生产者出厂价格指数。",
    indicators: ["cn_cpi_yoy", "cn_ppi_yoy"],
  },
  {
    key: "cn_credit",
    sortDay: 10,
    seq: 7,
    when: "每月 10–15 日",
    time: "不定",
    region: "中国",
    area: "中国",
    agency: "中国人民银行",
    title: "社融/M2/新增信贷",
    detail: "中国人民银行按月发布社会融资规模、广义货币供应量与新增人民币贷款。",
    indicators: ["cn_m2_yoy", "cn_rmb_loan", "cn_m1_m2_spread"],
  },
  {
    key: "us_cpi_ppi",
    sortDay: 10,
    seq: 8,
    when: "每月 10–15 日",
    time: "20:30 / 21:30",
    region: "美国",
    area: "美国",
    agency: "美国劳工统计局 (BLS)",
    title: "CPI 与 PPI",
    detail: "美国劳工统计局按月发布消费者价格指数与生产者价格指数。",
    indicators: ["us_cpi_yoy", "us_core_cpi_yoy", "us_ppi_final_yoy"],
  },
  {
    key: "ecb_rate",
    sortDay: 12,
    seq: 9,
    when: "每年 8 次",
    time: "20:15 / 21:15",
    region: "国际",
    area: "欧元区",
    agency: "欧洲央行 (ECB)",
    title: "ECB 货币政策会议",
    detail: "欧洲央行管理委员会每年举行 8 次货币政策会议并发布政策决定。",
    indicators: ["eu_ecb_rate", "eu_cpi_yoy"],
  },
  {
    key: "cn_activity",
    sortDay: 15,
    seq: 10,
    when: "每月 15 日",
    time: "10:00",
    region: "中国",
    area: "中国",
    agency: "国家统计局 (NBS)",
    title: "工业增加值/社零/固投/70 城房价",
    detail: "国家统计局按月发布规模以上工业增加值、社会消费品零售总额、城镇固定资产投资与 70 城住宅销售价格。",
    indicators: ["cn_ind_yoy", "cn_retail_yoy", "cn_fai_yoy", "cn_house_70_sec_yoy_avg"],
  },
  {
    key: "us_retail_ip",
    sortDay: 15,
    seq: 11,
    when: "每月 15 日",
    time: "20:30 / 21:30",
    region: "美国",
    area: "美国",
    agency: "美国人口普查局 / 美联储",
    title: "零售销售与工业产出",
    detail: "美国人口普查局发布零售销售数据，美联储发布工业产出数据。",
    indicators: ["us_retail_yoy", "us_indpro_yoy"],
  },
  {
    key: "cn_gdp",
    sortDay: 18,
    seq: 12,
    when: "季后 15–18 日",
    time: "10:00",
    region: "中国",
    area: "中国",
    agency: "国家统计局 (NBS)",
    title: "季度 GDP 初步核算",
    detail: "国家统计局在季后发布季度国内生产总值初步核算数据。",
    indicators: ["cn_gdp_yoy", "cn_gdp_nominal_cum"],
  },
  {
    key: "fomc",
    sortDay: 18,
    seq: 13,
    when: "每年 8 次",
    time: "02:00 / 03:00",
    region: "美国",
    area: "美国",
    agency: "美联储 (FOMC)",
    title: "FOMC 议息会议",
    detail: "美联储联邦公开市场委员会每年举行 8 次议息会议并发布政策声明。",
    indicators: ["us_fed_funds", "us_10y_yield"],
  },
  {
    key: "boj_rate",
    sortDay: 19,
    seq: 14,
    when: "每年 8 次",
    time: "不定",
    region: "国际",
    area: "日本",
    agency: "日本央行 (BoJ)",
    title: "BoJ 金融政策决定会议",
    detail: "日本央行每年举行 8 次金融政策决定会议并发布政策决定。",
    indicators: ["jp_policy_rate", "jp_cpi_yoy"],
  },
  {
    key: "cn_lpr",
    sortDay: 20,
    seq: 15,
    when: "每月 20 日",
    time: "09:00",
    region: "中国",
    area: "中国",
    agency: "全国银行间同业拆借中心 (CFETS)",
    title: "LPR 报价（贷款市场报价利率）",
    detail: "全国银行间同业拆借中心受权公布 1 年期与 5 年期以上贷款市场报价利率。",
    indicators: ["cn_lpr_1y", "cn_lpr_5y"],
  },
  {
    key: "us_pce",
    sortDay: 28,
    seq: 16,
    when: "每月末",
    time: "20:30 / 21:30",
    region: "美国",
    area: "美国",
    agency: "美国经济分析局 (BEA)",
    title: "核心 PCE 物价",
    detail: "美国经济分析局按月发布个人消费支出物价指数，核心 PCE 为剔除食品与能源后的口径。",
    indicators: ["us_core_pce_yoy", "us_pce_yoy"],
  },
  {
    key: "cn_pmi",
    sortDay: 31,
    seq: 17,
    when: "每月末",
    time: "09:30",
    region: "中国",
    area: "中国",
    agency: "国家统计局 (NBS)",
    title: "制造业/非制造业 PMI",
    detail: "国家统计局按月发布制造业与非制造业采购经理指数。",
    indicators: ["cn_pmi_mfg", "cn_pmi_nonmfg"],
  },
  {
    key: "eu_hicp",
    sortDay: 31,
    seq: 18,
    when: "每月末",
    time: "17:00 / 18:00",
    region: "国际",
    area: "欧元区",
    agency: "欧盟统计局 (Eurostat)",
    title: "欧元区 HICP 初值",
    detail: "欧盟统计局按月发布欧元区调和消费者价格指数初值。",
    indicators: ["eu_cpi_yoy"],
  },
].sort((a, b) => a.sortDay - b.sortDay || a.seq - b.seq);

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function filterTabsHtml(labels, active, dataAttr, counts) {
  return labels
    .map((label) => {
      const count = counts[label] ?? 0;
      return `<button type="button" class="mv-utab ${label === active ? "active" : ""}" data-${dataAttr}="${escapeHtml(label)}">${escapeHtml(label)}<span class="num mv-cal-tab-count">${count}</span></button>`;
    })
    .join("");
}

function releaseCounts() {
  const out = {};
  for (const region of RELEASE_REGIONS) {
    out[region] = region === "全部" ? RELEASE_NODES.length : RELEASE_NODES.filter((node) => node.region === region).length;
  }
  return out;
}

function eventCounts(events, key, labels) {
  const out = {};
  for (const label of labels) {
    out[label] = label === "全部" ? events.length : events.filter((event) => event[key] === label).length;
  }
  return out;
}

function formatIndicatorReading(meta) {
  const value = Number(meta?.latest_value);
  if (!Number.isFinite(value)) return "—";
  const unit = String(meta?.unit || "").trim();
  const abs = Math.abs(value);
  const decimals = unit === "%" ? 2 : unit === "点" ? 1 : abs >= 10000 ? 0 : abs >= 100 ? 1 : 2;
  const text = formatNum(value, decimals);
  if (!unit) return text;
  if (unit === "%") return `${text}%`;
  return `${text} ${unit}`;
}

function formatUtcTime(value) {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())} ${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())} UTC`;
}

function parseEventMonth(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function eventReviewWindow(event) {
  const start = parseEventMonth(event?.start);
  const end = parseEventMonth(event?.end) || start;
  if (!start || !end) return { from: "", to: "" };
  const from = isoDate(start.year - EVENT_REVIEW_PAD_YEARS, start.month, 1);
  const lastDay = new Date(Date.UTC(end.year + EVENT_REVIEW_PAD_YEARS, end.month, 0)).getUTCDate();
  const to = isoDate(end.year + EVENT_REVIEW_PAD_YEARS, end.month, lastDay);
  return { from, to };
}

function normalizeEvents(payload) {
  const raw = Array.isArray(payload) ? payload : Array.isArray(payload?.events) ? payload.events : [];
  return raw
    .filter((event) => event && event.id && event.start && event.title)
    .map((event) => ({
      id: String(event.id),
      start: String(event.start),
      end: String(event.end || event.start),
      region: String(event.region || ""),
      category: String(event.category || ""),
      title: String(event.title),
      short_label: String(event.short_label || ""),
      summary: String(event.summary || ""),
      indicators: Array.isArray(event.indicators) ? event.indicators.map((id) => String(id)) : [],
    }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id));
}

const DESK_STYLE = `
<style id="mvDeskCalendarStyle">
.mv-cal-desk {
  --mv-cal-line: color-mix(in oklab, var(--mv-border-strong) 34%, var(--mv-border));
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  min-width: 0;
  color: var(--mv-text);
}
.mv-cal-hero {
  border-top: 3px solid var(--mv-ink-strong);
  border-bottom: 1px solid var(--mv-border);
  padding: 16px 0 18px;
  display: grid;
  gap: 8px;
}
.mv-cal-kicker {
  font-family: var(--mv-font-mono);
  font-size: 0.68rem;
  letter-spacing: 0.16em;
  color: var(--mv-text-muted);
}
.mv-cal-hero h1 {
  margin: 0;
  font-size: clamp(1.5rem, 3vw, 2.15rem);
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-weight: 650;
}
.mv-cal-lede {
  margin: 0;
  max-width: 920px;
  color: var(--mv-text-2);
  font-size: 0.9rem;
  line-height: 1.7;
  text-wrap: pretty;
}
.mv-cal-hero-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  color: var(--mv-text-muted);
  font-size: 0.76rem;
}
.mv-cal-hero-meta strong {
  color: var(--mv-text);
  font-size: 1rem;
  margin-right: 4px;
}
.mv-cal-freshness {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  border: 1px solid var(--mv-border);
  border-left: 3px solid var(--mv-ink-strong);
  background: var(--mv-surface-2);
}
.mv-cal-freshness[hidden] {
  display: none;
}
.mv-cal-fresh-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 12px;
  border-right: 1px solid var(--mv-border-subtle);
}
.mv-cal-fresh-label {
  font-size: 0.68rem;
  color: var(--mv-text-muted);
  letter-spacing: 0.08em;
}
.mv-cal-fresh-value {
  overflow: hidden;
  color: var(--mv-text);
  font-size: 0.92rem;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mv-cal-fresh-cell.is-fresh .mv-cal-fresh-value {
  color: var(--mv-status-ok);
}
.mv-cal-fresh-cell.is-warn .mv-cal-fresh-value {
  color: var(--mv-status-warn);
}
.mv-cal-fresh-cell.is-stale .mv-cal-fresh-value {
  color: var(--mv-status-error);
}
.mv-cal-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--mv-border);
  background: var(--mv-surface);
}
.mv-cal-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--mv-border);
}
.mv-cal-section-heading {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.mv-cal-section-index {
  padding: 1px 5px;
  border: 1px solid var(--mv-brand-border);
  border-radius: var(--mv-radius);
  color: var(--mv-brand);
  font-family: var(--mv-font-mono);
  font-size: 0.72rem;
}
.mv-cal-section h2 {
  margin: 0;
  font-size: clamp(1.02rem, 1.7vw, 1.28rem);
  line-height: 1.35;
  letter-spacing: -0.01em;
}
.mv-cal-section-meta {
  color: var(--mv-text-muted);
  font-size: 0.72rem;
  white-space: nowrap;
}
.mv-cal-note {
  margin: 0;
  color: var(--mv-text-muted);
  font-size: 0.76rem;
  line-height: 1.6;
}
.mv-cal-filter-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mv-cal-filter-line {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.mv-cal-filter-label {
  flex: 0 0 auto;
  width: 46px;
  color: var(--mv-text-muted);
  font-family: var(--mv-font-mono);
  font-size: 0.68rem;
  letter-spacing: 0.1em;
}
.mv-cal-filter-line .mv-underline-tabs {
  flex: 1 1 auto;
  gap: 16px;
  border-bottom: 0;
}
.mv-cal-tab-count {
  margin-left: 4px;
  color: var(--mv-text-muted);
  font-size: 0.65rem;
}
.mv-utab.active .mv-cal-tab-count {
  color: var(--mv-brand);
}
.mv-cal-search-line {
  flex-wrap: wrap;
}
.mv-cal-search-line .mv-input {
  flex: 1 1 240px;
  max-width: 420px;
}
.mv-cal-release-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 10px;
}
.mv-cal-release {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--mv-border);
  border-top: 2px solid var(--mv-brand);
  background: var(--mv-surface-2);
}
.mv-cal-release-when {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-right: 10px;
  border-right: 1px solid var(--mv-border);
}
.mv-cal-release-day {
  color: var(--mv-text);
  font-size: 0.82rem;
  font-weight: 650;
  line-height: 1.35;
}
.mv-cal-release-time {
  color: var(--mv-text-muted);
  font-size: 0.68rem;
  line-height: 1.4;
}
.mv-cal-release-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.mv-cal-release-source {
  color: var(--mv-text-muted);
  font-family: var(--mv-font-mono);
  font-size: 0.64rem;
  letter-spacing: 0.04em;
}
.mv-cal-release h3 {
  margin: 0;
  font-size: 0.88rem;
  line-height: 1.4;
}
.mv-cal-release p {
  margin: 0;
  color: var(--mv-text-2);
  font-size: 0.72rem;
  line-height: 1.55;
}
.mv-cal-ind-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}
.mv-cal-ind {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  padding: 4px 7px;
  border: 1px solid var(--mv-border);
  border-radius: var(--mv-radius);
  appearance: none;
  background: var(--mv-surface);
  color: var(--mv-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease-out, background-color 120ms ease-out;
}
.mv-cal-ind:hover {
  border-color: var(--mv-brand);
  background: var(--mv-brand-soft);
}
.mv-cal-ind-name {
  font-size: 0.68rem;
  font-weight: 600;
  line-height: 1.3;
}
.mv-cal-ind-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--mv-text-muted);
  font-size: 0.62rem;
}
.mv-cal-ind-val {
  color: var(--mv-text);
  font-weight: 650;
}
.mv-cal-ind.is-compact {
  padding: 3px 6px;
}
.mv-cal-ind.is-compact .mv-cal-ind-name {
  font-size: 0.66rem;
  font-weight: 500;
}
.mv-cal-event-list {
  display: flex;
  flex-direction: column;
  gap: 0;
}
.mv-cal-event {
  position: relative;
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 16px;
  padding: 8px 0;
}
.mv-cal-event::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 150px;
  width: 1px;
  background: var(--mv-border);
}
.mv-cal-event-rail {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-right: 18px;
  text-align: right;
}
.mv-cal-event-rail::after {
  content: "";
  position: absolute;
  top: 10px;
  right: -4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mv-brand);
  box-shadow: 0 0 0 3px var(--mv-surface);
}
.mv-cal-period {
  color: var(--mv-text);
  font-size: 0.73rem;
  font-weight: 650;
  line-height: 1.4;
  word-break: break-word;
}
.mv-cal-seq {
  color: var(--mv-text-muted);
  font-size: 0.64rem;
  letter-spacing: 0.08em;
}
.mv-cal-event-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--mv-border);
  background: var(--mv-surface-2);
}
.mv-cal-event-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.mv-cal-event-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.mv-cal-short {
  color: var(--mv-text-muted);
  font-size: 0.64rem;
  letter-spacing: 0.04em;
}
.mv-cal-review {
  color: var(--mv-text-muted);
  font-size: 0.64rem;
  white-space: nowrap;
}
.mv-cal-event-card h3 {
  margin: 0;
  font-size: 0.98rem;
  line-height: 1.4;
  letter-spacing: -0.005em;
}
.mv-cal-event-card p {
  margin: 0;
  color: var(--mv-text-2);
  font-size: 0.78rem;
  line-height: 1.65;
}
.mv-cal-decade {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mv-cal-decade-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
  padding: 12px 0 6px;
  border-bottom: 1px solid var(--mv-border);
}
.mv-cal-decade-label {
  font-size: 1rem;
  font-weight: 650;
  letter-spacing: -0.01em;
}
.mv-cal-decade-count {
  color: var(--mv-text-muted);
  font-size: 0.68rem;
}
.mv-cal-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 22px;
  border: 1px dashed var(--mv-border-strong);
  background: var(--mv-surface-2);
  color: var(--mv-text-2);
  font-size: 0.82rem;
}
.mv-cal-empty strong {
  color: var(--mv-text);
  font-size: 0.9rem;
}
.mv-cal-empty code {
  font-family: var(--mv-font-mono);
  font-size: 0.76rem;
}
.mv-cal-desk.is-compact .mv-cal-event {
  grid-template-columns: 1fr;
  gap: 6px;
}
.mv-cal-desk.is-compact .mv-cal-event::before {
  display: none;
}
.mv-cal-desk.is-compact .mv-cal-event-rail {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-right: 0;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--mv-border-subtle);
  text-align: left;
}
.mv-cal-desk.is-compact .mv-cal-event-rail::after {
  display: none;
}
@media (max-width: 760px) {
  .mv-cal-release {
    grid-template-columns: 1fr;
  }
  .mv-cal-release-when {
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
    padding-right: 0;
    padding-bottom: 6px;
    border-right: 0;
    border-bottom: 1px solid var(--mv-border);
  }
  .mv-cal-event {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .mv-cal-event::before {
    display: none;
  }
  .mv-cal-event-rail {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding-right: 0;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--mv-border-subtle);
    text-align: left;
  }
  .mv-cal-event-rail::after {
    display: none;
  }
  .mv-cal-filter-line {
    flex-wrap: wrap;
    gap: 4px;
  }
  .mv-cal-filter-label {
    width: 100%;
  }
}
</style>
`;

export async function mountCalendarDesk(root, ctx, addObserver) {
  if (!root) return null;

  root.innerHTML = `
    <div class="mv-cal-desk">
      <div class="mv-loading-screen">
        <div class="mv-spinner"></div>
        <p>正在加载官方发布日历与历史周期档案…</p>
      </div>
    </div>
  `;

  const macroEventsRequest = fetch("./data/macro_events.json", { cache: "no-cache" }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
  const opsDigestRequest = fetch("./data/ops_digest.json", { cache: "no-cache" }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });

  const [, eventsResult, digestResult] = await Promise.allSettled([
    store.loadManifest(),
    macroEventsRequest,
    opsDigestRequest,
  ]);

  const events = normalizeEvents(eventsResult.status === "fulfilled" ? eventsResult.value : null);
  const digest = digestResult.status === "fulfilled" ? digestResult.value : null;
  const releaseRegionCounts = releaseCounts();
  const eventRegionCounts = eventCounts(events, "region", EVENT_REGIONS);
  const eventCategoryCounts = eventCounts(events, "category", EVENT_CATEGORIES);

  const state = {
    releaseRegion: "全部",
    eventRegion: "全部",
    eventCategory: "全部",
    eventQuery: "",
  };

  const releaseTabs = filterTabsHtml(RELEASE_REGIONS, state.releaseRegion, "rel-region", releaseRegionCounts);
  const eventRegionTabs = filterTabsHtml(EVENT_REGIONS, state.eventRegion, "evt-region", eventRegionCounts);
  const eventCategoryTabs = filterTabsHtml(EVENT_CATEGORIES, state.eventCategory, "evt-category", eventCategoryCounts);

  root.innerHTML = `
    ${DESK_STYLE}
    <div class="mv-cal-desk" id="calDesk">
      <header class="mv-cal-hero">
        <span class="mv-cal-kicker">B5 · MACRO REGIMES &amp; RELEASE CALENDAR</span>
        <h1>全球宏观历史周期档案与常规发布日历工作台</h1>
        <p class="mv-cal-lede">官方统计发布节奏按自然月发布日序排列；历史档案覆盖 1971–2026 年客观节点。所有指标读数直接取自本系统指标库的最新观测，点击任意指标可进入对应序列。</p>
        <div class="mv-cal-hero-meta">
          <span><strong class="num">${RELEASE_NODES.length}</strong>个常规发布节点</span>
          <span><strong class="num">${events.length}</strong>条历史节点</span>
          <span>区域：中国 / 美国 / 欧元区 / 日本 / 韩国</span>
          <span>历史节点：1971–2026</span>
        </div>
      </header>

      <section class="mv-cal-freshness" id="calFreshness" aria-label="数据新鲜度概览" hidden></section>

      <section class="mv-cal-section" aria-labelledby="calReleaseTitle">
        <div class="mv-cal-section-head">
          <div class="mv-cal-section-heading">
            <span class="mv-cal-section-index num">01</span>
            <h2 id="calReleaseTitle">官方宏观数据常规发布节奏日历</h2>
          </div>
          <span class="mv-cal-section-meta num" id="calReleaseMeta"></span>
        </div>
        <p class="mv-cal-note">按自然月发布日序排列；除特别注明外，时间为北京时间，夏令时与冬令时存在 1 小时差异；具体日期以官方公告为准。</p>
        <div class="mv-cal-filter-line">
          <span class="mv-cal-filter-label">区域</span>
          <div class="mv-underline-tabs" id="calReleaseRegions" role="tablist" aria-label="发布日历区域筛选">${releaseTabs}</div>
        </div>
        <div class="mv-cal-release-grid" id="calReleaseGrid"></div>
      </section>

      <section class="mv-cal-section" aria-labelledby="calEventTitle">
        <div class="mv-cal-section-head">
          <div class="mv-cal-section-heading">
            <span class="mv-cal-section-index num">02</span>
            <h2 id="calEventTitle">1971–2026 全球宏观历史周期里程碑档案库</h2>
          </div>
          <span class="mv-cal-section-meta num" id="calEventCount"></span>
        </div>
        <p class="mv-cal-note">按起始月份升序排列；关键词即时过滤标题与摘要；点击关联指标跳转至该事件前后 ±2 年历史复盘窗口。</p>
        <div class="mv-cal-filter-stack">
          <div class="mv-cal-filter-line">
            <span class="mv-cal-filter-label">区域</span>
            <div class="mv-underline-tabs" id="calEventRegions" role="tablist" aria-label="历史档案区域筛选">${eventRegionTabs}</div>
          </div>
          <div class="mv-cal-filter-line">
            <span class="mv-cal-filter-label">类型</span>
            <div class="mv-underline-tabs" id="calEventCategories" role="tablist" aria-label="历史档案类型筛选">${eventCategoryTabs}</div>
          </div>
          <div class="mv-cal-filter-line mv-cal-search-line">
            <label class="mv-cal-filter-label" for="calKeyword">关键词</label>
            <input id="calKeyword" class="mv-input" type="search" placeholder="搜索标题或摘要关键词…" autocomplete="off" />
          </div>
        </div>
        <div id="calEventList"></div>
      </section>
    </div>
  `;

  const desk = root.querySelector("#calDesk");
  const releaseGrid = root.querySelector("#calReleaseGrid");
  const releaseMeta = root.querySelector("#calReleaseMeta");
  const eventList = root.querySelector("#calEventList");
  const eventCountEl = root.querySelector("#calEventCount");
  const keywordInput = root.querySelector("#calKeyword");
  const freshnessBar = root.querySelector("#calFreshness");

  const indicatorButton = (id, from, to, compact = false) => {
    const meta = store.getIndicatorMeta(id);
    if (!meta) return "";
    const date = meta.latest_date || "—";
    const reading = formatIndicatorReading(meta);
    const windowAttrs = from && to ? ` data-from="${escapeHtml(from)}" data-to="${escapeHtml(to)}"` : "";
    return `<button type="button" class="mv-cal-ind${compact ? " is-compact" : ""}" data-indicator-id="${escapeHtml(id)}"${windowAttrs} title="跳转至 ${escapeHtml(meta.name || id)}">
      <span class="mv-cal-ind-name">${escapeHtml(meta.name || id)}</span>
      <span class="mv-cal-ind-meta"><span class="num">${escapeHtml(date)}</span><span class="num mv-cal-ind-val">${escapeHtml(reading)}</span></span>
    </button>`;
  };

  const releaseCard = (node) => {
    const indicators = node.indicators.map((id) => indicatorButton(id)).join("");
    return `<article class="mv-cal-release">
      <div class="mv-cal-release-when">
        <span class="mv-cal-release-day">${escapeHtml(node.when)}</span>
        <span class="mv-cal-release-time num">${escapeHtml(node.time)}</span>
      </div>
      <div class="mv-cal-release-body">
        <span class="mv-cal-release-source">${escapeHtml(node.area)} · ${escapeHtml(node.agency)}</span>
        <h3>${escapeHtml(node.title)}</h3>
        <p>${escapeHtml(node.detail)}</p>
        <div class="mv-cal-ind-list">${indicators || `<span class="mv-muted">暂无本系统对应序列</span>`}</div>
      </div>
    </article>`;
  };

  const eventCard = (event, seq) => {
    const { from, to } = eventReviewWindow(event);
    const indicators = event.indicators.map((id) => indicatorButton(id, from, to, true)).join("");
    const reviewLabel = from && to ? `复盘 ${from.slice(0, 4)}–${to.slice(0, 4)}` : "复盘窗口 —";
    return `<article class="mv-cal-event" data-event-id="${escapeHtml(event.id)}">
      <div class="mv-cal-event-rail">
        <span class="num mv-cal-period">${escapeHtml(event.start)} ~ ${escapeHtml(event.end)}</span>
        <span class="mv-cal-seq num">NO. ${String(seq).padStart(2, "0")}</span>
      </div>
      <div class="mv-cal-event-card">
        <div class="mv-cal-event-top">
          <div class="mv-cal-event-badges">
            <span class="mv-badge mv-badge-brand">${escapeHtml(event.region)}</span>
            <span class="mv-badge">${escapeHtml(event.category)}</span>
            ${event.short_label ? `<span class="mv-cal-short num">${escapeHtml(event.short_label)}</span>` : ""}
          </div>
          <span class="mv-cal-review num" title="${escapeHtml(from)} ~ ${escapeHtml(to)}">${escapeHtml(reviewLabel)}</span>
        </div>
        <h3>${escapeHtml(event.title)}</h3>
        <p>${escapeHtml(event.summary)}</p>
        <div class="mv-cal-ind-list">${indicators || `<span class="mv-muted">暂无可关联的本系统序列</span>`}</div>
      </div>
    </article>`;
  };

  const renderRelease = () => {
    root.querySelectorAll("[data-rel-region]").forEach((button) => {
      button.classList.toggle("active", button.dataset.relRegion === state.releaseRegion);
    });
    const visible = RELEASE_NODES.filter((node) => state.releaseRegion === "全部" || node.region === state.releaseRegion);
    releaseMeta.textContent = `${visible.length} / ${RELEASE_NODES.length} 个节点`;
    releaseGrid.innerHTML = visible.length
      ? visible.map(releaseCard).join("")
      : `<div class="mv-cal-empty"><strong>没有符合当前区域条件的发布节点</strong><span>请切换区域后重试。</span></div>`;
  };

  const renderEvents = () => {
    root.querySelectorAll("[data-evt-region]").forEach((button) => {
      button.classList.toggle("active", button.dataset.evtRegion === state.eventRegion);
    });
    root.querySelectorAll("[data-evt-category]").forEach((button) => {
      button.classList.toggle("active", button.dataset.evtCategory === state.eventCategory);
    });

    const indexed = events
      .map((event, index) => ({ event, seq: index + 1 }))
      .filter(({ event }) => {
        if (state.eventRegion !== "全部" && event.region !== state.eventRegion) return false;
        if (state.eventCategory !== "全部" && event.category !== state.eventCategory) return false;
        if (state.eventQuery && !`${event.title} ${event.summary}`.toLowerCase().includes(state.eventQuery)) return false;
        return true;
      });

    eventCountEl.textContent = `${indexed.length} / ${events.length} 条节点`;

    if (!events.length) {
      eventList.innerHTML = `<div class="mv-cal-empty">
        <strong>历史档案数据暂不可用</strong>
        <span>请确认 <code>./data/macro_events.json</code> 可由当前静态服务访问。</span>
      </div>`;
      return;
    }

    if (!indexed.length) {
      eventList.innerHTML = `<div class="mv-cal-empty">
        <strong>没有符合当前筛选条件的历史节点</strong>
        <span>可调整区域、类型或关键词后重试。</span>
        <button type="button" class="mv-btn mv-btn-sm" data-clear-events>清除筛选</button>
      </div>`;
      return;
    }

    const decades = new Map();
    for (const entry of indexed) {
      const year = Number(entry.event.start.slice(0, 4));
      const decade = Number.isFinite(year) ? Math.floor(year / 10) * 10 : 0;
      if (!decades.has(decade)) decades.set(decade, []);
      decades.get(decade).push(entry);
    }

    eventList.innerHTML = [...decades.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([decade, entries]) => `<section class="mv-cal-decade">
        <header class="mv-cal-decade-head">
          <span class="mv-cal-decade-label num">${decade}–${decade + 9}</span>
          <span class="mv-cal-decade-count num">${entries.length} 条</span>
        </header>
        <div class="mv-cal-event-list">${entries.map(({ event, seq }) => eventCard(event, seq)).join("")}</div>
      </section>`)
      .join("");
  };

  const renderFreshness = () => {
    if (!freshnessBar) return;
    const summary = digest?.summary;
    const total = Number(summary?.total);
    if (!digest || !summary || !Number.isFinite(total)) {
      freshnessBar.hidden = true;
      freshnessBar.replaceChildren();
      return;
    }
    const cells = [
      { label: "最近同步", value: formatUtcTime(digest.generated_at), cls: "" },
      { label: "指标总数", value: formatNum(total, 0), cls: "" },
      { label: "新鲜", value: formatNum(Number(summary.fresh ?? 0), 0), cls: "is-fresh" },
      { label: "预警", value: formatNum(Number(summary.warn ?? 0), 0), cls: "is-warn" },
      { label: "滞后", value: formatNum(Number(summary.stale ?? 0), 0), cls: "is-stale" },
    ];
    freshnessBar.innerHTML = cells
      .map(
        (cell) => `<div class="mv-cal-fresh-cell ${cell.cls}">
          <span class="mv-cal-fresh-label">${escapeHtml(cell.label)}</span>
          <span class="mv-cal-fresh-value num">${escapeHtml(cell.value)}</span>
        </div>`
      )
      .join("");
    freshnessBar.hidden = false;
  };

  root.querySelector("#calReleaseRegions")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-rel-region]");
    if (!button) return;
    state.releaseRegion = button.dataset.relRegion;
    renderRelease();
  });

  root.querySelector("#calEventRegions")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-evt-region]");
    if (!button) return;
    state.eventRegion = button.dataset.evtRegion;
    renderEvents();
  });

  root.querySelector("#calEventCategories")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-evt-category]");
    if (!button) return;
    state.eventCategory = button.dataset.evtCategory;
    renderEvents();
  });

  keywordInput?.addEventListener("input", () => {
    state.eventQuery = keywordInput.value.trim().toLowerCase();
    renderEvents();
  });

  eventList?.addEventListener("click", (event) => {
    const clearButton = event.target.closest("[data-clear-events]");
    if (!clearButton) return;
    state.eventRegion = "全部";
    state.eventCategory = "全部";
    state.eventQuery = "";
    if (keywordInput) keywordInput.value = "";
    renderEvents();
  });

  // ctx.navigate 会同步 URL 到 #explorer，并携带事件复盘窗口 from / to。
  desk?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-indicator-id]");
    if (!button) return;
    const id = button.dataset.indicatorId;
    if (!id || !store.getIndicatorMeta(id)) return;
    if (typeof ctx?.navigate !== "function") return;
    const from = button.dataset.from || "";
    const to = button.dataset.to || "";
    if (from && to) {
      ctx.navigate("explorer", { id, from, to });
    } else {
      ctx.navigate("explorer", { id });
    }
  });

  renderRelease();
  renderEvents();
  renderFreshness();

  let localObserver = null;
  const applyCompact = () => {
    if (!desk) return;
    desk.classList.toggle("is-compact", desk.clientWidth > 0 && desk.clientWidth < 760);
  };
  if (typeof addObserver === "function") {
    addObserver(desk, applyCompact);
  } else if (typeof ResizeObserver !== "undefined") {
    localObserver = new ResizeObserver(() => requestAnimationFrame(applyCompact));
    localObserver.observe(desk);
  }
  applyCompact();

  return {
    focusSearch: () => keywordInput?.focus(),
    destroy: () => {
      localObserver?.disconnect();
      localObserver = null;
    },
  };
}
