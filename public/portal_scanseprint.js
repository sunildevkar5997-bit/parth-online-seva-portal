/* Parth Online Seva — ScanSePrint Suite: Counter QR Print, Page Count & Rate Calc, e-Aadhaar Unlock, Ready Templates & Counter QR Poster */
(() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  const sp = {
    files: [], // [{ name, mime, sizeKb, dataUrl, pages, previewUrl, locked, unlockPass }]
    copies: 1,
    colorMode: "bw", // "bw" | "color"
    sides: "single", // "single" | "duplex"
    paperSize: "A4",
    cardLayout: false,
    binding: false,
    payKind: "upi", // "upi" | "cash_counter" | "razorpay"
    upiProof: null, // { dataUrl, name }
    pdfJsMod: null,
    tplKind: "biodata",
    tplTheme: "#7C2D12",
    tplPhotoImg: null,
    lastTplDataUrl: ""
  };

  async function ensurePdfJs() {
    if (sp.pdfJsMod) return sp.pdfJsMod;
    try {
      const mod = await import("/pdfjs/pdf.min.mjs");
      if (mod?.GlobalWorkerOptions) mod.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
      sp.pdfJsMod = mod;
      return mod;
    } catch {
      return null;
    }
  }

  function dataUrlToUint8(dataUrl) {
    const b64 = String(dataUrl || "").split(",")[1] || "";
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function parsePageRangeCount(rangeStr, totalPages) {
    const raw = String(rangeStr || "").trim().toLowerCase();
    if (!raw || raw === "all" || raw === "सर्व") return Math.max(1, totalPages || 1);
    const maxP = Math.max(1, totalPages || 1);
    const set = new Set();
    raw.split(",").forEach((part) => {
      const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m) return;
      const a = Math.max(1, Math.min(maxP, Number(m[1])));
      const b = Math.max(1, Math.min(maxP, Number(m[2] || m[1])));
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (let i = lo; i <= hi; i++) set.add(i);
    });
    return set.size || maxP;
  }

  async function inspectPdfDataUrl(dataUrl, password = "") {
    const mod = await ensurePdfJs();
    const u8 = dataUrlToUint8(dataUrl);
    if (mod?.getDocument) {
      try {
        const task = mod.getDocument({ data: u8, password: password || undefined });
        const pdf = await task.promise;
        const page1 = await pdf.getPage(1);
        const vp = page1.getViewport({ scale: 1.0 });
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(vp.width));
        cv.height = Math.max(1, Math.round(vp.height));
        await page1.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
        return { ok: true, pages: pdf.numPages || 1, previewUrl: cv.toDataURL("image/jpeg", 0.78), locked: false };
      } catch (e) {
        if (e && (e.name === "PasswordException" || /password/i.test(String(e.message || "")))) {
          return { ok: false, locked: true, pages: 1, error: "Password Required" };
        }
      }
    }
    // Lightweight fallback PDF page counter
    try {
      const txt = new TextDecoder("latin1").decode(u8.slice(0, Math.min(u8.length, 400000)));
      const matches = txt.match(/\/Type\s*\/Page\b(?!s)/g);
      const countM = txt.match(/\/Count\s+(\d+)/g);
      let cnt = matches ? matches.length : 1;
      if (countM && countM.length) {
        const maxC = Math.max(...countM.map((s) => Number(s.replace(/\D/g, "")) || 1));
        if (maxC > cnt) cnt = maxC;
      }
      return { ok: true, pages: Math.max(1, cnt), previewUrl: "", locked: /\/Encrypt\b/.test(txt) };
    } catch {
      return { ok: true, pages: 1, previewUrl: "", locked: false };
    }
  }

  function getPrintRates() {
    const bw = Math.max(1, Number(window.CFG?.printBwRate) || 2);
    const color = Math.max(2, Number(window.CFG?.printColorRate) || 10);
    const duplex = Math.max(1, Number(window.CFG?.printDuplexRate) || 3);
    const legal = Math.max(1, Number(window.CFG?.printLegalRate) || 3);
    const a3 = Math.max(2, Number(window.CFG?.printA3Rate) || 15);
    const binding = Math.max(0, Number(window.CFG?.printBindingRate) || 30);
    return { bw, color, duplex, legal, a3, binding };
  }

  function computeScanPrintSummary() {
    const rates = getPrintRates();
    const paperSz = document.getElementById("spPaperSel")?.value || sp.paperSize || "A4";
    const rawPages = sp.cardLayout ? Math.max(1, Math.ceil(sp.files.length / 2)) : sp.files.reduce((s, f) => s + (Number(f.pages) || 1), 0);
    const rng = sp.cardLayout ? "" : (document.getElementById("spPageRangeIn")?.value || "");
    const billablePages = sp.files.length ? parsePageRangeCount(rng, rawPages) : 0;
    let pageCost = 0;
    let perLabel = `₹${rates.bw}`;
    if (paperSz === "A3") {
      const u = rates.a3 * (sp.colorMode === "color" ? 2 : 1);
      pageCost = billablePages * u;
      perLabel = `A3 ₹${u}/पान`;
    } else if (sp.colorMode === "color") {
      pageCost = billablePages * rates.color;
      perLabel = `Color ₹${rates.color}/पान`;
    } else if (paperSz === "Legal") {
      pageCost = billablePages * rates.legal;
      perLabel = `Legal ₹${rates.legal}/पान`;
    } else if (sp.sides === "duplex") {
      pageCost = Math.ceil(billablePages / 2) * rates.duplex;
      perLabel = `Duplex ₹${rates.duplex}/शीट`;
    } else {
      pageCost = billablePages * rates.bw;
      perLabel = `B&W ₹${rates.bw}/पान`;
    }
    const bindAdd = sp.files.length && sp.binding ? rates.binding : 0;
    const total = sp.files.length ? Math.max(1, Math.round(pageCost * sp.copies + bindAdd)) : 0;
    return { rawPages, billablePages, perPage: sp.colorMode === "color" ? rates.color : rates.bw, perLabel, bindAdd, total };
  }

  async function buildCardSizeA4DataUrl(fileList) {
    const imgs = [];
    for (const f of fileList.slice(0, 2)) {
      const src = String(f.previewUrl || f.dataUrl || "");
      if (!src.startsWith("data:image/")) continue;
      try {
        const im = await new Promise((res, rej) => { const x = new Image(); x.onload = () => res(x); x.onerror = rej; x.src = src; });
        imgs.push(im);
      } catch {}
    }
    if (!imgs.length) return "";
    // Real A4 1240x1754 at ~150 DPI -> PVC Card 85.6mm x 54mm = ~505 x 318 px
    const cv = document.createElement("canvas");
    cv.width = 1240; cv.height = 1754;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, 1240, 1754);
    const cw = 505, ch = 318, x = Math.round((1240 - cw) / 2);
    imgs.forEach((im, idx) => {
      const y = idx === 0 ? 150 : 520;
      ctx.drawImage(im, x, y, cw, ch);
      ctx.strokeStyle = "#94A3B8"; ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cw, ch); ctx.setLineDash([]);
    });
    return cv.toDataURL("image/jpeg", 0.92);
  }

  function ensureScanPrintModal() {
    if (document.getElementById("spPrintModal")) return;
    const m = document.createElement("div");
    m.id = "spPrintModal";
    m.style.cssText = "display:none;position:fixed;inset:0;background:rgba(15,23,42,.82);z-index:10045;align-items:center;justify-content:center;padding:8px;";
    m.innerHTML = `
      <div style="background:#FFF;border-radius:18px;width:100%;max-width:490px;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 55px rgba(0,0,0,.38);">
        <div style="padding:12px 14px;background:linear-gradient(135deg,var(--brand,#0B2543),var(--brand-2,#174A78));color:#FFF;display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid var(--brand-accent-bar,#FF6A00);">
          <div>
            <b style="font-size:15px;">🖨️ झटपट प्रिंट / झेरॉक्स (Scan to Print)</b>
            <div style="font-size:11px;opacity:.92;">फाईल निवडा → कॉपी/रंग निवडा → थेट काउंटर प्रिंट पाठवा</div>
          </div>
          <button type="button" id="spCloseBtn" style="border:none;background:rgba(255,255,255,.22);color:#FFF;border-radius:8px;padding:5px 10px;font-weight:900;cursor:pointer;">✕</button>
        </div>
        <div style="padding:12px;overflow-y:auto;flex:1;">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:9px;">
            <label class="slot-btn" style="justify-content:center;padding:9px;background:#EFF6FF;border-color:#2563EB;color:#1D4ED8;cursor:pointer;">
              📄 PDF / फोटो निवडा (१० पर्यंत)
              <input id="spMultiFileIn" type="file" accept="application/pdf,image/*" multiple style="display:none;" />
            </label>
            <button type="button" id="spCamScanBtn" class="slot-btn" style="justify-content:center;padding:9px;background:#ECFDF5;border-color:#16A34A;color:#15803D;">
              📷 कॅमेरा स्कॅन व क्लीन
            </button>
          </div>
          <div id="spFilesList" style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;"></div>

          <div style="background:#F8FAFC;border:1.5px solid #CBD5E1;border-radius:12px;padding:10px;margin-bottom:10px;">
            <div style="font-size:12px;font-weight:900;color:#0B2543;margin-bottom:7px;">⚙️ प्रिंट सेटिंग्ज (Print Instructions):</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:7px;">
              <button type="button" id="spModeBwBtn" class="cat act" style="padding:8px;font-size:12px;">🖨️ B&amp;W झेरॉक्स (₹<span id="spBwLbl">2</span>/पान)</button>
              <button type="button" id="spModeColBtn" class="cat" style="padding:8px;font-size:12px;">🌈 Color प्रिंट (₹<span id="spColLbl">10</span>/पान)</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:7px;">
              <button type="button" id="spSideSingleBtn" class="cat act" style="padding:7px;font-size:11.5px;">📄 १-बाजू (Single)</button>
              <button type="button" id="spSideDuplexBtn" class="cat" style="padding:7px;font-size:11.5px;">📑 दोन्ही बाजू (Duplex)</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;align-items:end;">
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">कॉपीज (Copies)</div>
                <div style="display:flex;align-items:center;border:1px solid #CBD5E1;border-radius:9px;background:#FFF;overflow:hidden;">
                  <button type="button" id="spCopyMinus" aria-label="कॉपी कमी करा" style="border:none;background:#F1F5F9;min-width:44px;min-height:44px;padding:6px 10px;font-weight:900;font-size:16px;cursor:pointer;">−</button>
                  <span id="spCopyVal" class="pm-detent-pop" style="flex:1;text-align:center;font-weight:900;font-size:14px;font-variant-numeric:tabular-nums;">1</span>
                  <button type="button" id="spCopyPlus" aria-label="कॉपी वाढवा" style="border:none;background:#F1F5F9;min-width:44px;min-height:44px;padding:6px 10px;font-weight:900;font-size:16px;cursor:pointer;">+</button>
                </div>
              </div>
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">पेपर साईझ</div>
                <select id="spPaperSel" style="margin:0;padding:6px;font-size:12px;">
                  <option value="A4">A4 (नेहमीचा)</option>
                  <option value="Legal">Legal</option>
                  <option value="A3">A3 (मोठा)</option>
                </select>
              </div>
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">पाने (Page Range)</div>
                <input id="spPageRangeIn" placeholder="सर्व (उदा. 1-4)" style="margin:0;padding:6px;font-size:12px;" />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:7px;">
              <button type="button" id="spCardLayoutBtn" class="cat" style="padding:7px;font-size:11.5px;">🪪 कार्ड साईझ A4 (8.56×5.4cm)</button>
              <label class="cat" style="padding:7px;font-size:11.5px;display:flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;margin:0;"><input id="spBindChk" type="checkbox" style="width:auto;margin:0;" /> 📚 बाइंडिंग (+₹<span id="spBindLbl">30</span>)</label>
            </div>
            <input id="spNoteIn" placeholder="प्रिंट टीप (उदा. स्टेपल / लॅमिनेशन)" style="margin-top:2px;padding:7px;font-size:12px;" />
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
            <input id="spCustName" placeholder="तुमचे नाव *" style="margin:0;padding:8px;font-size:13px;" />
            <input id="spCustMob" type="tel" maxlength="10" placeholder="WhatsApp नंबर *" style="margin:0;padding:8px;font-size:13px;" />
          </div>

          <div id="spPriceBanner" style="background:#FFFBEB;border:1.5px solid #F59E0B;border-radius:11px;padding:9px 11px;font-size:12.5px;font-weight:900;color:#92400E;margin-bottom:8px;">
            एकूण खर्च: ₹0 (फाईल जोडा)
          </div>

          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
            <button type="button" id="spPayUpiBtn" class="cat act" style="flex:1;padding:7px;font-size:11.5px;">📷 UPI QR</button>
            <button type="button" id="spPayCashBtn" class="cat" style="flex:1;padding:7px;font-size:11.5px;">💵 काउंटरवर रोख</button>
            <button type="button" id="spPayRzpBtn" class="cat" style="flex:1;padding:7px;font-size:11.5px;display:none;">⚡ Razorpay</button>
          </div>

          <div id="spUpiPayBox" style="background:#F0FDF4;border:1px solid #86EFAC;border-radius:10px;padding:9px;margin-bottom:8px;">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <canvas id="spUpiQrCv" width="120" height="120" style="background:#FFF;border-radius:8px;border:1px solid #CBD5E1;"></canvas>
              <div style="flex:1;min-width:150px;font-size:11.5px;">
                <div style="font-weight:900;color:#15803D;margin-bottom:4px;">वरील QR वर अचूक रक्कम भरून UTR टाका:</div>
                <input id="spUtrIn" placeholder="१२ अंकी UTR नंबर *" style="margin:0 0 5px;padding:6px;font-size:12px;" />
                <label class="slot-btn" style="margin:0;padding:5px 8px;font-size:11px;justify-content:center;cursor:pointer;">
                  <span id="spUpiProofLbl">📁 पेमेंट स्क्रीनशॉट *</span>
                  <input id="spUpiProofIn" type="file" accept="image/*" style="display:none;" />
                </label>
              </div>
            </div>
          </div>
          <div id="spCashInfoBox" style="display:none;background:#EFF6FF;border:1px solid #93C5FD;border-radius:10px;padding:8px;font-size:11.5px;font-weight:800;color:#1E3A8A;margin-bottom:8px;">
            💵 प्रिंट काढल्यानंतर तुम्ही काउंटरवर रोख किंवा स्कॅन करून पैसे देऊ शकता.
          </div>

          <div id="spErrOut" style="color:#DC2626;font-weight:800;font-size:12px;margin-bottom:6px;"></div>
          <div id="spDoneOut" style="display:none;background:#ECFDF5;border:1.5px solid #16A34A;border-radius:11px;padding:10px;text-align:center;color:#065F46;font-size:12.5px;font-weight:800;"></div>
        </div>
        <div style="padding:10px 12px;background:#F8FAFC;border-top:1px solid #E2E8F0;display:flex;gap:8px;">
          <button type="button" id="spSubmitBtn" class="btn" style="margin:0;padding:11px;background:#15803D;color:#FFF;font-size:14px;">✅ दुकानाकडे प्रिंट ऑर्डर पाठवा</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    bindScanPrintEvents();
  }

  function renderScanPrintFiles() {
    const list = document.getElementById("spFilesList");
    if (!list) return;
    if (!sp.files.length) {
      list.innerHTML = `<div style="font-size:11.5px;color:#64748B;text-align:center;padding:8px;border:1px dashed #CBD5E1;border-radius:10px;">PDF किंवा फोटो जोडा — पाने व रक्कम आपोआप मोजली जाईल.</div>`;
    } else {
      list.innerHTML = sp.files.map((f, i) => `
        <div class="slot-box done" style="margin-top:0;padding:7px 9px;flex-wrap:wrap;">
          ${f.previewUrl ? `<img class="slot-thumb" src="${f.previewUrl}" width="60" height="45" loading="lazy" decoding="async" alt="${esc(f.name || "दस्तऐवज")}" onerror="window.PortalMotion?.handleImgError?.(this)" style="cursor:zoom-in;" onclick="window.__spZoomFile(${i})" />` : ""}
          <div class="slot-meta">
            <div class="slot-lbl" style="font-size:11.5px;">${esc(f.name)}</div>
            <div class="slot-st" style="font-size:10.5px;">📄 <b>${f.pages} पान(े)</b> • ${f.sizeKb} KB ${f.locked ? " • 🔒 Password Protected" : ""}</div>
            ${f.locked ? `<div style="display:flex;gap:4px;margin-top:4px;"><input id="spUnlockIn_${i}" type="password" placeholder="PDF पासवर्ड (उदा. NAME1998)" style="margin:0;padding:5px;font-size:11px;flex:1;" /><button type="button" class="slot-btn" style="padding:4px 8px;font-size:11px;" onclick="window.__spUnlockFile(${i})">🔓 अनलॉक</button></div>` : ""}
          </div>
          <button type="button" class="slot-rm" onclick="window.__spRemoveFile(${i})">✕</button>
        </div>`).join("");
    }
    updateScanPrintTotals();
  }

  function updateScanPrintTotals() {
    const rates = getPrintRates();
    const bwEl = document.getElementById("spBwLbl"); if (bwEl) bwEl.textContent = rates.bw;
    const colEl = document.getElementById("spColLbl"); if (colEl) colEl.textContent = rates.color;
    const bindEl = document.getElementById("spBindLbl"); if (bindEl) bindEl.textContent = rates.binding;
    const sum = computeScanPrintSummary();
    const banner = document.getElementById("spPriceBanner");
    if (banner) {
      if (sp.files.length) {
        let totSpan = banner.querySelector("#spTotalAmtTxt");
        if (!totSpan) {
          banner.innerHTML = `📄 पाने: <b id="spPgTxt">${sum.billablePages}</b> × कॉपी: <b id="spCpTxt">${sp.copies}</b> (<span id="spPerTxt">${sum.perLabel}</span>${sum.bindAdd ? `, +बाइंडिंग ₹${sum.bindAdd}` : ""}${sp.cardLayout ? ", 🪪 Card A4" : ""}) = <span id="spTotalAmtTxt" style="font-size:15px;color:#15803D;font-variant-numeric:tabular-nums;">₹${sum.total}</span>`;
          totSpan = banner.querySelector("#spTotalAmtTxt");
        } else {
          const pgEl = banner.querySelector("#spPgTxt"), cpEl = banner.querySelector("#spCpTxt"), perEl = banner.querySelector("#spPerTxt");
          if (pgEl) pgEl.textContent = String(sum.billablePages);
          if (cpEl) cpEl.textContent = String(sp.copies);
          if (perEl) perEl.textContent = sum.perLabel;
        }
        if (window.PortalMotion?.rollNumber) window.PortalMotion.rollNumber(totSpan, `₹${sum.total}`);
        else totSpan.textContent = `₹${sum.total}`;
      } else {
        banner.textContent = "एकूण खर्च: ₹0 (कृपया PDF किंवा फोटो निवडा)";
      }
    }
    const cv = document.getElementById("spUpiQrCv");
    if (cv && typeof window.drawQrOnCanvas === "function") {
      const upiId = (window.CFG?.upi || "").trim();
      if (upiId && sum.total > 0) {
        const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(window.CFG?.shop || "Parth Online Seva")}&am=${sum.total}&cu=INR`;
        window.drawQrOnCanvas(cv.getContext("2d"), uri, 4, 4, 112);
      } else {
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#F8FAFC"; ctx.fillRect(0, 0, 120, 120);
        ctx.fillStyle = "#64748B"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
        ctx.fillText("UPI QR", 60, 64);
      }
    }
  }

  window.__spRemoveFile = (i) => { sp.files.splice(i, 1); renderScanPrintFiles(); };
  window.__spZoomFile = (i) => { const f = sp.files[i]; if (f?.previewUrl) window.openPortalDocZoom?.(f.previewUrl, f.name); };
  window.__spUnlockFile = async (i) => {
    const f = sp.files[i];
    if (!f) return;
    const pw = (document.getElementById(`spUnlockIn_${i}`)?.value || "").trim();
    if (!pw) return;
    const info = await inspectPdfDataUrl(f.dataUrl, pw);
    if (info.ok && !info.locked) {
      f.locked = false;
      f.pages = info.pages;
      f.previewUrl = info.previewUrl || f.previewUrl;
      f.unlockPass = pw;
      renderScanPrintFiles();
    } else {
      document.getElementById("spErrOut").textContent = "⚠️ PDF पासवर्ड चुकीचा आहे. कृपया अचूक पासवर्ड टाका (उदा. नावाचे ४ अक्षर + जन्मवर्ष).";
    }
  };

  function syncSpToggles() {
    document.getElementById("spModeBwBtn")?.classList.toggle("act", sp.colorMode === "bw");
    document.getElementById("spModeColBtn")?.classList.toggle("act", sp.colorMode === "color");
    document.getElementById("spSideSingleBtn")?.classList.toggle("act", sp.sides === "single");
    document.getElementById("spSideDuplexBtn")?.classList.toggle("act", sp.sides === "duplex");
    document.getElementById("spCardLayoutBtn")?.classList.toggle("act", !!sp.cardLayout);
    document.getElementById("spPayUpiBtn")?.classList.toggle("act", sp.payKind === "upi");
    document.getElementById("spPayCashBtn")?.classList.toggle("act", sp.payKind === "cash_counter");
    document.getElementById("spPayRzpBtn")?.classList.toggle("act", sp.payKind === "razorpay");
    const rzpBtn = document.getElementById("spPayRzpBtn");
    if (rzpBtn) rzpBtn.style.display = window.CFG?.razorpayEnabled ? "inline-block" : "none";
    const upiBox = document.getElementById("spUpiPayBox");
    if (upiBox) upiBox.style.display = sp.payKind === "upi" ? "block" : "none";
    const cashBox = document.getElementById("spCashInfoBox");
    if (cashBox) cashBox.style.display = sp.payKind === "cash_counter" ? "block" : "none";
    updateScanPrintTotals();
  }

  function bindScanPrintEvents() {
    document.getElementById("spCloseBtn").onclick = () => { document.getElementById("spPrintModal").style.display = "none"; };
    const snapCopy = (next) => {
      const clamped = Math.max(1, Math.min(50, Math.round(next)));
      const changed = clamped !== sp.copies;
      sp.copies = clamped;
      const valEl = document.getElementById("spCopyVal");
      if (valEl) {
        if (window.PortalMotion?.rollNumber) window.PortalMotion.rollNumber(valEl, String(sp.copies));
        else valEl.textContent = String(sp.copies);
        if (changed && !window.PortalMotion?.reduced?.()) {
          valEl.style.transform = "scale(1.16)";
          setTimeout(() => { valEl.style.transform = ""; }, 110);
        }
      }
      if (changed) window.PortalMotion?.hapticTick?.(10);
      updateScanPrintTotals();
    };
    document.getElementById("spModeBwBtn").onclick = () => { sp.colorMode = "bw"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spModeColBtn").onclick = () => { sp.colorMode = "color"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spSideSingleBtn").onclick = () => { sp.sides = "single"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spSideDuplexBtn").onclick = () => { sp.sides = "duplex"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spCardLayoutBtn").onclick = () => { sp.cardLayout = !sp.cardLayout; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spBindChk").onchange = (e) => { sp.binding = !!e.target.checked; window.PortalMotion?.hapticTick?.(8); updateScanPrintTotals(); };
    document.getElementById("spPaperSel").onchange = () => { window.PortalMotion?.hapticTick?.(8); updateScanPrintTotals(); };
    document.getElementById("spPayUpiBtn").onclick = () => { sp.payKind = "upi"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spPayCashBtn").onclick = () => { sp.payKind = "cash_counter"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spPayRzpBtn").onclick = () => { sp.payKind = "razorpay"; window.PortalMotion?.hapticTick?.(8); syncSpToggles(); };
    document.getElementById("spCopyMinus").onclick = () => snapCopy(sp.copies - 1);
    document.getElementById("spCopyPlus").onclick = () => snapCopy(sp.copies + 1);
    document.getElementById("spPageRangeIn").oninput = updateScanPrintTotals;

    document.getElementById("spMultiFileIn").onchange = async (e) => {
      const arr = Array.from(e.target.files || []).slice(0, 10 - sp.files.length);
      e.target.value = "";
      for (const f of arr) {
        if (String(f.type || "").startsWith("image/") && window.processSmartUploadFile) {
          const r = await window.processSmartUploadFile(f, { label: "Print" });
          sp.files.push({ name: r.name, mime: r.mime, sizeKb: r.kb, dataUrl: r.dataUrl, previewUrl: r.dataUrl, pages: 1, locked: false });
        } else {
          const du = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); });
          const info = String(f.type || "").includes("pdf") ? await inspectPdfDataUrl(du) : { ok: true, pages: 1, previewUrl: String(du).startsWith("data:image/") ? du : "", locked: false };
          sp.files.push({ name: f.name, mime: f.type || "application/pdf", sizeKb: Math.max(1, Math.round(f.size / 1024)), dataUrl: du, previewUrl: info.previewUrl || "", pages: info.pages || 1, locked: !!info.locked });
        }
      }
      renderScanPrintFiles();
    };

    document.getElementById("spCamScanBtn").onclick = () => {
      if (!window.openPortalDocScanner) return;
      window.openPortalDocScanner({
        title: "📷 प्रिंटसाठी डॉक्युमेंट स्कॅन करा",
        onCommit: (r) => {
          sp.files.push({ name: r.name, mime: r.mime, sizeKb: r.kb, dataUrl: r.dataUrl, previewUrl: r.dataUrl, pages: 1, locked: false });
          renderScanPrintFiles();
        }
      });
    };

    document.getElementById("spUpiProofIn").onchange = (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        sp.upiProof = { dataUrl: fr.result, name: f.name };
        document.getElementById("spUpiProofLbl").textContent = `✅ ${f.name.slice(0, 18)}`;
      };
      fr.readAsDataURL(f);
    };

    document.getElementById("spSubmitBtn").onclick = async () => {
      const errEl = document.getElementById("spErrOut");
      const doneEl = document.getElementById("spDoneOut");
      errEl.textContent = "";
      doneEl.style.display = "none";
      const nm = (document.getElementById("spCustName").value || "").trim();
      const mob = (document.getElementById("spCustMob").value || "").replace(/\D/g, "").slice(-10);
      if (!sp.files.length) { errEl.textContent = "कृपया किमान १ PDF किंवा फोटो निवडा."; return; }
      if (!nm || mob.length !== 10) { errEl.textContent = "कृपया तुमचे नाव व १० अंकी WhatsApp नंबर टाका."; return; }
      const sum = computeScanPrintSummary();
      let sendFiles = sp.files.map((x) => ({ name: x.name, mime: x.mime, dataUrl: x.dataUrl }));
      if (sp.cardLayout) {
        const cardA4 = await buildCardSizeA4DataUrl(sp.files);
        if (cardA4) sendFiles = [{ name: "CardSize_A4_Ready.jpg", mime: "image/jpeg", dataUrl: cardA4 }];
      }
      const printSpec = {
        mode: sp.colorMode,
        sides: sp.sides,
        paperSize: document.getElementById("spPaperSel").value || "A4",
        pageRange: sp.cardLayout ? "Card-A4" : ((document.getElementById("spPageRangeIn").value || "All").trim() || "All"),
        copies: sp.copies,
        cardLayout: !!sp.cardLayout,
        binding: !!sp.binding,
        pagesPerCopy: sum.billablePages,
        totalPages: sum.billablePages * sp.copies,
        perPageRate: sum.perPage,
        computedAmount: sum.total,
        note: (document.getElementById("spNoteIn").value || "").trim(),
        passwords: sp.files.filter((x) => x.unlockPass).map((x) => `${x.name}: ${x.unlockPass}`).join("; ")
      };
      const payload = {
        cardType: "scan_print",
        requestMode: "pdf",
        customerName: nm,
        mobile: mob,
        password: printSpec.passwords,
        payMethod: sp.payKind,
        utr: (document.getElementById("spUtrIn")?.value || "").trim(),
        payProofUrl: sp.upiProof?.dataUrl || "",
        fileName: sendFiles[0].name,
        mime: sendFiles[0].mime,
        dataUrl: sendFiles[0].dataUrl,
        attachments: sendFiles,
        details: { printSpec, note: printSpec.note }
      };

      const btn = document.getElementById("spSubmitBtn");
      btn.disabled = true; btn.textContent = "⏳ प्रिंट ऑर्डर पाठवत आहे...";
      try {
        if (sp.payKind === "razorpay" && window.CFG?.razorpayEnabled && typeof window.Razorpay !== "undefined") {
          const ro = await fetch("/api/create-razorpay-order", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardType: "scan_print", amountOverride: sum.total, details: { printSpec } })
          }).then((r) => r.json());
          if (!ro.ok || !ro.orderId) throw new Error(ro.error || "Razorpay सुरू झाले नाही");
          await new Promise((resolve, reject) => {
            const rzp = new window.Razorpay({
              key: ro.keyId, amount: ro.amount, currency: "INR", name: window.CFG?.shop || "Parth Online Seva",
              description: `Scan & Print (${sum.totalPages || sum.billablePages * sp.copies} pages)`, order_id: ro.orderId,
              prefill: { name: nm, contact: mob },
              handler: (resp) => {
                payload.razorpayOrderId = resp.razorpay_order_id;
                payload.razorpayPaymentId = resp.razorpay_payment_id;
                payload.razorpaySignature = resp.razorpay_signature;
                resolve();
              },
              modal: { ondismiss: () => reject(new Error("पेमेंट पूर्ण केले नाही.")) }
            });
            rzp.open();
          });
        }
        const res = await fetch("/api/submit-order", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
        }).then((r) => r.json());
        if (!res.ok) throw new Error(res.error || "ऑर्डर सबमिट त्रुटी");
        doneEl.innerHTML = `✅ प्रिंट ऑर्डर पोहोचली!<br/><b style="font-size:18px;">टोकन #${esc(res.token)}</b><br/>${sp.colorMode === "color" ? "Color" : "B&W"} • ${esc(sp.copies)} कॉपी • ₹${esc(sum.total)} ${sp.payKind === "cash_counter" ? "(काउंटरवर रोख)" : "(Paid)"}`;
        doneEl.style.display = "block";
        sp.files = []; sp.upiProof = null;
        renderScanPrintFiles();
      } catch (err) {
        errEl.textContent = err?.message || "प्रिंट ऑर्डर पाठवताना त्रुटी आली.";
      } finally {
        btn.disabled = false; btn.textContent = "✅ दुकानाकडे प्रिंट ऑर्डर पाठवा";
      }
    };
  }

  window.openScanPrintModal = () => {
    ensureScanPrintModal();
    const cn = document.getElementById("cn")?.value || document.getElementById("df_fullName")?.value || "";
    const cm = document.getElementById("cm")?.value || "";
    if (cn && !document.getElementById("spCustName").value) document.getElementById("spCustName").value = cn;
    if (cm && !document.getElementById("spCustMob").value) document.getElementById("spCustMob").value = cm;
    syncSpToggles();
    renderScanPrintFiles();
    document.getElementById("spPrintModal").style.display = "flex";
  };

  // ==========================================================
  // 2. INSTANT TEMPLATES: BIODATA, RESUME, TRIBUTE, PROJECT PAGE
  // ==========================================================
  function ensureTemplateModal() {
    if (document.getElementById("spTplModal")) return;
    const m = document.createElement("div");
    m.id = "spTplModal";
    m.style.cssText = "display:none;position:fixed;inset:0;background:rgba(15,23,42,.82);z-index:10050;align-items:center;justify-content:center;padding:8px;";
    m.innerHTML = `
      <div style="background:#FFF;border-radius:18px;width:100%;max-width:490px;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;">
        <div style="padding:11px 14px;background:linear-gradient(135deg,var(--brand,#0B2543),var(--brand-2,#174A78));color:#FFF;display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid var(--brand-accent-bar,#FF6A00);">
          <b style="font-size:14.5px;">📝 बायोडाटा, Resume, श्रद्धांजली व कव्हर मेकर</b>
          <button type="button" id="stCloseBtn" style="border:none;background:rgba(255,255,255,.22);color:#FFF;border-radius:8px;padding:4px 10px;font-weight:900;cursor:pointer;">✕</button>
        </div>
        <div style="padding:11px;overflow-y:auto;flex:1;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px;" id="stKindBar">
            <button type="button" data-stk="biodata" class="cat act" style="padding:6px 4px;font-size:11px;">💍 बायोडाटा</button>
            <button type="button" data-stk="resume" class="cat" style="padding:6px 4px;font-size:11px;">💼 Resume</button>
            <button type="button" data-stk="tribute" class="cat" style="padding:6px 4px;font-size:11px;">🕯️ श्रद्धांजली</button>
            <button type="button" data-stk="project" class="cat" style="padding:6px 4px;font-size:11px;">📘 प्रोजेक्ट</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:7px;">
            <input id="stNameIn" placeholder="पूर्ण नाव *" style="margin:0;padding:7px;font-size:12px;" />
            <input id="stSubIn" placeholder="जन्मदिनांक / पदवी / वर्ष" style="margin:0;padding:7px;font-size:12px;" />
            <input id="stLine1In" placeholder="शिक्षण / व्यवसाय / विषय" style="margin:0;padding:7px;font-size:12px;" />
            <input id="stLine2In" placeholder="गाव / पत्ता / शाळा" style="margin:0;padding:7px;font-size:12px;" />
            <input id="stLine3In" placeholder="आई-वडील / अनुभव / मार्गदर्शक" style="margin:0;padding:7px;font-size:12px;" />
            <input id="stPhoneIn" placeholder="संपर्क मोबाईल" style="margin:0;padding:7px;font-size:12px;" />
          </div>
          <textarea id="stExtraIn" rows="2" placeholder="अतिरिक्त माहिती / अपेक्षा / कौटुंबिक तपशील किंवा संदेश..." style="margin:0 0 7px;padding:7px;font-size:12px;"></textarea>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
            <label class="slot-btn" style="margin:0;padding:5px 9px;font-size:11.5px;cursor:pointer;">📷 फोटो जोडा<input id="stPhotoIn" type="file" accept="image/*" style="display:none;" /></label>
            <select id="stThemeSel" style="margin:0;width:auto;padding:6px;font-size:11.5px;">
              <option value="#7C2D12">रंग: मराठा गोल्ड &amp; मरून</option>
              <option value="#0B2543">रंग: रॉयल निळा</option>
              <option value="#166534">रंग: हिरवा पन्ना</option>
            </select>
          </div>
          <div style="background:#F1F5F9;border-radius:10px;padding:6px;text-align:center;">
            <canvas id="stPreviewCv" width="620" height="877" style="max-width:100%;max-height:260px;background:#FFF;border:1px solid #CBD5E1;border-radius:6px;"></canvas>
          </div>
        </div>
        <div style="padding:10px 12px;background:#F8FAFC;border-top:1px solid #E2E8F0;display:flex;gap:6px;">
          <button type="button" id="stDlPngBtn" class="btn" style="margin:0;flex:1;padding:9px;font-size:12.5px;background:#1D4ED8;color:#FFF;">⬇️ HD सेव्ह</button>
          <button type="button" id="stSendPrintBtn" class="btn" style="margin:0;flex:1;padding:9px;font-size:12.5px;background:#15803D;color:#FFF;">🖨️ प्रिंट पाठवा</button>
        </div>
      </div>`;
    document.body.appendChild(m);

    const drawTpl = () => {
      const cv = document.getElementById("stPreviewCv");
      if (!cv) return;
      const W = 1240, H = 1754;
      cv.width = W; cv.height = H;
      const ctx = cv.getContext("2d");
      const col = document.getElementById("stThemeSel")?.value || "#7C2D12";
      const k = sp.tplKind;
      const nm = (document.getElementById("stNameIn")?.value || (k === "tribute" ? "कै. श्री. नाव येथे लिहा" : "श्री. दिगंबर नामदेव शेवाळे")).trim();
      const sub = (document.getElementById("stSubIn")?.value || (k === "biodata" ? "जन्म दि.: 15/06/1998 • उंची: 5'7\"" : (k === "tribute" ? "निधन: २९ डिसेंबर २०२६" : "B.Sc. / XII Science (2026)"))).trim();
      const l1 = (document.getElementById("stLine1In")?.value || (k === "biodata" ? "शिक्षण व नोकरी: B.E. / सॉफ्टवेअर इंजिनिअर" : "विषय / कौशल्ये: संगणक, MS-Office")).trim();
      const l2 = (document.getElementById("stLine2In")?.value || "मु. काळमवाडी, ता. वाळवा, जि. सांगली").trim();
      const l3 = (document.getElementById("stLine3In")?.value || (k === "project" ? "मार्गदर्शक प्रा. / शिक्षक" : "वडील: श्री. नामदेव शेवाळे • आई: सौ. ...")).trim();
      const ph = (document.getElementById("stPhoneIn")?.value || window.CFG?.phone || "").trim();
      const ext = (document.getElementById("stExtraIn")?.value || "").trim();

      ctx.fillStyle = k === "biodata" ? "#FFFDF7" : "#FFFFFF";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = col; ctx.lineWidth = 14; ctx.strokeRect(32, 32, W - 64, H - 64);
      ctx.lineWidth = 4; ctx.strokeRect(52, 52, W - 104, H - 104);

      const headerTitle = {
        biodata: "॥ श्री गणेशाय नमः ॥\nपरिचय पत्र (MARRIAGE BIODATA)",
        resume: "CURRICULUM VITAE / RESUME",
        tribute: "भावपूर्ण श्रद्धांजली",
        project: "प्रकल्प अहवाल (PROJECT REPORT)"
      }[k];
      ctx.fillStyle = col; ctx.fillRect(52, 52, W - 104, 185);
      ctx.fillStyle = "#FEF3C7"; ctx.textAlign = "center"; ctx.font = "bold 44px sans-serif";
      const hLines = headerTitle.split("\n");
      if (hLines.length > 1) {
        ctx.font = "bold 30px sans-serif"; ctx.fillText(hLines[0], W / 2, 118);
        ctx.fillStyle = "#FFFFFF"; ctx.font = "bold 44px sans-serif"; ctx.fillText(hLines[1], W / 2, 184);
      } else {
        ctx.fillStyle = "#FFFFFF"; ctx.fillText(headerTitle, W / 2, 158);
      }

      if (sp.tplPhotoImg) {
        ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.strokeRect(W - 350, 275, 250, 310);
        ctx.drawImage(sp.tplPhotoImg, W - 344, 281, 238, 298);
      }

      ctx.textAlign = "left"; ctx.fillStyle = col; ctx.font = "bold 46px sans-serif";
      ctx.fillText(nm, 94, 335, sp.tplPhotoImg ? 750 : 1040);
      ctx.fillStyle = "#334155"; ctx.font = "bold 30px sans-serif";
      ctx.fillText(sub, 94, 395, sp.tplPhotoImg ? 750 : 1040);

      let y = 510;
      const rows = [
        [k === "biodata" ? "शिक्षण / नोकरी" : (k === "tribute" ? "जीवन परिचय" : "तपशील १"), l1],
        [k === "project" ? "शाळा / कॉलेज" : "पत्ता / गाव", l2],
        [k === "biodata" ? "कौटुंबिक माहिती" : (k === "project" ? "मार्गदर्शक" : "अनुभव / परिवार"), l3],
        ["संपर्क नंबर", ph]
      ];
      rows.forEach(([lbl, val]) => {
        if (!val) return;
        ctx.fillStyle = col; ctx.font = "bold 28px sans-serif"; ctx.fillText(lbl + ":", 94, y);
        ctx.fillStyle = "#0F172A"; ctx.font = "29px sans-serif"; ctx.fillText(val, 360, y, 780);
        ctx.strokeStyle = "#E2E8F0"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(94, y + 24); ctx.lineTo(W - 94, y + 24); ctx.stroke();
        y += 95;
      });
      if (ext) {
        ctx.fillStyle = col; ctx.font = "bold 28px sans-serif"; ctx.fillText("अतिरिक्त तपशील / संदेश:", 94, y + 20);
        ctx.fillStyle = "#0F172A"; ctx.font = "27px sans-serif";
        const wLines = [];
        ext.split(/\r?\n/).forEach((rawLn) => {
          let cur = "";
          rawLn.split(/\s+/).forEach((w) => {
            if ((cur + " " + w).trim().length > 52) { if (cur) wLines.push(cur); cur = w; }
            else cur = (cur + " " + w).trim();
          });
          if (cur) wLines.push(cur);
        });
        wLines.slice(0, 8).forEach((ln, idx) => {
          ctx.fillText(ln, 94, y + 72 + idx * 46, W - 188);
        });
      }
      sp.lastTplDataUrl = cv.toDataURL("image/jpeg", 0.92);
    };

    document.getElementById("stCloseBtn").onclick = () => { document.getElementById("spTplModal").style.display = "none"; };
    document.getElementById("stKindBar").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-stk]");
      if (!b) return;
      sp.tplKind = b.getAttribute("data-stk");
      document.querySelectorAll("#stKindBar button").forEach((x) => x.classList.toggle("act", x === b));
      drawTpl();
    });
    ["stNameIn", "stSubIn", "stLine1In", "stLine2In", "stLine3In", "stPhoneIn", "stExtraIn", "stThemeSel"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", drawTpl);
      document.getElementById(id)?.addEventListener("change", drawTpl);
    });
    document.getElementById("stPhotoIn").onchange = (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image(); im.onload = () => { sp.tplPhotoImg = im; drawTpl(); }; im.src = fr.result;
      };
      fr.readAsDataURL(f);
    };
    document.getElementById("stDlPngBtn").onclick = () => {
      drawTpl();
      const a = document.createElement("a");
      a.href = sp.lastTplDataUrl;
      a.download = `${sp.tplKind}_A4.jpg`;
      a.click();
    };
    document.getElementById("stSendPrintBtn").onclick = () => {
      drawTpl();
      document.getElementById("spTplModal").style.display = "none";
      window.openScanPrintModal();
      sp.files.push({ name: `${sp.tplKind}_A4.jpg`, mime: "image/jpeg", sizeKb: Math.round((sp.lastTplDataUrl.length * 3) / 4 / 1024), dataUrl: sp.lastTplDataUrl, previewUrl: sp.lastTplDataUrl, pages: 1, locked: false });
      renderScanPrintFiles();
    };
    setTimeout(drawTpl, 60);
  }

  window.openPortalTemplatesModal = () => {
    ensureTemplateModal();
    document.getElementById("spTplModal").style.display = "flex";
  };

  // ==========================================================
  // 3. COUNTER "SCAN TO PRINT" QR POSTER GENERATOR (PORTAL SIDE)
  // ==========================================================
  window.openCounterPrintPoster = () => {
    const cv = document.createElement("canvas");
    cv.width = 1240; cv.height = 1754;
    const ctx = cv.getContext("2d");
    const shop = window.CFG?.shop || "PARTH ONLINE SEVA";
    const ph = window.CFG?.phone || "";
    const rates = getPrintRates();

    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, 1240, 1754);
    ctx.fillStyle = "#0B2543"; ctx.fillRect(0, 0, 1240, 290);
    ctx.fillStyle = "#FF6A00"; ctx.fillRect(0, 278, 1240, 16);
    ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.font = "bold 66px sans-serif";
    ctx.fillText(shop, 620, 118, 1140);
    ctx.fillStyle = "#FDE68A"; ctx.font = "bold 36px sans-serif";
    ctx.fillText("📱 SCAN & PRINT • झटपट प्रिंट व झेरॉक्स केंद्र", 620, 198, 1140);
    ctx.fillStyle = "#DBEAFE"; ctx.font = "bold 26px sans-serif";
    ctx.fillText("WhatsApp नं. सेव्ह करण्याची गरज नाही — थेट QR स्कॅन करा!", 620, 248, 1140);

    // Big QR box in center
    const targetUrl = `${location.origin}/?mode=print`;
    ctx.fillStyle = "#EFF6FF"; ctx.strokeStyle = "#1D4ED8"; ctx.lineWidth = 6;
    ctx.fillRect(260, 340, 720, 750); ctx.strokeRect(260, 340, 720, 750);
    if (typeof window.drawQrOnCanvas === "function") {
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(340, 385, 560, 560);
      window.drawQrOnCanvas(ctx, targetUrl, 360, 405, 520);
    }
    ctx.fillStyle = "#1D4ED8"; ctx.font = "bold 34px sans-serif";
    ctx.fillText("📷 मोबाईल कॅमेऱ्याने QR स्कॅन करा", 620, 1020);
    ctx.fillStyle = "#0F172A"; ctx.font = "bold 24px sans-serif";
    ctx.fillText("१. PDF/फोटो निवडा   २. कॉपी व Color/B&W निवडा   ३. लगेच प्रिंट घ्या", 620, 1068, 700);

    // Rate card strip
    ctx.fillStyle = "#F8FAFC"; ctx.strokeStyle = "#CBD5E1"; ctx.lineWidth = 3;
    ctx.fillRect(90, 1140, 1060, 420); ctx.strokeRect(90, 1140, 1060, 420);
    ctx.fillStyle = "#0B2543"; ctx.font = "bold 34px sans-serif";
    ctx.fillText("💰 आमचे प्रिंट व कार्ड दरपत्रक (RATE CARD)", 620, 1205);
    ctx.textAlign = "left"; ctx.font = "bold 30px sans-serif"; ctx.fillStyle = "#0F172A";
    const rList = [
      [`🖨️ साधी झेरॉक्स / B&W प्रिंट`, `₹${rates.bw} / पान`],
      [`🌈 कलर प्रिंट (Color Print)`, `₹${rates.color} / पान`],
      [`🪪 स्मार्ट PVC कार्ड (आधार / पॅन / व्होटर)`, `₹50`],
      [`📜 डिजिटल ७/१२, ८-अ व सर्व शासकीय सेवा`, `थेट ऑनलाइन`]
    ];
    rList.forEach(([l, p], idx) => {
      const yy = 1278 + idx * 68;
      ctx.fillStyle = "#0F172A"; ctx.fillText(l, 140, yy);
      ctx.fillStyle = "#15803D"; ctx.textAlign = "right"; ctx.fillText(p, 1100, yy);
      ctx.textAlign = "left";
    });
    ctx.fillStyle = "#0B2543"; ctx.fillRect(0, 1620, 1240, 134);
    ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.font = "bold 30px sans-serif";
    ctx.fillText(ph ? `📞 संपर्क / WhatsApp: ${ph}   •   ${targetUrl}` : targetUrl, 620, 1698, 1160);
    const du = cv.toDataURL("image/png");
    if (window.openPortalDocZoom) window.openPortalDocZoom(du, "🖨️ काउंटर QR पोस्टर — डाऊनलोड/प्रिंट करा");
    const a = document.createElement("a"); a.href = du; a.download = "Counter_ScanToPrint_Poster_A4.png"; a.click();
  };

  function injectScanPrintButtons() {
    const qt = document.querySelector(".qtools");
    if (qt && !document.getElementById("btnQtoolScanPrint")) {
      qt.insertAdjacentHTML("afterbegin", `
        <button id="btnQtoolScanPrint" type="button" class="qtool" style="background:var(--brand,#0B2543);color:#FFF;border-color:var(--brand,#0B2543);" onclick="openScanPrintModal()">🖨️ झटपट प्रिंट (Scan &amp; Print)</button>
      `);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(injectScanPrintButtons, 280);
    const params = new URLSearchParams(location.search);
    if (params.get("mode") === "print") {
      setTimeout(() => window.openScanPrintModal(), 450);
    }
  });
})();
