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
        <button type="button" id="pmConfirmOk" class="wiz-btn-next" style="flex:1;background:var(--success);">होय, पुष्टी करा</button>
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

  function handleImgError(img, fallbackText = "फोटो लोड झाला नाही") {
    if (!img || img.dataset.pmErrHandled === "1") return;
    img.dataset.pmErrHandled = "1";
    const box = document.createElement("span");
    box.className = "pm-img-err";
    box.textContent = fallbackText;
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

  window.PortalMotion = {
    reduced,
    spring,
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
    getKeyboardState: () => ({ ...kbState }),
    updateKeyboardViewport
  };
})();
