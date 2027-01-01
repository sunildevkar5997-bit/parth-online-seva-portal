(() => {
  const K_CART = "parth_seva_cart_v1";
  const K_LANG = "parth_portal_lang_v1";
  const K_AGENT = "parth_agent_code_v1";
  let PORTAL_CART = [];
  try { PORTAL_CART = JSON.parse(localStorage.getItem(K_CART) || "[]") || []; } catch { PORTAL_CART = []; }
  let PORTAL_LANG = "mr";
  try { PORTAL_LANG = localStorage.getItem(K_LANG) === "en" ? "en" : "mr"; } catch {}
  let DEFERRED_PWA = null;
  let CART_PAY_PROOF = null;
  let CART_PAY_MODE = "upi";
  let CART_COUPON = { code: "", discount: 0 };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));

  // Detect URL params: ?svc=, ?sub=, ?agent=, ?ref=
  try {
    const sp = new URLSearchParams(location.search || "");
    const ag = (sp.get("agent") || "").trim().toUpperCase();
    if (ag) sessionStorage.setItem(K_AGENT, ag);
    const rf = (sp.get("ref") || "").trim().toUpperCase();
    if (rf) window.__PORTAL_PREFILL_COUPON = rf;
    window.__PORTAL_INIT_SVC = (sp.get("svc") || "").trim();
    window.__PORTAL_INIT_SUB = (sp.get("sub") || "").trim();
  } catch {}

  // PWA Service Worker + Install Prompt
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    DEFERRED_PWA = e;
    const b = document.getElementById("btnPwaInstall");
    if (b) b.classList.remove("hid");
  });
  window.installPortalPwa = async () => {
    if (!DEFERRED_PWA) return;
    DEFERRED_PWA.prompt();
    try { await DEFERRED_PWA.userChoice; } catch {}
    DEFERRED_PWA = null;
    const b = document.getElementById("btnPwaInstall");
    if (b) b.classList.add("hid");
  };

  // Share direct service link
  window.copyDirectSvcLink = () => {
    if (typeof SEL === "undefined" || !SEL) return;
    const sub = typeof SUB !== "undefined" && SUB ? `&sub=${encodeURIComponent(SUB.sid)}` : "";
    const url = `${location.origin}/?svc=${encodeURIComponent(SEL.id)}${sub}`;
    const msg = `${SEL.lbl} — घरबसल्या ऑनलाईन अर्ज करण्यासाठी थेट लिंक:\n🌐 ${url}`;
    if (navigator.share) navigator.share({ title: SEL.lbl, text: msg, url }).catch(() => {});
    else {
      navigator.clipboard?.writeText(url).catch(() => {});
      if (typeof errBox !== "undefined") {
        errBox.style.color = "#15803D";
        errBox.textContent = "✅ थेट सेवेची लिंक कॉपी झाली: " + url;
        setTimeout(() => { errBox.style.color = "#B91C1C"; errBox.textContent = ""; }, 2600);
      }
    }
  };

  // Shop Live Queue & Open/Closed Strip + Holiday Notice + Deadlines
  window.renderShopLiveStatus = (d) => {
    const el = document.getElementById("shopLiveStatusBar");
    if (el && d) {
      const open = d.shopOpen !== false;
      const q = Number(d.pendingQueue) || 0;
      const mins = Number(d.estWaitMins) || 0;
      el.style.display = "flex";
      el.style.background = open ? "#ECFDF5" : "#FEF3C7";
      el.style.borderColor = open ? "#86EFAC" : "#F59E0B";
      el.style.color = open ? "#166534" : "#92400E";
      el.innerHTML = open
        ? (q > 0
          ? `<span><b>केंद्र चालू आहे</b> • सध्या <b>${q}</b> अर्ज रांगेत (अंदाजे ${mins} मि.)</span><span>झटपट सेवा</span>`
          : `<span><b>केंद्र चालू आहे</b> • रांग रिकामी आहे — तात्काळ सेवा उपलब्ध</span>`)
        : `<span><b>केंद्र सध्या बंद आहे</b> — आत्ताच अर्ज पाठवा, सकाळी कामकाजाच्या वेळेत प्राधान्याने पूर्ण होईल.</span>`;
    }
    const hol = document.getElementById("holidayAlertBox");
    if (hol) {
      const hn = String(d?.holidayNotice || "").trim();
      hol.textContent = hn ? `महत्त्वाची सूचना: ${hn}` : "";
      hol.className = hn ? "" : "hid";
    }
    const dl = document.getElementById("deadlinesBar");
    if (dl) {
      const dlText = String(d?.deadlinesText || "").trim();
      if (dlText) {
        dl.textContent = dlText;
        dl.className = "";
      } else {
        dl.className = "hid";
      }
    }
  };

  // Voice Search (mr-IN)
  window.startPortalVoiceSearch = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      const inp = document.getElementById("svcSearchIn");
      if (inp) { inp.focus(); inp.placeholder = "तुमच्या फोनमध्ये बोलून शोधण्यासाठी कीबोर्डवरील 🎤 दाबा"; }
      return;
    }
    try {
      const rec = new SR();
      rec.lang = "mr-IN";
      rec.interimResults = false;
      const btn = document.getElementById("btnVoiceSearch");
      const setMicState = (recording) => {
        if (!btn) return;
        if (window.PortalMotion) {
          window.PortalMotion.setBtnIcon(btn, "mic", "", {
            size: "md",
            className: recording ? "is-recording" : "",
            ariaLabel: recording ? "ऐकत आहे... बोला" : "बोलून सेवा शोधा"
          });
        } else {
          btn.textContent = recording ? "●" : "Mic";
        }
      };
      setMicState(true);
      rec.onresult = (ev) => {
        const txt = String(ev.results?.[0]?.[0]?.transcript || "").trim();
        if (txt && typeof onSvcSearch === "function") onSvcSearch(txt);
      };
      rec.onend = () => setMicState(false);
      rec.onerror = () => setMicState(false);
      rec.start();
    } catch {}
  };

  // Smart Combo Saver Hook
  const origOpenSvc = window.openServicePage;
  if (typeof origOpenSvc === "function") {
    window.openServicePage = function (...args) {
      origOpenSvc.apply(this, args);
      const pil = document.getElementById("comboSaverPill");
      if (!pil || typeof SEL === "undefined" || !SEL) return;
      if (["income", "domicile", "caste"].includes(SEL.id)) {
        pil.className = "";
        pil.innerHTML = `<span>💡 <b>कॉम्बो बचत:</b> उत्पन्न+रहिवासी+जात तिन्ही एकत्र <b>₹199</b> मध्ये (₹130 बचत!)</span><button type="button" class="cat act" style="padding:3px 8px;font-size:10.5px;" onclick="pick('combo_student',true)">पॅक पहा</button>`;
      } else if (["farmercard", "satbara", "aath_a"].includes(SEL.id)) {
        pil.className = "";
        pil.innerHTML = `<span>💡 <b>शेतकरी कॉम्बो:</b> Farmer ID + ७/१२ + PM-KISAN एकत्र फक्त <b>₹99</b>!</span><button type="button" class="cat act" style="padding:3px 8px;font-size:10.5px;" onclick="pick('combo_farmer',true)">पॅक पहा</button>`;
      } else {
        pil.className = "hid";
      }
    };
  }

  // Language Toggle (MR / EN)
  const LANG_MAP = {
    en: {
      navOrder: "New Order", navTrack: "Track / PDF", homeHint: "Select service → Check docs & fee → Upload/Fill details → Pay & submit!",
      t1: "<b>1. Pick Service</b>Easy Menu", t2: "<b>2. Docs + UPI</b>Safe Payment", t3: "<b>3. WhatsApp PDF</b>Fast Delivery",
      searchPh: "Search service (e.g. PAN, 7/12, Voter, Income)...",
      s1: "1. Your Details", s2: "2. Documents", s3: "3. Payment",
      btnNextDocs: "Next: Upload Documents →", btnNextPay: "Next: Payment & Submit →",
      bOrder: "Services", bTrack: "Track/PDF", bRev: "Reviews", bWa: "WhatsApp"
    },
    mr: {
      navOrder: "नवीन अर्ज", navTrack: "ट्रॅक / डाउनलोड", homeHint: "सेवा निवडा → कागदपत्रे व खर्च पहा → कागदपत्र अपलोड/सही करा → पेमेंट करून ऑर्डर पाठवा!",
      t1: "<b>१. सेवा निवडा</b>सोपी यादी", t2: "<b>२. कागदपत्र + UPI</b>सुरक्षित पेमेंट", t3: "<b>३. WhatsApp PDF</b>झटपट डिलिव्हरी",
      searchPh: "सेवा शोधा (उदा. PAN, 7/12, Voter, उत्पन्न दाखला)...",
      s1: "१. तुमची माहिती", s2: "२. कागदपत्रे", s3: "३. पेमेंट",
      btnNextDocs: "पुढे: कागदपत्रे अपलोड →", btnNextPay: "पुढे: पेमेंट व पाठवा →",
      bOrder: "सेवा", bTrack: "ट्रॅक/PDF", bRev: "रिव्ह्यू/पत्ता", bWa: "WhatsApp"
    }
  };
  const CAT_EN_MAP = {
    all: "All Services", combo: "📦 Combo Packs", online: "🌐 Online / 7-12",
    card: "🪪 Cards / PVC", cert: "🏛️ Setu Certificates", biz: "🏢 Business / Licences"
  };
  const CARD_EN_MAP = {
    farmercard: "Farmer ID", mahasarathi: "Maha ID / Sarathi", newpan: "PAN Card Services",
    newvoter: "Voter ID Services", abha: "ABHA Health ID", satbara: "Digital 7/12",
    aath_a: "Digital 8-A", npci: "NPCI Bank Check", aadhaar: "Aadhaar Services / Cut",
    pan: "e-PAN Print / Info", ayushman: "Ayushman Card", eshram: "e-Shram Card",
    voterpvc: "Voter ID Print", rcdl: "RC / DL Vehicle",
    ncl: "Non-Creamy Layer", mahila_shetkari: "Mahila Shetkari Cert.", idautocut: "ID Auto-Cut PVC", a4combo: "A4 Family Combo",
    shopact: "Shop Act Licence", udyam: "Udyam MSME", fssai: "FSSAI Food Licence",
    combo_farmer: "Farmer Combo Pack", combo_family: "Family Smart Pack"
  };
  window.getPortalCatLabel = (c) => (PORTAL_LANG === "en" && CAT_EN_MAP[c?.id]) ? CAT_EN_MAP[c.id] : (c?.lbl || "");
  window.getPortalCardLabel = (c) => (PORTAL_LANG === "en" && CARD_EN_MAP[c?.id]) ? CARD_EN_MAP[c.id] : (c?.lbl || "");
  window.getPortalEta = (id) => {
    const raw = typeof getServiceEta === "function" ? getServiceEta(id) : "";
    if (PORTAL_LANG !== "en") return raw;
    return raw.replace("१५-३० मि.", "15-30 Min").replace("१-२ दिवस", "1-2 Days").replace("३-७ दिवस", "3-7 Days");
  };
  window.getPortalPopTag = () => PORTAL_LANG === "en" ? "🔥 Popular" : "🔥 लोकप्रिय";

  window.applyPortalLang = (lang) => {
    PORTAL_LANG = lang === "en" ? "en" : "mr";
    window.__PORTAL_LANG = PORTAL_LANG;
    try { localStorage.setItem(K_LANG, PORTAL_LANG); } catch {}
    const m = LANG_MAP[PORTAL_LANG];
    const lb = document.getElementById("btnLangToggle");
    if (lb) {
      lb.setAttribute("aria-pressed", String(PORTAL_LANG === "en"));
      if (window.PortalMotion) window.PortalMotion.setBtnIcon(lb, "globe", PORTAL_LANG === "en" ? "मराठी" : "EN", { size: "sm" });
      else lb.textContent = PORTAL_LANG === "en" ? "मराठी" : "EN";
    }
    const setTxt = (id, t, html) => { const e = document.getElementById(id); if (e) e[html ? "innerHTML" : "textContent"] = t; };
    const no = document.getElementById("navOrderBtn");
    const nt = document.getElementById("navTrackBtn");
    if (no && window.PortalMotion) window.PortalMotion.setBtnIcon(no, "file-plus", m.navOrder, { size: "sm" });
    else setTxt("navOrderBtn", m.navOrder);
    if (nt && window.PortalMotion) window.PortalMotion.setBtnIcon(nt, "search", m.navTrack, { size: "sm" });
    else setTxt("navTrackBtn", m.navTrack);
    setTxt("homeSubHint", m.homeHint);
    const ts = document.querySelectorAll(".trust-step");
    if (ts.length >= 3) { ts[0].innerHTML = m.t1; ts[1].innerHTML = m.t2; ts[2].innerHTML = m.t3; }
    const si = document.getElementById("svcSearchIn");
    if (si) si.placeholder = m.searchPh;
    setTxt("step1Badge", m.s1); setTxt("step2Badge", m.s2); setTxt("step3Badge", m.s3);
    const bn = document.querySelector("#wizStep1 .wiz-btn-next"); if (bn) bn.textContent = m.btnNextDocs;
    const bp = document.querySelector("#wizStep2 .wiz-btn-prev"); if (bp) bp.textContent = PORTAL_LANG === "en" ? "← Back" : "← मागे";
    const b2 = document.querySelector("#wizStep2 .wiz-btn-next"); if (b2) b2.textContent = m.btnNextPay;
    const spans = document.querySelectorAll("#portalBottomNav .pbnav-btn span:last-child");
    if (spans.length >= 4) { spans[0].textContent = m.bOrder; spans[1].textContent = m.bTrack; spans[2].textContent = m.bRev; spans[3].textContent = m.bWa; }
    if (typeof render === "function" && typeof CFG !== "undefined" && Array.isArray(CFG.cards) && CFG.cards.length) render();
  };
  window.togglePortalLang = () => { window.PortalMotion?.hapticTick?.(6); applyPortalLang(PORTAL_LANG === "en" ? "mr" : "en"); };

  // Dark / Light Theme Toggle
  const K_THEME = "parth_portal_theme_v1";
  window.applyPortalTheme = (dark) => {
    document.documentElement.classList.toggle("dark-theme", !!dark);
    const tb = document.getElementById("btnThemeToggle");
    if (tb) {
      tb.setAttribute("aria-pressed", String(!!dark));
      const lbl = dark ? "लाईट मोड चालू करा" : "डार्क मोड चालू करा";
      if (window.PortalMotion) window.PortalMotion.setBtnIcon(tb, dark ? "sun" : "moon", "", { size: "md", ariaLabel: lbl, title: dark ? "Light Mode" : "Dark Mode" });
      else { tb.textContent = dark ? "Light" : "Dark"; tb.setAttribute("aria-label", lbl); }
    }
    try { localStorage.setItem(K_THEME, dark ? "dark" : "light"); } catch {}
  };
  window.togglePortalTheme = () => { window.PortalMotion?.hapticTick?.(6); window.applyPortalTheme(!document.documentElement.classList.contains("dark-theme")); };
  try { if (localStorage.getItem(K_THEME) === "dark") window.applyPortalTheme(true); } catch {}

  // Multi-Service Cart
  function saveCart() {
    try { localStorage.setItem(K_CART, JSON.stringify(PORTAL_CART)); } catch {}
    updateCartBadge();
  }
  function updateCartBadge() {
    const b = document.getElementById("btnCartBadge");
    if (!b) return;
    let cntEl = b.querySelector("[data-pm-cart-cnt]");
    if (!cntEl) {
      const cartSvg = window.PortalMotion ? window.PortalMotion.icon("shopping-cart", { size: "sm" }) : "";
      b.innerHTML = `${cartSvg}<span>कार्ट (<span data-pm-cart-cnt style="font-variant-numeric:tabular-nums;">0</span>)</span>`;
      cntEl = b.querySelector("[data-pm-cart-cnt]");
    }
    if (window.PortalMotion?.rollNumber) window.PortalMotion.rollNumber(cntEl, String(PORTAL_CART.length));
    else cntEl.textContent = String(PORTAL_CART.length);
    b.style.background = PORTAL_CART.length ? "#15803D" : "rgba(255,255,255,0.14)";
    b.style.borderColor = PORTAL_CART.length ? "#86EFAC" : "rgba(255,255,255,0.4)";
  }
  window.addCurrentToCart = () => {
    if (typeof errBox !== "undefined") errBox.textContent = "";
    const act = typeof getActiveCard === "function" ? getActiveCard() : null;
    if (!act) return;
    const nm = (cName?.value || "").trim();
    const mb = (cMob?.value || "").replace(/\D/g, "").slice(-10);
    if (!nm || mb.length !== 10) {
      if (typeof setWizardStep === "function") setWizardStep(1);
      if (typeof errBox !== "undefined") errBox.textContent = "कार्टमध्ये जोडण्यापूर्वी नाव आणि १० अंकी WhatsApp नंबर भरा.";
      return;
    }
    const isLand = act.id === "satbara" || act.id === "aath_a";
    const atts = typeof getCurrentAttachments === "function" ? getCurrentAttachments() : [];
    if (typeof MODE !== "undefined" && MODE === "pdf" && !atts.length) {
      if (typeof setWizardStep === "function") setWizardStep(2);
      if (typeof errBox !== "undefined") errBox.textContent = "कृपया PDF / कार्ड फोटो अपलोड करा.";
      return;
    }
    if (typeof MODE !== "undefined" && MODE === "no_pdf" && !isLand) {
      const sch = typeof getFormSchema === "function" ? getFormSchema(act) : null;
      if (sch && sch.customForm && typeof validateDynSchema === "function") {
        const ve = validateDynSchema(sch);
        if (ve) { if (typeof setWizardStep === "function") setWizardStep(1); if (typeof errBox !== "undefined") errBox.textContent = ve; return; }
      }
      const slots = Array.isArray(act.docSlots) ? act.docSlots : [];
      const skPrefix = typeof getSlotKey === "function" ? getSlotKey() : "";
      for (let i = 0; i < slots.length; i++) {
        if (String(slots[i].l || "").includes("*") && !(typeof SLOT_FILES !== "undefined" && SLOT_FILES[skPrefix + "__" + i])) {
          if (typeof setWizardStep === "function") setWizardStep(2);
          if (typeof errBox !== "undefined") errBox.textContent = `⚠️ कृपया आवश्यक कागदपत्र अपलोड करा: ${slots[i].l}`;
          return;
        }
      }
    }
    const lf = typeof getLandFields === "function" ? getLandFields() : {};
    const skPre = (typeof getSlotKey === "function" ? getSlotKey() : "") + "__";
    const allProofs = typeof SLOT_PROOFS !== "undefined"
      ? Object.keys(SLOT_PROOFS).filter((k) => k.startsWith(skPre) && SLOT_PROOFS[k]).map((k) => SLOT_PROOFS[k]).join(", ")
      : "";
    const sch = typeof getFormSchema === "function" ? getFormSchema(act) : null;
    const details = isLand ? {
      state: lf.state, division: lf.division, district: lf.district, taluka: lf.taluka,
      village: lf.village, searchBy: lf.searchBy, docNo: lf.query,
      gatNo: `${lf.village}, ता. ${lf.taluka}, जि. ${lf.district}`
    } : (sch && sch.customForm && typeof collectDynServiceFields === "function"
      ? collectDynServiceFields(act, allProofs)
      : (typeof collectStaticFallbackDetails === "function"
        ? collectStaticFallbackDetails(act, mb, allProofs)
        : {
            aadhaarNo: cAadhaar?.value.replace(/\D/g, "") || "",
            linkedMobile: cLinkedMob?.value.replace(/\D/g, "").slice(-10) || mb,
            docNo: cDocNo?.value.trim() || "", dob: cDob?.value.trim() || "",
            dobProof: allProofs, fatherName: cRel?.value.trim() || "",
            gatNo: cGat?.value.trim() || "", address: cAddr?.value.trim() || ""
          }));
    const first = atts[0] || {};
    PORTAL_CART.push({
      uid: "c_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      cardType: act.id,
      subOptId: (typeof SUB !== "undefined" && SUB) ? SUB.sid : "",
      cardLabel: act.lbl,
      rate: Number(act.rate) || 50,
      requestMode: typeof MODE !== "undefined" ? MODE : "no_pdf",
      customerName: nm,
      mobile: mb,
      password: cPass?.value.trim() || "",
      fileName: atts.map((a) => a.name).join(", "),
      mime: first.mime || "",
      dataUrl: first.dataUrl || "",
      attachments: atts,
      details
    });
    saveCart();
    if (typeof showServiceListPage === "function") showServiceListPage(true);
    openCartModal();
  };

  window.removeCartItem = (idx) => {
    const it = PORTAL_CART[idx];
    const doRemove = () => {
      PORTAL_CART.splice(idx, 1);
      saveCart();
      renderCartModalBody();
    };
    if (it && window.PortalMotion?.showConfirmDialog) {
      window.PortalMotion.showConfirmDialog("सेवा काढून टाका", `"${it.cardLabel}" कार्टमधून काढायची का?`, doRemove);
    } else {
      doRemove();
    }
  };

  window.onPickCartPayProof = async (inp) => {
    const f = inp.files && inp.files[0];
    inp.value = "";
    if (!f) return;
    const errEl = document.getElementById("cartErrOut");
    if (f.size < 4096) {
      if (errEl) errEl.textContent = "⚠️ पेमेंट स्क्रीनशॉट खूप छोटा/रिकामा आहे!";
      return;
    }
    const dataUrl = await readB64(f);
    if (String(f.type || "").startsWith("image/")) {
      const dimOk = await new Promise((res) => {
        const im = new Image();
        im.onload = () => res(im.width >= 200 && im.height >= 200);
        im.onerror = () => res(false);
        im.src = dataUrl;
      });
      if (!dimOk) {
        if (errEl) errEl.textContent = "⚠️ कृपया स्पष्ट पेमेंट स्क्रीनशॉट निवडा.";
        return;
      }
    }
    if (errEl) errEl.textContent = "";
    CART_PAY_PROOF = { name: f.name, kb: Math.max(1, Math.round(f.size / 1024)), dataUrl };
    renderCartModalBody();
  };

  window.applyCartCoupon = async () => {
    const cIn = document.getElementById("cartCoupIn");
    const errEl = document.getElementById("cartErrOut");
    const code = (cIn?.value || "").trim().toUpperCase();
    if (!code || !PORTAL_CART.length) { CART_COUPON = { code: "", discount: 0 }; renderCartModalBody(); return; }
    const total = PORTAL_CART.reduce((s, x) => s + (Number(x.rate) || 0), 0);
    try {
      const res = await fetch("/api/validate-coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ couponCode: code, customRate: total, buyerMobile: PORTAL_CART[0]?.mobile || "" })
      });
      const r = await res.json().catch(() => ({ ok: false }));
      if (r && r.ok) {
        CART_COUPON = { code: r.couponCode, discount: r.discount };
        window.PortalMotion?.hapticTick?.(8);
        renderCartModalBody();
      } else {
        CART_COUPON = { code: "", discount: 0 };
        renderCartModalBody();
        const nextErr = document.getElementById("cartErrOut");
        if (nextErr) nextErr.textContent = r?.error || "❌ अवैध किंवा कालबाह्य कूपन कोड.";
      }
    } catch {
      if (errEl) errEl.textContent = "नेटवर्क त्रुटी — कूपन तपासता आले नाही.";
    }
  };

  function getCartFinalAmt() {
    const tot = PORTAL_CART.reduce((s, x) => s + (Number(x.rate) || 0), 0);
    return Math.max(1, tot - (Number(CART_COUPON.discount) || 0));
  }

  function renderCartModalBody() {
    const body = document.getElementById("cartModalBody");
    if (!body) return;
    if (!PORTAL_CART.length) {
      body.innerHTML = `<div style="text-align:center;padding:18px;color:#64748B;font-weight:800;">🛒 कार्ट सध्या रिकामा आहे.<br/><small>कोणतीही सेवा भरून 'कार्टमध्ये जोडा' दाबा म्हणजे एकत्र पेमेंट करता येईल.</small></div>`;
      return;
    }
    const baseTot = PORTAL_CART.reduce((s, x) => s + (Number(x.rate) || 0), 0);
    const finalAmt = getCartFinalAmt();
    const rzpAvail = !!(typeof CFG !== "undefined" && CFG.razorpayEnabled);
    const onlyRzp = !!(rzpAvail && CFG.manualUpiDisabled);
    if (!rzpAvail) CART_PAY_MODE = "upi";
    if (onlyRzp) CART_PAY_MODE = "razorpay";
    const upiUri = (typeof CFG !== "undefined" && CFG.upi)
      ? `upi://pay?pa=${encodeURIComponent(String(CFG.upi).trim())}&pn=${encodeURIComponent(CFG.shop || "PARTH ONLINE SEVA")}&am=${finalAmt}&cu=INR`
      : "";
    const commonDocs = (() => {
      const map = new Map();
      PORTAL_CART.forEach((it) => {
        const card = Array.isArray(CFG?.cards) ? CFG.cards.find((c) => c.id === it.cardType) : null;
        (card?.docs || []).forEach((d) => { const k = String(d || "").trim(); if (k && !map.has(k)) map.set(k, true); });
      });
      return [...map.keys()].slice(0, 6);
    })();
    body.innerHTML = `
      ${commonDocs.length ? `<div style="background:#EFF6FF;border:1px solid #93C5FD;border-radius:9px;padding:6px 9px;margin-bottom:7px;font-size:11px;color:#1E3A8A;"><b>📎 एकत्रित कॉमन कागदपत्रे (${commonDocs.length}):</b> ${esc(commonDocs.join(" • "))}</div>` : ""}
      <div style="max-height:190px;overflow-y:auto;margin-bottom:8px;">
        ${PORTAL_CART.map((it, idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 9px;border:1px solid #CBD5E1;border-radius:10px;margin-bottom:5px;background:#F8FAFC;font-size:12px;">
            <div style="min-width:0;flex:1;"><b>${idx + 1}. ${esc(it.cardLabel)}</b><div style="font-size:11px;color:#475569;">👤 ${esc(it.customerName)} (${esc(it.mobile)})</div></div>
            <b style="color:#15803D;">₹${it.rate}</b>
            <button type="button" class="slot-rm" onclick="removeCartItem(${idx})">✕</button>
          </div>`).join("")}
      </div>
      <div style="display:flex;gap:6px;margin-bottom:7px;">
        <input id="cartCoupIn" value="${esc(CART_COUPON.code)}" placeholder="🎟️ कूपन / रेफरल कोड (REF...)" style="padding:7px 9px;font-size:12px;margin:0;flex:1;" />
        <button type="button" class="cat" onclick="applyCartCoupon()">लागू करा</button>
      </div>
      <div style="background:#ECFDF5;border:1.5px solid #16A34A;border-radius:10px;padding:8px 10px;font-size:13px;font-weight:900;color:#065F46;margin-bottom:8px;">
        एकूण ${PORTAL_CART.length} सेवा • देय रक्कम: <span id="cartTotalAmt" style="font-variant-numeric:tabular-nums;">₹${finalAmt}</span>${CART_COUPON.discount ? ` (सूट ₹${CART_COUPON.discount})` : ""}
      </div>
      ${(rzpAvail && !onlyRzp) ? `<div class="tabs" style="margin:0 0 8px;">
        <button type="button" class="tab ${CART_PAY_MODE === "razorpay" ? "act" : ""}" onclick="window.__setCartPayMode('razorpay')">💳 Razorpay</button>
        <button type="button" class="tab ${CART_PAY_MODE === "upi" ? "act" : ""}" onclick="window.__setCartPayMode('upi')">📷 UPI QR</button>
      </div>` : ""}
      ${CART_PAY_MODE === "upi" ? `
        <div style="text-align:center;background:#FFF;border:1px solid #CBD5E1;border-radius:10px;padding:8px;margin-bottom:8px;">
          <canvas id="cartQrCanvas" width="150" height="150" style="display:block;margin:0 auto 5px;"></canvas>
          <a class="btn" style="background:#1D4ED8;color:#FFF;padding:8px;font-size:12.5px;margin:4px 0 6px;" href="${upiUri || "#"}">💳 GPay / PhonePe ने ₹${finalAmt} भरा</a>
          <input id="cartUtrIn" inputmode="numeric" maxlength="25" placeholder="अचूक १२ अंकी UTR क्र. (उदा. 436312345678) *" style="padding:8px;font-size:13px;margin-bottom:6px;" />
          <label class="slot-btn" style="margin:0 auto;justify-content:center;">📁 ${CART_PAY_PROOF ? `✅ ${esc(CART_PAY_PROOF.name)}` : "पेमेंट स्क्रीनशॉट जोडा *"}<input type="file" accept="image/*,application/pdf" class="hid" onchange="onPickCartPayProof(this)" /></label>
        </div>` : ""}
      <button type="button" id="btnCartSubmitAll" class="btn btn-pay" onclick="submitCartOrders()">✅ सर्व ${PORTAL_CART.length} सेवा एकत्र पाठवा (₹${finalAmt})</button>
      <div id="cartErrOut" style="color:#B91C1C;font-size:12px;font-weight:800;margin-top:6px;"></div>
    `;
    if (CART_PAY_MODE === "upi" && upiUri && typeof drawQrOnCanvas === "function") {
      const cv = document.getElementById("cartQrCanvas");
      if (cv) drawQrOnCanvas(cv.getContext("2d"), upiUri, 0, 0, 150);
    }
  }
  window.__setCartPayMode = (m) => { CART_PAY_MODE = m; renderCartModalBody(); };

  window.openCartModal = () => {
    const m = document.getElementById("cartModalBg");
    if (!m) return;
    renderCartModalBody();
    const api = m.__pmSheet || window.PortalMotion?.enhanceBottomSheet?.(m);
    if (api) api.open();
    else m.classList.add("open");
  };
  window.closeCartModal = () => {
    const m = document.getElementById("cartModalBg");
    if (!m) return;
    if (m.__pmSheet) m.__pmSheet.close(false);
    else m.classList.remove("open");
  };

  let __cartSubmitBusy = false;
  let __activeCartClientId = "";
  let __activeCartCtrl = null;
  function renderCartProg(pct, msg) {
    const errEl = document.getElementById("cartErrOut");
    if (!errEl || !errEl.parentElement) return;
    let box = document.getElementById("cartProgBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "cartProgBox";
      box.className = "pm-prog-wrap";
      errEl.parentElement.insertBefore(box, errEl);
    }
    if (pct == null && !msg) { box.remove(); return; }
    const hasPct = typeof pct === "number" && pct >= 0 && pct <= 100;
    box.innerHTML = `<div class="pm-prog-row"><span>${escAttr(msg || "कार्ट अपलोड होत आहे...")}${hasPct ? ` <b>${pct}%</b>` : ""}</span>${__activeCartCtrl && (!hasPct || pct < 100) ? `<button type="button" class="pm-cancel-btn" onclick="window.__cancelCartUpload?.()">रद्द करा</button>` : ""}</div>${hasPct ? `<div class="pm-prog-track"><div class="pm-prog-fill" style="width:${pct}%"></div></div>` : ""}`;
  }
  window.__cancelCartUpload = () => { try { __activeCartCtrl?.abort(); } catch {} };
  let __activeCartClientSig = "";
  function ensureCartClientId() {
    const sig = PORTAL_CART.map((x) => `${x.cardType}:${x.subOptId || ""}`).join(",") + "|" + (CART_COUPON.code || "");
    if (!__activeCartClientId || (__activeCartClientSig && __activeCartClientSig !== sig)) {
      __activeCartClientId = `cart_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      __activeCartClientSig = sig;
    }
    return __activeCartClientId;
  }
  async function finalizeCartSubmit(extra = {}) {
    const errEl = document.getElementById("cartErrOut");
    const sb = document.getElementById("btnCartSubmitAll");
    const agCode = sessionStorage.getItem(K_AGENT) || "";
    const utr = (document.getElementById("cartUtrIn")?.value || "").trim();
    const cartClientId = ensureCartClientId();
    const payload = {
      clientOrderId: cartClientId,
      items: PORTAL_CART,
      couponCode: CART_COUPON.code || "",
      utr,
      payProofUrl: CART_PAY_PROOF ? CART_PAY_PROOF.dataUrl : "",
      agentCode: agCode,
      ...extra
    };
    __activeCartCtrl = typeof AbortController === "function" ? new AbortController() : null;
    const doCart = async () => {
      const net = window.PortalMotion?.network;
      if (net?.uploadJson) {
        return net.uploadJson("/api/submit-cart", payload, {
          idempotencyKey: cartClientId,
          deadlineKey: "upload",
          signal: __activeCartCtrl?.signal,
          onProgress: ({ pct }) => {
            renderCartProg(pct < 100 ? pct : null, pct < 100 ? "📤 कार्ट फाईल्स अपलोड होत आहेत..." : "⏳ सर्व्हर पडताळणी सुरू...");
          }
        });
      }
      const fetcher = net?.fetch || fetch;
      const res = await fetcher("/api/submit-cart", {
        method: "POST",
        deadlineKey: "upload",
        idempotencyKey: cartClientId,
        retries: 1,
        headers: { "Content-Type": "application/json", "X-Idempotency-Key": cartClientId },
        body: JSON.stringify(payload)
      });
      const j = await res.json().catch(() => ({ ok: false }));
      if (!res.ok && !j.error) j.error = "ऑर्डर सबमिट होऊ शकली नाही.";
      return j;
    };
    let j;
    try {
      j = (sb && window.PortalMotion?.runButtonProgress)
        ? await window.PortalMotion.runButtonProgress(sb, doCart, { pendingText: "कार्ट पाठवत आहे..." })
        : await doCart();
    } catch (err) {
      renderCartProg(null, "");
      __activeCartCtrl = null;
      if (errEl) {
        errEl.textContent = err?.isCancel
          ? "अपलोड रद्द केला — कार्ट मधील माहिती सुरक्षित आहे."
          : (err?.isTimeout ? "अपलोड वेळ (Timeout) संपली — कृपया पुन्हा प्रयत्न करा." : "नेटवर्क त्रुटी — कृपया पुन्हा प्रयत्न करा.");
      }
      if (sb) sb.disabled = false;
      __cartSubmitBusy = false;
      return;
    }
    renderCartProg(null, "");
    __activeCartCtrl = null;
    __cartSubmitBusy = false;
    if (!j || j.skipped) { if (sb) sb.disabled = false; return; }
    if (!j.ok && !(j.idempotentReplay && (j.token || (Array.isArray(j.tokens) && j.tokens.length)))) {
      if (j.conflict || !j.duplicate) { __activeCartClientId = ""; __activeCartClientSig = ""; }
      if (errEl) errEl.textContent = j.error || "सबमिट त्रुटी";
      if (sb) sb.disabled = false;
      return;
    }
    __activeCartClientId = "";
    __activeCartClientSig = "";
    const tokens = Array.isArray(j.tokens) ? j.tokens : [j.token];
    try {
      const prev = JSON.parse(localStorage.getItem("parth_recent_tokens_v1") || "[]");
      tokens.forEach((tk, i) => prev.unshift({ token: tk, label: PORTAL_CART[i]?.cardLabel || "कार्ट सेवा", ts: Date.now() }));
      localStorage.setItem("parth_recent_tokens_v1", JSON.stringify(prev.slice(0, 8)));
    } catch {}
    const totalPaid = getCartFinalAmt();
    const custNm = PORTAL_CART[0]?.customerName || "ग्राहक";
    const custMb = String(PORTAL_CART[0]?.mobile || "").replace(/\D/g, "").slice(-10);
    PORTAL_CART = [];
    CART_PAY_PROOF = null;
    CART_COUPON = { code: "", discount: 0 };
    saveCart();
    closeCartModal();
    if (typeof formCard !== "undefined") formCard.style.display = "none";
    if (typeof svcListPage !== "undefined") svcListPage.className = "hid";
    if (typeof doneBox !== "undefined") {
      doneBox.style.display = "block";
      tkOut.textContent = tokens.map((t) => "#" + t).join(", ");
      if (typeof doneSvcMeta !== "undefined") doneSvcMeta.textContent = `🛒 एकत्र कार्ट (${tokens.length} सेवा) • 👤 ${custNm} • ₹${totalPaid}`;
      if (typeof doneTicketQrCanvas !== "undefined" && typeof drawQrOnCanvas === "function") {
        drawQrOnCanvas(doneTicketQrCanvas.getContext("2d"), `${location.origin}/track?q=${encodeURIComponent(tokens[0] || "")}`, 0, 0, 136);
      }
      const refCode = custMb.length === 10 ? ("REF" + custMb.slice(-6)) : "";
      const refEl = document.getElementById("doneReferralStrip");
      if (refEl && refCode) {
        refEl.classList.remove("hid");
        const rc = document.getElementById("doneRefCodeTxt");
        if (rc) rc.textContent = refCode;
        window.__LAST_REF_CODE = refCode;
      }
    }
    if (typeof updateStickyBar === "function") updateStickyBar();
  }

  window.submitCartOrders = async () => {
    const errEl = document.getElementById("cartErrOut");
    if (!PORTAL_CART.length || __cartSubmitBusy) return;
    const sb = document.getElementById("btnCartSubmitAll");
    if (errEl) errEl.textContent = "";
    if (CART_PAY_MODE !== "razorpay") {
      const uRaw = document.getElementById("cartUtrIn")?.value || "";
      const validUtr = typeof isValidPortalUtr === "function" ? isValidPortalUtr(uRaw) : /^\d{12}$|^T\d{18,24}$/.test(uRaw.replace(/[^0-9A-Za-z]/g, "").toUpperCase());
      if (!validUtr || !CART_PAY_PROOF) {
        if (errEl) errEl.textContent = "⚠️ अचूक १२ अंकी UTR क्रमांक आणि पेमेंट यशस्वी स्क्रीनशॉट जोडा.";
        return;
      }
      __cartSubmitBusy = true;
      await finalizeCartSubmit();
      return;
    }
    __cartSubmitBusy = true;
    if (sb) { sb.disabled = true; sb.setAttribute("aria-busy", "true"); }
    const cartClientId = ensureCartClientId();
    try {
      let ord = null;
      try {
        const r = await fetch("/api/create-razorpay-order", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Idempotency-Key": cartClientId },
          body: JSON.stringify({ clientOrderId: cartClientId, cartItems: PORTAL_CART.map((x) => ({ cardType: x.cardType, subOptId: x.subOptId })), couponCode: CART_COUPON.code || "", buyerMobile: PORTAL_CART[0]?.mobile || "" })
        });
        ord = await r.json().catch(() => ({ ok: false }));
      } catch {
        ord = { ok: false, ambiguousTimeout: true };
      }
      if ((!ord || !ord.ok) && ord?.ambiguousTimeout) {
        try {
          const recR = await fetch(`/api/checkout/reconcile?clientOrderId=${encodeURIComponent(cartClientId)}`);
          const rec = await recR.json().catch(() => null);
          if (rec?.orderSubmitted && rec?.token) {
            __activeCartClientId = ""; __activeCartClientSig = ""; __cartSubmitBusy = false;
            PORTAL_CART = []; saveCart(); closeCartModal();
            if (typeof doneBox !== "undefined") { doneBox.style.display = "block"; tkOut.textContent = "#" + rec.token; }
            if (typeof updateStickyBar === "function") updateStickyBar();
            return;
          }
          if (rec?.rzpOrderId && !rec?.alreadyPaid) {
            ord = { ok: true, orderId: rec.rzpOrderId, amount: Math.round((getCartFinalAmt() || 0) * 100), keyId: CFG.razorpayKeyId || "" };
          } else if (rec?.alreadyPaid && rec?.paymentId) {
            ord = { ok: true, recovered: true, alreadyPaid: true, orderId: rec.rzpOrderId, paymentId: rec.paymentId };
          }
        } catch {}
      }
      if (ord?.ok && ord?.recovered && ord?.alreadyPaid) {
        await finalizeCartSubmit({ razorpayOrderId: ord.orderId, razorpayPaymentId: ord.paymentId || "", alreadyPaidRecovered: true });
        return;
      }
      if (ord?.ok && ord.orderId) {
        await (window.ensureRazorpayLoaded ? window.ensureRazorpayLoaded() : Promise.resolve());
      }
      if (ord?.ok && ord.orderId && typeof Razorpay === "function") {
        const rzp = new Razorpay({
          key: ord.keyId || CFG.razorpayKeyId || "", amount: ord.amount, currency: "INR",
          name: CFG.shop, description: `Cart (${PORTAL_CART.length} Services)`, order_id: ord.orderId,
          prefill: { name: PORTAL_CART[0]?.customerName || "", contact: PORTAL_CART[0]?.mobile || "" },
          modal: { ondismiss: () => { if (errEl) errEl.textContent = "पेमेंट रद्द केले."; if (sb) { sb.disabled = false; sb.removeAttribute("aria-busy"); } __cartSubmitBusy = false; } },
          handler: (resp) => finalizeCartSubmit({ razorpayOrderId: resp.razorpay_order_id, razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature })
        });
        rzp.open();
      } else {
        if (ord?.conflict) { __activeCartClientId = ""; __activeCartClientSig = ""; }
        if (errEl) errEl.textContent = ord?.error || "Razorpay त्रुटी — कृपया UPI QR वापरा.";
        if (sb) { sb.disabled = false; sb.removeAttribute("aria-busy"); }
        __cartSubmitBusy = false;
      }
    } catch {
      if (errEl) errEl.textContent = "नेटवर्क त्रुटी — पेमेंट गेटवे सुरू होऊ शकला नाही.";
      if (sb) { sb.disabled = false; sb.removeAttribute("aria-busy"); }
      __cartSubmitBusy = false;
    }
  };

  // Scheme Eligibility Finder
  window.openSchemeFinder = () => document.getElementById("schemeModalBg")?.classList.add("open");
  window.closeSchemeFinder = () => document.getElementById("schemeModalBg")?.classList.remove("open");
  window.runSchemeEligibility = () => {
    const grp = document.getElementById("sfGroup")?.value || "farmer";
    const inc = document.getElementById("sfIncome")?.value || "low";
    const cat = document.getElementById("sfCat")?.value || "obc";
    const out = document.getElementById("sfResults");
    if (!out) return;
    const schemes = [];
    if (grp === "farmer") {
      schemes.push({ t: "🌾 Agristack Farmer ID + PM-KISAN + नमो शेतकरी", d: "दरवर्षी ₹१२,००० व सरकारी कृषी अनुदानासाठी आवश्यक", svc: "farmercard", sub: "new" });
      schemes.push({ t: "📜 डिजिटल ७/१२ व ८-अ (पीक विमा / कर्ज)", d: "पीक विमा व बँक कामासाठी अद्ययावत डिजिटल उतारा", svc: "satbara", sub: "" });
    }
    if (grp === "woman" && inc !== "high") {
      schemes.push({ t: "👩 मुख्यमंत्री माझी लाडकी बहीण / NPCI बँक सीडिंग", d: "लाभाचे पैसे बँकेत येण्यासाठी आधार-बँक NPCI लिंक तपासणी", svc: "npci", sub: "seed" });
      schemes.push({ t: "👩‍🌾 महिला शेतकरी प्रमाणपत्र", d: "शेतकरी महिला योजना व कृषी अनुदानासाठी आवश्यक प्रमाणपत्र", svc: "mahila_shetkari", sub: "" });
    }
    if (grp === "student") {
      if (cat !== "gen") schemes.push({ t: "📑 नॉन-क्रिमिलेअर दाखला", d: "कॉलेज प्रवेश व आरक्षणासाठी आवश्यक", svc: "ncl", sub: "" });
      schemes.push({ t: "🏛️ Maha ID / महासारथी नोंदणी", d: "शासकीय योजना व सेवा पोर्टल ओळखपत्र", svc: "mahasarathi", sub: "new" });
    }
    if (grp === "biz") {
      schemes.push({ t: "🏪 Shop Act (गुमास्ता) व Udyam MSME नोंदणी", d: "व्यवसाय कर्ज, मुद्रा लोन व सबसिडीसाठी आवश्यक नोंदणी", svc: "udyam", sub: "" });
    }
    if (inc === "low") {
      schemes.push({ t: "🩺 आयुष्मान भारत ₹५ लाख मोफत उपचार कार्ड", d: "रेशन कार्डधारकांसाठी मोफत रुग्णालय उपचार कार्ड", svc: "ayushman", sub: "" });
    }
    if (!schemes.length) {
      schemes.push({ t: "🪪 नवीन PAN / Voter ID / आधार सेवा", d: "मूलभूत ओळखपत्र व कार्ड सेवा", svc: "newpan", sub: "new" });
    }
    out.innerHTML = schemes.map((sc) => `
      <div style="background:#F8FAFC;border:1.5px solid #93C5FD;border-radius:10px;padding:9px;margin-top:7px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div><div style="font-weight:900;font-size:12.5px;color:#0b2543;">${sc.t}</div><div style="font-size:11px;color:#475569;">${sc.d}</div></div>
        <button type="button" class="cat act" style="flex-shrink:0;" onclick="closeSchemeFinder();jumpService('${sc.svc}','${sc.sub}')">अर्ज करा →</button>
      </div>
    `).join("");
  };

  // Free Student Tools: Exact-KB Photo/Sign Resizer + Real Binary PDF Maker
  window.openStudentTools = () => document.getElementById("toolsModalBg")?.classList.add("open");
  window.closeStudentTools = () => document.getElementById("toolsModalBg")?.classList.remove("open");

  window.runKbPhotoResize = async () => {
    const fIn = document.getElementById("toolKbFile");
    const targetKb = Math.max(10, Math.min(500, Number(document.getElementById("toolKbTarget")?.value) || 50));
    const preset = document.getElementById("toolKbPreset")?.value || "passport";
    const outEl = document.getElementById("toolKbOut");
    const file = fIn?.files?.[0];
    if (!file) { if (outEl) outEl.textContent = "कृपया आधी फोटो निवडा."; return; }
    const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = dataUrl; });
    const dims = preset === "sign" ? [320, 140] : (preset === "passport" ? [413, 531] : [img.width, img.height]);
    const cv = document.createElement("canvas");
    cv.width = dims[0]; cv.height = dims[1];
    const cx = cv.getContext("2d");
    cx.fillStyle = "#FFFFFF"; cx.fillRect(0, 0, cv.width, cv.height);
    if (preset === "orig") {
      cx.drawImage(img, 0, 0, cv.width, cv.height);
    } else {
      const scale = Math.min(cv.width / img.width, cv.height / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      cx.drawImage(img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    }
    let lo = 0.12, hi = 0.96, best = cv.toDataURL("image/jpeg", 0.75);
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      const cand = cv.toDataURL("image/jpeg", mid);
      const kb = (cand.length - 23) * 0.75 / 1024;
      if (kb <= targetKb) { best = cand; lo = mid; } else hi = mid;
    }
    const finalKb = Math.max(1, Math.round((best.length - 23) * 0.75 / 1024));
    outEl.innerHTML = `<img src="${best}" class="pm-img-passport" width="126" height="162" alt="नवीन तयार केलेला पासपोर्ट फोटो" onerror="window.PortalMotion?.handleImgError?.(this)" style="display:block;margin:6px auto;" />
      <div style="font-size:12px;font-weight:900;color:#15803D;margin-bottom:5px;">✅ तयार साईझ: ${finalKb} KB (${cv.width}×${cv.height} px)</div>
      <a class="btn btn-pay" style="padding:8px;font-size:12.5px;" href="${best}" download="Parth_Resized_${finalKb}KB.jpg">⬇️ डाउनलोड करा (${finalKb} KB JPG)</a>`;
  };

  window.runImagesToPdf = async () => {
    const fIn = document.getElementById("toolPdfFiles");
    const outEl = document.getElementById("toolPdfOut");
    const files = [...(fIn?.files || [])].slice(0, 8);
    if (!files.length) { if (outEl) outEl.textContent = "कृपया किमान १ फोटो निवडा."; return; }
    outEl.textContent = "⏳ PDF तयार होत आहे...";
    const pages = [];
    for (const f of files) {
      const raw = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); });
      const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = raw; });
      const maxW = 1240, scale = Math.min(1, maxW / img.width);
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cx = cv.getContext("2d"); cx.fillStyle = "#FFF"; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
      const jpgB64 = cv.toDataURL("image/jpeg", 0.82).split(",")[1];
      const binStr = atob(jpgB64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      pages.push({ w, h, bytes });
    }
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let pos = 0;
    const pushStr = (s) => { const b = enc.encode(s); chunks.push(b); pos += b.length; };
    const pushBin = (b) => { chunks.push(b); pos += b.length; };
    pushStr("%PDF-1.4\n");
    // Obj 1: Catalog, Obj 2: Pages
    const pageObjIds = [];
    let nextId = 3;
    pages.forEach(() => { pageObjIds.push({ pg: nextId++, res: nextId++, ct: nextId++, im: nextId++ }); });
    const addObj = (id, fn) => { offsets[id] = pos; pushStr(`${id} 0 obj\n`); fn(); pushStr("\nendobj\n"); };
    addObj(1, () => pushStr("<< /Type /Catalog /Pages 2 0 R >>"));
    addObj(2, () => pushStr(`<< /Type /Pages /Kids [${pageObjIds.map((p) => `${p.pg} 0 R`).join(" ")}] /Count ${pages.length} >>`));
    pages.forEach((p, idx) => {
      const ids = pageObjIds[idx];
      const ptW = 595, ptH = Math.round(595 * p.h / p.w);
      addObj(ids.pg, () => pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources ${ids.res} 0 R /Contents ${ids.ct} 0 R >>`));
      addObj(ids.res, () => pushStr(`<< /XObject << /Im0 ${ids.im} 0 R >> >>`));
      const stream = `q ${ptW} 0 0 ${ptH} 0 0 cm /Im0 Do Q`;
      addObj(ids.ct, () => pushStr(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
      addObj(ids.im, () => {
        pushStr(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
        pushBin(p.bytes);
        pushStr("\nendstream");
      });
    });
    const xrefPos = pos;
    pushStr(`xref\n0 ${nextId}\n0000000000 65535 f \n`);
    for (let i = 1; i < nextId; i++) pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    pushStr(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
    const blob = new Blob(chunks, { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    outEl.innerHTML = `<div style="font-size:12px;font-weight:900;color:#15803D;margin:6px 0;">✅ ${pages.length} पानांची PDF तयार झाली (${Math.round(blob.size / 1024)} KB)</div>
      <a class="btn btn-pay" style="padding:8px;font-size:12.5px;" href="${url}" download="Parth_Docs_${pages.length}Pages.pdf">⬇️ तयार PDF डाउनलोड करा</a>`;
  };

  // Visual Timeline + Expiry Renewal on Track + Done Receipt & Referral
  window.renewFromTrackOrder = (idx) => {
    const o = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS[idx] : null;
    if (!o) return;
    const d = o.details || {};
    if (typeof cName !== "undefined" && o.customerName) cName.value = o.customerName;
    if (typeof cMob !== "undefined" && o.mobile) cMob.value = o.mobile;
    if (typeof DYN_VALS !== "undefined") {
      Object.assign(DYN_VALS, d);
    }
    if (typeof jumpService === "function") jumpService(o.cardType || "income", o.subOptId || "");
  };

  // Enhance runTrackSearch safely after definition
  const origTrack = window.runTrackSearch;
  if (typeof origTrack === "function") {
    window.runTrackSearch = async function (...args) {
      await origTrack.apply(this, args);
      const out = document.getElementById("trackOut");
      const list = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS : [];
      if (!out || !list.length) return;
      const cards = [...out.children];
      const totPaid = list.filter((x) => x.status !== "Rejected").reduce((s, x) => s + (Number(x.rate) || 0), 0);
      const doneCnt = list.filter((x) => x.status === "Done").length;
      const loyBonus = Number(window.LAST_TRACK_LOYALTY || 0);
      out.insertAdjacentHTML("afterbegin", `<div style="background:#EFF6FF;border:1px solid #93C5FD;border-radius:10px;padding:7px 10px;margin-bottom:8px;font-size:11.5px;font-weight:800;color:#1E3A8A;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;"><span>📒 ग्राहक पासबुक: <b>${list.length}</b> अर्ज (पूर्ण: <b>${doneCnt}</b>)</span><span>💰 एकूण जमा: <b>₹${totPaid}</b>${loyBonus > 0 ? ` • <b style="color:#B45309;">🎁 बोनस ₹${loyBonus}</b>` : ""}</span></div>`);
      list.forEach((o, idx) => {
        const card = cards[idx];
        if (!card) return;
        const stepNum = o.status === "Done" ? 3 : ((o.status === "Accepted" || o.status === "Processing") ? 2 : 1);
        const isRev = o.status === "Reverted", isRej = o.status === "Rejected";
        const barHtml = `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:7px 0;font-size:10px;font-weight:900;text-align:center;">
          <div style="padding:4px;border-radius:6px;background:${stepNum >= 1 ? "#DCFCE7;color:#15803D" : "#E2E8F0;color:#64748B"};">१. अर्ज प्राप्त ✓</div>
          <div style="padding:4px;border-radius:6px;background:${isRev ? "#FFEDD5;color:#C2410C" : (stepNum >= 2 ? "#DBEAFE;color:#1D4ED8" : "#F1F5F9;color:#64748B")};">${isRev ? "🔁 दुरुस्ती हवी" : "२. काम सुरू"}</div>
          <div style="padding:4px;border-radius:6px;background:${isRej ? "#FEE2E2;color:#DC2626" : (stepNum >= 3 ? "#DCFCE7;color:#15803D" : "#F1F5F9;color:#64748B")};">${isRej ? "❌ रद्द" : "३. तयार PDF"}</div>
        </div>`;
        card.insertAdjacentHTML("afterbegin", barHtml);
        if (o.govtAppNo || o.deliveryStatus) {
          const dMap = { ready_shop: "📦 कार्ड केंद्रात तयार आहे", handed_over: "✅ ग्राहकाने कार्ड नेले", dispatched: "🚚 पोस्ट/एजंटकडे पाठवले" };
          card.insertAdjacentHTML("beforeend", `<div style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#F1F5F9;border:1px solid #CBD5E1;font-size:11.5px;font-weight:800;color:#0F172A;display:flex;gap:8px;flex-wrap:wrap;">${o.govtAppNo ? `<span>🏛️ अर्ज क्र.: <b style="color:#1D4ED8;">${esc(o.govtAppNo)}</b></span>` : ""}${o.deliveryStatus ? `<span>${esc(dMap[o.deliveryStatus] || o.deliveryStatus)}</span>` : ""}</div>`);
        }
        card.insertAdjacentHTML("beforeend", `<div style="margin-top:5px;"><button type="button" class="cat" style="background:#FFF;border-color:#CBD5E1;color:#334155;font-size:11px;padding:4px 9px;" onclick="downloadOrderSummary(${idx})">📄 अर्ज तपशील Summary डाउनलोड</button></div>`);
        if (Number(o.extraFeeReq) > 0) {
          const rzpOn = !!(typeof CFG !== "undefined" && CFG.razorpayEnabled);
          card.insertAdjacentHTML("beforeend", `<div style="margin-top:8px;padding:9px;border-radius:10px;background:#FFFBEB;border:1.5px solid #F59E0B;font-size:12px;">
            <div style="font-weight:900;color:#B45309;">💳 अतिरिक्त शुल्क रिक्वेस्ट: ₹${o.extraFeeReq}</div>
            <div style="font-size:11px;color:#78350F;margin:2px 0 6px;">कारण: ${esc(o.extraFeeNote || "सरकारी/प्रिंट शुल्क")}</div>
            ${!rzpOn || !CFG.manualUpiDisabled ? `<div style="margin-bottom:5px;">
              <input id="extUtr_${idx}" inputmode="numeric" maxlength="25" placeholder="१२ अंकी UTR क्र. (UPI असल्यास)" style="padding:6px;font-size:11.5px;margin-bottom:4px;" />
              <input id="extFile_${idx}" type="file" accept="image/*" style="font-size:11px;" />
            </div>` : ""}
            <button type="button" class="btn" style="margin:0;padding:7px;font-size:12px;background:#B45309;color:#FFF;" onclick="payTrackExtraFee(${idx})">✅ ₹${o.extraFeeReq} अतिरिक्त फी भरा</button>
            <div id="extMsg_${idx}" style="font-size:11px;font-weight:800;margin-top:4px;"></div>
          </div>`);
        }
        const renewable = ["income", "ncl", "shopact", "fssai", "rcdl"].includes(o.cardType);
        if (o.status === "Done" && renewable) {
          const daysOld = o.ts ? Math.floor((Date.now() - Number(o.ts)) / 86400000) : 0;
          const warn = daysOld >= 300 ? `⚠️ तुमचा दाखला ${daysOld} दिवसांचा जुना झाला आहे — ` : "";
          card.insertAdjacentHTML("beforeend", `<div style="margin-top:7px;padding:7px 9px;border-radius:8px;background:#EFF6FF;border:1px solid #93C5FD;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;font-weight:800;color:#1E3A8A;"><span>🔔 ${warn}पुढील नूतनीकरण जुन्याच माहितीवर करा</span><button type="button" class="cat" style="background:#1D4ED8;color:#FFF;border-color:#1D4ED8;padding:3px 9px;font-size:11px;" onclick="renewFromTrackOrder(${idx})">🔄 १-क्लिक रिन्यू</button></div>`);
        }
      });
    };
  }

  window.payTrackExtraFee = async (idx) => {
    const o = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS[idx] : null;
    if (!o) return;
    const msgEl = document.getElementById("extMsg_" + idx);
    const reqJson = (u, o) => window.PortalMotion?.http?.requestJson
      ? window.PortalMotion.http.requestJson(u, o)
      : fetch(u, o).then(async (r) => {
          const d = await r.json().catch(() => ({ ok: false }));
          return r.ok && d?.ok !== false ? { ...d, ok: true, status: r.status } : { ...d, ok: false, status: r.status, error: d?.error || `HTTP ${r.status}` };
        }).catch(() => ({ ok: false, status: 0, error: "नेटवर्क त्रुटी." }));
    const sendExtra = async (extra = {}) => {
      const r = await reqJson("/api/pay-extra-fee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: o.id, ...extra })
      });
      if (r.ok) {
        if (msgEl) { msgEl.style.color = "#15803D"; msgEl.textContent = "✅ अतिरिक्त शुल्क यशस्वीरीत्या जमा झाले!"; }
        setTimeout(() => typeof runTrackSearch === "function" && runTrackSearch(), 700);
      } else if (msgEl) {
        msgEl.style.color = "#B91C1C";
        msgEl.textContent = `${r.error || "पेमेंट त्रुटी"}${r.correlationId ? ` (Ref: ${r.correlationId})` : ""}`;
      }
    };
    const utr = (document.getElementById("extUtr_" + idx)?.value || "").trim();
    const f = document.getElementById("extFile_" + idx)?.files?.[0];
    if (utr || f) {
      if (!f) { if (msgEl) { msgEl.style.color = "#B91C1C"; msgEl.textContent = "कृपया पेमेंट स्क्रीनशॉट निवडा."; } return; }
      const b64 = await readB64(f);
      return sendExtra({ utr, payProofUrl: b64 });
    }
    if (typeof CFG !== "undefined" && CFG.razorpayEnabled) {
      await (window.ensureRazorpayLoaded ? window.ensureRazorpayLoaded() : Promise.resolve());
    }
    if (typeof CFG !== "undefined" && CFG.razorpayEnabled && typeof Razorpay === "function") {
      const r = await reqJson("/api/create-razorpay-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ extraOrderId: o.id }) });
      if (r.ok && r.orderId) {
        new Razorpay({
          key: r.keyId, amount: Number(o.extraFeeReq) * 100, currency: "INR", name: CFG.shop,
          description: `Extra Fee #${o.token}`, order_id: r.orderId,
          handler: (resp) => sendExtra({ razorpayOrderId: resp.razorpay_order_id, razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature })
        }).open();
        return;
      } else if (!r.ok && msgEl) {
        msgEl.style.color = "#B91C1C";
        msgEl.textContent = `${r.error || "पेमेंट गेटवे सुरू होऊ शकला नाही."}${r.correlationId ? ` (Ref: ${r.correlationId})` : ""}`;
        return;
      }
    }
    if (msgEl) { msgEl.style.color = "#B91C1C"; msgEl.textContent = "कृपया १२ अंकी UTR व स्क्रीनशॉट जोडा."; }
  };

  // Wrap sendFinalOrder to inject agentCode + Done Referral Code box + quick receipt
  const origSend = window.sendFinalOrder;
  if (typeof origSend === "function") {
    window.sendFinalOrder = async function (extra = {}) {
      const agCode = sessionStorage.getItem(K_AGENT) || "";
      const out = await origSend.call(this, { ...extra, ...(agCode ? { agentCode: agCode } : {}) });
      const mb = (cMob?.value || "").replace(/\D/g, "").slice(-10);
      const refCode = mb.length === 10 ? ("REF" + mb.slice(-6)) : "";
      const refEl = document.getElementById("doneReferralStrip");
      if (refEl && refCode) {
        refEl.classList.remove("hid");
        const rc = document.getElementById("doneRefCodeTxt");
        if (rc) rc.textContent = refCode;
        window.__LAST_REF_CODE = refCode;
      }
      return out;
    };
  }

  window.shareMyReferralCode = () => {
    const code = window.__LAST_REF_CODE || "";
    const url = `${location.origin}/?ref=${encodeURIComponent(code)}`;
    const msg = `नमस्कार! *${CFG?.shop || "PARTH ONLINE SEVA"}* वरून ऑनलाईन दाखले, PAN, ७/१२ घरबसल्या काढा.\n🎁 माझा रेफरल कोड *${code}* वापरा आणि ₹१५ झटपट सूट मिळवा:\n🌐 ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  };

  // FAQ Render
  function renderFaq() {
    const box = document.getElementById("portalFaqCard");
    if (!box) return;
    const items = [
      ["💳 पेमेंट कट झाले पण टोकन क्रमांक दिसला नाही तर?", "अजिबात काळजी करू नका — 'ट्रॅक / डाउनलोड' टॅबमध्ये तुमचा मोबाईल क्र. टाका किंवा पेमेंट स्क्रीनशॉटसह WhatsApp मदत वर पाठवा."],
      ["⏱️ दाखले व कार्ड किती वेळात WhatsApp वर मिळतात?", "डिजिटल ७/१२, ८-अ व PVC कार्ड १५–३० मिनिटांत, तर सेतू दाखले व नवीन PAN साधारण १–७ दिवसांत तयार होऊन थेट तुमच्या WhatsApp वर PDF येते."],
      ["🔁 अर्जामध्ये काही चूक / अस्पष्ट फोटो असल्यास?", "आम्ही ऑर्डर 'Reverted' करतो — ट्रॅक पेजवर तुम्हाला पुन्हा फोटो अपलोड करण्याचा पर्याय मिळेल, नव्याने पैसे भरावे लागत नाहीत."],
      ["📝 स्वयंघोषणापत्र कुठून आणायचे?", "कागदपत्रे अपलोड पेजवरच 'भरलेले स्वयंघोषणापत्र डाउनलोड / थेट जोडा' बटण दिले आहे."]
    ];
    box.innerHTML = `<div class="card" style="margin-top:12px;">
      <div style="font-weight:900;color:#0b2543;font-size:13.5px;margin-bottom:6px;">सामान्य प्रश्न व मदत (FAQ)</div>
      ${items.map(([q, a]) => `<details style="border-bottom:1px solid #E2E8F0;padding:6px 0;font-size:12px;"><summary style="font-weight:800;cursor:pointer;color:#1E293B;">${q}</summary><div style="color:#475569;margin-top:4px;line-height:1.45;">${a}</div></details>`).join("")}
    </div>`;
  }

  // Reverted order alert check + Prefill referral/svc on load
  const origFetch = window.fetch;
  if (typeof window !== "undefined") {
    window.addEventListener("DOMContentLoaded", async () => {
      updateCartBadge();
      renderFaq();
      applyPortalLang(PORTAL_LANG);
      if (window.__PORTAL_PREFILL_COUPON && typeof cCouponIn !== "undefined") {
        cCouponIn.value = window.__PORTAL_PREFILL_COUPON;
      }
      // Check latest local token status silently for Reverted alert
      try {
        const recents = JSON.parse(localStorage.getItem("parth_recent_tokens_v1") || "[]");
        if (recents[0]?.token) {
          origFetch(`/api/track?q=${encodeURIComponent(recents[0].token)}`).then((r) => r.json()).then((j) => {
            const ord = j.ok && Array.isArray(j.orders) ? j.orders[0] : null;
            const rc = document.getElementById("recentOrderChip");
            if (rc && ord && ord.status === "Reverted") {
              rc.style.display = "flex";
              rc.style.background = "#FFEDD5";
              rc.style.borderColor = "#F97316";
              rc.style.color = "#9A3412";
              rc.innerHTML = `<span>⚠️ <b>#${esc(ord.token)}</b> साठी दुरुस्ती/कागदपत्र हवे आहे!</span><button type="button" class="cat act" onclick="setPortalPage('track','${esc(ord.token)}')">आत्ता अपलोड करा →</button>`;
            }
          }).catch(() => {});
        }
      } catch {}
      try {
        localStorage.removeItem("parth_form_draft_v1");
        window.PortalMotion?.drafts?.purgeExpired?.();
        const profs = JSON.parse(localStorage.getItem("parth_cust_profiles_v1") || "{}");
        const mobKey = profs?.__last__?.mob || "guest";
        const dr = window.PortalMotion?.drafts ? await window.PortalMotion.drafts.load(`customer:${mobKey}`) : null;
        const rc = document.getElementById("recentOrderChip");
        if (rc && dr && dr.cardId && rc.style.display !== "flex") {
          rc.style.display = "flex";
          rc.innerHTML = `<span>📝 अपूर्ण अर्ज (${esc(dr.name || dr.mob || "सेवा")}) पुढे पूर्ण करा</span><button type="button" class="cat" style="background:#D97706;color:#FFF;border-color:#D97706;padding:4px 9px;font-size:11px;" onclick="if(typeof jumpService==='function')jumpService('${esc(dr.cardId)}','')">पुढे घ्या →</button>`;
        }
      } catch {}
    });
  }
  window.downloadOrderSummary = (idx) => {
    const o = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS[idx] : null;
    if (!o) return;
    const cv = document.createElement("canvas"); cv.width = 1000; cv.height = 1280;
    const ctx = cv.getContext("2d"); ctx.fillStyle = "#FFF"; ctx.fillRect(0, 0, 1000, 1280);
    ctx.fillStyle = "#0b2543"; ctx.fillRect(0, 0, 1000, 140);
    ctx.fillStyle = "#FFF"; ctx.font = "bold 36px sans-serif"; ctx.fillText(CFG?.shop || "PARTH ONLINE SEVA", 48, 66);
    ctx.font = "bold 22px sans-serif"; ctx.fillStyle = "#FDE68A"; ctx.fillText(`ऑनलाईन अर्ज समरी व पावती • #${o.token}`, 48, 110);
    let y = 210;
    const rows = [
      ["टोकन क्र.", "#" + o.token],
      ["सेवा", o.cardLabel],
      ["ग्राहक नाव", o.customerName],
      ["मोबाईल", o.mobile || "-"],
      ["फी / जमा", `₹${o.rate} (${o.razorpayVerified ? "Razorpay Paid" : (o.utr ? "UTR: " + o.utr : "UPI")})`],
      ["सद्यस्थिती", o.status + (o.govtAppNo ? ` (अर्ज क्र. ${o.govtAppNo})` : "")],
      ...(o.details?.aadhaarNo ? [["आधार क्र.", o.details.aadhaarNo]] : []),
      ...(o.details?.docNo ? [["गट/खाते/क्र.", o.details.docNo]] : []),
      ...(o.details?.village ? [["गाव/तालुका", `${o.details.village}, ${o.details.taluka || ""}`]] : []),
      ...(o.details?.address ? [["पत्ता", o.details.address]] : [])
    ];
    rows.forEach(([k, v]) => {
      ctx.fillStyle = "#475569"; ctx.font = "bold 22px sans-serif"; ctx.fillText(k + ":", 50, y);
      ctx.fillStyle = "#0F172A"; ctx.font = "23px sans-serif"; ctx.fillText(String(v || "").slice(0, 48), 270, y);
      ctx.fillStyle = "#E2E8F0"; ctx.fillRect(50, y + 14, 900, 2);
      y += 58;
    });
    if (typeof drawQrOnCanvas === "function") drawQrOnCanvas(ctx, `${location.origin}/track?q=${encodeURIComponent(o.token)}`, 730, 950, 210);
    ctx.fillStyle = "#15803D"; ctx.font = "bold 22px sans-serif"; ctx.fillText("QR स्कॅन करून थेट स्टेटस व तयार PDF पहा", 50, 1080);
    const a = document.createElement("a"); a.href = cv.toDataURL("image/jpeg", 0.92); a.download = `Summary_${o.token}.jpg`; a.click();
  };
})();
