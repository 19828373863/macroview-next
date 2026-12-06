/**
 * MacroView Next Swiss Grid Authentication Dialog & Topbar Account Controller
 * Follows Modern Web Guidance for accessible forms, browser autofill, post-interaction
 * validation (:user-invalid + synced aria-invalid/aria-describedby), and native <dialog>.
 */
import { auth } from "./auth.js";
import { icon } from "./icons.js";
import { syncGlidersIn } from "./motion.js";
import { store } from "./store.js";

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let liveAnnouncer = null;
let announceTimer = null;

function ensureAnnouncer() {
  if (liveAnnouncer) return liveAnnouncer;
  liveAnnouncer = document.createElement("div");
  liveAnnouncer.setAttribute("aria-live", "polite");
  liveAnnouncer.className = "mv-sr-only";
  document.body.appendChild(liveAnnouncer);
  return liveAnnouncer;
}

function wireFormValidation(formEl) {
  if (!formEl) return;
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const linkError = (el, shown) => {
    const errId = el.dataset.error;
    if (!errId) return;
    const ids = (el.getAttribute("aria-describedby") || "")
      .split(/\s+/)
      .filter((id) => id && id !== errId);
    if (shown) ids.push(errId);
    if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
    else el.removeAttribute("aria-describedby");
  };

  const syncAria = (el, shouldAnnounce = false) => {
    if (!el.matches?.("input")) return;
    let invalid = false;
    try {
      invalid = el.matches(":user-invalid");
    } catch {
      invalid = el.classList.contains("mv-user-invalid");
    }
    if (invalid) {
      if (shouldAnnounce && !announced.has(el)) {
        const errNode = document.getElementById(el.dataset.error || "");
        if (errNode) {
          const region = ensureAnnouncer();
          clearTimeout(announceTimer);
          region.textContent = "";
          announceTimer = setTimeout(() => {
            region.textContent = errNode.textContent.trim();
          }, 350);
        }
        announced.add(el);
      }
      el.setAttribute("aria-invalid", "true");
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
      el.setAttribute("aria-invalid", "false");
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
    }
  };

  formEl.querySelectorAll("input").forEach((el) => el.setAttribute("aria-invalid", "false"));
  formEl.addEventListener("blur", (e) => syncAria(e.target, true), true);
  formEl.addEventListener("input", (e) => {
    if (e.target.hasAttribute?.("aria-invalid")) syncAria(e.target, false);
  });
  formEl.addEventListener("invalid", (e) => {
    announced.add(e.target);
    syncAria(e.target, false);
  }, true);

  formEl.querySelectorAll("[data-pw-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.pwToggle;
      const inp = formEl.querySelector(`#${targetId}`);
      if (!inp) return;
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", show ? "true" : "false");
      btn.setAttribute("aria-label", show ? "隐藏密码" : "显示密码");
      btn.innerHTML = icon(show ? "eyeOff" : "eye", 14);
      inp.focus();
    });
  });
}

function countAcademySolved(progress) {
  let n = 0;
  for (const v of Object.values(progress || {})) {
    if (v && typeof v === "object") n += Object.keys(v).length;
  }
  return n;
}

function renderUnconfiguredBanner() {
  if (auth.isConfigured()) return "";
  return `
    <div class="mv-auth-banner mv-auth-banner-info" role="note">
      <div class="mv-auth-banner-title">${icon("cloud", 14)} <span>尚未连接 Supabase 项目（当前为本地模式）</span></div>
      <p>在 <code>data/auth_config.json</code> 填入你的免费 Supabase Project URL 与 Publishable/Anon Key，并执行一次 <code>supabase/schema.sql</code> 后即可立即启用多人注册、登录与跨设备云同步（详见 <code>docs/04-supabase-auth-setup.md</code>）。</p>
    </div>
  `;
}

function renderGuestBody(mode, statusMsg) {
  const banner = renderUnconfiguredBanner();
  const feedback = statusMsg?.text
    ? `<div class="mv-auth-feedback mv-auth-feedback-${statusMsg.kind || "error"}" role="alert">${escHtml(statusMsg.text)}</div>`
    : "";

  if (mode === "forgot") {
    return `
      ${banner}
      ${feedback}
      <form id="authForgotForm" class="mv-auth-form">
        <div class="mv-auth-field">
          <label for="authForgotEmail">注册邮箱</label>
          <span id="authForgotHint" class="mv-field-hint">输入你注册时使用的邮箱，系统将发送密码重置链接。</span>
          <input id="authForgotEmail" name="email" type="email" class="mv-input" autocomplete="username" spellcheck="false" enterkeyhint="done" required aria-describedby="authForgotHint" data-error="authForgotEmailErr" placeholder="you@example.com" />
          <div id="authForgotEmailErr" class="mv-field-error">错误：请输入格式正确的邮箱地址（如 you@example.com）。</div>
        </div>
        <button type="submit" class="mv-btn mv-btn-primary mv-auth-submit" data-submit-btn>发送重置密码邮件</button>
        <div class="mv-auth-foot-row">
          <button type="button" class="mv-auth-link" data-auth-mode="signin">返回邮箱登录</button>
        </div>
      </form>
    `;
  }

  if (mode === "recovery") {
    return `
      ${feedback}
      <form id="authRecoveryForm" class="mv-auth-form">
        <div class="mv-auth-field">
          <label for="authRecoveryPw">设置新密码</label>
          <span id="authRecoveryHint" class="mv-field-hint">至少 8 位字符，可使用浏览器生成的强密码并直接粘贴。</span>
          <div class="mv-pw-wrap">
            <input id="authRecoveryPw" name="new-password" type="password" class="mv-input" autocomplete="new-password" enterkeyhint="done" required minlength="8" aria-describedby="authRecoveryHint" data-error="authRecoveryPwErr" />
            <button type="button" class="mv-pw-toggle" data-pw-toggle="authRecoveryPw" aria-label="显示密码" aria-pressed="false">${icon("eye", 14)}</button>
          </div>
          <div id="authRecoveryPwErr" class="mv-field-error">错误：新密码长度至少需要 8 位字符。</div>
        </div>
        <button type="submit" class="mv-btn mv-btn-primary mv-auth-submit" data-submit-btn>确认更新密码</button>
      </form>
    `;
  }

  const tabs = `
    <div class="mv-seg mv-auth-tabs" id="authModeSeg" role="tablist" aria-label="账号操作切换">
      <button type="button" role="tab" aria-selected="${mode === "signin"}" class="mv-seg-btn ${mode === "signin" ? "active" : ""}" data-auth-mode="signin">邮箱登录</button>
      <button type="button" role="tab" aria-selected="${mode === "signup"}" class="mv-seg-btn ${mode === "signup" ? "active" : ""}" data-auth-mode="signup">注册新账号</button>
    </div>
  `;

  if (mode === "signup") {
    return `
      ${banner}
      ${tabs}
      ${feedback}
      <form id="authSignUpForm" class="mv-auth-form">
        <div class="mv-auth-field">
          <label for="authSignUpEmail">邮箱地址</label>
          <input id="authSignUpEmail" name="email" type="email" class="mv-input" autocomplete="username" spellcheck="false" enterkeyhint="next" required data-error="authSignUpEmailErr" placeholder="you@example.com" />
          <div id="authSignUpEmailErr" class="mv-field-error">错误：请输入格式正确的邮箱地址（如 you@example.com）。</div>
        </div>
        <div class="mv-auth-field">
          <label for="authSignUpPw">设置密码</label>
          <span id="authSignUpPwHint" class="mv-field-hint">至少 8 位字符，支持任意字母、数字与符号组合；可直接粘贴密码管理器生成的密码。</span>
          <div class="mv-pw-wrap">
            <input id="authSignUpPw" name="new-password" type="password" class="mv-input" autocomplete="new-password" enterkeyhint="next" required minlength="8" aria-describedby="authSignUpPwHint" data-error="authSignUpPwErr" />
            <button type="button" class="mv-pw-toggle" data-pw-toggle="authSignUpPw" aria-label="显示密码" aria-pressed="false">${icon("eye", 14)}</button>
          </div>
          <div id="authSignUpPwErr" class="mv-field-error">错误：密码至少需要 8 位字符。</div>
        </div>
        <div class="mv-auth-field">
          <label for="authSignUpName">昵称（选填）</label>
          <input id="authSignUpName" name="name" type="text" class="mv-input" autocomplete="name" enterkeyhint="done" maxlength="40" placeholder="用于工作台顶栏展示" />
        </div>
        <button type="submit" class="mv-btn mv-btn-primary mv-auth-submit" data-submit-btn>创建账号</button>
      </form>
    `;
  }

  return `
    ${banner}
    ${tabs}
    ${feedback}
    <form id="authSignInForm" class="mv-auth-form">
      <div class="mv-auth-field">
        <label for="authSignInEmail">邮箱地址</label>
        <input id="authSignInEmail" name="email" type="email" class="mv-input" autocomplete="username" spellcheck="false" enterkeyhint="next" required data-error="authSignInEmailErr" placeholder="you@example.com" />
        <div id="authSignInEmailErr" class="mv-field-error">错误：请输入格式正确的邮箱地址（如 you@example.com）。</div>
      </div>
      <div class="mv-auth-field">
        <label for="authSignInPw">密码</label>
        <div class="mv-pw-wrap">
          <input id="authSignInPw" name="password" type="password" class="mv-input" autocomplete="current-password" enterkeyhint="done" required minlength="6" data-error="authSignInPwErr" />
          <button type="button" class="mv-pw-toggle" data-pw-toggle="authSignInPw" aria-label="显示密码" aria-pressed="false">${icon("eye", 14)}</button>
        </div>
        <div id="authSignInPwErr" class="mv-field-error">错误：请输入登录密码。</div>
      </div>
      <button type="submit" class="mv-btn mv-btn-primary mv-auth-submit" data-submit-btn>登录账号</button>
      <div class="mv-auth-foot-row">
        <span class="mv-muted" style="font-size:0.74rem">登录后自动合并本地收藏、学习进度与自选画布</span>
        <button type="button" class="mv-auth-link" data-auth-mode="forgot">忘记密码？</button>
      </div>
    </form>
  `;
}

function renderAccountBody(statusMsg) {
  const user = auth.getUser();
  const email = user?.email || "";
  const name = auth.getDisplayName();
  const initial = (name || email || "U").trim().slice(0, 1).toUpperCase();
  const sync = auth.getSyncInfo();
  const snap = store.exportUserStateSnapshot();
  const solvedCount = countAcademySolved(snap.academy_progress);

  const syncMap = {
    synced: { cls: "mv-dot-safe", label: "已云端同步" },
    syncing: { cls: "mv-dot-warn", label: "正在同步…" },
    offline: { cls: "mv-dot-warn", label: "离线暂存" },
    error: { cls: "mv-dot-alert", label: "同步重试中" },
    idle: { cls: "mv-dot-safe", label: "在线" },
  };
  const st = syncMap[sync.status] || syncMap.idle;
  const syncTime = sync.lastSyncedAt ? new Date(sync.lastSyncedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";

  const feedback = statusMsg?.text
    ? `<div class="mv-auth-feedback mv-auth-feedback-${statusMsg.kind || "info"}" role="status">${escHtml(statusMsg.text)}</div>`
    : "";

  return `
    ${feedback}
    <div class="mv-account-card">
      <div class="mv-account-ident">
        <span class="mv-auth-avatar mv-auth-avatar-lg">${escHtml(initial)}</span>
        <div class="mv-account-meta">
          <strong>${escHtml(name || "未命名用户")}</strong>
          <span class="mv-muted mono">${escHtml(email)}</span>
        </div>
      </div>
      <div class="mv-account-sync-row">
        <span class="mv-account-sync-pill"><span class="mv-health-dot ${st.cls}"></span>${st.label} · <span class="mono">${syncTime}</span></span>
        <button type="button" id="btnAuthSyncNow" class="mv-btn mv-btn-sm">${icon("cloud", 13)} 立即同步</button>
      </div>
    </div>

    <div class="mv-account-stats">
      <div class="mv-account-stat">
        <span class="mv-muted">收藏指标</span>
        <strong class="num">${snap.favorites.length}</strong>
      </div>
      <div class="mv-account-stat">
        <span class="mv-muted">学院题库</span>
        <strong class="num">${solvedCount} / 18</strong>
      </div>
      <div class="mv-account-stat">
        <span class="mv-muted">自选画布</span>
        <strong class="num">${snap.studio_presets.length}</strong>
      </div>
    </div>

    <form id="authProfileForm" class="mv-auth-form mv-account-section">
      <div class="mv-auth-field">
        <label for="authProfileName">显示昵称</label>
        <div class="mv-inline-row">
          <input id="authProfileName" name="name" type="text" class="mv-input" autocomplete="name" maxlength="40" value="${escHtml(name)}" placeholder="输入昵称" />
          <button type="submit" class="mv-btn" data-submit-btn>保存昵称</button>
        </div>
      </div>
    </form>

    <details class="mv-toolbar-drawer mv-account-pw-drawer">
      <summary><span class="mv-drawer-caret">▾</span> <span>${icon("lock", 13)} 修改登录密码</span></summary>
      <div class="mv-toolbar-drawer-body" style="padding:12px">
        <form id="authChangePwForm" class="mv-auth-form">
          <div class="mv-auth-field">
            <label for="authNewPw">新密码</label>
            <span id="authNewPwHint" class="mv-field-hint">至少 8 位字符，修改后立即生效。</span>
            <div class="mv-pw-wrap">
              <input id="authNewPw" name="new-password" type="password" class="mv-input" autocomplete="new-password" required minlength="8" aria-describedby="authNewPwHint" data-error="authNewPwErr" />
              <button type="button" class="mv-pw-toggle" data-pw-toggle="authNewPw" aria-label="显示密码" aria-pressed="false">${icon("eye", 14)}</button>
            </div>
            <div id="authNewPwErr" class="mv-field-error">错误：新密码至少需要 8 位字符。</div>
          </div>
          <button type="submit" class="mv-btn mv-btn-primary" data-submit-btn>更新密码</button>
        </form>
      </div>
    </details>

    <div class="mv-account-foot">
      <span class="mv-muted" style="font-size:0.74rem">退出后本地缓存数据仍会保留，再次登录自动续接同步</span>
      <button type="button" id="btnAuthSignOut" class="mv-btn">${icon("logout", 13)} 退出登录</button>
    </div>
  `;
}

export function initAuthUi({ dialogEl, topbarBtn, showToast, onAfterSync }) {
  let activeMode = "signin"; // signin | signup | forgot | recovery
  let statusMsg = null;

  const updateTopbar = () => {
    if (!topbarBtn) return;
    if (auth.isSignedIn()) {
      const name = auth.getDisplayName() || "账号";
      const initial = name.slice(0, 1).toUpperCase();
      const st = auth.getSyncInfo().status;
      const dotCls = st === "error" ? "mv-dot-alert" : st === "syncing" || st === "offline" ? "mv-dot-warn" : "mv-dot-safe";
      topbarBtn.classList.add("mv-auth-pill");
      topbarBtn.title = `账号与云同步 (${auth.getUser()?.email || ""})`;
      topbarBtn.innerHTML = `<span class="mv-auth-avatar">${escHtml(initial)}</span><span class="mv-auth-name mv-hide-xs">${escHtml(name)}</span><span class="mv-auth-sync-dot ${dotCls}" aria-hidden="true"></span>`;
    } else {
      topbarBtn.classList.remove("mv-auth-pill");
      topbarBtn.title = "登录 / 注册以跨设备同步收藏与学习进度";
      topbarBtn.innerHTML = `${icon("user", 14)}<span>登录</span>`;
    }
  };

  const renderDialog = () => {
    if (!dialogEl) return;
    const isRecovery = activeMode === "recovery";
    const signedInView = auth.isSignedIn() && !isRecovery;
    const heading = signedInView
      ? "账号与云端同步"
      : activeMode === "signup"
        ? "创建 MacroView 账号"
        : activeMode === "forgot"
          ? "找回密码"
          : activeMode === "recovery"
            ? "设置新密码"
            : "登录 MacroView";
    const sub = signedInView
      ? "个人偏好、收藏指标、学院进度与制图工坊方案自动跨设备同步"
      : "公开宏观数据免登录畅览；登录后自动云同步你的收藏、学习进度与自选画布";

    dialogEl.innerHTML = `
      <div class="mv-modal-head">
        <div>
          <h3 id="authDialogTitle">${heading}</h3>
          <p class="mv-muted">${sub}</p>
        </div>
        <button id="btnCloseAuth" type="button" class="mv-icon-btn" aria-label="关闭账号弹窗">${icon("close", 14)}</button>
      </div>
      <div class="mv-modal-body mv-auth-body">
        ${signedInView ? renderAccountBody(statusMsg) : renderGuestBody(activeMode, statusMsg)}
      </div>
    `;

    dialogEl.querySelector("#btnCloseAuth")?.addEventListener("click", () => dialogEl.close());
    dialogEl.querySelectorAll("[data-auth-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeMode = btn.dataset.authMode;
        statusMsg = null;
        renderDialog();
      });
    });

    requestAnimationFrame(() => syncGlidersIn(dialogEl));
    bindActiveForms();
  };

  const runSubmit = async (formEl, fn) => {
    const btn = formEl.querySelector("[data-submit-btn]");
    const prevText = btn?.textContent || "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "处理中…";
    }
    statusMsg = null;
    try {
      await fn();
    } catch (err) {
      statusMsg = { kind: "error", text: err?.message || "操作失败，请稍后重试。" };
      renderDialog();
    } finally {
      if (btn && btn.isConnected) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }
  };

  const bindActiveForms = () => {
    dialogEl.querySelectorAll("form").forEach((f) => wireFormValidation(f));

    dialogEl.querySelector("#authSignInForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (!form.reportValidity()) return;
      runSubmit(form, async () => {
        await auth.signIn({
          email: form.elements.email.value,
          password: form.elements.password.value,
        });
        showToast("登录成功，已同步云端偏好");
        onAfterSync?.();
        dialogEl.close();
      });
    });

    dialogEl.querySelector("#authSignUpForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (!form.reportValidity()) return;
      runSubmit(form, async () => {
        const res = await auth.signUp({
          email: form.elements.email.value,
          password: form.elements["new-password"].value,
          displayName: form.elements.name.value,
        });
        if (res.signedIn) {
          showToast("注册成功并已自动登录");
          onAfterSync?.();
          dialogEl.close();
        } else {
          statusMsg = { kind: "success", text: "验证邮件已发送，请打开邮箱点击确认链接完成激活。" };
          activeMode = "signin";
          renderDialog();
        }
      });
    });

    dialogEl.querySelector("#authForgotForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (!form.reportValidity()) return;
      runSubmit(form, async () => {
        await auth.requestPasswordReset(form.elements.email.value);
        statusMsg = { kind: "success", text: "密码重置邮件已发送（若该邮箱已注册），请查收邮件并点击重置链接。" };
        renderDialog();
      });
    });

    dialogEl.querySelector("#authRecoveryForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (!form.reportValidity()) return;
      runSubmit(form, async () => {
        await auth.updatePassword(form.elements["new-password"].value);
        activeMode = "signin";
        showToast("密码已更新");
        dialogEl.close();
      });
    });

    dialogEl.querySelector("#authProfileForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      runSubmit(form, async () => {
        await auth.updateDisplayName(form.elements.name.value);
        statusMsg = { kind: "success", text: "昵称已保存并同步云端。" };
        renderDialog();
      });
    });

    dialogEl.querySelector("#authChangePwForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (!form.reportValidity()) return;
      runSubmit(form, async () => {
        await auth.updatePassword(form.elements["new-password"].value);
        statusMsg = { kind: "success", text: "登录密码已更新。" };
        renderDialog();
      });
    });

    dialogEl.querySelector("#btnAuthSyncNow")?.addEventListener("click", async () => {
      const ok = await auth.syncOnLogin();
      if (ok) {
        statusMsg = { kind: "success", text: "云端同步已完成。" };
        onAfterSync?.();
      } else {
        statusMsg = { kind: "error", text: "同步失败，请检查网络连接后重试。" };
      }
      renderDialog();
    });

    dialogEl.querySelector("#btnAuthSignOut")?.addEventListener("click", async () => {
      await auth.signOut();
      activeMode = "signin";
      statusMsg = null;
      showToast("已退出登录");
      dialogEl.close();
    });
  };

  const openAuthModal = (preferredMode = null) => {
    if (preferredMode) activeMode = preferredMode;
    else if (!auth.isSignedIn() && activeMode === "recovery") activeMode = "signin";
    statusMsg = null;
    renderDialog();
    if (typeof dialogEl?.showModal === "function" && !dialogEl.open) {
      dialogEl.showModal();
    }
  };

  topbarBtn?.addEventListener("click", () => openAuthModal());
  window.addEventListener("mv-auth-change", () => {
    updateTopbar();
    if (dialogEl?.open && auth.isSignedIn() && activeMode !== "recovery") {
      renderDialog();
    }
  });
  updateTopbar();

  return { openAuthModal, updateTopbar };
}
