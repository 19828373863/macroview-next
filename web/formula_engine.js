/**
 * MacroView Next Objective Quantitative Engine (C1 & C6):
 * - C1: Zero-eval safe AST expression parser & vectorized multi-series synthesizer
 *       Supports 2-5 variable slots (A..E) + direct catalog indicator IDs, arithmetic (+,-,*,/),
 *       and rolling/calendar transforms: yoy, yoy_diff, diff, pct, zscore, ma, ema, std,
 *       pctile, base100, lag, abs, log, sqrt, min, max, clip.
 * - C6: 5-Year Seasonal Overlay Engine (Monthly 1-12M, Weekly W01-W52, Quarterly Q1-Q4)
 *       with 5Y Min-Max shaded band, 5Y Median dashed benchmark, Current Year & Prior Year curves,
 *       plus Empirical Distribution Histogram (P10 / Median / P90 & latest-observation bin).
 */
import { computeRangeCutoff, formatNum, parseIsoDate } from "./analytics.js";
import { cssVar, getSeriesPalette, setupHiDpiCanvas } from "./charts.js";

const DAY_MS = 86400000;
const FREQ_MAX_STALE_DAYS = {
  D: 12,
  W: 21,
  M: 46,
  Q: 125,
  Y: 400,
};

export const VAR_SLOTS = ["A", "B", "C", "D", "E"];

export const FORMULA_FUNCTIONS_DOC = [
  { token: "A - B", label: "A − B 差值", insert: "A - B" },
  { token: "A / B", label: "A / B 比值", insert: "A / B" },
  { token: "(A - B) * 100", label: "利差转 bp", insert: "(A - B) * 100" },
  { token: "yoy(A)", label: "yoy(A) 同比%", insert: "yoy(A)" },
  { token: "yoy_diff(A)", label: "yoy_diff(A) 同比差", insert: "yoy_diff(A)" },
  { token: "zscore(A, 60)", label: "zscore(A,60) 滚动Z", insert: "zscore(A, 60)" },
  { token: "ma(A, 6)", label: "ma(A,6) 均线", insert: "ma(A, 6)" },
  { token: "diff(A, 1)", label: "diff(A,1) 环比差", insert: "diff(A, 1)" },
  { token: "pctile(A, 60)", label: "pctile(A,60) 分位", insert: "pctile(A, 60)" },
  { token: "base100(A)", label: "base100(A) 定基", insert: "base100(A)" },
];

/**
 * 16 verified institutional objective formula templates (100% pure statistical definitions).
 */
export const FORMULA_LIBRARY = [
  {
    key: "cn_m1_m2_gap",
    category: "中国货币与通胀",
    label: "中国 M1 − M2 同比差值",
    expr: "A - B",
    bindings: { A: "cn_m1_yoy", B: "cn_m2_yoy" },
    unit: "pct pt",
    refZero: true,
    note: "狭义货币 M1 同比减去广义货币 M2 同比（百分点）",
  },
  {
    key: "cn_cpi_ppi_gap",
    category: "中国货币与通胀",
    label: "中国 CPI − PPI 同比差值",
    expr: "A - B",
    bindings: { A: "cn_cpi_yoy", B: "cn_ppi_yoy" },
    unit: "pct pt",
    refZero: true,
    note: "居民消费价格指数同比减去工业生产者出厂价格指数同比",
  },
  {
    key: "cn_credit_gdp_gap",
    category: "中国货币与通胀",
    label: "中国私人信贷同比 − GDP 同比",
    expr: "A - B",
    bindings: { A: "cn_credit_priv_yoy", B: "cn_gdp_yoy" },
    unit: "pct pt",
    refZero: true,
    note: "BIS 口径私人非金融信贷存量同比减去实际 GDP 同比增速",
  },
  {
    key: "cn_real_lpr1y",
    category: "中国货币与通胀",
    label: "中国实际贷款利率 (1Y LPR − CPI)",
    expr: "A - B",
    bindings: { A: "cn_lpr_1y", B: "cn_cpi_yoy" },
    unit: "%",
    refZero: true,
    note: "1 年期 LPR 名义报价减去当期 CPI 同比",
  },
  {
    key: "cn_m1_ppi_zgap",
    category: "中国货币与通胀",
    label: "中国 M1 与 PPI 滚动 Z-Score 差",
    expr: "zscore(A, 60) - zscore(B, 60)",
    bindings: { A: "cn_m1_yoy", B: "cn_ppi_yoy" },
    unit: "σ",
    refZero: true,
    note: "60 期滚动标准化下的 M1 同比 Z-Score 减去 PPI 同比 Z-Score",
  },
  {
    key: "us_net_liquidity",
    category: "联储与美国宏观",
    label: "美联储净流动性 (WALCL − TGA − RRP)",
    expr: "A - B - C",
    bindings: { A: "us_fed_assets", B: "us_tga", C: "us_on_rrp" },
    unit: "万亿美元",
    refZero: false,
    note: "美联储总资产减去财政部一般账户 TGA 与隔夜逆回购 ON RRP",
  },
  {
    key: "us_real_effr",
    category: "联储与美国宏观",
    label: "美国实际政策利率 (EFFR − 核心PCE)",
    expr: "A - B",
    bindings: { A: "us_fed_funds", B: "us_core_pce_yoy" },
    unit: "%",
    refZero: true,
    note: "联邦基金有效利率 EFFR 减去核心 PCE 物价同比",
  },
  {
    key: "us_sticky_flex_cpi",
    category: "联储与美国宏观",
    label: "美国粘性核心 CPI − 弹性 CPI",
    expr: "A - B",
    bindings: { A: "us_sticky_core_cpi_yoy", B: "us_flexible_cpi_yoy" },
    unit: "pct pt",
    refZero: true,
    note: "亚特兰大联储粘性核心 CPI 同比减去弹性 CPI 同比",
  },
  {
    key: "cn_us_10y_bp",
    category: "跨国利差与信用",
    label: "中美 10Y 国债利差 (bp)",
    expr: "(A - B) * 100",
    bindings: { A: "cn_10y_yield", B: "us_10y_yield" },
    unit: "bp",
    refZero: true,
    note: "中国 10 年期国债收益率减去美国 10 年期国债收益率（乘 100 折算基点）",
  },
  {
    key: "us_de_10y_bp",
    category: "跨国利差与信用",
    label: "美德 10Y 国债利差 (bp)",
    expr: "(A - B) * 100",
    bindings: { A: "us_10y_yield", B: "de_10y_yield" },
    unit: "bp",
    refZero: true,
    note: "美国 10 年期国债收益率减去德国 10 年期国债收益率（基点）",
  },
  {
    key: "cn_tax_spread_cdb",
    category: "跨国利差与信用",
    label: "中国 10Y 国开隐含税率 (1 − 国债/国开)",
    expr: "(1 - A / B) * 100",
    bindings: { A: "cn_10y_yield", B: "cn_cdb_10y" },
    unit: "%",
    refZero: false,
    note: "1 减去 10 年期中债国债与同期限国开债收益率比值（百分比）",
  },
  {
    key: "us_hy_ig_oas_bp",
    category: "跨国利差与信用",
    label: "美国高收益与投资级信用差 (HY − IG)",
    expr: "(A - B) * 100",
    bindings: { A: "us_hy_oas", B: "us_ig_oas" },
    unit: "bp",
    refZero: false,
    note: "ICE BofA 美国高收益债 OAS 减去投资级企业债 OAS（基点）",
  },
  {
    key: "copper_gold_ratio",
    category: "跨资产比价",
    label: "全球铜金比 (铜 / 现货黄金)",
    expr: "A / B",
    bindings: { A: "global_copper", B: "global_gold" },
    unit: "倍",
    refZero: false,
    note: "LME 精炼铜美元吨价除以伦敦现货黄金美元盎司价",
  },
  {
    key: "gold_oil_ratio",
    category: "跨资产比价",
    label: "伦敦金油比 (黄金 / WTI 原油)",
    expr: "A / B",
    bindings: { A: "global_gold", B: "us_wti_crude" },
    unit: "桶/盎司",
    refZero: false,
    note: "1 盎司伦敦现货黄金对应的 WTI 原油桶数",
  },
  {
    key: "gold_silver_ratio",
    category: "跨资产比价",
    label: "伦敦金银比 (黄金 / 白银)",
    expr: "A / B",
    bindings: { A: "global_gold", B: "global_silver" },
    unit: "倍",
    refZero: false,
    note: "伦敦现货黄金价格除以伦敦现货白银价格",
  },
  {
    key: "sp500_csi300_yoy_gap",
    category: "跨资产比价",
    label: "标普 500 与沪深 300 同比涨跌幅差",
    expr: "yoy(A) - yoy(B)",
    bindings: { A: "us_sp500", B: "cn_csi300" },
    unit: "pct pt",
    refZero: true,
    note: "标普 500 指数 12 个月同比变化率减去沪深 300 指数 12 个月同比变化率",
  },
];

const SUPPORTED_FUNCS = new Set([
  "yoy",
  "yoy_diff",
  "diff",
  "chg",
  "pct",
  "roc",
  "zscore",
  "ma",
  "sma",
  "ema",
  "std",
  "pctile",
  "base100",
  "lag",
  "abs",
  "log",
  "sqrt",
  "min",
  "max",
  "clip",
]);

/**
 * Lexical tokenizer for safe mathematical formula strings.
 * Rejects any unexpected characters, property access, quotes, or brackets.
 */
export function tokenizeFormula(expr) {
  const src = String(expr || "").trim();
  if (!src) throw new Error("请输入公式表达式（如 A - B 或 yoy(A)）");
  if (src.length > 260) throw new Error("公式长度超出 260 字符上限");

  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ type: "op", value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === "−" || ch === "–") {
      tokens.push({ type: "op", value: "-", pos: i });
      i++;
      continue;
    }
    if (ch === "×") {
      tokens.push({ type: "op", value: "*", pos: i });
      i++;
      continue;
    }
    if (ch === "÷") {
      tokens.push({ type: "op", value: "/", pos: i });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")" || ch === ",") {
      tokens.push({ type: ch, value: ch, pos: i });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const rest = src.slice(i);
      const m = rest.match(/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/);
      if (!m) throw new Error(`位置 ${i + 1} 数值格式无效`);
      const num = Number(m[0]);
      if (!Number.isFinite(num)) throw new Error(`位置 ${i + 1} 数值溢出`);
      tokens.push({ type: "num", value: num, pos: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const rest = src.slice(i);
      const m = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      const ident = m[0];
      tokens.push({ type: "ident", value: ident, pos: i });
      i += ident.length;
      continue;
    }
    throw new Error(`位置 ${i + 1} 存在不支持的字符 "${ch}"`);
  }
  return tokens;
}

/**
 * Recursive-descent AST parser.
 * Grammar:
 *   Expr   := Term (('+' | '-') Term)*
 *   Term   := Unary (('*' | '/') Unary)*
 *   Unary  := ('+' | '-') Unary | Primary
 *   Primary:= NUMBER | IDENT '(' ArgList? ')' | IDENT | '(' Expr ')'
 */
export function parseFormulaAst(expr) {
  const tokens = tokenizeFormula(expr);
  let cursor = 0;

  const peek = () => tokens[cursor] || null;
  const consume = () => tokens[cursor++] || null;

  function parseExpr() {
    let node = parseTerm();
    while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      node = { kind: "binary", op, left: node, right };
    }
    return node;
  }

  function parseTerm() {
    let node = parseUnary();
    while (peek() && peek().type === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const right = parseUnary();
      node = { kind: "binary", op, left: node, right };
    }
    return node;
  }

  function parseUnary() {
    const t = peek();
    if (t && t.type === "op" && (t.value === "+" || t.value === "-")) {
      consume();
      const arg = parseUnary();
      return t.value === "+" ? arg : { kind: "unary", op: "-", arg };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error("公式末尾缺少操作数");
    if (t.type === "num") {
      consume();
      return { kind: "num", value: t.value };
    }
    if (t.type === "(") {
      consume();
      const inner = parseExpr();
      const close = consume();
      if (!close || close.type !== ")") {
        throw new Error(`位置 ${t.pos + 1} 的左括号缺少闭合右括号 ")"`);
      }
      return inner;
    }
    if (t.type === "ident") {
      consume();
      if (peek() && peek().type === "(") {
        consume();
        const fnName = t.value.toLowerCase();
        if (!SUPPORTED_FUNCS.has(fnName)) {
          throw new Error(`不支持的函数 "${t.value}()"；可用函数：yoy, diff, pct, zscore, ma, ema, std, pctile, base100, lag, abs, log`);
        }
        const args = [];
        if (!peek()) throw new Error(`函数 ${t.value}( 缺少闭合括号`);
        if (peek().type !== ")") {
          args.push(parseExpr());
          while (peek() && peek().type === ",") {
            consume();
            args.push(parseExpr());
          }
        }
        const close = consume();
        if (!close || close.type !== ")") {
          throw new Error(`函数 ${t.value}() 参数列表缺少闭合右括号 ")"`);
        }
        return { kind: "call", fn: fnName, args };
      }
      return { kind: "ident", name: t.value };
    }
    throw new Error(`位置 ${t.pos + 1} 出现意外符号 "${t.value}"`);
  }

  const ast = parseExpr();
  if (cursor < tokens.length) {
    const extra = tokens[cursor];
    throw new Error(`位置 ${extra.pos + 1} 存在多余符号 "${extra.value}"`);
  }
  return ast;
}

/**
 * Extract all variable slots (A..E) and direct indicator IDs referenced in an AST.
 */
export function extractFormulaRefs(ast, bindings = {}) {
  const usedSlots = new Set();
  const directIds = new Set();
  const normalizedBindings = {};
  for (const slot of VAR_SLOTS) {
    if (bindings[slot]) normalizedBindings[slot] = String(bindings[slot]).trim();
  }

  function walk(node) {
    if (!node) return;
    if (node.kind === "ident") {
      const upper = node.name.toUpperCase();
      if (VAR_SLOTS.includes(upper) && node.name.length === 1) {
        usedSlots.add(upper);
      } else {
        directIds.add(node.name);
      }
      return;
    }
    if (node.kind === "unary") {
      walk(node.arg);
    } else if (node.kind === "binary") {
      walk(node.left);
      walk(node.right);
    } else if (node.kind === "call") {
      for (const a of node.args) walk(a);
    }
  }

  walk(ast);

  const requiredIndicatorIds = new Set();
  const unboundSlots = [];
  for (const slot of usedSlots) {
    const boundId = normalizedBindings[slot];
    if (!boundId) unboundSlots.push(slot);
    else requiredIndicatorIds.add(boundId);
  }
  for (const id of directIds) {
    requiredIndicatorIds.add(id);
  }

  return {
    usedSlots: [...usedSlots].sort(),
    directIds: [...directIds],
    unboundSlots,
    requiredIndicatorIds: [...requiredIndicatorIds],
  };
}

/**
 * Align an arbitrary dictionary of { indicatorId: seriesObj } onto an ordered date union
 * using frequency-aware restricted LOCF (preventing stale tail extrapolation).
 */
export function alignNamedSeriesMap(seriesById, range = "5Y", fromDate = "", toDate = "") {
  const entries = Object.entries(seriesById || {}).filter(
    ([, s]) => s && Array.isArray(s.points) && s.points.length > 0
  );
  if (!entries.length) {
    return { dates: [], timestamps: [], vectors: {} };
  }

  let anchorLatest = "";
  const cleaned = new Map();
  for (const [id, s] of entries) {
    const pts = s.points.filter((p) => Array.isArray(p) && p[0] && Number.isFinite(Number(p[1])));
    if (!pts.length) continue;
    const lastD = String(pts[pts.length - 1][0]).slice(0, 10);
    if (lastD > anchorLatest) anchorLatest = lastD;
    cleaned.set(id, { freq: s.freq || "M", pts });
  }
  if (!cleaned.size) {
    return { dates: [], timestamps: [], vectors: {} };
  }

  let minDate = fromDate || computeRangeCutoff(anchorLatest, range);
  let maxDate = toDate || anchorLatest;
  if (minDate && maxDate && minDate > maxDate) {
    const tmp = minDate;
    minDate = maxDate;
    maxDate = tmp;
  }

  // Pull an extra 400 days of lookback warmup before minDate so rolling zscore/yoy/ma
  // have valid lookback values right at the left edge of the user's selected window!
  let warmupMinDate = "";
  if (minDate) {
    const ms = parseIsoDate(minDate);
    if (Number.isFinite(ms)) {
      const dt = new Date(ms);
      dt.setUTCFullYear(dt.getUTCFullYear() - 5);
      warmupMinDate = dt.toISOString().slice(0, 10);
    }
  }

  const dateSet = new Set();
  for (const { pts } of cleaned.values()) {
    for (const [rawD] of pts) {
      const d = String(rawD).slice(0, 10);
      if ((!warmupMinDate || d >= warmupMinDate) && (!maxDate || d <= maxDate)) {
        dateSet.add(d);
      }
    }
  }

  const fullDates = [...dateSet].sort();
  const fullTs = fullDates.map(parseIsoDate);

  const fullVectors = {};
  for (const [id, { freq, pts }] of cleaned.entries()) {
    const maxStaleMs = (FREQ_MAX_STALE_DAYS[freq] || 46) * DAY_MS;
    const firstTs = parseIsoDate(pts[0][0]);
    const lastTs = parseIsoDate(pts[pts.length - 1][0]);
    const lastAllowedTs = lastTs + maxStaleMs;
    const vec = new Array(fullDates.length).fill(null);
    let idx = 0;
    let lastVal = null;
    for (let i = 0; i < fullDates.length; i++) {
      const ts = fullTs[i];
      if (ts < firstTs || ts > lastAllowedTs) continue;
      while (idx < pts.length && parseIsoDate(pts[idx][0]) <= ts) {
        lastVal = Number(pts[idx][1]);
        idx++;
      }
      vec[i] = lastVal;
    }
    fullVectors[id] = vec;
  }

  return {
    fullDates,
    fullTimestamps: fullTs,
    fullVectors,
    windowMinDate: minDate,
    windowMaxDate: maxDate,
  };
}

function asFinite(v) {
  return v !== null && v !== undefined && Number.isFinite(v) ? Number(v) : null;
}

function findOneYearAgoIndex(timestamps, idx) {
  const targetTs = timestamps[idx] - 365.2425 * DAY_MS;
  const maxDriftMs = 48 * DAY_MS;
  let lo = 0;
  let hi = idx - 1;
  let best = -1;
  let bestDiff = Infinity;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const diff = Math.abs(timestamps[mid] - targetTs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = mid;
    }
    if (timestamps[mid] < targetTs) lo = mid + 1;
    else hi = mid - 1;
  }
  return best >= 0 && bestDiff <= maxDriftMs ? best : -1;
}

function evalScalarArg(argVal, label) {
  if (typeof argVal === "number" && Number.isFinite(argVal)) return argVal;
  throw new Error(`${label} 参数须为常数数值`);
}

function applyVectorFunction(fn, args, timestamps, len) {
  const toVec = (a) => (Array.isArray(a) ? a : new Array(len).fill(asFinite(a)));

  if (fn === "abs") {
    if (args.length !== 1) throw new Error("abs(X) 需要 1 个参数");
    const xs = toVec(args[0]);
    return xs.map((v) => (asFinite(v) === null ? null : Math.abs(v)));
  }
  if (fn === "log") {
    if (args.length !== 1) throw new Error("log(X) 需要 1 个参数");
    const xs = toVec(args[0]);
    return xs.map((v) => (asFinite(v) !== null && v > 0 ? Math.log(v) : null));
  }
  if (fn === "sqrt") {
    if (args.length !== 1) throw new Error("sqrt(X) 需要 1 个参数");
    const xs = toVec(args[0]);
    return xs.map((v) => (asFinite(v) !== null && v >= 0 ? Math.sqrt(v) : null));
  }
  if (fn === "min" || fn === "max") {
    if (args.length !== 2) throw new Error(`${fn}(X, Y) 需要 2 个参数`);
    const xs = toVec(args[0]);
    const ys = toVec(args[1]);
    return xs.map((v, i) => {
      const a = asFinite(v);
      const b = asFinite(ys[i]);
      if (a === null || b === null) return null;
      return fn === "min" ? Math.min(a, b) : Math.max(a, b);
    });
  }
  if (fn === "clip") {
    if (args.length !== 3) throw new Error("clip(X, lo, hi) 需要 3 个参数");
    const xs = toVec(args[0]);
    const lo = evalScalarArg(args[1], "clip 下界");
    const hi = evalScalarArg(args[2], "clip 上界");
    const minB = Math.min(lo, hi);
    const maxB = Math.max(lo, hi);
    return xs.map((v) => (asFinite(v) === null ? null : Math.min(maxB, Math.max(minB, v))));
  }
  if (fn === "base100") {
    if (args.length !== 1) throw new Error("base100(X) 需要 1 个参数");
    const xs = toVec(args[0]);
    let base = null;
    for (const v of xs) {
      if (asFinite(v) !== null && Math.abs(v) > 1e-12) {
        base = v;
        break;
      }
    }
    if (base === null) return new Array(len).fill(null);
    return xs.map((v) => (asFinite(v) === null ? null : (v / base) * 100));
  }
  if (fn === "lag") {
    if (args.length < 1 || args.length > 2) throw new Error("lag(X, k) 需要 1-2 个参数");
    const xs = toVec(args[0]);
    const k = args.length === 2 ? Math.max(0, Math.round(evalScalarArg(args[1], "lag 阶数"))) : 1;
    const out = new Array(len).fill(null);
    for (let i = k; i < len; i++) out[i] = asFinite(xs[i - k]);
    return out;
  }
  if (fn === "diff" || fn === "chg") {
    if (args.length < 1 || args.length > 2) throw new Error(`${fn}(X[, k]) 需要 1-2 个参数`);
    const xs = toVec(args[0]);
    const k = args.length === 2 ? Math.max(1, Math.round(evalScalarArg(args[1], "diff 阶数"))) : 1;
    const out = new Array(len).fill(null);
    for (let i = k; i < len; i++) {
      const cur = asFinite(xs[i]);
      const prev = asFinite(xs[i - k]);
      if (cur !== null && prev !== null) out[i] = cur - prev;
    }
    return out;
  }
  if (fn === "pct" || fn === "roc") {
    if (args.length < 1 || args.length > 2) throw new Error(`${fn}(X[, k]) 需要 1-2 个参数`);
    const xs = toVec(args[0]);
    const k = args.length === 2 ? Math.max(1, Math.round(evalScalarArg(args[1], "pct 阶数"))) : 1;
    const out = new Array(len).fill(null);
    for (let i = k; i < len; i++) {
      const cur = asFinite(xs[i]);
      const prev = asFinite(xs[i - k]);
      if (cur !== null && prev !== null && Math.abs(prev) > 1e-12) {
        out[i] = ((cur / prev) - 1) * 100;
      }
    }
    return out;
  }
  if (fn === "yoy" || fn === "yoy_diff") {
    if (args.length < 1 || args.length > 2) throw new Error(`${fn}(X[, lag]) 需要 1-2 个参数`);
    const xs = toVec(args[0]);
    const explicitLag = args.length === 2 ? Math.max(1, Math.round(evalScalarArg(args[1], "yoy 阶数"))) : 0;
    const out = new Array(len).fill(null);
    for (let i = 0; i < len; i++) {
      const cur = asFinite(xs[i]);
      if (cur === null) continue;
      const refIdx = explicitLag > 0 ? i - explicitLag : findOneYearAgoIndex(timestamps, i);
      if (refIdx < 0) continue;
      const prev = asFinite(xs[refIdx]);
      if (prev === null) continue;
      if (fn === "yoy_diff") {
        out[i] = cur - prev;
      } else if (Math.abs(prev) > 1e-12) {
        out[i] = ((cur / prev) - 1) * 100;
      }
    }
    return out;
  }
  if (fn === "ma" || fn === "sma" || fn === "std" || fn === "zscore" || fn === "pctile") {
    if (args.length < 1 || args.length > 2) throw new Error(`${fn}(X[, win]) 需要 1-2 个参数`);
    const xs = toVec(args[0]);
    const win = args.length === 2 ? Math.max(0, Math.round(evalScalarArg(args[1], `${fn} 窗口`))) : (fn === "ma" || fn === "sma" ? 6 : 0);
    const out = new Array(len).fill(null);

    if (win === 0 && (fn === "zscore" || fn === "pctile")) {
      const valid = xs.map(asFinite).filter((v) => v !== null);
      if (valid.length < 3) return out;
      if (fn === "zscore") {
        const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
        const std = Math.sqrt(valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length);
        if (!(std > 1e-12)) return out;
        return xs.map((v) => (asFinite(v) === null ? null : (v - mean) / std));
      }
      return xs.map((v) => {
        const num = asFinite(v);
        if (num === null) return null;
        const le = valid.filter((x) => x <= num).length;
        return (le / valid.length) * 100;
      });
    }

    const effWin = Math.max(2, win || 12);
    const minReq = Math.max(2, Math.min(effWin, Math.ceil(effWin * 0.5)));
    const ring = [];
    for (let i = 0; i < len; i++) {
      const cur = asFinite(xs[i]);
      if (cur === null) continue;
      ring.push(cur);
      if (ring.length > effWin) ring.shift();
      if (ring.length < minReq) continue;
      if (fn === "pctile") {
        const le = ring.filter((x) => x <= cur).length;
        out[i] = (le / ring.length) * 100;
        continue;
      }
      const mean = ring.reduce((s, v) => s + v, 0) / ring.length;
      if (fn === "ma" || fn === "sma") {
        out[i] = mean;
        continue;
      }
      const std = Math.sqrt(ring.reduce((s, v) => s + (v - mean) ** 2, 0) / ring.length);
      if (fn === "std") {
        out[i] = std;
      } else if (std > 1e-12) {
        out[i] = (cur - mean) / std;
      }
    }
    return out;
  }
  if (fn === "ema") {
    if (args.length < 1 || args.length > 2) throw new Error("ema(X[, span]) 需要 1-2 个参数");
    const xs = toVec(args[0]);
    const span = args.length === 2 ? Math.max(2, Math.round(evalScalarArg(args[1], "ema 周期"))) : 6;
    const alpha = 2 / (span + 1);
    const out = new Array(len).fill(null);
    let ema = null;
    for (let i = 0; i < len; i++) {
      const cur = asFinite(xs[i]);
      if (cur === null) continue;
      ema = ema === null ? cur : alpha * cur + (1 - alpha) * ema;
      out[i] = ema;
    }
    return out;
  }
  throw new Error(`未知函数: ${fn}`);
}

export function quantileSorted(sortedVals, q) {
  if (!sortedVals.length) return null;
  if (sortedVals.length === 1) return sortedVals[0];
  const pos = (sortedVals.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sortedVals[Math.min(sortedVals.length - 1, base + 1)];
  return sortedVals[base] + rest * (next - sortedVals[base]);
}

export function summarizeFormulaVector(dates, values) {
  const pairs = [];
  for (let i = 0; i < values.length; i++) {
    const v = asFinite(values[i]);
    if (v !== null) pairs.push({ date: dates[i], value: v });
  }
  if (!pairs.length) {
    return {
      count: 0,
      latest: null,
      latestDate: "",
      prev: null,
      delta: null,
      mean: null,
      median: null,
      std: null,
      p10: null,
      p25: null,
      p75: null,
      p90: null,
      percentileWindow: null,
      zScoreLatest: null,
      min: null,
      minDate: "",
      max: null,
      maxDate: "",
    };
  }
  const latestPair = pairs[pairs.length - 1];
  const prevPair = pairs.length >= 2 ? pairs[pairs.length - 2] : null;
  let minPair = pairs[0];
  let maxPair = pairs[0];
  let sum = 0;
  for (const p of pairs) {
    sum += p.value;
    if (p.value < minPair.value) minPair = p;
    if (p.value > maxPair.value) maxPair = p;
  }
  const mean = sum / pairs.length;
  const std = Math.sqrt(pairs.reduce((acc, p) => acc + (p.value - mean) ** 2, 0) / pairs.length);
  const sorted = pairs.map((p) => p.value).sort((a, b) => a - b);
  const le = sorted.filter((v) => v <= latestPair.value).length;
  return {
    count: pairs.length,
    latest: latestPair.value,
    latestDate: latestPair.date,
    prev: prevPair ? prevPair.value : null,
    delta: prevPair ? latestPair.value - prevPair.value : null,
    mean,
    median: quantileSorted(sorted, 0.5),
    std,
    p10: quantileSorted(sorted, 0.1),
    p25: quantileSorted(sorted, 0.25),
    p75: quantileSorted(sorted, 0.75),
    p90: quantileSorted(sorted, 0.9),
    percentileWindow: Number(((le / sorted.length) * 100).toFixed(1)),
    zScoreLatest: std > 1e-12 ? (latestPair.value - mean) / std : null,
    min: minPair.value,
    minDate: minPair.date,
    max: maxPair.value,
    maxDate: maxPair.date,
  };
}

/**
 * Evaluate a parsed formula AST over aligned multi-series arrays and slice back to active window.
 */
export function evaluateFormulaOnAligned(ast, alignedBundle, bindings = {}) {
  const { fullDates = [], fullTimestamps = [], fullVectors = {}, windowMinDate = "", windowMaxDate = "" } = alignedBundle;
  const len = fullDates.length;
  if (!len) {
    return { dates: [], timestamps: [], values: [], inputColumns: {}, stats: summarizeFormulaVector([], []) };
  }

  const slotMap = {};
  for (const slot of VAR_SLOTS) {
    if (bindings[slot]) slotMap[slot] = String(bindings[slot]).trim();
  }

  const toVec = (val) => (Array.isArray(val) ? val : new Array(len).fill(asFinite(val)));

  function evalNode(node) {
    if (node.kind === "num") return node.value;
    if (node.kind === "ident") {
      const upper = node.name.toUpperCase();
      if (VAR_SLOTS.includes(upper) && node.name.length === 1) {
        const targetId = slotMap[upper];
        if (!targetId || !fullVectors[targetId]) {
          throw new Error(`变量 ${upper} 未绑定有效指标序列`);
        }
        return fullVectors[targetId];
      }
      if (!fullVectors[node.name]) {
        throw new Error(`未找到指标 ID "${node.name}" 的时间序列`);
      }
      return fullVectors[node.name];
    }
    if (node.kind === "unary") {
      const arg = evalNode(node.arg);
      if (typeof arg === "number") return -arg;
      return arg.map((v) => (asFinite(v) === null ? null : -v));
    }
    if (node.kind === "binary") {
      const l = evalNode(node.left);
      const r = evalNode(node.right);
      if (typeof l === "number" && typeof r === "number") {
        if (node.op === "+") return l + r;
        if (node.op === "-") return l - r;
        if (node.op === "*") return l * r;
        if (node.op === "/") return Math.abs(r) > 1e-12 ? l / r : null;
      }
      const lv = toVec(l);
      const rv = toVec(r);
      const out = new Array(len).fill(null);
      for (let i = 0; i < len; i++) {
        const a = asFinite(lv[i]);
        const b = asFinite(rv[i]);
        if (a === null || b === null) continue;
        if (node.op === "+") out[i] = a + b;
        else if (node.op === "-") out[i] = a - b;
        else if (node.op === "*") out[i] = a * b;
        else if (node.op === "/") out[i] = Math.abs(b) > 1e-12 ? a / b : null;
      }
      return out;
    }
    if (node.kind === "call") {
      const evaluatedArgs = node.args.map(evalNode);
      return applyVectorFunction(node.fn, evaluatedArgs, fullTimestamps, len);
    }
    throw new Error("未知 AST 节点类型");
  }

  const rawResult = toVec(evalNode(ast));

  // Slice from warmup grid back to user's requested [windowMinDate, windowMaxDate]
  const dates = [];
  const timestamps = [];
  const values = [];
  const inputIds = Object.keys(fullVectors);
  const inputColumns = Object.fromEntries(inputIds.map((id) => [id, []]));

  for (let i = 0; i < len; i++) {
    const d = fullDates[i];
    if ((windowMinDate && d < windowMinDate) || (windowMaxDate && d > windowMaxDate)) continue;
    dates.push(d);
    timestamps.push(fullTimestamps[i]);
    const v = asFinite(rawResult[i]);
    values.push(v === null ? null : Number(v.toFixed(6)));
    for (const id of inputIds) {
      inputColumns[id].push(fullVectors[id][i]);
    }
  }

  // Re-normalize base100 at the visible window start if top-level call is base100(...)
  if (ast.kind === "call" && ast.fn === "base100") {
    let firstValid = null;
    for (const v of values) {
      if (v !== null && Math.abs(v) > 1e-12) {
        firstValid = v;
        break;
      }
    }
    if (firstValid !== null) {
      for (let i = 0; i < values.length; i++) {
        if (values[i] !== null) values[i] = Number(((values[i] / firstValid) * 100).toFixed(4));
      }
    }
  }

  return {
    dates,
    timestamps,
    values,
    inputColumns,
    stats: summarizeFormulaVector(dates, values),
  };
}

/**
 * Human-readable formula title builder using indicator metadata lookup.
 */
export function describeFormulaExpression(expr, bindings, getMetaFn) {
  const clean = String(expr || "").trim();
  if (!clean) return "自定义合成序列";
  let out = clean;
  for (const slot of VAR_SLOTS) {
    const id = bindings?.[slot];
    if (!id) continue;
    const meta = typeof getMetaFn === "function" ? getMetaFn(id) : null;
    const shortName = meta?.name || id;
    out = out.replace(new RegExp(`\\b${slot}\\b`, "g"), shortName);
  }
  return out.length > 56 ? `${out.slice(0, 54)}…` : out;
}

/* ============================================================================
 * C6 · 5-YEAR SEASONAL OVERLAY ENGINE (Month 1-12 / Week W01-W52 / Quarter Q1-Q4)
 * ============================================================================ */

const MONTH_LABELS = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];
const QUARTER_LABELS = ["Q1", "Q2", "Q3", "Q4"];
const WEEK_LABELS = Array.from({ length: 52 }, (_, i) => `W${String(i + 1).padStart(2, "0")}`);

function dayOfYearUtc(y, m, d) {
  const t = Date.UTC(y, m - 1, d);
  const start = Date.UTC(y, 0, 1);
  return Math.floor((t - start) / DAY_MS) + 1;
}

/**
 * Build C6 Seasonal Overlay Model:
 * - Current Year bold curve, Prior Year (Y-1) curve
 * - Historical 5-Year Min-Max envelope [bandMin, bandMax]
 * - Historical 5-Year Median dashed benchmark & 5-Year Mean
 */
export function buildSeasonalOverlayModel(series, meta, options = {}) {
  const pts = (series?.points || []).filter(
    (p) => Array.isArray(p) && p[0] && Number.isFinite(Number(p[1]))
  );
  if (!pts.length) {
    return { ok: false, message: "当前指标暂无可用观测序列" };
  }
  const freq = String(meta?.freq || series?.freq || "M").toUpperCase();
  if (freq === "Y") {
    return { ok: false, message: "年度频率序列无年内季节性周期（仅日频、周频、月频与季频序列支持季节性叠合）" };
  }

  const allowWeekly = freq === "D" || freq === "W";
  let granularity = options.granularity || "auto";
  if (granularity === "auto") {
    granularity = freq === "Q" ? "quarter" : "month";
  } else if (granularity === "week" && !allowWeekly) {
    granularity = freq === "Q" ? "quarter" : "month";
  } else if (granularity === "month" && freq === "Q") {
    granularity = "quarter";
  }

  const bucketCount = granularity === "week" ? 52 : granularity === "quarter" ? 4 : 12;
  const labels =
    granularity === "week" ? WEEK_LABELS : granularity === "quarter" ? QUARTER_LABELS : MONTH_LABELS;

  const byYear = new Map();
  for (const [rawDate, rawVal] of pts) {
    const ds = String(rawDate).slice(0, 10);
    const y = Number(ds.slice(0, 4));
    const m = Number(ds.slice(5, 7));
    const d = Number(ds.slice(8, 10) || "1");
    const val = Number(rawVal);
    if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isFinite(val)) continue;

    let bIdx = 0;
    if (granularity === "week") {
      const doy = dayOfYearUtc(y, m, d);
      bIdx = Math.min(51, Math.max(0, Math.floor((doy - 1) / 7)));
    } else if (granularity === "quarter") {
      bIdx = Math.floor((m - 1) / 3);
    } else {
      bIdx = m - 1;
    }

    if (!byYear.has(y)) byYear.set(y, new Array(bucketCount).fill(null));
    byYear.get(y)[bIdx] = val;
  }

  const allYears = [...byYear.keys()]
    .filter((y) => byYear.get(y).some((v) => v !== null && Number.isFinite(v)))
    .sort((a, b) => a - b);
  if (allYears.length < 2) {
    return { ok: false, message: "历史跨度不足 2 个自然年，暂无法构建跨年同月/同周季节性对比" };
  }

  const lookbackYears = Math.max(3, Math.min(10, Number(options.lookbackYears) || 5));
  const currentYear = allYears[allYears.length - 1];
  const currentValues = byYear.get(currentYear).slice();
  const priorPool = allYears.slice(0, -1).slice(-lookbackYears);
  const prevYear = priorPool.length ? priorPool[priorPool.length - 1] : null;
  const prevValues = prevYear !== null ? byYear.get(prevYear).slice() : new Array(bucketCount).fill(null);

  const histRows = priorPool.map((y) => ({ year: y, values: byYear.get(y).slice() }));
  const displayYears = [...histRows, { year: currentYear, values: currentValues }];

  const bandMin = new Array(bucketCount).fill(null);
  const bandMax = new Array(bucketCount).fill(null);
  const median = new Array(bucketCount).fill(null);
  const mean = new Array(bucketCount).fill(null);

  for (let b = 0; b < bucketCount; b++) {
    const sample = histRows
      .map((r) => r.values[b])
      .filter((v) => v !== null && Number.isFinite(v))
      .sort((x, y) => x - y);
    if (!sample.length) continue;
    bandMin[b] = sample[0];
    bandMax[b] = sample[sample.length - 1];
    median[b] = quantileSorted(sample, 0.5);
    mean[b] = sample.reduce((s, v) => s + v, 0) / sample.length;
  }

  let latestBucket = -1;
  for (let b = bucketCount - 1; b >= 0; b--) {
    if (currentValues[b] !== null && Number.isFinite(currentValues[b])) {
      latestBucket = b;
      break;
    }
  }

  let peakBucket = -1;
  let troughBucket = -1;
  for (let b = 0; b < bucketCount; b++) {
    if (median[b] === null) continue;
    if (peakBucket < 0 || median[b] > median[peakBucket]) peakBucket = b;
    if (troughBucket < 0 || median[b] < median[troughBucket]) troughBucket = b;
  }

  const latestVal = latestBucket >= 0 ? currentValues[latestBucket] : null;
  const latestMed = latestBucket >= 0 ? median[latestBucket] : null;
  const latestMin = latestBucket >= 0 ? bandMin[latestBucket] : null;
  const latestMax = latestBucket >= 0 ? bandMax[latestBucket] : null;
  const vsMedian = latestVal !== null && latestMed !== null ? latestVal - latestMed : null;
  const rangePos =
    latestVal !== null && latestMin !== null && latestMax !== null && latestMax > latestMin
      ? ((latestVal - latestMin) / (latestMax - latestMin)) * 100
      : null;

  return {
    ok: true,
    freq,
    allowWeekly,
    granularity,
    bucketCount,
    labels,
    lookbackYears: histRows.length,
    histYearRange: histRows.length ? `${histRows[0].year}–${histRows[histRows.length - 1].year}` : `${currentYear}`,
    currentYear,
    currentValues,
    prevYear,
    prevValues,
    histRows,
    years: displayYears,
    bandMin,
    bandMax,
    median,
    mean,
    summary: {
      latestBucket,
      latestLabel: latestBucket >= 0 ? labels[latestBucket] : "—",
      latestVal,
      latestMedian: latestMed,
      vsMedian,
      rangePos,
      peakLabel: peakBucket >= 0 ? labels[peakBucket] : "—",
      peakMedian: peakBucket >= 0 ? median[peakBucket] : null,
      troughLabel: troughBucket >= 0 ? labels[troughBucket] : "—",
      troughMedian: troughBucket >= 0 ? median[troughBucket] : null,
    },
  };
}

/**
 * Render C6 Seasonal Overlay Chart onto a HiDPI canvas with interactive crosshair & tooltip.
 * Visual layers (back to front):
 *   1. 5Y Historical Min-Max shaded range envelope
 *   2. Optional individual historical years (thin translucent trajectories)
 *   3. 5Y Historical Median dashed line
 *   4. Prior Year (Y-1) solid trajectory
 *   5. Current Year (Y) bold highlighted trajectory with markers
 */
export function renderSeasonalOverlayChart(canvas, tooltipEl, model, options = {}) {
  if (!canvas || !model?.ok) return null;
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const textCol = cssVar("--mv-text", "#141619");
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const borderStrong = cssVar("--mv-border-strong", "#86837a");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");
  const bandFill = cssVar("--mv-band-inner", "rgba(27, 77, 137, 0.115)");
  const palette = getSeriesPalette();
  const curColor = cssVar("--mv-series-2", palette[1] || "#b8332e");
  const prevColor = cssVar("--mv-series-1", palette[0] || "#1b4d89");
  const medColor = cssVar("--mv-text-2", "#3e434c");
  const showAllYears = options.showAllYears !== false;
  const unit = options.unit || "";

  ctx.clearRect(0, 0, w, h);

  const padL = w < 460 ? 44 : 56;
  const padR = 20;
  const padT = 20;
  const padB = 32;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const n = model.bucketCount;
  const xOf = (idx) => padL + (n <= 1 ? 0.5 : idx / (n - 1)) * plotW;

  const allNums = [];
  for (const arr of [model.bandMin, model.bandMax, model.median, model.currentValues, model.prevValues]) {
    for (const v of arr) {
      if (v !== null && Number.isFinite(v)) allNums.push(v);
    }
  }
  if (showAllYears) {
    for (const r of model.histRows) {
      for (const v of r.values) {
        if (v !== null && Number.isFinite(v)) allNums.push(v);
      }
    }
  }
  if (!allNums.length) return null;

  let min = Math.min(...allNums);
  let max = Math.max(...allNums);
  if (Math.abs(max - min) < 1e-9) {
    const pad = Math.abs(max) * 0.1 || 1;
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.1;
    min -= pad;
    max += pad;
  }
  const yOf = (v) => padT + plotH - ((v - min) / (max - min)) * plotH;

  // 1. Grid & Axes
  ctx.font = `10.5px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const val = max - ((max - min) * i) / 4;
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.fillText(formatNum(val, Math.abs(val) >= 100 ? 1 : 2), padL - 8, y);
  }

  if (min < 0 && max > 0) {
    const yZero = yOf(0);
    ctx.save();
    ctx.strokeStyle = borderStrong;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, yZero);
    ctx.lineTo(padL + plotW, yZero);
    ctx.stroke();
    ctx.restore();
  }

  const xStep = n > 24 ? 4 : 1;
  ctx.textBaseline = "top";
  for (let b = 0; b < n; b += xStep) {
    const x = xOf(b);
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = "center";
    ctx.fillText(model.labels[b], x, padT + plotH + 8);
  }
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  // 2. 5Y Min-Max Shaded Envelope (handling contiguous valid segments)
  let seg = [];
  const flushBandSegment = (pts) => {
    if (pts.length < 2) return;
    ctx.save();
    ctx.fillStyle = bandFill;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(p.b);
      const yTop = yOf(p.hi);
      if (idx === 0) ctx.moveTo(x, yTop);
      else ctx.lineTo(x, yTop);
    });
    for (let k = pts.length - 1; k >= 0; k--) {
      ctx.lineTo(xOf(pts[k].b), yOf(pts[k].lo));
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  for (let b = 0; b < n; b++) {
    const lo = model.bandMin[b];
    const hi = model.bandMax[b];
    if (lo !== null && hi !== null && Number.isFinite(lo) && Number.isFinite(hi)) {
      seg.push({ b, lo, hi });
    } else {
      flushBandSegment(seg);
      seg = [];
    }
  }
  flushBandSegment(seg);

  const strokeSeries = (vals, color, width, alpha, dash = null, drawDots = false, dotRadius = 2.6) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    for (let b = 0; b < n; b++) {
      const v = vals[b];
      if (v === null || !Number.isFinite(v)) {
        started = false;
        continue;
      }
      const x = xOf(b);
      const y = yOf(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    if (drawDots) {
      ctx.setLineDash([]);
      for (let b = 0; b < n; b++) {
        const v = vals[b];
        if (v === null || !Number.isFinite(v)) continue;
        ctx.beginPath();
        ctx.arc(xOf(b), yOf(v), dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        if (dotRadius >= 2.8) {
          ctx.strokeStyle = surfaceCol;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  };

  // 3. Optional Historical Years (excluding prevYear which gets its own clear line)
  if (showAllYears) {
    model.histRows.forEach((row, idx) => {
      if (row.year === model.prevYear) return;
      const col = palette[(idx + 2) % palette.length];
      strokeSeries(row.values, col, 1.15, 0.34, null, n <= 12, 1.8);
    });
  }

  // 4. 5Y Historical Median (dashed benchmark)
  strokeSeries(model.median, medColor, 1.65, 0.92, [5, 4], false);

  // 5. Prior Year (Y-1)
  if (model.prevYear !== null) {
    strokeSeries(model.prevValues, prevColor, 1.9, 0.85, null, n <= 16, 2.3);
  }

  // 6. Current Year (Y) bold trajectory
  strokeSeries(model.currentValues, curColor, 2.7, 1.0, null, n <= 26, 3.3);

  // Highlight latest observation label
  if (model.summary.latestBucket >= 0 && model.summary.latestVal !== null) {
    const lb = model.summary.latestBucket;
    const lx = xOf(lb);
    const ly = yOf(model.summary.latestVal);
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = curColor;
    ctx.fill();
    ctx.strokeStyle = surfaceCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = textCol;
    ctx.font = `700 10.5px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = lx > padL + plotW - 72 ? "right" : "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      `${model.currentYear} ${model.labels[lb]}: ${formatNum(model.summary.latestVal)}`,
      lx + (lx > padL + plotW - 72 ? -7 : 7),
      Math.max(padT + 14, ly - 6)
    );
    ctx.restore();
  }

  const baseImg = ctx.getImageData(0, 0, canvas.width, canvas.height);

  // Bind interactive hover/touch pointer handler on canvas cleanly (overwriting prior handler slot)
  const hideTip = () => {
    ctx.putImageData(baseImg, 0, 0);
    tooltipEl?.classList.add("hidden");
  };

  const onPointer = (ev) => {
    const pt = ev.touches?.[0] || ev;
    const rect = canvas.getBoundingClientRect();
    const mx = pt.clientX - rect.left;
    if (!Number.isFinite(mx) || mx < padL - 10 || mx > padL + plotW + 10) {
      hideTip();
      return;
    }
    const b = Math.max(0, Math.min(n - 1, Math.round(((mx - padL) / Math.max(1, plotW)) * (n - 1))));
    const x = xOf(b);
    ctx.putImageData(baseImg, 0, 0);

    ctx.save();
    ctx.strokeStyle = borderStrong;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.restore();

    const drawFocusDot = (val, col, r = 3.8) => {
      if (val === null || !Number.isFinite(val)) return;
      ctx.beginPath();
      ctx.arc(x, yOf(val), r, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = surfaceCol;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };
    drawFocusDot(model.median[b], medColor, 3.2);
    if (model.prevYear !== null) drawFocusDot(model.prevValues[b], prevColor, 3.6);
    drawFocusDot(model.currentValues[b], curColor, 4.3);

    if (!tooltipEl) return;
    const uSuffix = unit ? ` ${unit}` : "";
    const curV = model.currentValues[b];
    const prevV = model.prevValues[b];
    const medV = model.median[b];
    const loV = model.bandMin[b];
    const hiV = model.bandMax[b];
    const diffMed = curV !== null && medV !== null ? curV - medV : null;

    let rowsHtml =
      `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${curColor}"></i>${model.currentYear}年 (最新年)</span>` +
      `<strong class="num">${curV !== null ? `${formatNum(curV)}${uSuffix}` : "—"}</strong></div>`;
    if (model.prevYear !== null) {
      rowsHtml +=
        `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${prevColor}"></i>${model.prevYear}年 (上年)</span>` +
        `<strong class="num">${prevV !== null ? `${formatNum(prevV)}${uSuffix}` : "—"}</strong></div>`;
    }
    rowsHtml +=
      `<div class="mv-tooltip-row"><span><i class="mv-legend-dot" style="background:${medColor};height:2px;border-radius:0"></i>${model.lookbackYears}Y 同期中位数</span>` +
      `<strong class="num">${medV !== null ? `${formatNum(medV)}${uSuffix}` : "—"}</strong></div>` +
      `<div class="mv-tooltip-row"><span class="mv-muted">${model.lookbackYears}Y 极值区间 (${model.histYearRange})</span>` +
      `<span class="num">${loV !== null && hiV !== null ? `[${formatNum(loV)}, ${formatNum(hiV)}]` : "—"}</span></div>`;
    if (diffMed !== null) {
      rowsHtml +=
        `<div class="mv-tooltip-row"><span class="mv-muted">较同期中位数偏离</span>` +
        `<strong class="num">${diffMed > 0 ? "+" : ""}${formatNum(diffMed)}${uSuffix}</strong></div>`;
    }

    tooltipEl.innerHTML = `<div class="mv-tooltip-date">季节性截面 · ${model.labels[b]}</div>${rowsHtml}`;
    tooltipEl.classList.remove("hidden");
    const tw = tooltipEl.offsetWidth || 225;
    const th = tooltipEl.offsetHeight || 120;
    let left = x + 14;
    if (left + tw > w - 8) left = Math.max(8, x - tw - 14);
    const top = Math.max(8, Math.min(padT + 8, h - th - 8));
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  };

  if (canvas.__mvCleanupOverlay) canvas.__mvCleanupOverlay();
  canvas.addEventListener("mousemove", onPointer);
  canvas.addEventListener("mouseleave", hideTip);
  canvas.addEventListener("touchmove", onPointer, { passive: true });
  canvas.addEventListener("touchend", hideTip);
  canvas.__mvCleanupOverlay = () => {
    canvas.removeEventListener("mousemove", onPointer);
    canvas.removeEventListener("mouseleave", hideTip);
    canvas.removeEventListener("touchmove", onPointer);
    canvas.removeEventListener("touchend", hideTip);
  };

  return { curColor, prevColor, medColor, bandFill };
}

/* ============================================================================
 * EMPIRICAL DISTRIBUTION HISTOGRAM (Companion 3rd Tab in Explorer Chart Switcher)
 * ============================================================================ */

export function buildDistributionModel(dates, values, requestedBins = 0) {
  const pairs = [];
  for (let i = 0; i < (values || []).length; i++) {
    const v = asFinite(values[i]);
    if (v !== null) pairs.push({ date: dates?.[i] || "", value: v });
  }
  if (pairs.length < 5) {
    return { ok: false, message: "当前窗口有效样本不足 5 期，无法构建频数分布直方图" };
  }

  const nums = pairs.map((p) => p.value);
  const sorted = nums.toSorted((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const latestPair = pairs[pairs.length - 1];
  const mean = nums.reduce((s, v) => s + v, 0) / nums.length;
  const std = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
  const p10 = quantileSorted(sorted, 0.1);
  const p25 = quantileSorted(sorted, 0.25);
  const p50 = quantileSorted(sorted, 0.5);
  const p75 = quantileSorted(sorted, 0.75);
  const p90 = quantileSorted(sorted, 0.9);
  const pctRank = (sorted.filter((v) => v <= latestPair.value).length / sorted.length) * 100;

  const binCount =
    requestedBins > 0
      ? requestedBins
      : Math.max(8, Math.min(24, Math.round(Math.sqrt(nums.length) * 1.35)));
  const span = max - min;
  if (span < 1e-12) {
    return { ok: false, message: "当前窗口观测值为恒定常数，无离散分布区间" };
  }
  const step = span / binCount;
  const bins = Array.from({ length: binCount }, (_, i) => ({
    idx: i,
    lo: min + i * step,
    hi: i === binCount - 1 ? max : min + (i + 1) * step,
    count: 0,
    pct: 0,
    containsLatest: false,
  }));

  for (const v of nums) {
    const bi = Math.min(binCount - 1, Math.max(0, Math.floor((v - min) / step)));
    bins[bi].count += 1;
  }
  const latestBinIdx = Math.min(binCount - 1, Math.max(0, Math.floor((latestPair.value - min) / step)));
  bins[latestBinIdx].containsLatest = true;
  for (const b of bins) {
    b.pct = (b.count / nums.length) * 100;
  }

  return {
    ok: true,
    n: nums.length,
    min,
    max,
    mean,
    std,
    p10,
    p25,
    p50,
    p75,
    p90,
    latest: latestPair.value,
    latestDate: latestPair.date,
    pctRank,
    zLatest: std > 1e-12 ? (latestPair.value - mean) / std : null,
    bins,
    latestBinIdx,
  };
}

export function renderDistributionHistogram(canvas, tooltipEl, dist, unit = "") {
  if (!canvas || !dist?.ok) return null;
  const { ctx, w, h } = setupHiDpiCanvas(canvas);
  const textMuted = cssVar("--mv-text-muted", "#616670");
  const gridCol = cssVar("--mv-grid", "rgba(20, 22, 25, 0.068)");
  const borderCol = cssVar("--mv-border", "#dfddd5");
  const barCol = cssVar("--mv-series-1", "#1b4d89");
  const activeCol = cssVar("--mv-series-2", "#b8332e");
  const medCol = cssVar("--mv-warn", "#a45606");
  const surfaceCol = cssVar("--mv-surface", "#ffffff");

  ctx.clearRect(0, 0, w, h);

  const padL = w < 460 ? 42 : 54;
  const padR = 20;
  const padT = 24;
  const padB = 34;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);

  const maxCount = Math.max(1, ...dist.bins.map((b) => b.count));
  const yMax = Math.ceil(maxCount * 1.12);
  const xOfVal = (v) => padL + ((v - dist.min) / (dist.max - dist.min)) * plotW;
  const yOfCnt = (c) => padT + plotH - (c / yMax) * plotH;

  ctx.font = `10.5px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i++) {
    const cVal = Math.round((yMax * (4 - i)) / 4);
    const y = yOfCnt(cVal);
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    ctx.fillText(`${cVal}`, padL - 8, y);
  }

  const nb = dist.bins.length;
  const slotW = plotW / nb;
  const gap = Math.max(1.5, Math.min(4, slotW * 0.14));

  dist.bins.forEach((b, i) => {
    const x = padL + i * slotW + gap / 2;
    const bw = Math.max(2, slotW - gap);
    const y = yOfCnt(b.count);
    const bh = Math.max(0, padT + plotH - y);
    ctx.save();
    ctx.fillStyle = b.containsLatest ? activeCol : barCol;
    ctx.globalAlpha = b.containsLatest ? 0.88 : 0.42;
    ctx.fillRect(x, y, bw, bh);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = b.containsLatest ? activeCol : barCol;
    ctx.lineWidth = b.containsLatest ? 1.5 : 0.9;
    ctx.strokeRect(x, y, bw, bh);
    ctx.restore();
  });

  // X-axis numeric ticks
  ctx.textBaseline = "top";
  ctx.fillStyle = textMuted;
  for (let i = 0; i <= 5; i++) {
    const v = dist.min + ((dist.max - dist.min) * i) / 5;
    const x = padL + (plotW * i) / 5;
    ctx.textAlign = i === 0 ? "left" : i === 5 ? "right" : "center";
    ctx.fillText(formatNum(v, Math.abs(v) >= 100 ? 1 : 2), x, padT + plotH + 9);
  }

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);

  // Quantile & Latest vertical markers
  const drawMarker = (val, label, col, dash = [4, 3], labelYOffset = 4) => {
    if (val === null || !Number.isFinite(val)) return;
    const x = Math.max(padL, Math.min(padL + plotW, xOfVal(val)));
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = dash ? 1.3 : 2.0;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `700 10px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
    const tw = ctx.measureText(label).width + 8;
    const lx = Math.max(padL + 2, Math.min(padL + plotW - tw - 2, x - tw / 2));
    ctx.fillStyle = surfaceCol;
    ctx.fillRect(lx, padT + labelYOffset, tw, 15);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, padT + labelYOffset, tw, 15);
    ctx.fillStyle = col;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, lx + tw / 2, padT + labelYOffset + 7.5);
    ctx.restore();
  };

  drawMarker(dist.p10, "P10", textMuted, [3, 3], 4);
  drawMarker(dist.p90, "P90", textMuted, [3, 3], 4);
  drawMarker(dist.p50, `P50 ${formatNum(dist.p50)}`, medCol, [5, 3], 22);
  drawMarker(dist.latest, `最新 ${formatNum(dist.latest)}`, activeCol, null, 40);

  const baseImg = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hideTip = () => {
    ctx.putImageData(baseImg, 0, 0);
    tooltipEl?.classList.add("hidden");
  };

  const onPointer = (ev) => {
    const pt = ev.touches?.[0] || ev;
    const rect = canvas.getBoundingClientRect();
    const mx = pt.clientX - rect.left;
    if (!Number.isFinite(mx) || mx < padL || mx > padL + plotW) {
      hideTip();
      return;
    }
    const bi = Math.min(nb - 1, Math.max(0, Math.floor((mx - padL) / slotW)));
    const b = dist.bins[bi];
    ctx.putImageData(baseImg, 0, 0);
    const x = padL + bi * slotW + gap / 2;
    const bw = Math.max(2, slotW - gap);
    ctx.save();
    ctx.strokeStyle = activeCol;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, yOfCnt(b.count), bw, Math.max(0, padT + plotH - yOfCnt(b.count)));
    ctx.restore();

    if (!tooltipEl) return;
    const uSuffix = unit ? ` ${unit}` : "";
    tooltipEl.innerHTML =
      `<div class="mv-tooltip-date">区间 [${formatNum(b.lo)}, ${formatNum(b.hi)}]${uSuffix}</div>` +
      `<div class="mv-tooltip-row"><span>落入观测期数</span><strong class="num">${b.count} 期 / 共 ${dist.n} 期</strong></div>` +
      `<div class="mv-tooltip-row"><span>频率占比</span><strong class="num">${b.pct.toFixed(1)}%</strong></div>` +
      (b.containsLatest
        ? `<div class="mv-tooltip-row"><span>当前最新值 (${dist.latestDate})</span><strong class="num">${formatNum(dist.latest)}${uSuffix} (分位 ${dist.pctRank.toFixed(1)}%)</strong></div>`
        : "");
    tooltipEl.classList.remove("hidden");
    const tw = tooltipEl.offsetWidth || 220;
    let left = x + bw + 10;
    if (left + tw > w - 8) left = Math.max(8, x - tw - 10);
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${padT + 10}px`;
  };

  if (canvas.__mvCleanupOverlay) canvas.__mvCleanupOverlay();
  canvas.addEventListener("mousemove", onPointer);
  canvas.addEventListener("mouseleave", hideTip);
  canvas.addEventListener("touchmove", onPointer, { passive: true });
  canvas.addEventListener("touchend", hideTip);
  canvas.__mvCleanupOverlay = () => {
    canvas.removeEventListener("mousemove", onPointer);
    canvas.removeEventListener("mouseleave", hideTip);
    canvas.removeEventListener("touchmove", onPointer);
    canvas.removeEventListener("touchend", hideTip);
  };

  return { barCol, activeCol, medCol };
}
