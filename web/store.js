/**
 * MacroView Next async data store, favorites persistence, and URL state sync.
 */

const FAV_KEY = "mv_favorites_v1";
const THEME_KEY = "mv_theme_v1";
const ACADEMY_KEY = "mv_academy_progress_v1";
const STUDIO_PRESETS_KEY = "mv_studio_presets_v1";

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
    this._academyProgress = this._readAcademyProgress();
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

  _readAcademyProgress() {
    try {
      const raw = localStorage.getItem(ACADEMY_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  _saveAcademyProgress() {
    try {
      localStorage.setItem(ACADEMY_KEY, JSON.stringify(this._academyProgress));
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

  getAcademyProgress() {
    return JSON.parse(JSON.stringify(this._academyProgress));
  }

  setAcademyProgress(prog) {
    this._academyProgress = prog && typeof prog === "object" && !Array.isArray(prog) ? prog : {};
    this._saveAcademyProgress();
    this._emitUserStateMutation("academy_progress");
    return this.getAcademyProgress();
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
      academy_progress: this.getAcademyProgress(),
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
    if (snapshot.academy_progress && typeof snapshot.academy_progress === "object" && !Array.isArray(snapshot.academy_progress)) {
      this._academyProgress = snapshot.academy_progress;
      this._saveAcademyProgress();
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
    return [...new Set((this._manifest.indicators || []).map((i) => i.group))];
  }

  getRegions() {
    if (!this._manifest) return [];
    return [...new Set((this._manifest.indicators || []).map((i) => i.region).filter(Boolean))];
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

const VALID_VIEWS = new Set(["pulse", "explorer", "lab", "rates", "global", "studio", "academy"]);

export function parseRouteState() {
  const params = new URLSearchParams(window.location.search);
  const hashView = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
  let view = params.get("view") || hashView || "pulse";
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
    tab: params.get("tab") || "",
    a: params.get("a") || "",
    b: params.get("b") || "",
    course: params.get("course") || "",
    subtab: params.get("subtab") || "",
    iso3: params.get("iso3") || "",
    prov: params.get("prov") || "",
    cfg: params.get("cfg") || "",
  };
}

export function syncUrlState(patch, replace = true) {
  const cur = parseRouteState();
  const next = { ...cur, ...patch };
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
    if (next.a) params.set("a", next.a);
    if (next.b) params.set("b", next.b);
  } else if (next.view === "academy") {
    if (next.course) params.set("course", next.course);
  } else if (next.view === "rates") {
    if (next.subtab && next.subtab !== "policy") params.set("subtab", next.subtab);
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
