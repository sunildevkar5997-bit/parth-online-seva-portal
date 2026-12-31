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

  // Shared inline SVG icons (replaces inconsistent raw emojis on chrome/status)
  const SVG_ICONS = {
    spinner: `<svg class="pm-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity="0.28"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>`,
    check: `<svg class="pm-check-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pm-check-path" d="M5 13l4 4L19 7"/></svg>`,
    warn: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
  };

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

  // 2. Sliding pill behind active tab on a ~300ms spring (interruptible)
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
    const barRect = barEl.getBoundingClientRect();
    const actRect = active.getBoundingClientRect();
    if (!actRect.width || !actRect.height) return;
    const targetX = active.offsetLeft;
    const targetY = active.offsetTop;
    const targetW = active.offsetWidth;
    const targetH = active.offsetHeight;
    const key = "glide:" + (barEl.id || barEl.className);
    const hasInit = pill.dataset.pmInit === "1";
    pill.style.opacity = "1";
    pill.style.width = `${targetW}px`;
    pill.style.height = `${targetH}px`;
    pill.style.top = `${targetY}px`;
    barEl.classList.add("pm-glide-ready");
    if (!hasInit || reduced()) {
      pill.dataset.pmInit = "1";
      pill.dataset.pmX = String(targetX);
      pill.style.transform = `translateX(${targetX}px)`;
      return;
    }
    const startX = Number(pill.dataset.pmX || targetX);
    spring({
      key,
      from: startX,
      to: targetX,
      stiffness: 380,
      damping: 36,
      precision: 0.25,
      onUpdate: (x) => {
        pill.dataset.pmX = String(x);
        pill.style.transform = `translateX(${x}px)`;
      }
    });
    void barRect;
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

  // 10. Button to progress (loader -> animated checkmark ONLY on server success; blocks rapid taps)
  async function runButtonProgress(btn, asyncFn) {
    if (!btn || btn.dataset.pmBusy === "1") return { skipped: true };
    btn.dataset.pmBusy = "1";
    btn.disabled = true;
    const lblSpan = btn.querySelector(".pm-hold-label") || btn;
    const origHtml = lblSpan.innerHTML;
    lblSpan.innerHTML = `${SVG_ICONS.spinner}<span>प्रक्रिया सुरू...</span>`;
    try {
      const res = await asyncFn();
      if (res && res.ok) {
        lblSpan.innerHTML = `${SVG_ICONS.check}<span>पूर्ण झाले!</span>`;
        hapticTick(16);
        setTimeout(() => {
          lblSpan.innerHTML = origHtml;
          btn.disabled = false;
          delete btn.dataset.pmBusy;
        }, 1200);
        return res;
      }
      lblSpan.innerHTML = origHtml;
      btn.disabled = false;
      delete btn.dataset.pmBusy;
      return res;
    } catch (err) {
      lblSpan.innerHTML = origHtml;
      btn.disabled = false;
      delete btn.dataset.pmBusy;
      throw err;
    }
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
    SVG_ICONS
  };
})();
