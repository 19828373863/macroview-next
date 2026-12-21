/**
 * Swiss Quantitative Grid — Smooth Gliding Indicators, Collapsible Left Rails & Stage Transitions
 * Honors prefers-reduced-motion and avoids external dependencies or URL strings.
 */

const RAIL_PREF_PREFIX = "mv_rail_collapsed_";

export function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export function animateStageSwap(el) {
  if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
  el.animate(
    [
      { opacity: 0, transform: "translateY(4px)" },
      { opacity: 1, transform: "translateY(0)" },
    ],
    { duration: 175, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
  );
}

export function initNavGlider(navEl) {
  if (!navEl) return () => {};
  let glider = navEl.querySelector(".mv-nav-glider");
  if (!glider) {
    glider = document.createElement("span");
    glider.className = "mv-nav-glider";
    glider.setAttribute("aria-hidden", "true");
    navEl.appendChild(glider);
  }
  const sync = () => {
    const active = navEl.querySelector(".mv-nav-btn.active");
    if (!active || window.innerWidth <= 768) {
      glider.style.opacity = "0";
      return;
    }
    glider.style.opacity = "1";
    glider.style.width = `${active.offsetWidth}px`;
    glider.style.transform = `translateX(${active.offsetLeft}px)`;
  };
  window.addEventListener("resize", sync);
  requestAnimationFrame(sync);
  return sync;
}

export function syncGlidersIn(root = document) {
  // 1. Horizontal segmented controls (.mv-seg)
  root.querySelectorAll(".mv-seg").forEach((seg) => {
    let pill = seg.querySelector(":scope > .mv-seg-glider");
    const active = seg.querySelector(":scope > .mv-seg-btn.active");
    if (!active) {
      if (pill) pill.style.opacity = "0";
      return;
    }
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "mv-seg-glider";
      pill.setAttribute("aria-hidden", "true");
      seg.prepend(pill);
    }
    pill.style.opacity = "1";
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.height = `${active.offsetHeight}px`;
    pill.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
  });

  // 2. Horizontal underline tab strips (.mv-underline-tabs)
  root.querySelectorAll(".mv-underline-tabs").forEach((bar) => {
    let line = bar.querySelector(":scope > .mv-utab-glider");
    const active = bar.querySelector(":scope > .mv-utab.active");
    if (!active || active.offsetWidth === 0) {
      if (line) line.style.opacity = "0";
      return;
    }
    if (!line) {
      line = document.createElement("span");
      line.className = "mv-utab-glider";
      line.setAttribute("aria-hidden", "true");
      bar.appendChild(line);
    }
    line.style.opacity = "1";
    line.style.width = `${active.offsetWidth}px`;
    line.style.transform = `translateX(${active.offsetLeft}px)`;
    if (bar.scrollWidth > bar.clientWidth + 2) {
      const aLeft = active.offsetLeft;
      const aRight = aLeft + active.offsetWidth;
      const pad = 28;
      if (aLeft < bar.scrollLeft + pad) {
        bar.scrollTo({ left: Math.max(0, aLeft - pad), behavior: prefersReducedMotion() ? "auto" : "smooth" });
      } else if (aRight > bar.scrollLeft + bar.clientWidth - pad) {
        bar.scrollTo({ left: Math.max(0, aRight - bar.clientWidth + pad), behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }
    }
  });

  // 3. Vertical navigation rails (.mv-vnav)
  root.querySelectorAll(".mv-vnav").forEach((vnav) => {
    let bar = vnav.querySelector(":scope > .mv-vnav-glider");
    const active = vnav.querySelector(".mv-vnav-btn.active");
    if (!active || active.offsetHeight === 0) {
      if (bar) bar.style.opacity = "0";
      return;
    }
    if (!bar) {
      bar = document.createElement("span");
      bar.className = "mv-vnav-glider";
      bar.setAttribute("aria-hidden", "true");
      vnav.prepend(bar);
    }
    const navRect = vnav.getBoundingClientRect();
    const actRect = active.getBoundingClientRect();
    const topOffset = actRect.top - navRect.top + vnav.scrollTop;
    bar.style.opacity = "1";
    bar.style.height = `${active.offsetHeight}px`;
    bar.style.transform = `translateY(${topOffset}px)`;
  });
}

export function bindCollapsibleRail(shellEl, key, onToggle = null) {
  if (!shellEl) return;
  const storageKey = `${RAIL_PREF_PREFIX}${key}`;
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(storageKey) === "1";
  } catch {}

  const btn = shellEl.querySelector("[data-rail-toggle]");
  const apply = () => {
    shellEl.classList.toggle("is-collapsed", collapsed);
    if (btn) {
      btn.setAttribute("aria-expanded", String(!collapsed));
      btn.setAttribute("aria-label", collapsed ? "展开目录" : "收起目录");
      btn.innerHTML = collapsed
        ? `<span class="mono" aria-hidden="true">»</span>`
        : `<span class="mv-rail-toggle-txt">收起目录</span><span class="mono" aria-hidden="true">«</span>`;
    }
    requestAnimationFrame(() => syncGlidersIn(shellEl));
    if (onToggle) setTimeout(onToggle, 230);
  };

  btn?.addEventListener("click", () => {
    collapsed = !collapsed;
    try {
      localStorage.setItem(storageKey, collapsed ? "1" : "0");
    } catch {}
    apply();
  });

  apply();
}
