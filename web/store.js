/**
 * MacroView Next async data store, favorites persistence, and URL state sync.
 */

const FAV_KEY = "mv_favorites_v1";
const THEME_KEY = "mv_theme_v1";
const STUDIO_PRESETS_KEY = "mv_studio_presets_v1";

export const GROUP_ORDER = [
  "中国宏观",
  "美国宏观",
  "国际宏观",
  "利率与债券",
  "外汇与大宗",
  "股市与金融压力",
];

export const SUB_GROUP_ORDER = {
  "中国宏观": ["国民核算", "景气与消费", "工业与投资", "物价通胀", "货币与信贷", "外贸与储备", "房地产", "财政与税收"],
  "美国宏观": ["国民核算", "劳动力市场", "物价通胀", "景气与消费", "工业与外贸", "房地产", "联储与货币信贷", "财政与债务"],
  "国际宏观": ["物价通胀 (CPI)", "住宅价格 (BIS)", "产出、就业与货币"],
  "利率与债券": [
    "中国政策利率与工具",
    "中国银行间与离岸利率",
    "中国国债与政金债",
    "中国存单与信用债",
    "中国利率利差",
    "海外央行政策利率",
    "美债曲线与通胀预期",
    "海外国债收益率 (10Y)",
  ],
  "外汇与大宗": ["主要货币汇率", "亚太与新兴汇率", "实际有效汇率 (REER)", "能源商品", "贵金属与工业金属", "农产品与软商品"],
  "股市与金融压力": ["中国与港台股指", "欧美与全球股指", "波动率与金融压力", "信用利差与违约"],
};

export function sortSubGroups(group, subGroups) {
  const pref = SUB_GROUP_ORDER[group] || [];
  const rank = new Map(pref.map((s, idx) => [s, idx]));
  return [...subGroups].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : 999;
    const rb = rank.has(b) ? rank.get(b) : 999;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b, "zh-CN");
  });
}

class DataStore {
  constructor() {
    this._manifest = null;
    this._manifestPromise = null;
    this._seriesCache = new Map();
    this._seriesPending = new Map();
    this._globalCache = null;
    this._countryArchives = new Map();
    this._citiesHouseCache = null;
    this._provincesCache = null;
    this._cnRatesCurvesCache = null;
    this._healthCache = null;
    this._opsDigestCache = null;
    this._byId = new Map();
    this._favorites = this._readFavorites();
    this._studioPresets = this._readStudioPresets();
    this._userStateListeners = new Set();
    this._activeFetches = 0;
    this._fetchQueue = [];
  }

  _acquireSlot() {
    if (this._activeFetches < 4) {
      this._activeFetches++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this._fetchQueue.push(resolve));
  }

  _releaseSlot() {
    const next = this._fetchQueue.shift();
    if (next) next();
    else this._activeFetches--;
  }

  _readFavorites() {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  _saveFavorites() {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify([...this._favorites]));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  _readStudioPresets() {
    try {
      const raw = localStorage.getItem(STUDIO_PRESETS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
    } catch {
      return [];
    }
  }

  _saveStudioPresets() {
    try {
      localStorage.setItem(STUDIO_PRESETS_KEY, JSON.stringify(this._studioPresets));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  onUserStateChange(fn) {
    this._userStateListeners.add(fn);
    return () => this._userStateListeners.delete(fn);
  }

  _emitUserStateMutation(kind) {
    for (const fn of this._userStateListeners) {
      try {
        fn(kind);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  isFavorite(id) {
    return this._favorites.has(id);
  }

  toggleFavorite(id) {
    if (this._favorites.has(id)) {
      this._favorites.delete(id);
    } else {
      this._favorites.add(id);
    }
    this._saveFavorites();
    this._emitUserStateMutation("favorites");
    return this._favorites.has(id);
  }

  getFavorites() {
    return [...this._favorites];
  }

  getStudioPresets() {
    return this._studioPresets.map((p) => ({ ...p }));
  }

  saveStudioPreset(preset) {
    if (!preset || !preset.id) return this.getStudioPresets();
    const rest = this._studioPresets.filter((p) => p.id !== preset.id);
    this._studioPresets = [{ ...preset, updated_at: preset.updated_at || new Date().toISOString() }, ...rest].slice(0, 20);
    this._saveStudioPresets();
    this._emitUserStateMutation("studio_presets");
    return this.getStudioPresets();
  }

  deleteStudioPreset(id) {
    this._studioPresets = this._studioPresets.filter((p) => p.id !== id);
    this._saveStudioPresets();
    this._emitUserStateMutation("studio_presets");
    return this.getStudioPresets();
  }

  exportUserStateSnapshot() {
    return {
      favorites: this.getFavorites(),
      studio_presets: this.getStudioPresets(),
      theme: this.getTheme(),
    };
  }

  applySyncedUserState(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    if (Array.isArray(snapshot.favorites)) {
      this._favorites = new Set(snapshot.favorites.filter((x) => typeof x === "string" && x));
      this._saveFavorites();
    }
    if (Array.isArray(snapshot.studio_presets)) {
      this._studioPresets = snapshot.studio_presets.slice(0, 20);
      this._saveStudioPresets();
    }
    if (snapshot.theme === "light" || snapshot.theme === "dark") {
      try {
        localStorage.setItem(THEME_KEY, snapshot.theme);
      } catch {
        // Ignore
      }
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mv-user-state-sync", { detail: this.exportUserStateSnapshot() }));
    }
  }

  getTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // Ignore
    }
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  setTheme(theme, opts = {}) {
    const val = theme === "dark" ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, val);
    } catch {
      // Ignore
    }
    if (!opts.silent) {
      this._emitUserStateMutation("theme");
    }
    return val;
  }

  async _fetchJson(url) {
    await this._acquireSlot();
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} (${url})`);
      }
      return await res.json();
    } finally {
      this._releaseSlot();
    }
  }

  async loadManifest(force = false) {
    if (this._manifest && !force) return this._manifest;
    if (this._manifestPromise && !force) return this._manifestPromise;

    this._manifestPromise = this._fetchJson("./data/manifest.json")
      .then((data) => {
        this._manifest = data;
        this._byId.clear();
        for (const ind of data.indicators || []) {
          this._byId.set(ind.id, ind);
        }
        return data;
      })
      .finally(() => {
        this._manifestPromise = null;
      });
    return this._manifestPromise;
  }

  getIndicatorMeta(id) {
    return this._byId.get(id) || null;
  }

  getGroups() {
    if (!this._manifest) return [];
    const present = new Set((this._manifest.indicators || []).map((i) => i.group).filter(Boolean));
    const ordered = GROUP_ORDER.filter((g) => present.has(g));
    for (const g of present) {
      if (!ordered.includes(g)) ordered.push(g);
    }
    return ordered;
  }

  getRegions() {
    if (!this._manifest) return [];
    const counts = new Map();
    for (const i of this._manifest.indicators || []) {
      if (i.region) counts.set(i.region, (counts.get(i.region) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .map(([r]) => r);
  }

  async loadSeries(id, force = false) {
    if (!id) return null;
    if (this._seriesCache.has(id) && !force) return this._seriesCache.get(id);
    if (this._seriesPending.has(id) && !force) return this._seriesPending.get(id);

    const p = this._fetchJson(`./data/series/${encodeURIComponent(id)}.json`)
      .then((data) => {
        this._seriesCache.set(id, data);
        return data;
      })
      .finally(() => {
        this._seriesPending.delete(id);
      });
    this._seriesPending.set(id, p);
    return p;
  }

  async loadGlobalEconomy(force = false) {
    if (this._globalCache && !force) return this._globalCache;
    this._globalCache = await this._fetchJson("./data/global_economy.json");
    return this._globalCache;
  }

  async loadCountryArchive(iso3, force = false) {
    const code = String(iso3 || "").trim().toUpperCase();
    if (!code) return null;
    if (this._countryArchives.has(code) && !force) return this._countryArchives.get(code);
    const data = await this._fetchJson(`./data/countries/${encodeURIComponent(code)}.json`);
    this._countryArchives.set(code, data);
    return data;
  }

  async loadCnCitiesHouse(force = false) {
    if (this._citiesHouseCache && !force) return this._citiesHouseCache;
    this._citiesHouseCache = await this._fetchJson("./data/cn_cities_house.json");
    return this._citiesHouseCache;
  }

  async loadCnProvinces(force = false) {
    if (this._provincesCache && !force) return this._provincesCache;
    this._provincesCache = await this._fetchJson("./data/cn_provinces.json");
    return this._provincesCache;
  }

  async loadCnRatesCurves(force = false) {
    if (this._cnRatesCurvesCache && !force) return this._cnRatesCurvesCache;
    this._cnRatesCurvesCache = await this._fetchJson("./data/cn_rates_curves.json");
    return this._cnRatesCurvesCache;
  }

  async loadHealth(force = false) {
    if (this._healthCache && !force) return this._healthCache;
    try {
      this._healthCache = await this._fetchJson("./data/health.json");
      return this._healthCache;
    } catch {
      return null;
    }
  }

  async loadOpsDigest(force = false) {
    if (this._opsDigestCache && !force) return this._opsDigestCache;
    try {
      this._opsDigestCache = await this._fetchJson("./data/ops_digest.json");
      return this._opsDigestCache;
    } catch {
      return null;
    }
  }
}

export const store = new DataStore();

const VALID_VIEWS = new Set(["pulse", "explorer", "lab", "global", "studio"]);

export function parseRouteState() {
  const params = new URLSearchParams(window.location.search);
  const hashView = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
  let view = params.get("view") || hashView || "pulse";
  let tab = params.get("tab") || "";
  if (view === "rates") {
    view = "lab";
    tab = "cnrates";
  }
  if (!VALID_VIEWS.has(view)) view = "pulse";

  return {
    view,
    id: params.get("id") || "",
    cmp: params.get("cmp") || "",
    mode: params.get("mode") || "dual",
    range: params.get("range") || "5Y",
    ctype: params.get("ctype") || "",
    from: params.get("from") || "",
    to: params.get("to") || "",
    tab,
    a: params.get("a") || "",
    b: params.get("b") || "",
    subtab: params.get("subtab") || "",
    iso3: params.get("iso3") || "",
    prov: params.get("prov") || "",
    cfg: params.get("cfg") || "",
  };
}

export function syncUrlState(patch, replace = true) {
  const cur = parseRouteState();
  const next = { ...cur, ...patch };
  if (next.view === "rates") {
    next.view = "lab";
    next.tab = "cnrates";
  }
  if (!VALID_VIEWS.has(next.view)) next.view = "pulse";
  const params = new URLSearchParams();
  params.set("view", next.view);
  if (next.view === "explorer") {
    if (next.id) params.set("id", next.id);
    if (next.cmp) params.set("cmp", next.cmp);
    if (next.mode && next.mode !== "dual") params.set("mode", next.mode);
    if (next.range && next.range !== "5Y") params.set("range", next.range);
    if (next.ctype) params.set("ctype", next.ctype);
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
  } else if (next.view === "lab") {
    if (next.tab) params.set("tab", next.tab);
    if (next.tab === "cnrates" && next.subtab && next.subtab !== "policy") params.set("subtab", next.subtab);
    if (next.a) params.set("a", next.a);
    if (next.b) params.set("b", next.b);
  } else if (next.view === "global") {
    if (next.subtab && next.subtab !== "matrix") params.set("subtab", next.subtab);
    if (next.iso3) params.set("iso3", next.iso3);
    if (next.prov) params.set("prov", next.prov);
  } else if (next.view === "studio") {
    if (next.cfg) params.set("cfg", next.cfg);
  }
  const url = `${window.location.pathname}?${params.toString()}#${next.view}`;
  if (replace) {
    window.history.replaceState(null, "", url);
  } else {
    window.history.pushState(null, "", url);
  }
  return next;
}
