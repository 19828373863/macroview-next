/**
 * MacroView Next Zero-CDN Multi-User Auth & Cloud Sync Client (Supabase GoTrue + PostgREST)
 * - Loads public runtime coordinates from ./data/auth_config.json (no external SDKs or CDNs)
 * - Enforces per-user isolation via Supabase Postgres RLS (auth.uid() = user_id)
 * - Performs lossless local-plus-cloud merge on login and debounced cloud upserts
 */
import { store } from "./store.js";

const SESSION_KEY = "mv_auth_session_v1";

export function normalizeSupabaseBase(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function parseAuthHashFragment(hashStr) {
  if (typeof hashStr !== "string" || !hashStr.includes("=")) return null;
  const clean = hashStr.replace(/^#\/?/, "");
  if (!clean) return null;
  const params = new URLSearchParams(clean);
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const type = params.get("type") || "";
  const errDesc = params.get("error_description") || params.get("error") || "";

  if (accessToken) {
    const expiresIn = Number(params.get("expires_in") || 3600);
    return {
      ok: true,
      access_token: accessToken,
      refresh_token: refreshToken || "",
      expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
      type,
    };
  }
  if (errDesc && (params.has("error") || params.has("error_code"))) {
    return { ok: false, error: errDesc, type };
  }
  return null;
}

export function mergeUserStates(localState, cloudState) {
  const loc = localState && typeof localState === "object" ? localState : {};
  const cld = cloudState && typeof cloudState === "object" ? cloudState : null;

  const favSet = new Set([
    ...(Array.isArray(loc.favorites) ? loc.favorites : []),
    ...(Array.isArray(cld?.favorites) ? cld.favorites : []),
  ].filter((x) => typeof x === "string" && x));

  const mergedProg = {};
  const locProg = loc.academy_progress && typeof loc.academy_progress === "object" ? loc.academy_progress : {};
  const cldProg = cld?.academy_progress && typeof cld.academy_progress === "object" ? cld.academy_progress : {};
  for (const key of new Set([...Object.keys(locProg), ...Object.keys(cldProg)])) {
    const lv = locProg[key];
    const cv = cldProg[key];
    if (lv && typeof lv === "object" && !Array.isArray(lv) && cv && typeof cv === "object" && !Array.isArray(cv)) {
      mergedProg[key] = { ...lv, ...cv };
    } else if (cv !== undefined) {
      mergedProg[key] = cv;
    } else {
      mergedProg[key] = lv;
    }
  }

  const presetMap = new Map();
  for (const item of [...(Array.isArray(cld?.studio_presets) ? cld.studio_presets : []), ...(Array.isArray(loc.studio_presets) ? loc.studio_presets : [])]) {
    if (!item || typeof item !== "object" || !item.id) continue;
    const prev = presetMap.get(item.id);
    if (!prev || String(item.updated_at || "") > String(prev.updated_at || "")) {
      presetMap.set(item.id, item);
    }
  }
  const mergedPresets = [...presetMap.values()]
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .slice(0, 20);

  const theme = cld?.theme === "dark" || cld?.theme === "light"
    ? cld.theme
    : (loc.theme === "dark" ? "dark" : "light");

  const displayName = (typeof cld?.display_name === "string" && cld.display_name.trim())
    ? cld.display_name.trim()
    : (typeof loc.display_name === "string" ? loc.display_name.trim() : "");

  return {
    display_name: displayName,
    favorites: [...favSet],
    academy_progress: mergedProg,
    studio_presets: mergedPresets,
    theme,
  };
}

export function mapAuthError(rawMsg) {
  const s = String(rawMsg || "").trim();
  const low = s.toLowerCase();
  if (!s) return "认证请求失败，请稍后重试。";
  if (low.includes("invalid login credentials")) return "邮箱或密码不正确，请核对后重试。";
  if (low.includes("email not confirmed")) return "该邮箱尚未完成验证，请先查收验证邮件并点击确认链接。";
  if (low.includes("user already registered") || low.includes("already been registered")) return "该邮箱已注册，请直接登录或点击“忘记密码”。";
  if (low.includes("password should be at least") || low.includes("weak password")) return "密码强度不足，请至少输入 8 位字符。";
  if (low.includes("rate limit") || low.includes("for security purposes")) return "操作过于频繁，请稍等 1 分钟后再试。";
  if (low.includes("same password") || low.includes("different from the old password")) return "新密码不能与旧密码相同。";
  if (low.includes("expired") || low.includes("invalid token")) return "登录凭证已过期，请重新登录或重新发送重置邮件。";
  return s;
}

class AuthClient {
  constructor() {
    this._baseUrl = "";
    this._anonKey = "";
    this._configured = false;
    this._session = null;
    this._syncStatus = "idle"; // idle | syncing | synced | offline | error
    this._lastSyncedAt = "";
    this._pendingRecovery = false;
    this._pendingHashError = "";
    this._capturedHashResult = null;
    this._pushTimer = null;
    this._initialized = false;
    if (typeof window !== "undefined") {
      const hr = parseAuthHashFragment(window.location.hash || "");
      if (hr) {
        this._capturedHashResult = hr;
        try {
          window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        } catch {
          // Ignore
        }
      }
    }
  }

  isConfigured() {
    return this._configured;
  }

  isSignedIn() {
    return Boolean(this._session?.access_token && this._session?.user?.id);
  }

  getUser() {
    return this._session?.user || null;
  }

  getDisplayName() {
    const u = this.getUser();
    const metaName = u?.user_metadata?.display_name;
    if (typeof metaName === "string" && metaName.trim()) return metaName.trim();
    const email = u?.email || "";
    return email ? email.split("@")[0] : "";
  }

  getSyncInfo() {
    return {
      status: this._syncStatus,
      lastSyncedAt: this._lastSyncedAt,
    };
  }

  consumePendingRecovery() {
    const val = this._pendingRecovery;
    this._pendingRecovery = false;
    return val;
  }

  consumePendingHashError() {
    const val = this._pendingHashError;
    this._pendingHashError = "";
    return val;
  }

  _emit(name = "mv-auth-change") {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent(name, {
        detail: {
          configured: this._configured,
          signedIn: this.isSignedIn(),
          user: this.getUser(),
          displayName: this.getDisplayName(),
          sync: this.getSyncInfo(),
        },
      })
    );
  }

  _readStoredSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && parsed.access_token) return parsed;
    } catch {
      // Ignore storage errors
    }
    return null;
  }

  _persistSession(session) {
    this._session = session;
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    this._emit();
  }

  _headers(accessToken = "", extra = {}) {
    const h = { apikey: this._anonKey, "Content-Type": "application/json", ...extra };
    if (accessToken) h.Authorization = `Bearer ${accessToken}`;
    return h;
  }

  async _request(path, { method = "GET", body = null, token = "", extraHeaders = {} } = {}) {
    if (!this._configured) {
      throw new Error("尚未填写 Supabase 连接配置，请按指引填写 data/auth_config.json。");
    }
    const res = await fetch(`${this._baseUrl}${path}`, {
      method,
      headers: this._headers(token, extraHeaders),
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
    if (!res.ok) {
      const msg = data?.msg || data?.error_description || data?.message || data?.error || `HTTP ${res.status}`;
      const err = new Error(mapAuthError(msg));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  _normalizeSession(raw) {
    const expiresIn = Number(raw.expires_in || 3600);
    const expiresAt = raw.expires_at
      ? Number(raw.expires_at)
      : Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) ? expiresIn : 3600);
    return {
      access_token: raw.access_token,
      refresh_token: raw.refresh_token || this._session?.refresh_token || "",
      expires_at: expiresAt,
      user: raw.user || this._session?.user || null,
    };
  }

  _redirectUrl() {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}${window.location.pathname}`;
  }

  async init() {
    if (this._initialized) return;
    this._initialized = true;

    if (typeof window !== "undefined") {
      store.onUserStateChange(() => this.schedulePush());
    }

    try {
      const res = await fetch("./data/auth_config.json", { cache: "no-cache" });
      if (res.ok) {
        const cfg = await res.json();
        const base = normalizeSupabaseBase(cfg?.supabase_url || "");
        const key = typeof cfg?.supabase_anon_key === "string" ? cfg.supabase_anon_key.trim() : "";
        if (base && key) {
          this._baseUrl = base;
          this._anonKey = key;
          this._configured = true;
        }
      }
    } catch {
      this._configured = false;
    }

    // Process captured Supabase recovery / confirmation hash tokens (already stripped from URL)
    const hashResult = this._capturedHashResult;
    this._capturedHashResult = null;
    if (hashResult) {
      if (hashResult.ok && this._configured) {
        try {
          const user = await this._request("/auth/v1/user", { token: hashResult.access_token });
          this._persistSession(this._normalizeSession({ ...hashResult, user }));
          if (hashResult.type === "recovery") {
            this._pendingRecovery = true;
          }
          await this.syncOnLogin();
          return;
        } catch (err) {
          this._pendingHashError = err.message || "验证链接已失效，请重新发起。";
        }
      } else if (!hashResult.ok) {
        this._pendingHashError = mapAuthError(hashResult.error);
      }
    }

    if (!this._configured) {
      this._emit();
      return;
    }

    const stored = this._readStoredSession();
    if (!stored) {
      this._emit();
      return;
    }

    this._session = stored;
    try {
      const token = await this._ensureValidToken();
      if (!this._session?.user?.id) {
        const user = await this._request("/auth/v1/user", { token });
        this._persistSession({ ...this._session, user });
      } else {
        this._emit();
      }
      await this.syncOnLogin();
    } catch {
      this._persistSession(null);
    }
  }

  async _ensureValidToken() {
    if (!this._session?.access_token) throw new Error("未登录");
    const nowSec = Math.floor(Date.now() / 1000);
    if (this._session.expires_at && this._session.expires_at - nowSec > 120) {
      return this._session.access_token;
    }
    if (!this._session.refresh_token) {
      return this._session.access_token;
    }
    const refreshed = await this._request("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      body: { refresh_token: this._session.refresh_token },
    });
    const next = this._normalizeSession(refreshed);
    this._persistSession(next);
    return next.access_token;
  }

  async signUp({ email, password, displayName = "" }) {
    const cleanEmail = String(email || "").trim();
    const cleanName = String(displayName || "").trim();
    const redirect = this._redirectUrl();
    const qs = redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : "";
    const data = await this._request(`/auth/v1/signup${qs}`, {
      method: "POST",
      body: {
        email: cleanEmail,
        password: String(password || ""),
        data: cleanName ? { display_name: cleanName } : {},
      },
    });
    if (data?.access_token) {
      this._persistSession(this._normalizeSession(data));
      await this.syncOnLogin();
      return { signedIn: true, needsEmailConfirm: false };
    }
    return { signedIn: false, needsEmailConfirm: true };
  }

  async signIn({ email, password }) {
    const data = await this._request("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: {
        email: String(email || "").trim(),
        password: String(password || ""),
      },
    });
    this._persistSession(this._normalizeSession(data));
    await this.syncOnLogin();
    return this.getUser();
  }

  async signOut() {
    clearTimeout(this._pushTimer);
    if (this._configured && this._session?.access_token) {
      try {
        await this._request("/auth/v1/logout", {
          method: "POST",
          token: this._session.access_token,
          body: { scope: "local" },
        });
      } catch {
        // Proceed with local sign-out even if token already expired
      }
    }
    this._syncStatus = "idle";
    this._lastSyncedAt = "";
    this._pendingRecovery = false;
    this._persistSession(null);
  }

  async requestPasswordReset(email) {
    const redirect = this._redirectUrl();
    const qs = redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : "";
    await this._request(`/auth/v1/recover${qs}`, {
      method: "POST",
      body: { email: String(email || "").trim() },
    });
  }

  async updatePassword(newPassword) {
    const token = await this._ensureValidToken();
    const user = await this._request("/auth/v1/user", {
      method: "PUT",
      token,
      body: { password: String(newPassword || "") },
    });
    this._pendingRecovery = false;
    this._persistSession({ ...this._session, user });
    return user;
  }

  async updateDisplayName(displayName) {
    const clean = String(displayName || "").trim().slice(0, 40);
    const token = await this._ensureValidToken();
    const user = await this._request("/auth/v1/user", {
      method: "PUT",
      token,
      body: { data: { display_name: clean } },
    });
    this._persistSession({ ...this._session, user });
    await this.pushCloudState();
    return clean;
  }

  async syncOnLogin() {
    if (!this.isSignedIn() || !this._configured) return null;
    this._syncStatus = "syncing";
    this._emit();
    try {
      const token = await this._ensureValidToken();
      const uid = this._session.user.id;
      const rows = await this._request(
        `/rest/v1/user_states?user_id=eq.${encodeURIComponent(uid)}&select=display_name,favorites,academy_progress,studio_presets,theme,updated_at`,
        { token }
      );
      const cloudRow = Array.isArray(rows) && rows.length ? rows[0] : null;
      const localSnap = {
        ...store.exportUserStateSnapshot(),
        display_name: this.getDisplayName(),
      };
      const merged = mergeUserStates(localSnap, cloudRow);
      store.applySyncedUserState(merged);
      await this._upsertRow(token, uid, merged);
      this._syncStatus = "synced";
      this._lastSyncedAt = new Date().toISOString();
      this._emit();
      return merged;
    } catch (err) {
      this._syncStatus = typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error";
      this._emit();
      return null;
    }
  }

  async pushCloudState() {
    if (!this.isSignedIn() || !this._configured) return false;
    this._syncStatus = "syncing";
    this._emit();
    try {
      const token = await this._ensureValidToken();
      const uid = this._session.user.id;
      const snap = {
        ...store.exportUserStateSnapshot(),
        display_name: this.getDisplayName(),
      };
      await this._upsertRow(token, uid, snap);
      this._syncStatus = "synced";
      this._lastSyncedAt = new Date().toISOString();
      this._emit();
      return true;
    } catch {
      this._syncStatus = typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error";
      this._emit();
      return false;
    }
  }

  async _upsertRow(token, uid, snap) {
    await this._request("/rest/v1/user_states?on_conflict=user_id", {
      method: "POST",
      token,
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: {
        user_id: uid,
        display_name: snap.display_name || "",
        favorites: snap.favorites || [],
        academy_progress: snap.academy_progress || {},
        studio_presets: snap.studio_presets || [],
        theme: snap.theme === "dark" ? "dark" : "light",
      },
    });
  }

  schedulePush() {
    if (!this.isSignedIn() || !this._configured) return;
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => {
      this.pushCloudState();
    }, 800);
  }
}

export const auth = new AuthClient();
