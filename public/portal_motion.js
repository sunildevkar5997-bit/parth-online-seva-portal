/* Parth Online Seva — Unified Physical Motion Engine (zero-dependency, interruptible springs) */
(() => {
  "use strict";

  const reducedMq = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  const reduced = () => !!(reducedMq && reducedMq.matches);

  // Active interruptible springs keyed by string id so rapid taps continue from current pos + vel
  const ACTIVE_SPRINGS = new Map();

  // Critically-damped feel: small ~300ms (k=380, c=36), large ~500ms (k=170, c=24)
  function spring({ key = "", from = 0, to = 1, velocity = 0, stiffness = 380, damping = 36, precision = 0.002, onUpdate, onDone }) {
    if (key && ACTIVE_SPRINGS.has(key)) {
      const prev = ACTIVE_SPRINGS.get(key);
      if (prev.raf) cancelAnimationFrame(prev.raf);
      from = prev.x;
      velocity = prev.v;
      ACTIVE_SPRINGS.delete(key);
    }
    if (reduced() || Math.abs(to - from) < precision) {
      onUpdate?.(to, 0);
      onDone?.(to);
      return { cancel: () => {}, get x() { return to; }, get v() { return 0; } };
    }
    const state = { x: from, v: velocity, raf: 0, cancelled: false };
    if (key) ACTIVE_SPRINGS.set(key, state);
    let lastTs = performance.now();
    const step = (now) => {
      if (state.cancelled) return;
      const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const force = -stiffness * (state.x - to);
      const dampForce = -damping * state.v;
      state.v += (force + dampForce) * dt;
      state.x += state.v * dt;
      if (Math.abs(state.x - to) < precision && Math.abs(state.v) < precision * 4) {
        state.x = to;
        state.v = 0;
        if (key && ACTIVE_SPRINGS.get(key) === state) ACTIVE_SPRINGS.delete(key);
        onUpdate?.(to, 0);
        onDone?.(to);
        return;
      }
      onUpdate?.(state.x, state.v);
      state.raf = requestAnimationFrame(step);
    };
    state.raf = requestAnimationFrame(step);
    return {
      cancel: () => {
        state.cancelled = true;
        if (state.raf) cancelAnimationFrame(state.raf);
        if (key && ACTIVE_SPRINGS.get(key) === state) ACTIVE_SPRINGS.delete(key);
      },
      get x() { return state.x; },
      get v() { return state.v; }
    };
  }

  // Light haptic detent (native Android bridge if available, else Web Vibration API, safe no-op on iOS Safari)
  function hapticTick(ms = 10) {
    try {
      if (window.AndroidApp && typeof window.AndroidApp.vibrateTick === "function") {
        window.AndroidApp.vibrateTick();
        return;
      }
      if (navigator && typeof navigator.vibrate === "function") {
        navigator.vibrate(ms);
      }
    } catch {}
  }

  // Global immediate press shrink (0.97 on pointerdown, never waits for release)
  const PRESS_SEL = "button, .tile, .cat, .tab, .qtool, .pbnav-btn, .trend-card, .back-btn, .wiz-btn-next, .wiz-btn-prev, .subp, .btn";
  let pressedEl = null;
  function clearPress() {
    if (pressedEl) {
      pressedEl.classList.remove("pm-pressed");
      pressedEl = null;
    }
  }
  document.addEventListener("pointerdown", (e) => {
    const t = e.target && e.target.closest ? e.target.closest(PRESS_SEL) : null;
    if (!t || t.disabled || t.getAttribute("aria-disabled") === "true") return;
    clearPress();
    pressedEl = t;
    t.classList.add("pm-pressed");
  }, { passive: true, capture: true });
  ["pointerup", "pointercancel", "blur", "dragstart"].forEach((ev) => {
    window.addEventListener(ev, clearPress, { passive: true, capture: true });
  });

  // Shared inline SVG icons (standardized Lucide geometry, zero external deps)
  const SVG_ICONS = {
    spinner: `<svg class="pm-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity="0.28"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>`,
    check: `<svg class="pm-check-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pm-check-path" d="M5 13l4 4L19 7"/></svg>`,
    warn: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
  };

  const PORTAL_ICONS = {
    home: '<path class="pm-fill-target" d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/>',
    search: '<circle class="pm-fill-target" cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    star: '<polygon class="pm-fill-solid" points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    message: '<path class="pm-fill-target" d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    "file-plus": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
    "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    "shopping-cart": '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    moon: '<path class="pm-fill-target" d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
    smartphone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
    "volume-2": '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    "share-2": '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
    "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    printer: '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    "log-out": '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    "map-pin": '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    "check-circle": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    "x-circle": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    "bar-chart": '<line x1="12" x2="12" y1="20" y2="10"/><line x1="18" x2="18" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="16"/>',
    store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    "id-card": '<path d="M16 10h2"/><path d="M16 14h2"/><path d="M6.17 15a3 3 0 0 1 5.66 0"/><circle cx="9" cy="11" r="2"/><rect x="2" y="5" width="20" height="14" rx="2"/>',
    tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
    send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    landmark: '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
    flame: '<path class="pm-fill-target" d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>'
  };

  function icon(name, opts = {}) {
    const inner = PORTAL_ICONS[name];
    if (!inner) return "";
    const szClass = opts.size === "lg" ? "pm-ico-lg" : opts.size === "sm" ? "pm-ico-sm" : opts.size === "md" ? "pm-ico-md" : "";
    const actClass = opts.active ? " is-active" : "";
    const extraClass = opts.className ? " " + opts.className : "";
    return `<svg class="pm-ico ${szClass}${actClass}${extraClass}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  }

  function setBtnIcon(el, name, textHtml, opts = {}) {
    if (!el) return;
    const ico = icon(name, opts);
    if (textHtml !== undefined && textHtml !== null && textHtml !== "") {
      el.innerHTML = `${ico}<span>${textHtml}</span>`;
    } else {
      el.innerHTML = ico;
    }
    if (opts.ariaLabel) el.setAttribute("aria-label", opts.ariaLabel);
    if (opts.title) el.setAttribute("title", opts.title);
  }

  function hydrateIcons(root = document) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-ico]").forEach((el) => {
      const name = el.getAttribute("data-ico");
      if (!name || !PORTAL_ICONS[name]) return;
      const sz = el.getAttribute("data-ico-size") || "";
      const active = el.getAttribute("data-ico-active") === "1";
      el.innerHTML = icon(name, { size: sz, active });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => hydrateIcons(document), { once: true });
  } else {
    hydrateIcons(document);
  }

  // Keyboard-aware visualViewport + scroll-to-focused-input support (avoids double insets)
  const EDITABLE_INPUT_RE = /^(?:text|search|tel|number|email|password|url|date|datetime-local|month|time|week)$/i;
  function isTextInputEl(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") return EDITABLE_INPUT_RE.test(el.type || "text");
    return false;
  }

  const kbState = { open: false, overlayKb: 0, viewportH: window.innerHeight || 0, baselineByOrient: {} };
  function scrollFocusedIntoView(el) {
    if (!el || !el.scrollIntoView) return;
    requestAnimationFrame(() => {
      try {
        el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
      } catch {
        try { el.scrollIntoView(false); } catch {}
      }
    });
  }

  function updateKeyboardViewport() {
    const vv = window.visualViewport;
    const vvh = Math.round(vv ? vv.height : window.innerHeight);
    const vvTop = Math.round(vv ? vv.offsetTop : 0);
    const orient = (window.innerWidth > window.innerHeight) ? "land" : "port";
    kbState.baselineByOrient[orient] = Math.max(kbState.baselineByOrient[orient] || 0, window.innerHeight || vvh, vvh);
    const baseH = kbState.baselineByOrient[orient];
    const overlayKb = Math.max(0, Math.round(window.innerHeight - vvh - vvTop));
    const active = document.activeElement;
    const textFocused = isTextInputEl(active);
    const resizedKb = textFocused && window.matchMedia && window.matchMedia("(pointer: coarse)").matches && (baseH - vvh > 120);
    const isOpen = textFocused && (overlayKb > 110 || resizedKb);

    kbState.open = isOpen;
    kbState.overlayKb = overlayKb;
    kbState.viewportH = vvh;

    const root = document.documentElement;
    root.style.setProperty("--pm-vvh", `${vvh}px`);
    root.style.setProperty("--pm-kb", `${overlayKb}px`);
    root.classList.toggle("pm-kb-open", isOpen);
    if (isOpen && active) scrollFocusedIntoView(active);
  }

  let _kbFocusTimer = 0;
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!isTextInputEl(t)) return;
    clearTimeout(_kbFocusTimer);
    updateKeyboardViewport();
    _kbFocusTimer = setTimeout(() => {
      updateKeyboardViewport();
      scrollFocusedIntoView(t);
    }, 160);
  }, true);
  document.addEventListener("focusout", () => {
    clearTimeout(_kbFocusTimer);
    _kbFocusTimer = setTimeout(updateKeyboardViewport, 120);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const openSheet = [...document.querySelectorAll(".sample-modal-bg.open")].pop();
    if (openSheet) {
      if (openSheet.__pmSheet) openSheet.__pmSheet.close(false);
      else openSheet.classList.remove("open");
      return;
    }
    const ae = document.activeElement;
    if (ae && ae.tagName === "INPUT" && ae.type === "search" && ae.blur) ae.blur();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", updateKeyboardViewport, { passive: true });
    window.visualViewport.addEventListener("scroll", updateKeyboardViewport, { passive: true });
  }
  window.addEventListener("resize", updateKeyboardViewport, { passive: true });
  updateKeyboardViewport();

  // 1. Skeleton handoff with 200ms fast-load suppression + 50ms stagger reveal
  function createSkeletonGate(container, buildSkeletonHtml, delayMs = 200) {
    let shown = false;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || !container) return;
      shown = true;
      container.innerHTML = buildSkeletonHtml();
    }, delayMs);

    return {
      cancel() {
        cancelled = true;
        clearTimeout(timer);
      },
      reveal(renderFn) {
        cancelled = true;
        clearTimeout(timer);
        if (!container) { renderFn(); return; }
        const doSwap = () => {
          renderFn();
          const kids = [...container.children];
          if (!shown || reduced() || !kids.length) return;
          kids.forEach((el, idx) => {
            el.classList.add("pm-enter-card");
            setTimeout(() => el.classList.add("pm-in"), Math.min(idx * 50, 450));
          });
        };
        if (shown && !reduced()) {
          container.style.transition = "opacity 160ms ease";
          container.style.opacity = "0.2";
          setTimeout(() => {
            doSwap();
            container.style.opacity = "1";
            setTimeout(() => { container.style.transition = ""; }, 220);
          }, 120);
        } else {
          doSwap();
        }
      }
    };
  }

  // 2. Sliding pill behind active tab on a ~300ms spring (interruptible across innerHTML rebuilds)
  const GLIDE_LAST_X = new Map();
  function syncTabGlide(barEl, itemSelector, activeClass = "act", variant = "") {
    if (!barEl) return;
    barEl.classList.add("pm-glide-bar");
    if (variant) barEl.classList.add(variant);
    let pill = barEl.querySelector(":scope > .pm-glide-pill");
    const active = barEl.querySelector(`${itemSelector}.${activeClass}`);
    if (!active) {
      if (pill) pill.style.opacity = "0";
      return;
    }
    if (!pill) {
      pill = document.createElement("div");
      pill.className = "pm-glide-pill";
      barEl.insertBefore(pill, barEl.firstChild);
    }
    const actRect = active.getBoundingClientRect();
    if (!actRect.width || !actRect.height) return;
    const targetX = active.offsetLeft;
    const targetY = active.offsetTop;
    const targetW = active.offsetWidth;
    const targetH = active.offsetHeight;
    const barId = barEl.id || barEl.className;
    const key = "glide:" + barId;
    const prevX = GLIDE_LAST_X.has(barId) ? GLIDE_LAST_X.get(barId) : null;
    pill.style.opacity = "1";
    pill.style.width = `${targetW}px`;
    pill.style.height = `${targetH}px`;
    pill.style.top = `${targetY}px`;
    barEl.classList.add("pm-glide-ready");
    if (prevX == null || reduced()) {
      GLIDE_LAST_X.set(barId, targetX);
      pill.style.transform = `translateX(${targetX}px)`;
      return;
    }
    spring({
      key,
      from: prevX,
      to: targetX,
      stiffness: 380,
      damping: 36,
      precision: 0.25,
      onUpdate: (x) => {
        GLIDE_LAST_X.set(barId, x);
        pill.style.transform = `translateX(${x}px)`;
      }
    });
  }

  // Directional content enter so switching tabs never shows a blank flash
  function animatePaneEnter(paneEl, dir = 1) {
    if (!paneEl) return;
    const key = "pane:" + (paneEl.id || "x");
    if (reduced()) {
      paneEl.style.opacity = "0.55";
      requestAnimationFrame(() => {
        paneEl.style.transition = "opacity 160ms ease";
        paneEl.style.opacity = "1";
      });
      return;
    }
    paneEl.classList.add("pm-pane-slide");
    const startX = dir >= 0 ? 18 : -18;
    spring({
      key,
      from: 0,
      to: 1,
      stiffness: 340,
      damping: 34,
      onUpdate: (p) => {
        paneEl.style.opacity = String(0.35 + 0.65 * Math.min(1, p));
        paneEl.style.transform = `translateX(${(1 - p) * startX}px)`;
      },
      onDone: () => {
        paneEl.style.transform = "";
        paneEl.style.opacity = "";
      }
    });
  }

  // 7. Number roll — only changed digits roll, tabular-nums, single aria-live announcement
  const LAST_NUM_MAP = new WeakMap();
  function rollNumber(el, nextText) {
    if (!el) return;
    const next = String(nextText ?? "");
    const prev = LAST_NUM_MAP.get(el);
    LAST_NUM_MAP.set(el, next);

    let live = el.parentElement?.querySelector?.(":scope > .pm-sr-only[data-pm-live]");
    if (!live && el.parentElement) {
      live = document.createElement("span");
      live.className = "pm-sr-only";
      live.setAttribute("aria-live", "polite");
      live.setAttribute("data-pm-live", "1");
      el.parentElement.appendChild(live);
    }
    if (live) live.textContent = next;
    el.setAttribute("aria-hidden", "true");

    if (prev == null || prev === next || reduced()) {
      el.textContent = next;
      el.style.fontVariantNumeric = "tabular-nums";
      return;
    }
    const maxLen = Math.max(prev.length, next.length);
    const pPad = prev.padStart(maxLen, " ");
    const nPad = next.padStart(maxLen, " ");
    const wrap = document.createElement("span");
    wrap.className = "pm-num-roll";
    const tracks = [];
    for (let i = 0; i < maxLen; i++) {
      const a = pPad[i], b = nPad[i];
      if (a === b || (!/\d/.test(a) && !/\d/.test(b))) {
        const s = document.createElement("span");
        s.textContent = b === " " ? "" : b;
        wrap.appendChild(s);
      } else {
        const slot = document.createElement("span");
        slot.className = "pm-digit-slot";
        const track = document.createElement("span");
        track.className = "pm-digit-track";
        const s1 = document.createElement("span");
        s1.textContent = a === " " ? "\u00A0" : a;
        const s2 = document.createElement("span");
        s2.textContent = b === " " ? "\u00A0" : b;
        track.appendChild(s1);
        track.appendChild(s2);
        slot.appendChild(track);
        wrap.appendChild(slot);
        tracks.push({ track, key: "num:" + i + ":" + Math.random() });
      }
    }
    el.innerHTML = "";
    el.appendChild(wrap);
    tracks.forEach((item, idx) => {
      spring({
        from: 0,
        to: 1,
        stiffness: 380,
        damping: 34,
        onUpdate: (p) => {
          item.track.style.transform = `translateY(${-p * 1.2}em)`;
        },
        onDone: () => {
          if (idx === tracks.length - 1) {
            el.textContent = next;
          }
        }
      });
    });
  }

  // 8. Stack recede bottom sheet (drag to dismiss, velocity settle, back button closes)
  function ensureStageWrap() {
    let stage = document.getElementById("pmAppStage");
    if (stage) return stage;
    stage = document.createElement("div");
    stage.id = "pmAppStage";
    stage.className = "pm-app-stage";
    const keepOutside = new Set();
    [...document.body.children].forEach((ch) => {
      if (ch.classList.contains("sample-modal-bg") || ch.tagName === "SCRIPT" || ch.tagName === "STYLE" || ch.classList.contains("portal-bnav") || ch.classList.contains("sticky-jump") || ch.classList.contains("wa-float")) {
        keepOutside.add(ch);
      }
    });
    const toMove = [...document.body.children].filter((ch) => !keepOutside.has(ch));
    document.body.insertBefore(stage, document.body.firstChild);
    toMove.forEach((ch) => stage.appendChild(ch));
    return stage;
  }

  const OPEN_SHEETS = new Set();
  function applyStageProgress(progress) {
    // progress: 0 = open sheet (receded), 1 = closed sheet (normal)
    const p = Math.max(0, Math.min(1, progress));
    const stage = ensureStageWrap();
    if (reduced()) {
      stage.style.transform = "";
      stage.style.borderRadius = "";
      stage.classList.remove("pm-receded");
      return;
    }
    const scale = 0.92 + 0.08 * p;
    const radius = (1 - p) * 18;
    if (p < 0.995) {
      stage.classList.add("pm-receded");
      stage.style.transform = `scale(${scale.toFixed(4)}) translateY(${((1 - p) * 8).toFixed(1)}px)`;
      stage.style.borderRadius = `${radius.toFixed(1)}px`;
    } else {
      stage.classList.remove("pm-receded");
      stage.style.transform = "";
      stage.style.borderRadius = "";
    }
  }

  function enhanceBottomSheet(bgEl, opts = {}) {
    if (!bgEl || bgEl.dataset.pmSheetInit === "1") return null;
    bgEl.dataset.pmSheetInit = "1";
    const card = bgEl.querySelector(".sample-modal-card");
    if (!card) return null;
    bgEl.classList.add("pm-sheet-mode");

    let handle = card.querySelector(".pm-sheet-handle");
    if (!handle) {
      handle = document.createElement("div");
      handle.className = "pm-sheet-handle";
      handle.setAttribute("aria-hidden", "true");
      card.insertBefore(handle, card.firstChild);
    }
    const headerRow = card.children[1];
    if (headerRow) headerRow.classList.add("pm-sheet-drag-zone");

    const sheetKey = "sheet:" + (bgEl.id || Math.random());
    let curP = 1; // 1=closed, 0=open
    let histPushed = false;

    const setVisual = (p) => {
      curP = Math.max(0, Math.min(1.05, p));
      if (reduced()) {
        card.style.transform = "";
        card.style.opacity = String(1 - Math.min(1, curP));
        bgEl.style.background = `rgba(15, 23, 42, ${(0.58 * (1 - Math.min(1, curP))).toFixed(3)})`;
      } else {
        card.style.opacity = "1";
        card.style.transform = `translateY(${(curP * 100).toFixed(2)}%)`;
        bgEl.style.background = `rgba(15, 23, 42, ${(0.58 * (1 - Math.max(0, Math.min(1, curP)))).toFixed(3)})`;
      }
      applyStageProgress(Math.max(0, Math.min(1, curP)));
    };

    const api = {
      open() {
        OPEN_SHEETS.add(bgEl);
        bgEl.classList.add("open");
        if (!histPushed && history.pushState) {
          try { history.pushState({ pmSheet: bgEl.id }, ""); histPushed = true; } catch {}
        }
        spring({
          key: sheetKey,
          from: curP,
          to: 0,
          stiffness: 190,
          damping: 26,
          onUpdate: (x) => setVisual(x)
        });
      },
      close(fromPop = false) {
        OPEN_SHEETS.delete(bgEl);
        spring({
          key: sheetKey,
          from: curP,
          to: 1,
          stiffness: 230,
          damping: 28,
          onUpdate: (x) => setVisual(x),
          onDone: () => {
            bgEl.classList.remove("open");
            card.style.transform = "";
            card.style.opacity = "";
            if (!OPEN_SHEETS.size) applyStageProgress(1);
          }
        });
        if (histPushed && !fromPop && history.state && history.state.pmSheet === bgEl.id) {
          histPushed = false;
          try { history.back(); } catch {}
        } else {
          histPushed = false;
        }
        opts.onClose?.();
      }
    };

    window.addEventListener("popstate", () => {
      if (bgEl.classList.contains("open")) {
        histPushed = false;
        api.close(true);
      }
    });

    // Pointer drag on handle + header row
    let dragging = false, startY = 0, lastY = 0, lastT = 0, vy = 0, cardH = 360;
    const onStart = (e) => {
      if (e.target.closest("button, a, input, select, textarea")) return;
      dragging = true;
      startY = lastY = e.clientY;
      lastT = performance.now();
      vy = 0;
      cardH = Math.max(200, card.getBoundingClientRect().height || 360);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    };
    const onMove = (e) => {
      if (!dragging) return;
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vy = (e.clientY - lastY) / dt; // px/ms
      lastY = e.clientY;
      lastT = now;
      const dy = Math.max(0, e.clientY - startY);
      setVisual(dy / cardH);
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const shouldClose = vy > 0.45 || curP > 0.36;
      if (shouldClose) api.close(false);
      else spring({ key: sheetKey, from: curP, to: 0, velocity: vy * 4, stiffness: 210, damping: 26, onUpdate: (x) => setVisual(x) });
    };
    [handle, headerRow].filter(Boolean).forEach((el) => {
      el.addEventListener("pointerdown", onStart);
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onEnd);
      el.addEventListener("pointercancel", onEnd);
    });

    bgEl.__pmSheet = api;
    return api;
  }

  // 9. Accessible Hold-to-Confirm (1s fill; early release cancels; keyboard/SR gets standard modal confirm)
  function ensureConfirmDialog() {
    let dlg = document.getElementById("pmConfirmModalBg");
    if (dlg) return dlg;
    dlg = document.createElement("div");
    dlg.id = "pmConfirmModalBg";
    dlg.className = "sample-modal-bg";
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-labelledby", "pmConfirmTitle");
    dlg.innerHTML = `<div class="sample-modal-card" style="max-width:360px;">
      <strong id="pmConfirmTitle" style="display:block;font-size:15px;color:var(--brand);margin-bottom:6px;">पुष्टी करा</strong>
      <p id="pmConfirmMsg" style="font-size:13px;color:var(--text-muted);margin:0 0 12px;line-height:1.45;"></p>
      <div style="display:flex;gap:8px;">
        <button type="button" id="pmConfirmCancel" class="wiz-btn-prev" style="flex:1;">रद्द करा</button>
        <button type="button" id="pmConfirmOk" class="wiz-btn-next" style="flex:1;background:var(--fill-success,#15803D);color:#FFF;">होय, पुष्टी करा</button>
      </div>
    </div>`;
    document.body.appendChild(dlg);
    return dlg;
  }

  function showConfirmDialog(title, msg, onYes) {
    const dlg = ensureConfirmDialog();
    dlg.querySelector("#pmConfirmTitle").textContent = title || "पुष्टी करा";
    dlg.querySelector("#pmConfirmMsg").textContent = msg || "ही कृती पुढे न्यायची का?";
    dlg.classList.add("open");
    const okBtn = dlg.querySelector("#pmConfirmOk");
    const cancelBtn = dlg.querySelector("#pmConfirmCancel");
    const close = () => { dlg.classList.remove("open"); okBtn.onclick = null; cancelBtn.onclick = null; };
    cancelBtn.onclick = close;
    okBtn.onclick = () => { close(); onYes?.(); };
    setTimeout(() => cancelBtn.focus(), 40);
  }

  function bindHoldToConfirm(btn, { durationMs = 1000, confirmTitle = "पेमेंट व ऑर्डर पुष्टी", confirmMsg = "पुढे जायचे का? कीबोर्ड/स्क्रीन रीडरसाठी सामान्य पुष्टी.", onConfirm }) {
    if (!btn || btn.dataset.pmHoldInit === "1") return;
    btn.dataset.pmHoldInit = "1";
    btn.classList.add("pm-hold-btn");
    if (!btn.querySelector(".pm-hold-fill")) {
      const fill = document.createElement("span");
      fill.className = "pm-hold-fill";
      fill.setAttribute("aria-hidden", "true");
      const lbl = document.createElement("span");
      lbl.className = "pm-hold-label";
      lbl.innerHTML = btn.innerHTML;
      btn.innerHTML = "";
      btn.appendChild(fill);
      btn.appendChild(lbl);
    }
    const fill = btn.querySelector(".pm-hold-fill");
    let holdRaf = 0, holdStart = 0, holding = false, fired = false, suppressClick = false;
    const resetFill = () => {
      holding = false;
      if (holdRaf) cancelAnimationFrame(holdRaf);
      spring({ key: "hold:" + (btn.id || "b"), from: Number(fill.dataset.p || 0), to: 0, stiffness: 420, damping: 38, onUpdate: (v) => {
        fill.dataset.p = String(v);
        fill.style.transform = `scaleX(${Math.max(0, v).toFixed(4)})`;
      }});
    };
    btn.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (btn.disabled || btn.dataset.pmBusy === "1") return;
      holding = true;
      fired = false;
      suppressClick = true;
      holdStart = performance.now();
      const tick = (now) => {
        if (!holding) return;
        const p = Math.min(1, (now - holdStart) / durationMs);
        fill.dataset.p = String(p);
        fill.style.transform = reduced() ? `scaleX(1)` : `scaleX(${p.toFixed(4)})`;
        if (reduced()) fill.style.opacity = String(0.25 + 0.55 * p);
        if (p >= 1) {
          holding = false;
          fired = true;
          hapticTick(18);
          fill.style.transform = "scaleX(0)";
          fill.dataset.p = "0";
          onConfirm?.();
          return;
        }
        holdRaf = requestAnimationFrame(tick);
      };
      holdRaf = requestAnimationFrame(tick);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => {
      btn.addEventListener(ev, () => {
        if (holding && !fired) resetFill();
        setTimeout(() => { suppressClick = false; }, 40);
      });
    });
    // Quick tap via pointer never confirms; keyboard Enter/Space opens accessible confirm dialog
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled || btn.dataset.pmBusy === "1") return;
      if (suppressClick || e.detail > 0) return;
      showConfirmDialog(confirmTitle, confirmMsg, onConfirm);
    }, true);
  }

  function announceStatus(msg) {
    if (!msg) return;
    let region = document.getElementById("pmLiveStatus");
    if (!region) {
      region = document.createElement("div");
      region.id = "pmLiveStatus";
      region.className = "pm-sr-only";
      region.setAttribute("aria-live", "polite");
      region.setAttribute("role", "status");
      document.body.appendChild(region);
    }
    region.textContent = String(msg);
  }

  // 10. Button to progress (loader -> animated checkmark ONLY on server success; blocks rapid taps, supports AbortController timeout)
  async function runButtonProgress(btn, asyncFn, opts = {}) {
    if (!btn || btn.dataset.pmBusy === "1") return { skipped: true };
    btn.dataset.pmBusy = "1";
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    const lblSpan = btn.querySelector(".pm-hold-label") || btn;
    const origHtml = lblSpan.innerHTML;
    lblSpan.innerHTML = `${SVG_ICONS.spinner}<span>प्रक्रिया सुरू...</span>`;
    announceStatus(opts.pendingText || "प्रक्रिया सुरू आहे, कृपया थांबा...");
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const tId = (ctrl && opts.timeoutMs) ? setTimeout(() => ctrl.abort(new Error("Request timed out")), opts.timeoutMs) : 0;
    try {
      const res = await asyncFn(ctrl ? ctrl.signal : undefined);
      if (tId) clearTimeout(tId);
      if (res && res.ok) {
        lblSpan.innerHTML = `${SVG_ICONS.check}<span>${opts.doneText || "पूर्ण झाले!"}</span>`;
        announceStatus(opts.doneText || "पूर्ण झाले!");
        hapticTick(16);
        setTimeout(() => {
          lblSpan.innerHTML = origHtml;
          btn.disabled = false;
          btn.removeAttribute("aria-busy");
          delete btn.dataset.pmBusy;
        }, 1200);
        return res;
      }
      lblSpan.innerHTML = origHtml;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      delete btn.dataset.pmBusy;
      if (res && res.error) announceStatus(res.error);
      return res;
    } catch (err) {
      if (tId) clearTimeout(tId);
      lblSpan.innerHTML = origHtml;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      delete btn.dataset.pmBusy;
      announceStatus(err?.message || "नेटवर्क त्रुटी");
      throw err;
    }
  }

  async function refreshSignedMediaUrl(meta = {}) {
    const body = { id: meta.id || "", kind: meta.kind || "ready" };
    if (meta.q) body.q = meta.q;
    if (meta.pin) body.pin = meta.pin;
    try {
      if (meta.authClient && typeof meta.authClient.fetchAuthed === "function") {
        const res = await meta.authClient.fetchAuthed("/api/media/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        return res.ok && res.data?.url ? res.data : { ok: false, status: res.status, error: res.data?.error };
      }
      const r = await fetch("/api/media/refresh", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const j = await r.json().catch(() => ({ ok: false }));
      return r.ok && j.ok && j.url ? j : { ok: false, status: r.status, error: j.error };
    } catch {
      return { ok: false, error: "मीडिया लिंक रिफ्रेश होऊ शकली नाही." };
    }
  }

  async function handleSignedMediaClick(ev, anchor, extra = {}) {
    if (!anchor || !anchor.href) return true;
    const id = anchor.dataset?.mediaId || extra.id || "";
    const kind = anchor.dataset?.mediaKind || extra.kind || "ready";
    if (!id) return true;
    if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    const q = anchor.dataset?.mediaQ || extra.q || "";
    const pin = anchor.dataset?.mediaPin || extra.pin || "";
    const tryFetchMedia = async (urlStr) => {
      if (extra.authClient?.fetchAuthed && !urlStr.includes("sig=")) {
        const hdrs = { Authorization: `Bearer ${extra.authClient.getToken?.() || ""}` };
        return fetch(urlStr, { headers: hdrs, credentials: "same-origin" });
      }
      return fetch(urlStr, { credentials: "same-origin" });
    };
    try {
      let res = await tryFetchMedia(anchor.href);
      if (res.status === 401) {
        const ref = await refreshSignedMediaUrl({ id, kind, q, pin, authClient: extra.authClient });
        if (ref.ok && ref.url) {
          anchor.href = ref.url;
          res = await tryFetchMedia(ref.url);
        }
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        announceStatus(err.error || "फाईल डाउनलोड परवानगी किंवा मुदत त्रुटी.");
        if (typeof window.alert === "function") window.alert(err.error || "फाईल लोड होऊ शकली नाही.");
        return false;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = anchor.getAttribute("download") || `${kind}_${id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    } catch {
      announceStatus("मीडिया डाउनलोड त्रुटी.");
    }
    return false;
  }

  function makeWebpThumb(dataUrl, opts = {}) {
    const src = String(dataUrl || "");
    if (!src.startsWith("data:image/") || typeof Image !== "function" || typeof document === "undefined") {
      return Promise.resolve(src);
    }
    const maxW = Math.max(32, Number(opts.maxWidth) || 160);
    const maxH = Math.max(32, Number(opts.maxHeight) || 120);
    const quality = Math.min(0.95, Math.max(0.4, Number(opts.quality) || 0.82));
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const nw = Math.max(1, Number(img.naturalWidth || img.width) || maxW);
          const nh = Math.max(1, Number(img.naturalHeight || img.height) || maxH);
          const scale = Math.min(1, maxW / nw, maxH / nh);
          const tw = Math.max(1, Math.round(nw * scale));
          const th = Math.max(1, Math.round(nh * scale));
          const cv = document.createElement("canvas");
          cv.width = tw;
          cv.height = th;
          const ctx = cv.getContext("2d");
          if (!ctx) return resolve(src);
          ctx.drawImage(img, 0, 0, tw, th);
          const webp = cv.toDataURL("image/webp", quality);
          resolve(webp && webp.startsWith("data:image/webp") ? webp : src);
        } catch {
          resolve(src);
        }
      };
      img.onerror = () => resolve(src);
      img.src = src;
    });
  }

  function handleImgError(img, optsOrMsg = "फोटो लोड झाला नाही") {
    if (!img) return;
    const opts = (optsOrMsg && typeof optsOrMsg === "object") ? optsOrMsg : { fallbackText: String(optsOrMsg || "फोटो लोड झाला नाही") };
    const fallbackText = opts.fallbackText || "फोटो लोड झाला नाही";
    const origSrc = img.dataset.pmOrigSrc || img.getAttribute("src") || "";
    if (!img.dataset.pmOrigSrc && origSrc) img.dataset.pmOrigSrc = origSrc;
    const retries = Number(img.dataset.pmRetryCount || 0);
    const maxRetries = opts.maxRetries != null ? Number(opts.maxRetries) : (/^https?:/i.test(origSrc) ? 1 : 0);

    // Refresh expired signed URL cleanly once if media metadata is bound
    if (img.dataset.mediaId && img.dataset.pmMediaRefreshed !== "1") {
      img.dataset.pmMediaRefreshed = "1";
      refreshSignedMediaUrl({
        id: img.dataset.mediaId,
        kind: img.dataset.mediaKind || "ready",
        q: img.dataset.mediaQ || "",
        pin: img.dataset.mediaPin || "",
        authClient: opts.authClient
      }).then((ref) => {
        if (ref && ref.ok && ref.url && img.isConnected) {
          img.src = ref.url;
          return;
        }
        img.dataset.pmRetryCount = String(maxRetries);
        handleImgError(img, opts);
      });
      return;
    }

    if (retries < maxRetries && origSrc && /^https?:/i.test(origSrc)) {
      img.dataset.pmRetryCount = String(retries + 1);
      const sep = origSrc.includes("?") ? "&" : "?";
      setTimeout(() => {
        if (img.isConnected) img.src = `${origSrc}${sep}_pmr=${retries + 1}`;
      }, 250 * (retries + 1));
      return;
    }

    if (img.dataset.pmErrHandled === "1") return;
    img.dataset.pmErrHandled = "1";
    img.onerror = null;

    // Terminal fallback: preserve aspect ratio, explicit dimensions & >=44x44 touch retry target
    const box = document.createElement("div");
    const keepClasses = Array.from(img.classList || []).filter((c) => c === "slot-thumb" || c.startsWith("pm-img-"));
    box.className = ["pm-img-err", ...keepClasses].join(" ");
    const wAttr = img.getAttribute("width");
    const hAttr = img.getAttribute("height");
    if (wAttr && !box.classList.contains("pm-img-card")) box.style.width = `${Math.max(60, Number(wAttr) || 60)}px`;
    if (hAttr && !box.classList.contains("pm-img-card")) box.style.height = `${Math.max(45, Number(hAttr) || 45)}px`;
    if (img.style.maxHeight) box.style.maxHeight = img.style.maxHeight;
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", img.getAttribute("alt") || fallbackText);

    const isCompactThumb = keepClasses.includes("slot-thumb");
    if (isCompactThumb) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pm-img-retry-btn";
      btn.style.width = "100%";
      btn.style.height = "100%";
      btn.style.minWidth = "44px";
      btn.style.minHeight = "44px";
      btn.setAttribute("aria-label", `${img.getAttribute("alt") || "फोटो"}: ${fallbackText} — पुन्हा लोड करा`);
      btn.textContent = "↻";
      btn.onclick = () => {
        if (!origSrc) return;
        const fresh = img.cloneNode(true);
        fresh.dataset.pmErrHandled = "0";
        fresh.dataset.pmRetryCount = String(maxRetries);
        fresh.onerror = () => handleImgError(fresh, opts);
        fresh.src = origSrc;
        box.replaceWith(fresh);
      };
      box.appendChild(btn);
    } else {
      const msgSpan = document.createElement("span");
      msgSpan.textContent = fallbackText;
      box.appendChild(msgSpan);
      if (origSrc && /^https?:/i.test(origSrc)) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "pm-img-retry-btn";
        retryBtn.textContent = "पुन्हा प्रयत्न करा";
        retryBtn.setAttribute("aria-label", `${fallbackText} — पुन्हा लोड करा`);
        retryBtn.onclick = () => {
          const fresh = img.cloneNode(true);
          fresh.dataset.pmErrHandled = "0";
          fresh.dataset.pmRetryCount = "0";
          fresh.dataset.pmMediaRefreshed = "0";
          fresh.onerror = () => handleImgError(fresh, opts);
          fresh.src = origSrc;
          box.replaceWith(fresh);
        };
        box.appendChild(retryBtn);
      }
    }
    img.replaceWith(box);
  }

  // 4. Shared element / View Transitions wrapper with safe fallback
  function withViewTransition(fn) {
    if (typeof document.startViewTransition === "function" && !reduced()) {
      try {
        return document.startViewTransition(() => fn());
      } catch {}
    }
    fn();
    return null;
  }

  // Unified Connectivity, Request Cancellation, Deduplication & Reconnect Coordinator
  function createNetworkCoordinator(opts = {}) {
    const healthUrl = opts.healthUrl || "/api/health";
    const inFlightDedupe = new Map();
    const cancelControllers = new Map();
    const listeners = new Set();
    const reconnectHooks = new Set();
    const pollers = new Set();
    const DEADLINES = Object.freeze({
      health: 4500,
      lookup: 6000,
      read: 10000,
      mutate: 15000,
      upload: 35000,
      job: 20000
    });
    let probeTimer = 0, probeBusy = false, destroyed = false, lastProbeAt = 0, autoProbeCount = 0;
    const MIN_PROBE_INTERVAL_MS = 5000;
    const MAX_AUTO_PROBES = 5;
    const diagLogs = [];
    const metricsMap = new Map();
    const sanitizePath = (rawUrl) => {
      try {
        const u = new URL(String(rawUrl || ""), "http://local.invalid");
        return u.pathname;
      } catch {
        return String(rawUrl || "").split("?")[0].slice(0, 80);
      }
    };
    const pushDiag = (kind, code, rawUrl) => {
      diagLogs.unshift({
        ts: Date.now(),
        kind: String(kind || "unknown"),
        code: Number(code) || 0,
        path: sanitizePath(rawUrl)
      });
      if (diagLogs.length > 20) diagLogs.length = 20;
    };
    const recordMetric = (rawUrl, deadlineKey, ms, outcome) => {
      const cleanPath = sanitizePath(rawUrl);
      const mKey = `${deadlineKey || "read"}:${cleanPath}`;
      const row = metricsMap.get(mKey) || { path: cleanPath, deadlineKey: deadlineKey || "read", count: 0, timeouts: 0, cancels: 0, serverErrs: 0, rateLimits: 0, lastMs: 0, totalMs: 0, maxMs: 0 };
      const dur = Math.max(0, Math.round(Number(ms) || 0));
      row.count++;
      row.lastMs = dur;
      row.totalMs += dur;
      row.avgMs = Math.round(row.totalMs / row.count);
      if (dur > row.maxMs) row.maxMs = dur;
      if (outcome === "timeout") row.timeouts++;
      else if (outcome === "cancelled") row.cancels++;
      else if (outcome === "server_error") row.serverErrs++;
      else if (outcome === "rate_limit") row.rateLimits++;
      metricsMap.set(mKey, row);
      if (metricsMap.size > 40) {
        const firstKey = metricsMap.keys().next().value;
        if (firstKey) metricsMap.delete(firstKey);
      }
    };
    const parseRetryAfterMs = (res) => {
      try {
        const raw = res?.headers?.get?.("Retry-After");
        if (!raw) return 0;
        const sec = Number(raw);
        if (Number.isFinite(sec) && sec >= 0) return Math.min(60000, Math.max(400, Math.round(sec * 1000)));
        const dt = Date.parse(raw);
        if (Number.isFinite(dt)) return Math.min(60000, Math.max(400, dt - Date.now()));
      } catch {}
      return 0;
    };
    const conn = typeof navigator !== "undefined" ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection || null) : null;
    const isDataSaverPref = () => {
      try { return localStorage.getItem("parth_data_saver_v1") === "1"; } catch { return false; }
    };
    const isConstrained = () => {
      if (isDataSaverPref()) return true;
      if (conn) {
        if (conn.saveData) return true;
        if (/^(?:slow-2g|2g)$/i.test(String(conn.effectiveType || ""))) return true;
      }
      return false;
    };
    const state = {
      status: (typeof navigator !== "undefined" && navigator.onLine === false) ? "offline" : "online",
      hintOnline: (typeof navigator !== "undefined") ? (navigator.onLine !== false) : true,
      validated: (typeof navigator !== "undefined") ? (navigator.onLine !== false) : true,
      captivePortal: false,
      failureKind: "",
      apiReachable: true,
      constrained: isConstrained(),
      lastOkAt: 0,
      failCount: 0,
      hidden: (typeof document !== "undefined") ? !!document.hidden : false
    };

    let retryHandler = null;
    const ensureBanner = () => {
      if (destroyed || typeof document === "undefined" || !document.body) return null;
      let b = document.getElementById("pmNetBanner");
      if (!b) {
        b = document.createElement("div");
        b.id = "pmNetBanner";
        b.className = "pm-net-banner hid";
        b.setAttribute("role", "status");
        b.setAttribute("aria-live", "polite");
        b.innerHTML = `<span class="pm-net-msg"></span><span class="pm-net-actions"><button type="button" class="pm-net-retry">पुन्हा तपासा</button><button type="button" class="pm-net-retry pm-net-settings hid">नेटवर्क सेटिंग्ज</button></span>`;
        b.querySelector(".pm-net-retry")?.addEventListener("click", () => {
          autoProbeCount = 0;
          if (retryHandler) { try { retryHandler(); } catch {} }
          else probeHealth(true);
        });
        b.querySelector(".pm-net-settings")?.addEventListener("click", () => {
          try { window.AndroidApp?.openNetworkSettings?.(); } catch {}
        });
        document.body.insertBefore(b, document.body.firstChild);
      }
      return b;
    };

    const renderBanner = () => {
      const b = ensureBanner();
      if (!b) return;
      b.setAttribute("data-state", state.status);
      const msgEl = b.querySelector(".pm-net-msg");
      const btn = b.querySelector(".pm-net-retry");
      const setBtn = b.querySelector(".pm-net-settings");
      if (state.status === "online") {
        b.classList.add("hid");
        return;
      }
      b.classList.remove("hid");
      if (msgEl) {
        if (state.status === "offline") {
          msgEl.textContent = "डिव्हाइस ऑफलाइन आहे — भरलेली माहिती व मसुदे सुरक्षित आहेत. Wi-Fi किंवा मोबाइल डेटा तपासा.";
        } else if (state.status === "captive_portal") {
          msgEl.textContent = "Wi-Fi साइन-इन (Captive Portal) आवश्यक असू शकते किंवा नेटवर्क बदला — मसुदे सुरक्षित आहेत.";
        } else if (state.status === "auth_error") {
          msgEl.textContent = "प्रवेश पडताळणी (PIN/Authentication) अयशस्वी झाली — कृपया योग्य पिन तपासा.";
        } else if (state.status === "service_unavailable") {
          msgEl.textContent = "डिव्हाइस नेटवर्कशी जोडलेले असू शकते, पण सेवा सध्या प्रतिसाद देत नाही — काही वेळाने पुन्हा तपासा किंवा नेटवर्क बदला.";
        } else if (state.status === "reconnecting") {
          msgEl.textContent = "सर्व्हर उपलब्धता तपासत आहे...";
        } else {
          msgEl.textContent = "सेवा तात्पुरती उपलब्ध नाही — कृपया पुन्हा तपासा किंवा नेटवर्क बदला.";
        }
      }
      if (btn) btn.disabled = state.status === "reconnecting";
      if (setBtn) {
        const showSettings = !!(window.AndroidApp?.openNetworkSettings) && (state.status === "offline" || state.status === "captive_portal" || state.status === "service_unavailable" || state.status === "degraded");
        setBtn.classList.toggle("hid", !showSettings);
      }
    };

    const emit = () => {
      renderBanner();
      const snap = { ...state };
      listeners.forEach((fn) => { try { fn(snap); } catch {} });
    };

    const setStatus = (next) => {
      if (destroyed || state.status === next) return;
      const wasDown = state.status !== "online";
      state.status = next;
      emit();
      if (wasDown && next === "online") {
        reconnectHooks.forEach((fn) => { try { fn(); } catch {} });
      }
    };

    const backoffDelay = (attempt, baseMs = 1200, maxMs = 30000) => {
      const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
      return Math.round(exp + Math.random() * Math.min(1000, exp * 0.25));
    };

    const probeHealth = async (manual = false) => {
      if (destroyed || probeBusy) return state.apiReachable;
      const now = Date.now();
      if (!manual && (now - lastProbeAt) < MIN_PROBE_INTERVAL_MS) return state.apiReachable;
      if (!manual && autoProbeCount >= MAX_AUTO_PROBES) return false;
      if (!state.hintOnline && !manual) {
        state.failureKind = "offline";
        setStatus("offline");
        return false;
      }
      if (state.captivePortal && !manual) {
        state.failureKind = "captive_portal";
        setStatus("captive_portal");
        return false;
      }
      probeBusy = true;
      lastProbeAt = now;
      if (!manual) autoProbeCount++;
      setStatus("reconnecting");
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 5000) : 0;
      try {
        const res = await fetch(healthUrl, { method: "HEAD", cache: "no-store", redirect: "manual", signal: ctrl ? ctrl.signal : undefined });
        if (tid) clearTimeout(tid);
        if (res && (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400))) {
          state.apiReachable = false;
          state.captivePortal = true;
          state.failureKind = "captive_portal";
          pushDiag("captive_portal", res.status || 302, healthUrl);
          setStatus("captive_portal");
          return false;
        }
        if (res && res.ok) {
          state.apiReachable = true;
          state.validated = true;
          state.captivePortal = false;
          state.failureKind = "";
          state.failCount = 0;
          autoProbeCount = 0;
          state.lastOkAt = Date.now();
          setStatus("online");
          return true;
        }
        throw Object.assign(new Error("HTTP " + (res?.status || 0)), { status: res?.status || 0 });
      } catch (err) {
        if (tid) clearTimeout(tid);
        state.apiReachable = false;
        state.failCount++;
        const st = Number(err?.status || 0);
        const kind = !state.hintOnline ? "offline" : (state.captivePortal ? "captive_portal" : (st >= 500 ? "service_unavailable" : "service_unavailable"));
        state.failureKind = kind;
        pushDiag(kind, st, healthUrl);
        setStatus(!state.hintOnline ? "offline" : (state.captivePortal ? "captive_portal" : (manual || state.failCount >= 3 ? "degraded" : "service_unavailable")));
        clearTimeout(probeTimer);
        if (!manual && !state.hidden && state.hintOnline && !state.captivePortal && !destroyed && autoProbeCount < MAX_AUTO_PROBES) {
          probeTimer = setTimeout(() => { probeTimer = 0; probeHealth(false); }, backoffDelay(Math.min(5, state.failCount), 5000, 45000));
        }
        return false;
      } finally {
        probeBusy = false;
      }
    };

    async function netFetch(url, options = {}) {
      if (destroyed) throw new Error("Coordinator destroyed");
      const method = String(options.method || "GET").toUpperCase();
      const cancelKey = options.cancelKey || "";
      const dedupeKey = options.dedupeKey || "";
      const deadlineKey = options.deadlineKey || (method === "GET" || method === "HEAD" ? "read" : "mutate");
      const isSafeRead = method === "GET" || method === "HEAD";
      const retries = typeof options.retries === "number"
        ? (isSafeRead || options.idempotencyKey ? options.retries : 0)
        : (isSafeRead ? 2 : (options.idempotencyKey ? 1 : 0));
      const timeoutMs = Number(options.timeoutMs) || DEADLINES[deadlineKey] || DEADLINES.read;

      if (dedupeKey && inFlightDedupe.has(dedupeKey)) {
        return inFlightDedupe.get(dedupeKey);
      }

      const abortErr = (msg = "Aborted") => (typeof DOMException === "function"
        ? new DOMException(msg, "AbortError")
        : Object.assign(new Error(msg), { name: "AbortError" }));
      const timeoutErr = (ms) => Object.assign(new Error("Request timeout after " + ms + "ms"), { name: "TimeoutError", isTimeout: true, kind: "timeout" });

      if (cancelKey && cancelControllers.has(cancelKey)) {
        try { cancelControllers.get(cancelKey).abort(abortErr("Superseded by newer request")); } catch {}
        cancelControllers.delete(cancelKey);
      }

      const runAttempt = async () => {
        let lastErr = null;
        for (let attempt = 0; attempt <= retries; attempt++) {
          const t0 = Date.now();
          let timedOut = false;
          const ctrl = typeof AbortController === "function" ? new AbortController() : null;
          if (cancelKey && ctrl) cancelControllers.set(cancelKey, ctrl);
          const parentSig = options.signal;
          const onParentAbort = () => { try { ctrl?.abort(parentSig.reason || abortErr("Cancelled")); } catch {} };
          if (parentSig && ctrl) {
            if (parentSig.aborted) ctrl.abort(parentSig.reason || abortErr("Cancelled"));
            else parentSig.addEventListener("abort", onParentAbort, { once: true });
          }
          const tId = ctrl ? setTimeout(() => { timedOut = true; ctrl.abort(timeoutErr(timeoutMs)); }, timeoutMs) : 0;
          try {
            const fetchOpts = { ...options };
            delete fetchOpts.cancelKey; delete fetchOpts.dedupeKey; delete fetchOpts.retries; delete fetchOpts.timeoutMs; delete fetchOpts.deadlineKey; delete fetchOpts.idempotencyKey;
            if (options.idempotencyKey) {
              fetchOpts.headers = { ...(fetchOpts.headers || {}), "X-Idempotency-Key": options.idempotencyKey };
            }
            if (ctrl) fetchOpts.signal = ctrl.signal;
            const res = await fetch(url, fetchOpts);
            if (tId) clearTimeout(tId);
            if (parentSig) parentSig.removeEventListener("abort", onParentAbort);
            const dur = Date.now() - t0;
            const retryAfterMs = parseRetryAfterMs(res);
            const canRetryStatus = res && (res.status >= 500 || res.status === 408 || res.status === 429);
            if (res && res.status === 429) {
              recordMetric(url, deadlineKey, dur, "rate_limit");
              pushDiag("rate_limit", 429, url);
            } else if (res && res.status >= 500) {
              recordMetric(url, deadlineKey, dur, "server_error");
            } else {
              recordMetric(url, deadlineKey, dur, "ok");
            }
            if (canRetryStatus && attempt < retries && !destroyed && (isSafeRead || options.idempotencyKey)) {
              const wait = Math.max(backoffDelay(attempt, 450, 5000), retryAfterMs);
              await new Promise((r) => setTimeout(r, wait));
              continue;
            }
            if (res && (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400))) {
              state.apiReachable = false;
              state.captivePortal = true;
              state.failureKind = "captive_portal";
              pushDiag("captive_portal", res.status || 302, url);
              setStatus("captive_portal");
            } else if (res && (res.status === 401 || res.status === 403)) {
              state.apiReachable = true;
              state.failureKind = "auth_error";
              pushDiag("auth_error", res.status, url);
              if (options.reportAuthError !== false) setStatus("auth_error");
            } else if (!res || res.status < 500) {
              state.apiReachable = true;
              state.validated = true;
              state.captivePortal = false;
              state.failureKind = "";
              state.failCount = 0;
              autoProbeCount = 0;
              state.lastOkAt = Date.now();
              if (state.status !== "online") setStatus("online");
            } else {
              state.apiReachable = false;
              state.failCount++;
              state.failureKind = "service_unavailable";
              pushDiag("service_unavailable", res.status, url);
              if (state.status === "online") setStatus(state.hintOnline ? "service_unavailable" : "offline");
            }
            return res;
          } catch (err) {
            if (tId) clearTimeout(tId);
            if (parentSig) parentSig.removeEventListener("abort", onParentAbort);
            const dur = Date.now() - t0;
            if (timedOut) {
              const te = timeoutErr(timeoutMs);
              lastErr = te;
              recordMetric(url, deadlineKey, dur, "timeout");
              pushDiag("timeout", 0, url);
              if (attempt < retries && !destroyed && (isSafeRead || options.idempotencyKey)) {
                await new Promise((r) => setTimeout(r, backoffDelay(attempt, 450, 5000)));
                continue;
              }
              break;
            }
            lastErr = err;
            const isSuperseded = err && (err.name === "AbortError" || err.isCancel) && cancelKey && cancelControllers.get(cancelKey) !== ctrl;
            if (isSuperseded || (parentSig && parentSig.aborted)) {
              recordMetric(url, deadlineKey, dur, "cancelled");
              const ce = abortErr("Cancelled");
              ce.isCancel = true; ce.kind = "cancelled";
              throw ce;
            }
            recordMetric(url, deadlineKey, dur, "transport_error");
            if (attempt < retries && !destroyed && (isSafeRead || options.idempotencyKey)) {
              await new Promise((r) => setTimeout(r, backoffDelay(attempt, 450, 5000)));
              continue;
            }
          } finally {
            if (cancelKey && cancelControllers.get(cancelKey) === ctrl) cancelControllers.delete(cancelKey);
          }
        }
        state.apiReachable = false;
        state.failCount++;
        const fKind = !state.hintOnline ? "offline" : (state.captivePortal ? "captive_portal" : (lastErr?.isTimeout ? "timeout" : "service_unavailable"));
        state.failureKind = fKind;
        pushDiag(fKind, 0, url);
        if (state.status === "online") setStatus(fKind === "offline" ? "offline" : (fKind === "captive_portal" ? "captive_portal" : "service_unavailable"));
        if (!probeTimer && state.hintOnline && !state.captivePortal && !state.hidden && !destroyed && autoProbeCount < MAX_AUTO_PROBES) {
          probeTimer = setTimeout(() => { probeTimer = 0; probeHealth(false); }, backoffDelay(Math.min(4, state.failCount), 5000, 45000));
        }
        throw lastErr;
      };

      const p = runAttempt().finally(() => { if (dedupeKey) inFlightDedupe.delete(dedupeKey); });
      if (dedupeKey) inFlightDedupe.set(dedupeKey, p);
      return p;
    }

    // Measurable byte-progress JSON upload with timeout & explicit cancellation (no fake progress)
    function uploadJson(url, payload, opts = {}) {
      const timeoutMs = Number(opts.timeoutMs) || DEADLINES[opts.deadlineKey || "upload"] || DEADLINES.upload;
      const bodyStr = JSON.stringify(payload || {});
      if (typeof XMLHttpRequest !== "function") {
        return netFetch(url, {
          method: "POST",
          deadlineKey: opts.deadlineKey || "upload",
          timeoutMs,
          signal: opts.signal,
          idempotencyKey: opts.idempotencyKey,
          retries: 0,
          headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
          body: bodyStr
        }).then((r) => r.json());
      }
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const t0 = Date.now();
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          try { xhr.abort(); } catch {}
          recordMetric(url, "upload", Date.now() - t0, "cancelled");
          reject(Object.assign(new Error("Upload cancelled"), { name: "AbortError", isCancel: true, kind: "cancelled" }));
        };
        if (opts.signal) {
          if (opts.signal.aborted) return onAbort();
          opts.signal.addEventListener("abort", onAbort, { once: true });
        }
        xhr.open("POST", url, true);
        xhr.timeout = timeoutMs;
        xhr.setRequestHeader("Content-Type", "application/json");
        if (opts.idempotencyKey) xhr.setRequestHeader("X-Idempotency-Key", opts.idempotencyKey);
        if (opts.headers) {
          Object.entries(opts.headers).forEach(([k, v]) => { if (v != null) xhr.setRequestHeader(k, String(v)); });
        }
        if (xhr.upload && typeof opts.onProgress === "function") {
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              opts.onProgress({ loaded: ev.loaded, total: ev.total, pct: Math.min(99, Math.round((ev.loaded / ev.total) * 100)) });
            }
          };
        }
        xhr.onload = () => {
          if (settled) return;
          settled = true;
          if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
          const dur = Date.now() - t0;
          if (xhr.status >= 500) recordMetric(url, "upload", dur, "server_error");
          else recordMetric(url, "upload", dur, "ok");
          if (typeof opts.onProgress === "function") opts.onProgress({ loaded: 1, total: 1, pct: 100 });
          let parsed = { ok: false };
          try { parsed = JSON.parse(xhr.responseText || "{}"); } catch {}
          if (xhr.status >= 200 && xhr.status < 300) {
            state.apiReachable = true;
            if (state.status !== "online") setStatus("online");
            resolve(parsed);
          } else {
            parsed._status = xhr.status;
            if (!parsed.error) parsed.error = `सर्व्हर त्रुटी (${xhr.status})`;
            resolve(parsed);
          }
        };
        xhr.ontimeout = () => {
          if (settled) return;
          settled = true;
          if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
          recordMetric(url, "upload", Date.now() - t0, "timeout");
          pushDiag("timeout", 0, url);
          reject(Object.assign(new Error("Upload timeout after " + timeoutMs + "ms"), { name: "TimeoutError", isTimeout: true, kind: "timeout" }));
        };
        xhr.onerror = () => {
          if (settled) return;
          settled = true;
          if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
          recordMetric(url, "upload", Date.now() - t0, "transport_error");
          pushDiag(state.hintOnline ? "service_unavailable" : "offline", 0, url);
          reject(Object.assign(new Error("Network upload error"), { kind: state.hintOnline ? "service_unavailable" : "offline" }));
        };
        xhr.send(bodyStr);
      });
    }

    function createPoller(taskFn, cfg = {}) {
      const baseMs = Number(cfg.baseMs) || 15000;
      const maxMs = Number(cfg.maxMs) || 120000;
      const jitterMs = Number(cfg.jitterMs) || 2000;
      let tid = 0, streak = 0, running = false, stopped = false;

      const scheduleNext = (delayOverride) => {
        clearTimeout(tid);
        if (stopped || destroyed || state.hidden || !state.hintOnline || state.status === "auth_error" || state.status === "captive_portal") return;
        const mult = isConstrained() ? 2.2 : 1;
        const baseWait = delayOverride != null
          ? delayOverride
          : Math.round((streak === 0 ? baseMs : Math.min(maxMs, baseMs * Math.pow(2, Math.min(4, streak)))) * mult);
        const wait = Math.round(baseWait + Math.random() * jitterMs);
        tid = setTimeout(tick, wait);
      };

      const tick = async () => {
        if (stopped || destroyed || running || state.hidden || !state.hintOnline || state.status === "auth_error" || state.status === "captive_portal") return;
        running = true;
        try {
          const ok = await taskFn();
          if (ok === "stop") { stopped = true; return; }
          streak = ok === false ? streak + 1 : 0;
        } catch {
          streak++;
        } finally {
          running = false;
          scheduleNext();
        }
      };

      const onVisOrNet = () => {
        if (stopped || destroyed) return;
        if (!state.hidden && state.hintOnline && state.status !== "auth_error" && state.status !== "captive_portal") scheduleNext(350);
        else clearTimeout(tid);
      };
      listeners.add(onVisOrNet);
      const stop = () => {
        stopped = true;
        clearTimeout(tid);
        listeners.delete(onVisOrNet);
        pollers.delete(ctrlApi);
      };
      const start = () => { stopped = false; scheduleNext(50); };
      const ctrlApi = { start, trigger: () => scheduleNext(50), triggerSoon: (ms = 50) => scheduleNext(ms), stop };
      pollers.add(ctrlApi);
      if (cfg.autoStart !== false) scheduleNext(cfg.immediate ? 50 : baseMs);
      return ctrlApi;
    }

    let hintDebounce = 0;
    const onOnline = () => {
      state.hintOnline = true;
      autoProbeCount = 0;
      clearTimeout(hintDebounce);
      hintDebounce = setTimeout(() => { probeHealth(false); }, 600);
    };
    const onOffline = () => {
      state.hintOnline = false;
      state.validated = false;
      state.captivePortal = false;
      state.apiReachable = false;
      state.failureKind = "offline";
      clearTimeout(hintDebounce);
      clearTimeout(probeTimer);
      probeTimer = 0;
      setStatus("offline");
    };
    const onVisibility = () => {
      state.hidden = !!document.hidden;
      emit();
      if (!state.hidden && state.hintOnline && state.status !== "online" && state.status !== "auth_error") {
        autoProbeCount = Math.min(autoProbeCount, 2);
        clearTimeout(hintDebounce);
        hintDebounce = setTimeout(() => probeHealth(false), 450);
      }
    };
    const onNativeHint = (payload) => {
      if (payload && typeof payload === "object") {
        state.hintOnline = !!payload.online;
        state.validated = payload.validated !== false;
        state.captivePortal = !!payload.captivePortal;
        if (payload.metered != null || payload.restrictedBackground != null) {
          state.constrained = !!(isConstrained() || payload.restrictedBackground || payload.metered);
        }
        if (!state.hintOnline) return onOffline();
        if (state.captivePortal) {
          state.failureKind = "captive_portal";
          return setStatus("captive_portal");
        }
        return onOnline();
      }
      payload ? onOnline() : onOffline();
    };

    const onConnChange = () => {
      state.constrained = isConstrained();
      emit();
    };
    const setDataSaver = (on) => {
      try {
        if (on) localStorage.setItem("parth_data_saver_v1", "1");
        else localStorage.removeItem("parth_data_saver_v1");
      } catch {}
      state.constrained = isConstrained();
      emit();
    };

    if (typeof window !== "undefined") {
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      window.__onNativeNetworkHint = onNativeHint;
    }
    if (conn && typeof conn.addEventListener === "function") {
      conn.addEventListener("change", onConnChange);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }

    const destroy = () => {
      destroyed = true;
      clearTimeout(probeTimer);
      clearTimeout(hintDebounce);
      pollers.forEach((p) => { try { p.stop(); } catch {} });
      cancelControllers.forEach((c) => { try { c.abort(); } catch {} });
      cancelControllers.clear();
      inFlightDedupe.clear();
      listeners.clear();
      reconnectHooks.clear();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        if (window.__onNativeNetworkHint === onNativeHint) delete window.__onNativeNetworkHint;
      }
      if (conn && typeof conn.removeEventListener === "function") {
        conn.removeEventListener("change", onConnChange);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", destroy, { once: true });
    }

    return {
      fetch: netFetch,
      uploadJson,
      deadlines: DEADLINES,
      createPoller,
      probeHealth,
      isConstrained: () => isConstrained(),
      setDataSaver,
      getDiagnostics: () => diagLogs.slice(),
      getMetrics: () => Array.from(metricsMap.values()),
      setRetryHandler: (fn) => { retryHandler = fn; },
      onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
      onReconnect: (fn) => { reconnectHooks.add(fn); return () => reconnectHooks.delete(fn); },
      getState: () => ({ ...state, constrained: isConstrained(), destroyed }),
      destroy
    };
  }

  // Account-Scoped Cache with Explicit Freshness, Stale Marking & Secret Stripping
  const SECRET_KEY_RE = /(?:secret|token|pin|otp|password|signature|razorpayKeySecret|payProofUrl|dataUrl|aadhaar|attachments)/i;
  function sanitizeCacheValue(val, depth = 0) {
    if (depth > 4 || val == null) return val;
    if (typeof val !== "object") return val;
    if (Array.isArray(val)) return val.map((x) => sanitizeCacheValue(x, depth + 1));
    const out = {};
    for (const k of Object.keys(val)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = sanitizeCacheValue(val[k], depth + 1);
    }
    return out;
  }
  const cacheApi = {
    version: 2,
    buildKey(scope, key) {
      const origin = typeof location !== "undefined" ? String(location.origin || "local") : "local";
      const s = String(scope || "public").replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 48);
      if (key === null) return `parth_sc_v2::${origin}::${s}::`;
      const k = String(key || "item").replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 48);
      return `parth_sc_v2::${origin}::${s}::${k}`;
    },
    set(scope, key, data, opts = {}) {
      try {
        const freshMs = Number(opts.freshMs) || 600000;
        const maxStaleMs = Number(opts.maxStaleMs) || 86400000;
        const entry = {
          v: this.version,
          scope: String(scope || "public"),
          ts: Date.now(),
          freshUntil: Date.now() + freshMs,
          expiresAt: Date.now() + maxStaleMs,
          data: sanitizeCacheValue(data)
        };
        localStorage.setItem(this.buildKey(scope, key), JSON.stringify(entry));
        return true;
      } catch {
        return false;
      }
    },
    get(scope, key) {
      try {
        const fullKey = this.buildKey(scope, key);
        const raw = localStorage.getItem(fullKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.v !== this.version || parsed.scope !== String(scope || "public")) {
          localStorage.removeItem(fullKey);
          return null;
        }
        const now = Date.now();
        if (parsed.expiresAt && now > Number(parsed.expiresAt)) {
          localStorage.removeItem(fullKey);
          return null;
        }
        const ageMs = Math.max(0, now - (Number(parsed.ts) || 0));
        return {
          data: parsed.data,
          ts: Number(parsed.ts) || 0,
          ageMs,
          stale: !parsed.freshUntil || now > Number(parsed.freshUntil)
        };
      } catch {
        return null;
      }
    },
    invalidate(scope, key) {
      try {
        if (key) {
          localStorage.removeItem(this.buildKey(scope, key));
          return;
        }
        const prefix = this.buildKey(scope, null);
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith(prefix)) localStorage.removeItem(k);
        }
      } catch {}
    }
  };

  // Shared Auth SDK (in-memory access tokens, HttpOnly refresh cookie rotation, coalesced refresh, 401 vs 403)
  function createAuthClient(cfg = {}) {
    const role = String(cfg.role || "user");
    const refreshUrl = String(cfg.refreshUrl || "");
    const logoutUrl = String(cfg.logoutUrl || "");
    let accessToken = "";
    let tokenExp = 0;
    let subject = "";
    let hadSession = false;
    let refreshPromise = null;
    let sessionLostCb = typeof cfg.onSessionLost === "function" ? cfg.onSessionLost : null;

    function clearMemory() {
      accessToken = "";
      tokenExp = 0;
      subject = "";
    }
    function setSession(data) {
      if (data && data.accessToken) {
        accessToken = String(data.accessToken);
        subject = String(data.subject || subject || role);
        hadSession = true;
        const ttlMs = Number(data.expiresIn || 0) > 0 ? Number(data.expiresIn) * 1000 : 15 * 60 * 1000;
        tokenExp = Date.now() + ttlMs;
      }
    }
    async function refresh() {
      if (!refreshUrl) return null;
      if (refreshPromise) return refreshPromise;
      refreshPromise = (async () => {
        try {
          const r = await fetch(refreshUrl, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: "{}"
          });
          const j = await r.json().catch(() => null);
          if (!r.ok || !j || !j.ok || !j.accessToken) {
            const wasAuthed = hadSession;
            clearMemory();
            hadSession = false;
            if (wasAuthed && sessionLostCb) { try { sessionLostCb({ expired: true, code: j?.code || "UNAUTHENTICATED" }); } catch {} }
            return null;
          }
          const prevSub = subject;
          setSession(j);
          return { ...j, sameSubject: !prevSub || prevSub === String(j.subject || role) };
        } catch {
          return null;
        } finally {
          refreshPromise = null;
        }
      })();
      return refreshPromise;
    }
    async function ensureFreshToken() {
      if (accessToken && (!tokenExp || Date.now() < tokenExp - 15000)) return accessToken;
      const ref = await refresh();
      return ref ? ref.accessToken : "";
    }
    async function fetchAuthed(url, options = {}) {
      const method = String(options.method || "GET").toUpperCase();
      const isSafeMethod = method === "GET" || method === "HEAD";
      const useToken = await ensureFreshToken();
      if (!useToken && !options.allowUnauthed) {
        return { ok: false, status: 401, authExpired: true, forbidden: false, data: { ok: false, code: "UNAUTHENTICATED", error: "कृपया पुन्हा लॉगिन करा." } };
      }
      const makeCall = async (tok) => {
        const hdrs = { ...(options.headers || {}) };
        if (tok) hdrs.Authorization = `Bearer ${tok}`;
        const init = {
          ...options,
          method,
          credentials: "same-origin",
          headers: hdrs
        };
        delete init.allowUnauthed; delete init.allowSilentMutationRetry;
        const net = window.PortalMotion?.network;
        return net?.fetch ? net.fetch(url, init) : fetch(url, init);
      };
      const reqSub = subject;
      let res = await makeCall(useToken);
      if (res.status === 401) {
        // Attempt at most ONE coalesced refresh (prevents infinite 401 loop)
        const refreshed = await refresh();
        if (!refreshed || !refreshed.accessToken || !refreshed.sameSubject) {
          const j401 = await res.json().catch(() => ({ ok: false }));
          return {
            ok: false,
            status: 401,
            authExpired: true,
            forbidden: false,
            mutationBlocked: !isSafeMethod,
            data: j401
          };
        }
        // Only auto-retry safe reads; mutations are only retried if silent same-account token rotated cleanly and opted-in
        if (isSafeMethod || (options.allowSilentMutationRetry && refreshed.subject === reqSub)) {
          res = await makeCall(refreshed.accessToken);
        } else {
          const jMut = await res.json().catch(() => ({ ok: false }));
          return {
            ok: false,
            status: 401,
            authExpired: false,
            reauthMutationBlocked: true,
            forbidden: false,
            data: { ...jMut, error: "सत्र ताजे केले गेले आहे — कृपया नवीन स्थिती तपासून पुन्हा सबमिट करा." }
          };
        }
      }
      const data = await res.json().catch(() => ({ ok: false }));
      if (res.status === 401) {
        clearMemory();
        hadSession = false;
        if (sessionLostCb) { try { sessionLostCb({ expired: true, code: data?.code || "TOKEN_EXPIRED" }); } catch {} }
        return { ok: false, status: 401, authExpired: true, forbidden: false, data };
      }
      if (res.status === 403) {
        // 403 Forbidden: do NOT trigger refresh loop or destroy valid session
        return { ok: false, status: 403, authExpired: false, forbidden: true, data };
      }
      return { ok: res.ok && data?.ok !== false, status: res.status, authExpired: false, forbidden: false, data };
    }
    async function logout() {
      clearMemory();
      hadSession = false;
      if (logoutUrl) {
        try { await fetch(logoutUrl, { method: "POST", credentials: "same-origin" }); } catch {}
      }
    }
    return {
      getToken: () => accessToken,
      getSubject: () => subject,
      hasSession: () => !!accessToken && (!tokenExp || Date.now() < tokenExp),
      setSession,
      clearMemory,
      refresh,
      fetchAuthed,
      logout,
      onSessionLost: (fn) => { sessionLostCb = fn; }
    };
  }

  // Account-Scoped AES-GCM Encrypted Non-Sensitive Drafts & Retention Cleanup
  const DRAFT_PREFIX = "parth_sec_draft_v2:";
  const DRAFT_KEY_SLOT = "parth_draft_ek_v2";
  const SENSITIVE_FIELD_RE = /pass|pin|pwd|secret|token|cvv|cardno|card_no|aadhaar|bankacc|utr|proof|dataurl|signature/i;
  let memOnlyKey = null;
  const memFallbackDrafts = new Map();

  function sanitizeDraftObj(val, depth = 0) {
    if (depth > 3 || val == null) return undefined;
    if (typeof val === "string") return val.slice(0, 600);
    if (typeof val === "number" || typeof val === "boolean") return val;
    if (Array.isArray(val)) return val.slice(0, 12).map((x) => sanitizeDraftObj(x, depth + 1)).filter((x) => x !== undefined);
    if (typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (SENSITIVE_FIELD_RE.test(k)) continue;
        const cleanV = sanitizeDraftObj(v, depth + 1);
        if (cleanV !== undefined) out[k] = cleanV;
      }
      return out;
    }
    return undefined;
  }
  async function getDraftCryptoKey(scope) {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    try {
      let rawB64 = sessionStorage.getItem(DRAFT_KEY_SLOT) || "";
      let keyBytes;
      if (rawB64) {
        keyBytes = Uint8Array.from(atob(rawB64), (c) => c.charCodeAt(0));
      } else {
        keyBytes = crypto.getRandomValues(new Uint8Array(32));
        rawB64 = btoa(String.fromCharCode(...keyBytes));
        sessionStorage.setItem(DRAFT_KEY_SLOT, rawB64);
      }
      const scopeBytes = new TextEncoder().encode(String(scope || "anon"));
      const baseKey = await crypto.subtle.importKey("raw", keyBytes, "HKDF", false, ["deriveKey"]);
      return await crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: scopeBytes, info: new TextEncoder().encode("parth-draft-v2") },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
    } catch {
      return null;
    }
  }
  const draftsApi = {
    purgeExpired: () => {
      try {
        const now = Date.now();
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (!k || !k.startsWith(DRAFT_PREFIX)) continue;
          try {
            const env = JSON.parse(localStorage.getItem(k) || "null");
            if (!env || !env.exp || now > Number(env.exp)) localStorage.removeItem(k);
          } catch { localStorage.removeItem(k); }
        }
      } catch {}
    },
    save: async (scope, data, ttlMs = 24 * 60 * 60 * 1000) => {
      const cleanScope = String(scope || "").trim().slice(0, 64);
      if (!cleanScope) return false;
      const safe = sanitizeDraftObj(data);
      if (!safe || (typeof safe === "object" && !Object.keys(safe).length)) return false;
      const now = Date.now();
      const exp = now + ttlMs;
      const payloadStr = JSON.stringify({ scope: cleanScope, data: safe, ts: now, exp });
      const key = await getDraftCryptoKey(cleanScope);
      if (key) {
        try {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(payloadStr));
          const ivB64 = btoa(String.fromCharCode(...iv));
          const ctB64 = btoa(String.fromCharCode(...new Uint8Array(ctBuf)));
          localStorage.setItem(DRAFT_PREFIX + cleanScope, JSON.stringify({ v: 2, scope: cleanScope, iv: ivB64, ct: ctB64, ts: now, exp }));
          return true;
        } catch {}
      }
      memFallbackDrafts.set(cleanScope, { scope: cleanScope, data: safe, ts: now, exp });
      return true;
    },
    load: async (scope) => {
      const cleanScope = String(scope || "").trim().slice(0, 64);
      if (!cleanScope) return null;
      draftsApi.purgeExpired();
      const mem = memFallbackDrafts.get(cleanScope);
      if (mem && Date.now() <= mem.exp) return mem.data;
      try {
        const raw = localStorage.getItem(DRAFT_PREFIX + cleanScope);
        if (!raw) return null;
        const env = JSON.parse(raw);
        if (!env || env.v !== 2 || env.scope !== cleanScope || !env.exp || Date.now() > Number(env.exp)) {
          localStorage.removeItem(DRAFT_PREFIX + cleanScope);
          return null;
        }
        const key = await getDraftCryptoKey(cleanScope);
        if (!key) return null;
        const iv = Uint8Array.from(atob(env.iv), (c) => c.charCodeAt(0));
        const ct = Uint8Array.from(atob(env.ct), (c) => c.charCodeAt(0));
        const ptBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
        const parsed = JSON.parse(new TextDecoder().decode(ptBuf));
        if (!parsed || parsed.scope !== cleanScope || Date.now() > Number(parsed.exp || 0)) return null;
        return parsed.data || null;
      } catch {
        return null;
      }
    },
    clearScope: (scope) => {
      const cleanScope = String(scope || "").trim().slice(0, 64);
      if (!cleanScope) return;
      memFallbackDrafts.delete(cleanScope);
      try { localStorage.removeItem(DRAFT_PREFIX + cleanScope); } catch {}
    },
    clearAllScopes: (keepScope = "") => {
      memFallbackDrafts.clear();
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith(DRAFT_PREFIX) && k !== DRAFT_PREFIX + keepScope) localStorage.removeItem(k);
        }
        if (!keepScope) sessionStorage.removeItem(DRAFT_KEY_SLOT);
      } catch {}
    }
  };

  // Lazy Script Loader & Baseline Performance Budgets (measured against portal baseline)
  const loadedScriptPromises = new Map();
  function loadScriptOnce(src, id = "") {
    if (loadedScriptPromises.has(src)) return loadedScriptPromises.get(src);
    if (typeof document === "undefined") return Promise.resolve(false);
    const existing = id ? document.getElementById(id) : document.querySelector(`script[src="${src}"]`);
    if (existing && existing.dataset.loaded === "1") return Promise.resolve(true);
    const p = new Promise((resolve, reject) => {
      const s = existing || document.createElement("script");
      if (id) s.id = id;
      s.src = src;
      s.async = true;
      s.onload = () => { s.dataset.loaded = "1"; resolve(true); };
      s.onerror = () => { loadedScriptPromises.delete(src); reject(new Error("Script load failed: " + src)); };
      if (!existing) document.head.appendChild(s);
    });
    loadedScriptPromises.set(src, p);
    return p;
  }
  const perfBudgets = Object.freeze({
    // Baseline raw unoptimized portal boot was ~1,054 KB over 12 local requests + blocking Razorpay head script.
    initialBootWireKbTarget: 260,
    apiConfigGzKbTarget: 15,
    adminOrdersCompactGzKbTarget: 25,
    maxBlockingHeadScripts: 0,
    lazyOnDemandAssets: ["jsQR.min.js", "checkout.razorpay.com", "mh-villages.json"]
  });

  // Sanitized Diagnostics, Typed HTTP/JSON Validation & Root/Feature Recovery Boundaries
  const errDiagRing = [];
  function genCorrelationId() {
    return "cor_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }
  function sanitizeDiagText(raw) {
    return String(raw || "")
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      .replace(/([?&](?:pin|token|sig|secret|auth|password|key)=)[^&\s]+/gi, "$1[REDACTED]")
      .replace(/\b\d{12}\b/g, "[AADHAAR]")
      .replace(/\b[6-9]\d{9}\b/g, "[MOBILE]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]")
      .replace(/(?:file:\/\/|\/data\/|\/home\/|\/var\/|C:\\)[^\s)]+/gi, "[PATH]")
      .slice(0, 180);
  }
  function recordErrDiag(entry) {
    const clean = {
      ts: Date.now(),
      cid: String(entry?.cid || genCorrelationId()).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 48),
      scope: String(entry?.scope || "app").slice(0, 40),
      status: Number(entry?.status) || 0,
      code: String(entry?.code || "ERROR").slice(0, 32),
      msg: sanitizeDiagText(entry?.msg || "")
    };
    errDiagRing.unshift(clean);
    if (errDiagRing.length > 25) errDiagRing.length = 25;
    return clean;
  }
  function mapHttpStatusMsg(status, data, fallbackMsg = "") {
    if (data && typeof data.error === "string" && data.error.trim()) return sanitizeDiagText(data.error);
    if (status === 400 || status === 422) return "दिलेली माहिती अवैध किंवा अपूर्ण आहे — कृपया तपासा.";
    if (status === 401) return "सत्र किंवा पडताळणी संपली — कृपया पुन्हा लॉगिन करा.";
    if (status === 403) return "ही कृती करण्याची परवानगी नाही (Forbidden).";
    if (status === 404) return "विनंती केलेली माहिती सापडली नाही.";
    if (status === 409) return "ही प्रक्रिया आधीच नोंदवली गेली आहे.";
    if (status === 413) return "फाईल किंवा माहिती खूप मोठी आहे.";
    if (status === 429) return "खूप जास्त विनंत्या आल्या आहेत — कृपया थोड्या वेळाने प्रयत्न करा.";
    if (status >= 500) return "सर्व्हरमध्ये तात्पुरती अडचण आली आहे — कृपया पुन्हा प्रयत्न करा.";
    return sanitizeDiagText(fallbackMsg || "नेटवर्क किंवा सर्व्हर त्रुटी.");
  }
  async function requestJson(url, opts = {}) {
    const cid = String(opts.correlationId || genCorrelationId());
    const method = String(opts.method || "GET").toUpperCase();
    const isSafeRead = method === "GET" || method === "HEAD";
    const headers = { ...(opts.headers || {}), "X-Correlation-Id": cid };
    try {
      const fetchOpts = { ...opts, method, headers };
      delete fetchOpts.correlationId; delete fetchOpts.validate;
      const fetcher = network?.fetch || fetch;
      const res = await fetcher(url, fetchOpts);
      const srvCid = String(res.headers?.get?.("x-correlation-id") || cid);
      const rawTxt = await res.text();
      let parsed = null;
      let parseOk = true;
      if (rawTxt && rawTxt.trim()) {
        try { parsed = JSON.parse(rawTxt); } catch { parseOk = false; }
      } else {
        parsed = {};
      }
      if (!parseOk || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        const mapped = mapHttpStatusMsg(res.status || 502, null, "सर्व्हरकडून अवैध प्रतिसाद आला.");
        const diag = recordErrDiag({ cid: srvCid, scope: sanitizeDiagText(url).split("?")[0], status: res.status || 502, code: "INVALID_RESPONSE", msg: mapped });
        return { ok: false, status: res.status || 502, code: "INVALID_RESPONSE", correlationId: diag.cid, retryable: isSafeRead, error: mapped };
      }
      if (typeof opts.validate === "function" && res.ok && parsed.ok !== false && !opts.validate(parsed)) {
        const msg = "मिळालेला डेटा फॉरमॅट अवैध आहे.";
        const diag = recordErrDiag({ cid: srvCid, scope: sanitizeDiagText(url).split("?")[0], status: res.status || 502, code: "SCHEMA_MISMATCH", msg });
        return { ok: false, status: res.status || 502, code: "SCHEMA_MISMATCH", correlationId: diag.cid, retryable: isSafeRead, error: msg };
      }
      if (!res.ok || parsed.ok === false) {
        const status = res.status || 400;
        const msg = mapHttpStatusMsg(status, parsed);
        const effCid = parsed.correlationId || srvCid;
        recordErrDiag({ cid: effCid, scope: sanitizeDiagText(url).split("?")[0], status, code: parsed.code || `HTTP_${status}`, msg });
        return {
          ...parsed,
          ok: false,
          status,
          code: parsed.code || `HTTP_${status}`,
          correlationId: effCid,
          retryable: isSafeRead && (status >= 500 || status === 429 || status === 408),
          error: msg
        };
      }
      return { ...parsed, ok: true, status: res.status || 200, correlationId: srvCid };
    } catch (err) {
      if (err && (err.isCancel || err.name === "AbortError") && !err.isTimeout) {
        return { ok: false, aborted: true, status: 0, code: "ABORTED", correlationId: cid, retryable: false, error: "प्रक्रिया रद्द केली." };
      }
      const code = err?.isTimeout ? "TIMEOUT" : "NETWORK_ERROR";
      const msg = err?.isTimeout
        ? "सर्व्हर प्रतिसादाची वेळ (Timeout) संपली — तुमची माहिती सुरक्षित आहे."
        : "इंटरनेट किंवा सर्व्हर संपर्क होऊ शकला नाही.";
      const diag = recordErrDiag({ cid, scope: sanitizeDiagText(url).split("?")[0], status: 0, code, msg: err?.message || msg });
      return { ok: false, status: 0, code, isTimeout: !!err?.isTimeout, correlationId: diag.cid, retryable: isSafeRead || !!opts.idempotentRetryable, error: msg };
    }
  }
  function defaultGoHome() {
    try {
      if (typeof window.setPortalPage === "function") { window.setPortalPage("home"); return; }
      window.scrollTo?.({ top: 0, behavior: reduced() ? "auto" : "smooth" });
    } catch {}
  }
  function renderBoundaryCard(targetEl, errInfo = {}, opts = {}) {
    if (!targetEl) return null;
    const cid = errInfo.cid || errInfo.correlationId || genCorrelationId();
    const safeMsg = sanitizeDiagText(errInfo.error || errInfo.msg || "हा विभाग लोड करताना तात्पुरती अडचण आली.");
    const card = document.createElement("div");
    card.className = "pm-err-card";
    card.setAttribute("role", "alert");
    card.setAttribute("aria-live", "assertive");
    const t = document.createElement("div");
    t.className = "pm-err-title";
    t.textContent = opts.title || "विभाग उघडताना अडचण आली (तुमचे इतर पर्याय व मसुदे सुरक्षित आहेत)";
    const m = document.createElement("div");
    m.textContent = safeMsg;
    const ref = document.createElement("div");
    ref.className = "pm-err-ref";
    ref.textContent = `संदर्भ क्र.: ${cid}`;
    const acts = document.createElement("div");
    acts.className = "pm-err-actions";
    if (typeof opts.onRetry === "function" && opts.allowRetry !== false) {
      const rb = document.createElement("button");
      rb.type = "button";
      rb.className = "pm-err-btn primary";
      rb.textContent = "पुन्हा प्रयत्न करा";
      rb.onclick = () => { try { opts.onRetry(); } catch {} };
      acts.appendChild(rb);
    }
    const hb = document.createElement("button");
    hb.type = "button";
    hb.className = "pm-err-btn";
    hb.textContent = "मुख्य पानावर जा";
    hb.onclick = () => { try { (opts.onGoHome || defaultGoHome)(); } catch {} };
    acts.appendChild(hb);
    card.appendChild(t);
    card.appendChild(m);
    card.appendChild(ref);
    card.appendChild(acts);
    targetEl.innerHTML = "";
    targetEl.appendChild(card);
    return card;
  }
  async function withFeatureBoundary(targetEl, label, fn, opts = {}) {
    try {
      return await fn();
    } catch (err) {
      const diag = recordErrDiag({ scope: label || "feature", code: err?.code || "RENDER_ERROR", msg: err?.message || "Unexpected feature error" });
      if (targetEl) renderBoundaryCard(targetEl, { cid: diag.cid, error: sanitizeDiagText(err?.userMessage || "हा भाग दाखवताना तांत्रिक अडचण आली. कृपया पुन्हा प्रयत्न करा.") }, opts);
      return { ok: false, bounded: true, correlationId: diag.cid };
    }
  }
  let rootBoundaryInstalled = false;
  function showRootRecoveryToast(diag) {
    if (typeof document === "undefined" || !document.body) return;
    let box = document.getElementById("pmRootErrBanner");
    if (!box) {
      box = document.createElement("div");
      box.id = "pmRootErrBanner";
      box.className = "pm-root-err";
      box.setAttribute("role", "alert");
      box.setAttribute("aria-live", "assertive");
      document.body.appendChild(box);
    }
    box.innerHTML = "";
    const ttl = document.createElement("div");
    ttl.className = "pm-err-title";
    ttl.textContent = "तात्पुरती तांत्रिक अडचण आली आहे (तुमची माहिती सुरक्षित आहे)";
    const r = document.createElement("div");
    r.className = "pm-err-ref";
    r.textContent = `संदर्भ क्र.: ${diag.cid}`;
    const acts = document.createElement("div");
    acts.className = "pm-err-actions";
    const hb = document.createElement("button");
    hb.type = "button";
    hb.className = "pm-err-btn primary";
    hb.textContent = "मुख्य पानावर जा";
    hb.onclick = () => { box.remove(); defaultGoHome(); };
    const db = document.createElement("button");
    db.type = "button";
    db.className = "pm-err-btn";
    db.textContent = "बंद करा";
    db.onclick = () => box.remove();
    acts.appendChild(hb);
    acts.appendChild(db);
    box.appendChild(ttl);
    box.appendChild(r);
    box.appendChild(acts);
  }
  function installGlobalErrorBoundary() {
    if (rootBoundaryInstalled || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    rootBoundaryInstalled = true;
    window.addEventListener("error", (ev) => {
      const msg = String(ev?.message || "");
      // Ignore noisy third-party cross-origin "Script error." unless local
      const diag = recordErrDiag({ scope: "window.error", code: "UNCAUGHT_ERROR", msg: msg || "Uncaught script error" });
      if (!/ResizeObserver loop/i.test(msg)) showRootRecoveryToast(diag);
    });
    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev?.reason;
      if (reason && (reason.isCancel || reason.name === "AbortError")) return;
      const diag = recordErrDiag({ scope: "unhandledrejection", code: reason?.code || "ASYNC_ERROR", msg: reason?.message || String(reason || "Async failure") });
      showRootRecoveryToast(diag);
    });
  }
  installGlobalErrorBoundary();

  // Deep-Link Allowlist Validation, Notification Dedupe, Redirect-Loop Guard & Post-Login Route Preservation
  const recentNotifOpens = new Map();
  const hopTracker = new Map();
  const ALLOWED_ROUTE_PATHS = new Set(["/", "/index.html", "/track", "/admin", "/admin.html", "/agent", "/agent.html"]);
  const SAFE_SVC_RE = /^[a-z0-9_]{2,32}$/i;
  const SAFE_ORDER_RE = /^(?:WEB-[A-Z0-9]{3,14}|[6-9]\d{9}|web_[0-9_]{6,28})$/i;
  const SAFE_TAB_RE = /^(?:orders|rep|cfg)$/i;

  function parseUntrustedDeepLink(rawInput) {
    try {
      const origin = typeof location !== "undefined" && location.origin && location.origin !== "null"
        ? location.origin
        : "https://portal.local";
      const s = String(rawInput || "").trim();
      if (/^(?:javascript|data|vbscript|file|intent):/i.test(s)) {
        return { ok: false, reason: "UNSAFE_SCHEME" };
      }
      const u = new URL(s || "/", origin);
      if (u.origin !== origin) {
        return { ok: false, reason: "CROSS_ORIGIN_BLOCKED" };
      }
      const normPath = u.pathname.replace(/\/+$/, "") || "/";
      if (normPath.includes("..") || !ALLOWED_ROUTE_PATHS.has(normPath)) {
        return { ok: false, reason: "UNALLOWED_ROUTE" };
      }
      const sp = u.searchParams;
      const hash = String(u.hash || "");
      const svcHash = hash.startsWith("#apply-") ? hash.slice(7).trim() : "";
      const rawSvc = (sp.get("svc") || sp.get("service") || svcHash || "").trim();
      const rawSub = (sp.get("sub") || "").trim();
      const rawOrd = (sp.get("order") || sp.get("q") || "").trim().replace(/^#/, "");
      const rawTab = (sp.get("tab") || "").trim().toLowerCase();
      const rawNotifKey = String(sp.get("nid") || sp.get("notifId") || "").trim().slice(0, 64);

      const serviceId = rawSvc && SAFE_SVC_RE.test(rawSvc) ? rawSvc : "";
      const invalidServiceRequested = !!(rawSvc && !serviceId);
      const subId = rawSub && SAFE_SVC_RE.test(rawSub) ? rawSub : "";
      const orderRef = rawOrd && SAFE_ORDER_RE.test(rawOrd) ? rawOrd.toUpperCase() : "";
      const invalidOrderRequested = !!(rawOrd && !orderRef);
      const tab = rawTab && SAFE_TAB_RE.test(rawTab) ? rawTab : "";
      const notifKey = rawNotifKey && /^[A-Za-z0-9_.:-]{1,64}$/.test(rawNotifKey) ? rawNotifKey : "";

      let kind = "home";
      if (normPath === "/admin" || normPath === "/admin.html") kind = "admin";
      else if (normPath === "/agent" || normPath === "/agent.html") kind = "agent";
      else if (normPath === "/track" || orderRef || invalidOrderRequested) kind = "track";
      else if (serviceId || invalidServiceRequested) kind = "service";

      return {
        ok: true,
        path: normPath,
        kind,
        serviceId,
        invalidServiceRequested,
        subId,
        orderRef,
        invalidOrderRequested,
        tab,
        notifKey,
        dedupeKey: notifKey || `${kind}:${orderRef || serviceId || tab || normPath}`
      };
    } catch {
      return { ok: false, reason: "MALFORMED_LINK" };
    }
  }
  function dedupeNotificationOpen(key, ttlMs = 2500) {
    const k = String(key || "").trim().slice(0, 96);
    if (!k) return true;
    const now = Date.now();
    for (const [oldK, ts] of recentNotifOpens.entries()) {
      if (now - ts > ttlMs * 4) recentNotifOpens.delete(oldK);
    }
    const lastTs = recentNotifOpens.get(k);
    if (lastTs && now - lastTs < ttlMs) return false;
    recentNotifOpens.set(k, now);
    return true;
  }
  function guardRedirectHop(targetKey, maxHops = 2, windowMs = 6000) {
    const k = String(targetKey || "default");
    const now = Date.now();
    const cur = hopTracker.get(k);
    if (!cur || now - cur.ts > windowMs) {
      hopTracker.set(k, { count: 1, ts: now });
      return true;
    }
    if (cur.count >= maxHops) return false;
    cur.count++;
    return true;
  }
  const PENDING_NAV_PREFIX = "parth_pending_nav_v1:";
  function savePendingNav(role, navObj) {
    if (!navObj || typeof navObj !== "object") return false;
    try {
      const clean = {
        role: String(role || "user"),
        kind: String(navObj.kind || ""),
        orderRef: navObj.orderRef && SAFE_ORDER_RE.test(navObj.orderRef) ? navObj.orderRef : "",
        tab: navObj.tab && SAFE_TAB_RE.test(navObj.tab) ? navObj.tab : "",
        ts: Date.now()
      };
      if (!clean.orderRef && !clean.tab) return false;
      sessionStorage.setItem(PENDING_NAV_PREFIX + clean.role, JSON.stringify(clean));
      return true;
    } catch { return false; }
  }
  function consumePendingNav(role, maxAgeMs = 15 * 60 * 1000) {
    try {
      const k = PENDING_NAV_PREFIX + String(role || "user");
      const raw = sessionStorage.getItem(k);
      sessionStorage.removeItem(k);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.role !== role || (Date.now() - Number(parsed.ts || 0)) > maxAgeMs) return null;
      return parsed;
    } catch { return null; }
  }
  async function resolveDeepLinkTarget(opts = {}) {
    const params = new URLSearchParams();
    if (opts.kind) params.set("kind", String(opts.kind));
    if (opts.target) params.set("target", String(opts.target));
    if (opts.q) params.set("q", String(opts.q));
    if (opts.pin) params.set("pin", String(opts.pin));
    const url = `/api/deep-link/resolve?${params.toString()}`;
    if (opts.authClient && typeof opts.authClient.fetchAuthed === "function") {
      return opts.authClient.fetchAuthed(url, { method: "GET" });
    }
    const j = await requestJson(url, { method: "GET", retries: 0 });
    return { ok: j.ok, status: j.status, unavailable: !!j.unavailable, data: j };
  }
  function renderUnavailableContent(targetEl, opts = {}) {
    if (!targetEl) return null;
    const card = document.createElement("div");
    card.className = "pm-err-card";
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    card.style.background = "var(--surface-alt, #F8FAFC)";
    card.style.borderColor = "var(--border-strong, #CBD5E1)";
    card.style.color = "var(--text, #0F172A)";
    const title = document.createElement("div");
    title.className = "pm-err-title";
    title.textContent = opts.title || "ही माहिती सध्या उपलब्ध नाही";
    const msg = document.createElement("div");
    // Uniform non-leaking copy across deleted / expired / forbidden targets
    msg.textContent = opts.message || "ही माहिती कदाचित काढली गेली आहे, मुदत संपली आहे किंवा ती पाहण्याची परवानगी नाही.";
    const acts = document.createElement("div");
    acts.className = "pm-err-actions";
    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "pm-err-btn primary";
    homeBtn.style.background = "var(--brand, #0b2543)";
    homeBtn.style.borderColor = "var(--brand, #0b2543)";
    homeBtn.textContent = opts.actionLabel || "मुख्य यादीकडे परत जा";
    homeBtn.onclick = () => { try { (opts.onReturn || defaultGoHome)(); } catch {} };
    acts.appendChild(homeBtn);
    card.appendChild(title);
    card.appendChild(msg);
    card.appendChild(acts);
    targetEl.innerHTML = "";
    targetEl.appendChild(card);
    return card;
  }

  const SEARCH_DEBOUNCE_MS = 300;
  function createDebouncedSearch(fn, opts = {}) {
    const delayMs = Math.max(0, Number(opts.delayMs ?? SEARCH_DEBOUNCE_MS) || 0);
    let timerId = 0;
    let activeCtrl = null;
    let seq = 0;

    function abortActive(reason = "Superseded by newer search") {
      if (timerId) {
        clearTimeout(timerId);
        timerId = 0;
      }
      if (activeCtrl) {
        try {
          activeCtrl.abort(typeof DOMException === "function" ? new DOMException(reason, "AbortError") : Object.assign(new Error(reason), { name: "AbortError" }));
        } catch {}
        activeCtrl = null;
      }
    }

    function runNow(arg) {
      abortActive("Superseded by newer search");
      const mySeq = ++seq;
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      activeCtrl = ctrl;
      return Promise.resolve().then(() => fn(arg, {
        signal: ctrl ? ctrl.signal : undefined,
        isCurrent: () => mySeq === seq && (!ctrl || !ctrl.signal.aborted)
      })).finally(() => {
        if (mySeq === seq && activeCtrl === ctrl) activeCtrl = null;
      });
    }

    function trigger(arg, triggerOpts = {}) {
      abortActive("Debounced by newer input");
      if (triggerOpts.immediate) return runNow(arg);
      return new Promise((resolve) => {
        timerId = setTimeout(() => {
          timerId = 0;
          resolve(runNow(arg));
        }, delayMs);
      });
    }

    return {
      delayMs,
      trigger,
      flush: (arg) => runNow(arg),
      cancel: () => abortActive("Search cancelled"),
      isPending: () => !!timerId || !!activeCtrl
    };
  }

  function extractErrMsg(resOrErr, fallback = "सर्व्हरने बदल नाकारला — पूर्वीची स्थिती परत आणली आहे.") {
    if (!resOrErr) return fallback;
    if (typeof resOrErr === "string") return resOrErr;
    return resOrErr.error || resOrErr.message || fallback;
  }

  async function runOptimistic({ apply, rollback, commit, onError }) {
    const snap = typeof apply === "function" ? apply() : undefined;
    try {
      const res = await commit();
      if (!res || res.ok === false) {
        const msg = extractErrMsg(res);
        try { rollback?.(snap, res, msg); } catch {}
        try { onError?.(msg, res); } catch {}
        return { ok: false, reverted: true, error: msg, result: res };
      }
      return { ok: true, reverted: false, result: res };
    } catch (err) {
      const msg = extractErrMsg(err);
      try { rollback?.(snap, err, msg); } catch {}
      try { onError?.(msg, err); } catch {}
      return { ok: false, reverted: true, error: msg, err };
    }
  }

  function scheduleIdle(fn, opts = {}) {
    if (typeof fn !== "function") return null;
    const timeout = Math.max(100, Number(opts.timeout) || 1500);
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      try {
        return window.requestIdleCallback((deadline) => fn(deadline), { timeout });
      } catch {}
    }
    return setTimeout(() => {
      const start = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      fn({
        didTimeout: false,
        timeRemaining: () => Math.max(0, 12 - (((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - start))
      });
    }, 16);
  }

  function runIdleQueue(tasks = [], opts = {}) {
    const queue = Array.isArray(tasks) ? tasks.filter((fn) => typeof fn === "function").slice() : [];
    const timeout = Math.max(100, Number(opts.timeout) || 1500);
    const minSliceMs = Math.max(1, Number(opts.minSliceMs) || 6);
    const maxBatchMs = Math.min(42, Math.max(10, Number(opts.maxBatchMs) || 32));
    let cancelled = false;
    let totalDone = 0;

    return {
      cancel: () => { cancelled = true; queue.length = 0; },
      promise: new Promise((resolve) => {
        if (!queue.length) return resolve({ done: 0 });
        const step = (deadline) => {
          if (cancelled || !queue.length) return resolve({ done: totalDone });
          const batchStart = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
          let ranAny = false;
          while (queue.length && !cancelled) {
            const elapsed = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - batchStart;
            const rem = deadline && typeof deadline.timeRemaining === "function" ? deadline.timeRemaining() : 12;
            if (ranAny && (elapsed >= maxBatchMs || (rem < minSliceMs && !deadline?.didTimeout))) break;
            // On forced timeout only run one task per frame to guarantee tasks stay < 50ms
            if (ranAny && deadline?.didTimeout && elapsed >= minSliceMs) break;
            const nextFn = queue.shift();
            ranAny = true;
            try { nextFn(); totalDone++; } catch {}
          }
          if (queue.length && !cancelled) scheduleIdle(step, { timeout });
          else resolve({ done: totalDone });
        };
        scheduleIdle(step, { timeout });
      })
    };
  }

  const network = createNetworkCoordinator();

  window.PortalMotion = {
    reduced,
    spring,
    SEARCH_DEBOUNCE_MS,
    createDebouncedSearch,
    runOptimistic,
    scheduleIdle,
    runIdleQueue,
    hapticTick,
    createSkeletonGate,
    syncTabGlide,
    animatePaneEnter,
    rollNumber,
    enhanceBottomSheet,
    bindHoldToConfirm,
    runButtonProgress,
    showConfirmDialog,
    withViewTransition,
    SVG_ICONS,
    PORTAL_ICONS,
    icon,
    setBtnIcon,
    hydrateIcons,
    handleImgError,
    makeWebpThumb,
    refreshSignedMediaUrl,
    handleSignedMediaClick,
    http: {
      requestJson,
      mapHttpStatusMsg
    },
    errors: {
      genCorrelationId,
      sanitizeDiagText,
      record: recordErrDiag,
      getDiagnosticLogs: () => errDiagRing.slice(),
      renderBoundaryCard,
      withFeatureBoundary,
      installGlobalErrorBoundary
    },
    routing: {
      parseUntrustedDeepLink,
      dedupeNotificationOpen,
      guardRedirectHop,
      savePendingNav,
      consumePendingNav,
      resolveDeepLinkTarget,
      renderUnavailableContent
    },
    getKeyboardState: () => ({ ...kbState }),
    updateKeyboardViewport,
    network,
    createNetworkCoordinator,
    auth: { createAuthClient },
    drafts: draftsApi,
    cache: cacheApi,
    perf: {
      budgets: perfBudgets,
      loadScriptOnce
    },
    botShield: {
      getQuietFields: (startedAt = Date.now() - 1200) => ({ _hp: "", _formLoadedAt: Number(startedAt) || Date.now() }),
      promptPuzzle: (challenge) => {
        if (!challenge || typeof document === "undefined") return Promise.resolve(null);
        return new Promise((resolve) => {
          const ov = document.createElement("div");
          ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.56);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;";
          ov.innerHTML = `<div style="background:#FFF;border:2px solid #1D4ED8;border-radius:16px;max-width:360px;width:100%;padding:16px;box-shadow:0 20px 40px rgba(0,0,0,.25);">
            <div style="font-weight:900;font-size:15px;color:#0B2543;margin-bottom:6px;">🛡️ मानवी पडताळणी</div>
            <div style="font-size:13px;color:#334155;margin-bottom:10px;">${String(challenge.prompt || "")}</div>
            <input id="pmBotAnsIn" type="number" inputmode="numeric" placeholder="उत्तर टाका..." style="width:100%;padding:10px;border:1.5px solid #94A3B8;border-radius:10px;font-size:16px;margin-bottom:10px;" />
            <div style="display:flex;gap:8px;justify-content:flex-end;">
              <button type="button" id="pmBotCancel" class="btn" style="min-height:44px;padding:8px 14px;border-radius:10px;">रद्द करा</button>
              <button type="button" id="pmBotOk" class="btn btn-p" style="min-height:44px;padding:8px 16px;border-radius:10px;background:#15803D;color:#FFF;border:none;font-weight:800;">तपासा ✓</button>
            </div>
          </div>`;
          document.body.appendChild(ov);
          const inp = ov.querySelector("#pmBotAnsIn");
          inp?.focus();
          ov.querySelector("#pmBotCancel")?.addEventListener("click", () => { ov.remove(); resolve(null); });
          ov.querySelector("#pmBotOk")?.addEventListener("click", () => {
            const val = String(inp?.value || "").trim();
            ov.remove();
            resolve(val ? { botChallengeToken: challenge.token, botChallengeAnswer: val } : null);
          });
        });
      }
    },
    passkeys: {
      isSupported: () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials,
      toB64Url: (buf) => {
        const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
        let s = "";
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      },
      fromB64Url: (str) => {
        const pad = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
        const bin = atob(pad + "=".repeat((4 - (pad.length % 4)) % 4));
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      },
      register: async function (authHeaders = {}, label = "माझा फोन (Passkey)") {
        if (!this.isSupported()) throw new Error("हा ब्राउझर Passkey ला सपोर्ट करत नाही.");
        const optR = await fetch("/api/passkeys/register/options", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders }, body: "{}" });
        const opt = await optR.json();
        if (!opt.ok || !opt.publicKey) throw new Error(opt.error || "Passkey पर्याय मिळाले नाहीत.");
        const pk = opt.publicKey;
        const cred = await navigator.credentials.create({
          publicKey: {
            ...pk,
            challenge: this.fromB64Url(pk.challenge),
            user: { ...pk.user, id: this.fromB64Url(pk.user.id) },
            excludeCredentials: (pk.excludeCredentials || []).map((c) => ({ ...c, id: this.fromB64Url(c.id) }))
          }
        });
        const spkiBuf = cred?.response?.getPublicKey?.();
        if (!spkiBuf) throw new Error("ब्राउझरने SPKI पब्लिक की दिली नाही.");
        const spkiB64 = btoa(String.fromCharCode(...new Uint8Array(spkiBuf)));
        const authData = cred?.response?.getAuthenticatorData?.();
        const finR = await fetch("/api/passkeys/register/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({
            challengeToken: opt.challengeToken,
            credId: cred.id,
            label,
            publicKeySpki: spkiB64,
            clientDataJSON: this.toB64Url(cred.response.clientDataJSON),
            ...(authData ? { authenticatorData: this.toB64Url(authData) } : {})
          })
        });
        return finR.json();
      },
      login: async function (role = "admin", code = "") {
        if (!this.isSupported()) throw new Error("हा ब्राउझर Passkey ला सपोर्ट करत नाही.");
        const optR = await fetch("/api/passkeys/login/options", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, code }) });
        const opt = await optR.json();
        if (!opt.ok || !opt.publicKey) throw new Error(opt.error || "Passkey सापडली नाही.");
        const pk = opt.publicKey;
        const assertion = await navigator.credentials.get({
          publicKey: {
            ...pk,
            challenge: this.fromB64Url(pk.challenge),
            allowCredentials: (pk.allowCredentials || []).map((c) => ({ ...c, id: this.fromB64Url(c.id) }))
          }
        });
        const finR = await fetch("/api/passkeys/login/finish", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role,
            code,
            challengeToken: opt.challengeToken,
            credId: assertion.id,
            authenticatorData: this.toB64Url(assertion.response.authenticatorData),
            clientDataJSON: this.toB64Url(assertion.response.clientDataJSON),
            signature: this.toB64Url(assertion.response.signature)
          })
        });
        return finR.json();
      }
    }
  };
})();
