(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));
  let LAST_TRACK_PIN_MAP = {};
  window.openSignedTrackMedia = (ev, anchor) => {
    if (!anchor || !window.PortalMotion?.handleSignedMediaClick) return true;
    const qRaw = String(anchor.dataset?.mediaQ || document.getElementById("trackQIn")?.value || "").trim().toUpperCase().replace(/^#/, "");
    const pin = LAST_TRACK_PIN_MAP[qRaw] || "";
    return window.PortalMotion.handleSignedMediaClick(ev, anchor, { q: qRaw, pin });
  };
  let LAST_VAULT_DOCS = [];
  let LAST_VAULT_MOB = "";
  let IFSC_CACHE = {};

  const reqJson = (u, o) => window.PortalMotion?.http?.requestJson
    ? window.PortalMotion.http.requestJson(u, o)
    : fetch(u, o).then(async (r) => {
        const d = await r.json().catch(() => ({ ok: false }));
        return r.ok && d?.ok !== false ? { ...d, ok: true, status: r.status } : { ...d, ok: false, status: r.status, error: d?.error || `HTTP ${r.status}` };
      }).catch(() => ({ ok: false, status: 0, error: "नेटवर्क त्रुटी." }));

  function setStatus(id, html, col) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = html;
    if (col) el.style.color = col;
  }

  // ==========================================================
  // 1. AADHAAR QR (XML + Secure QR V1..V5 + jsQR Multi-Crop)
  // ==========================================================
  async function decodeSecureAadhaarBigInt(numStr) {
    const digits = String(numStr || "").replace(/\s+/g, "");
    if (!/^\d{60,}$/.test(digits)) return null;
    try {
      let n = BigInt(digits);
      if (n > 0n) {
        let hex = n.toString(16);
        if (hex.length % 2) hex = "0" + hex;
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        if (typeof DecompressionStream !== "undefined") {
          for (const fmt of ["deflate", "deflate-raw"]) {
            try {
              const ds = new DecompressionStream(fmt);
              const wr = ds.writable.getWriter();
              wr.write(bytes).catch(() => {});
              wr.close().catch(() => {});
              const reader = ds.readable.getReader();
              const chunks = [];
              let total = 0;
              try {
                while (total < 16384) {
                  const { done, value } = await reader.read();
                  if (value && value.length) { chunks.push(value); total += value.length; }
                  if (done) break;
                }
              } catch {}
              if (total > 20) {
                const u8 = new Uint8Array(total);
                let off = 0;
                chunks.forEach((ch) => { u8.set(ch, off); off += ch.length; });
                const td = new TextDecoder("latin1");
                const fields = [];
                let start = 0;
                for (let i = 0; i < u8.length && fields.length < 18; i++) {
                  if (u8[i] === 255) {
                    fields.push(td.decode(u8.slice(start, i)).trim());
                    start = i + 1;
                  }
                }
                if (fields.length >= 6) {
                  const vOff = /^V\d+$/i.test(fields[0] || "") ? 1 : 0;
                  const idx = (k) => fields[k + vOff] || "";
                  const refId = idx(1);
                  const last4 = refId.slice(0, 4).replace(/\D/g, "");
                  const addr = [idx(8), idx(13), idx(7), idx(9), idx(11)].filter(Boolean).join(", ");
                  return {
                    last4,
                    name: idx(2),
                    dob: idx(3),
                    gender: idx(4),
                    fatherName: idx(5).replace(/^(S\/O|D\/O|W\/O|C\/O)[:\s]*/i, "").trim(),
                    district: idx(6),
                    pincode: idx(10).replace(/\D/g, "").slice(0, 6),
                    state: idx(12),
                    taluka: idx(14),
                    village: idx(15) || idx(11) || idx(9),
                    address: addr
                  };
                }
              }
            } catch {}
          }
        }
      }
    } catch {}
    // Reliable Server-Side Node Zlib Fallback
    try {
      const r = await reqJson("/api/decode-aadhaar-qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw: digits })
      });
      if (r && r.ok && r.info) return r.info;
    } catch {}
    return null;
  }

  function parseAadhaarQrText(raw) {
    const txt = String(raw || "").trim();
    if (!txt) return null;
    if (/PrintLetterBarcodeData/i.test(txt) || /\buid="\d{12}"/i.test(txt)) {
      const attr = (k) => {
        const m = txt.match(new RegExp(`${k}="([^"]*)"`, "i"));
        return m ? m[1].trim() : "";
      };
      const co = attr("co").replace(/^(S\/O|D\/O|W\/O|C\/O)[:\s]*/i, "").trim();
      const addrParts = [attr("house"), attr("street"), attr("lm"), attr("loc")].filter(Boolean);
      return {
        aadhaar: attr("uid"),
        name: attr("name"),
        gender: attr("gender"),
        dob: attr("dob") || (attr("yob") ? `01-01-${attr("yob")}` : ""),
        fatherName: co,
        address: addrParts.join(", "),
        village: attr("vtc") || attr("loc") || attr("po"),
        taluka: attr("subdist"),
        district: attr("dist"),
        state: attr("state"),
        pincode: attr("pc")
      };
    }
    const cleanDigits = txt.replace(/\s+/g, "");
    if (/^\d{60,}$/.test(cleanDigits)) {
      return { __secureDigits: cleanDigits };
    }
    const uidM = txt.match(/\b(\d{4}\s?\d{4}\s?\d{4})\b/);
    const pinM = txt.match(/\b([1-9]\d{5})\b/);
    const dobM = txt.match(/\b(\d{2}[\/\-]\d{2}[\/\-]\d{4})\b/);
    if (uidM || pinM || dobM) {
      return {
        aadhaar: uidM ? uidM[1].replace(/\s+/g, "") : "",
        pincode: pinM ? pinM[1] : "",
        dob: dobM ? dobM[1].replace(/\//g, "-") : ""
      };
    }
    return null;
  }

  async function applyParsedIdentity(info) {
    if (!info) return;
    const outMsg = [];
    if (info.name && typeof cName !== "undefined") {
      cName.value = info.name;
      if (typeof autoSplitCustomerName === "function") autoSplitCustomerName(info.name);
      outMsg.push("नाव");
    }
    if (info.aadhaar && /^\d{12}$/.test(info.aadhaar.replace(/\D/g, ""))) {
      const a12 = info.aadhaar.replace(/\D/g, "");
      if (typeof cAadhaar !== "undefined") cAadhaar.value = a12;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.aadhaarNo = a12;
      outMsg.push("आधार");
    }
    if (info.dob) {
      const cleanDob = info.dob.replace(/\//g, "-");
      if (typeof cDob !== "undefined") cDob.value = cleanDob;
      if (typeof DYN_VALS !== "undefined") {
        const m = cleanDob.match(/^(\d{2})-(\d{2})-(\d{4})$/);
        DYN_VALS.dob = m ? `${m[3]}-${m[2]}-${m[1]}` : cleanDob;
      }
      outMsg.push("DOB");
    }
    if (info.fatherName) {
      if (typeof cRel !== "undefined") cRel.value = info.fatherName;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.fatherName = info.fatherName;
    }
    if (info.gender && typeof DYN_VALS !== "undefined") {
      const g = /^f/i.test(info.gender) ? "Female (महिला)" : (/^t/i.test(info.gender) ? "Transgender" : "Male (पुरुष)");
      DYN_VALS.gender = g;
    }
    if (info.pincode) {
      if (typeof cAddrPin !== "undefined") cAddrPin.value = info.pincode;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.pincode = info.pincode;
      outMsg.push("PIN");
    }
    const mrDist = (typeof matchMhDistrict === "function" && info.district) ? (matchMhDistrict(info.district) || info.district) : (info.district || "");
    const mrTal = (typeof matchMhTaluka === "function" && mrDist && info.taluka) ? (matchMhTaluka(mrDist, info.taluka) || info.taluka) : (info.taluka || "");
    if (mrDist) {
      if (typeof cAddrDist !== "undefined") cAddrDist.value = mrDist;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.district = mrDist;
    }
    if (mrTal) {
      if (typeof cAddrTal !== "undefined") cAddrTal.value = mrTal;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.taluka = mrTal;
    }
    if (info.village) {
      let vilVal = info.village;
      if (mrDist && mrTal && typeof findTalVillages === "function" && typeof translitEnToMr === "function" && typeof normTal === "function") {
        const mrV = /^[a-zA-Z\s-]+$/.test(vilVal) ? translitEnToMr(vilVal) : vilVal;
        const vHit = findTalVillages(mrDist, mrTal).find((x) => normTal(x) === normTal(mrV));
        if (vHit) vilVal = vHit;
      }
      if (typeof cAddrVil !== "undefined") cAddrVil.value = vilVal;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.village = vilVal;
    }
    if (info.address) {
      if (typeof cAddr !== "undefined") cAddr.value = info.address;
      if (typeof DYN_VALS !== "undefined") DYN_VALS.address = info.address;
    }
    if (typeof renderDynServiceFields === "function" && typeof getActiveCard === "function") {
      renderDynServiceFields(getActiveCard());
    }
    if (info.pincode && typeof _pinLooked !== "undefined") {
      cAddrPin?.dispatchEvent?.(new Event("input", { bubbles: true }));
    }
    const lastNote = info.last4 ? ` (आधार शेवटचे ४ अंक: ${info.last4} — १२ अंकी आधार क्र. तपासून भरा)` : "";
    setStatus("qrAutoFillMsg", (outMsg.length ? `✅ QR मधून ऑटो-फिल झाले: ${outMsg.join(", ")}` : "✅ आधार डेटा लागू केला!") + lastNote, "#15803D");
  }

  async function detectQrMultiPass(img) {
    if ("BarcodeDetector" in window) {
      try {
        const bd = new window.BarcodeDetector({ formats: ["qr_code"] });
        const codes = await bd.detect(img);
        if (codes && codes[0]?.rawValue) return codes[0].rawValue;
      } catch {}
    }
    if (typeof window.jsQR !== "function" && window.ensureJsQrLoaded) {
      await window.ensureJsQrLoaded();
    }
    if (typeof window.jsQR !== "function") return "";
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    if (!W || !H) return "";
    const cv = document.createElement("canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
    // Try full image (at 2 resolutions) and 6 strategic crops where Aadhaar QR commonly sits
    const regions = [
      [0, 0, W, H, 1400],
      [0, 0, W, H, 900],
      [Math.floor(W * 0.45), Math.floor(H * 0.35), Math.ceil(W * 0.55), Math.ceil(H * 0.65), 1100],
      [0, Math.floor(H * 0.35), Math.ceil(W * 0.55), Math.ceil(H * 0.65), 1100],
      [Math.floor(W * 0.5), 0, Math.ceil(W * 0.5), H, 1100],
      [0, Math.floor(H * 0.45), W, Math.ceil(H * 0.55), 1200],
      [Math.floor(W * 0.15), Math.floor(H * 0.15), Math.ceil(W * 0.7), Math.ceil(H * 0.7), 1100]
    ];
    for (const [sx, sy, sw, sh, target] of regions) {
      const sc = Math.min(2, target / Math.max(sw, sh));
      const dw = Math.max(60, Math.round(sw * sc)), dh = Math.max(60, Math.round(sh * sc));
      cv.width = dw; cv.height = dh;
      ctx.fillStyle = "#FFF"; ctx.fillRect(0, 0, dw, dh);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
      const imd = ctx.getImageData(0, 0, dw, dh);
      const res = window.jsQR(imd.data, dw, dh, { inversionAttempts: "attemptBoth" });
      if (res && res.data) return res.data;
    }
    return "";
  }

  window.tryDecodeAadhaarFromImage = async (img, autoApply = true) => {
    const rawVal = await detectQrMultiPass(img);
    if (!rawVal) return false;
    let parsed = parseAadhaarQrText(rawVal);
    if (parsed && parsed.__secureDigits) parsed = await decodeSecureAadhaarBigInt(parsed.__secureDigits);
    if (!parsed) return false;
    if (autoApply) await applyParsedIdentity(parsed);
    return parsed;
  };

  window.scanAadhaarQrFile = async (inp) => {
    const f = inp?.files?.[0];
    if (inp) inp.value = "";
    if (!f) return;
    setStatus("qrAutoFillMsg", "🔍 QR कोड स्कॅन करत आहे (कृपया २ सेकंद थांबा)...", "#1D4ED8");
    try {
      const url = URL.createObjectURL(f);
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
      const parsed = await window.tryDecodeAadhaarFromImage(img, true);
      URL.revokeObjectURL(url);
      if (parsed) return parsed;
      setStatus("qrAutoFillMsg", "⚠️ फोटोमधील QR अस्पष्ट आहे — फक्त QR चा झूम फोटो निवडा किंवा Google Lens ने कॉपी करून पेस्ट करा.", "#B45309");
    } catch {
      setStatus("qrAutoFillMsg", "⚠️ स्पष्ट QR फोटो निवडा किंवा QR मजकूर पेस्ट करा.", "#DC2626");
    }
  };

  window.pasteAadhaarQrText = async () => {
    const box = document.getElementById("qrPasteBoxWrap");
    if (box) box.classList.toggle("hid");
  };

  window.applyAadhaarQrPaste = async () => {
    const txt = document.getElementById("qrPasteIn")?.value || "";
    let parsed = parseAadhaarQrText(txt);
    if (parsed && parsed.__secureDigits) parsed = await decodeSecureAadhaarBigInt(parsed.__secureDigits);
    if (!parsed) {
      setStatus("qrAutoFillMsg", "❌ वैध आधार QR मजकूर सापडला नाही.", "#DC2626");
      return;
    }
    await applyParsedIdentity(parsed);
    document.getElementById("qrPasteBoxWrap")?.classList.add("hid");
  };

  // ==========================================================
  // 2. LIVE IFSC LOOKUP (Razorpay IFSC Open API)
  // ==========================================================
  document.addEventListener("input", async (e) => {
    const t = e.target;
    if (!t || !t.id || !/ifsc/i.test(t.id)) return;
    const code = String(t.value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length !== 11 || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) return;
    let info = IFSC_CACHE[code];
    if (!info) {
      try {
        const resp = await fetch(`https://ifsc.razorpay.com/${code}`);
        if (resp.ok) { info = await resp.json(); IFSC_CACHE[code] = info; }
      } catch {}
    }
    if (!info || !info.BANK) return;
    let pill = document.getElementById("liveIfscPill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "liveIfscPill";
      pill.style.cssText = "font-size:11px;font-weight:800;color:#15803D;margin-top:4px;background:#DCFCE7;padding:4px 8px;border-radius:7px;";
      t.parentElement?.appendChild(pill);
    }
    pill.textContent = `🏦 ${info.BANK} • ${info.BRANCH || ""} (${info.CITY || ""}) ✓`;
    if (typeof DYN_VALS !== "undefined") {
      if (document.getElementById("df_bankName") && !DYN_VALS.bankName) {
        DYN_VALS.bankName = info.BANK;
        document.getElementById("df_bankName").value = info.BANK;
      }
      if (document.getElementById("df_branchName") && !DYN_VALS.branchName) {
        DYN_VALS.branchName = info.BRANCH || "";
        document.getElementById("df_branchName").value = info.BRANCH || "";
      }
    }
  });

  // ==========================================================
  // 3. DUPLICATE CHECK + FAMILY VAULT PICKER ON FORM
  // ==========================================================
  async function checkDupAndVault(mob) {
    const m10 = String(mob || "").replace(/\D/g, "").slice(-10);
    const dupEl = document.getElementById("dupOrderWarnBox");
    const vBox = document.getElementById("portalVaultBox");
    if (m10.length !== 10) {
      if (dupEl) dupEl.classList.add("hid");
      if (vBox) vBox.classList.add("hid");
      return;
    }
    const act = typeof getActiveCard === "function" ? getActiveCard() : null;
    if (act && dupEl) {
      try {
        const d = await reqJson(`/api/check-duplicate?mobile=${m10}&cardType=${encodeURIComponent(act.id)}`);
        if (d.ok && d.duplicate) {
          dupEl.classList.remove("hid");
          dupEl.innerHTML = `<span>⚠️ <b>सावधान:</b> या मोबाईलवर <b>#${esc(d.duplicate.token)}</b> (${esc(d.duplicate.cardLabel)} • ${esc(d.duplicate.status)}) आधीच सुरू आहे!</span><button type="button" class="cat" style="background:#FFF;border-color:#EA580C;color:#C2410C;padding:3px 8px;font-size:11px;" onclick="setPortalPage('track','${esc(d.duplicate.token)}')">पहा →</button>`;
        } else {
          dupEl.classList.add("hid");
        }
      } catch {}
    }
    if (vBox && LAST_VAULT_MOB !== m10) {
      await loadPortalVault(m10, "");
    }
  }

  window.loadPortalVault = async (mob, secret) => {
    const m10 = String(mob || cMob?.value || "").replace(/\D/g, "").slice(-10);
    const vBox = document.getElementById("portalVaultBox");
    if (!vBox || m10.length !== 10) return;
    try {
      let pin = "";
      let tok = "";
      const secStr = String(secret || "").trim();
      if (/^WEB-/i.test(secStr)) tok = secStr.toUpperCase();
      else if (secStr) pin = secStr;
      if (!pin && LAST_TRACK_PIN_MAP[m10]) pin = LAST_TRACK_PIN_MAP[m10];
      if (!tok) {
        try {
          const rec = JSON.parse(localStorage.getItem("parth_recent_tokens_v1") || "[]");
          if (Array.isArray(rec) && rec[0]?.token) tok = String(rec[0].token).toUpperCase();
        } catch {}
      }
      const res = await reqJson(`/api/vault?mobile=${m10}&pin=${encodeURIComponent(pin)}&token=${encodeURIComponent(tok)}`);
      const docCount = Number(res.docCount || (Array.isArray(res.docs) ? res.docs.length : 0));
      if (!res.ok || docCount <= 0) {
        vBox.classList.add("hid");
        LAST_VAULT_DOCS = [];
        return;
      }
      LAST_VAULT_MOB = m10;
      LAST_VAULT_DOCS = Array.isArray(res.docs) ? res.docs : [];
      vBox.classList.remove("hid");
      if (res.pinRequired || res.tokenRequired) {
        const msg = res.pinRequired
          ? "🔐 तुमचे जुने डॉक्युमेंट्स व्हॉल्टमध्ये सेव्ह आहेत (४-अंकी PIN टाका):"
          : "🔐 सुरक्षा पडताळणी: तुमचे जुने डॉक्युमेंट्स उघडण्यासाठी मागील टोकन नं. (उदा. WEB-...) टाका:";
        const ph = res.pinRequired ? "४ अंकी ट्रॅक PIN" : "मागील टोकन (WEB-...)";
        vBox.innerHTML = `<div style="font-weight:900;color:#1E3A8A;margin-bottom:5px;">${msg} (${docCount} फाईल्स)</div>
          ${res.wrongPin ? `<div style="color:#DC2626;font-size:11px;font-weight:800;margin-bottom:4px;">❌ चुकीचा PIN / टोकन!</div>` : ""}
          <div style="display:flex;gap:6px;"><input id="vltPinIn" type="${res.pinRequired ? "password" : "text"}" placeholder="${esc(ph)}" style="margin:0;flex:1;padding:6px 8px;font-size:12px;" /><button type="button" class="cat act" onclick="loadPortalVault('${m10}', document.getElementById('vltPinIn').value)">उघडा 🔓</button></div>`;
        return;
      }
      if (pin) LAST_TRACK_PIN_MAP[m10] = pin;
      vBox.innerHTML = `<div style="font-weight:900;color:#15803D;margin-bottom:5px;">📁 जुने डॉक्युमेंट व्हॉल्ट (${res.docs.length}) — १-क्लिकमध्ये अर्जात जोडा:</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">${res.docs.map((d, i) => `<button type="button" class="cat" style="background:#FFF;border-color:#16A34A;color:#166534;font-size:11px;padding:4px 8px;" onclick="attachFromVault(${i})">+ ${esc(d.label || d.name)}</button>`).join("")}</div>`;
    } catch {}
  };

  window.attachFromVault = (idx) => {
    const doc = LAST_VAULT_DOCS[idx];
    const act = typeof getActiveCard === "function" ? getActiveCard() : null;
    if (!doc || !doc.dataUrl || !act) return;
    if (typeof MODE !== "undefined" && MODE === "pdf") {
      if (typeof window.setPortalSinglePdf === "function") {
        window.setPortalSinglePdf({ name: doc.name, mime: doc.mime || "image/jpeg", dataUrl: doc.dataUrl });
      }
      setStatus("vaultAttachMsg", `✅ '${doc.label}' जोडले गेले!`, "#15803D");
      return;
    }
    const slots = Array.isArray(act.docSlots) ? act.docSlots : [];
    const skPre = (typeof getSlotKey === "function" ? getSlotKey() : "") + "__";
    let targetIdx = slots.findIndex((s, i) => !(typeof SLOT_FILES !== "undefined" && SLOT_FILES[skPre + i]) && (doc.label && (s.k + s.l).toLowerCase().includes(doc.label.toLowerCase().slice(0, 4))));
    if (targetIdx < 0) targetIdx = slots.findIndex((_, i) => !(typeof SLOT_FILES !== "undefined" && SLOT_FILES[skPre + i]));
    if (targetIdx < 0) targetIdx = 0;
    if (typeof SLOT_FILES !== "undefined" && slots[targetIdx]) {
      SLOT_FILES[skPre + targetIdx] = {
        key: slots[targetIdx].k,
        name: doc.name,
        mime: doc.mime || "image/jpeg",
        kb: Math.round(String(doc.dataUrl).length * 0.75 / 1024),
        dataUrl: doc.dataUrl
      };
      if (typeof renderSlots === "function") renderSlots();
      setStatus("vaultAttachMsg", `✅ '${doc.label}' → '${slots[targetIdx].l}' मध्ये जोडले!`, "#15803D");
    }
  };

  // ==========================================================
  // 4. TRACK PIN + SUBMISSION PROOF + UDHAAR BALANCE ON TRACK
  // ==========================================================
  function getTrackPinPromptHtml(q, wrongPin, maskedMob) {
    return `<div class="card" style="border:1.5px solid #2563EB;background:#EFF6FF;text-align:center;">
      <div style="font-weight:900;color:#1E3A8A;font-size:14px;margin-bottom:4px;">🔐 ट्रॅक सुरक्षा पिन (Track Security PIN)</div>
      <div style="font-size:12px;color:#334155;margin-bottom:8px;">मोबाईल <b>${esc(maskedMob || "")}</b> ची कागदपत्रे व माहिती पाहण्यासाठी ४ अंकी PIN टाका:</div>
      ${wrongPin ? `<div style="color:#DC2626;font-size:12px;font-weight:800;margin-bottom:6px;">❌ चुकीचा PIN! पुन्हा प्रयत्न करा.</div>` : ""}
      <div style="display:flex;gap:6px;max-width:260px;margin:0 auto;">
        <input id="trackUnlockPinIn" type="password" inputmode="numeric" maxlength="4" placeholder="४ अंकी PIN" style="flex:1;margin:0;text-align:center;font-weight:900;font-size:16px;" />
        <button type="button" class="btn" style="margin:0;width:auto;padding:8px 14px;background:#1D4ED8;color:#FFF;" onclick="unlockTrackWithPin('${esc(q)}')">उघडा 🔓</button>
      </div>
    </div>`;
  }

  window.unlockTrackWithPin = (q) => {
    const p = (document.getElementById("trackUnlockPinIn")?.value || "").replace(/\D/g, "").slice(0, 4);
    if (p.length !== 4) return;
    LAST_TRACK_PIN_MAP[String(q || "").trim().toUpperCase()] = p;
    if (typeof runTrackSearch === "function") runTrackSearch();
  };

  window.savePortalTrackPin = async (mob, token) => {
    const np = (document.getElementById("setTrackPinNew")?.value || "").replace(/\D/g, "").slice(0, 4);
    const op = (document.getElementById("setTrackPinOld")?.value || "").trim();
    const out = document.getElementById("setTrackPinMsg");
    if (np && np.length !== 4) { if (out) { out.style.color = "#DC2626"; out.textContent = "४ अंकी PIN टाका किंवा लॉक काढण्यासाठी रिकामा ठेवा."; } return; }
    const j = await reqJson("/api/track/set-pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile: mob, token, oldPin: op || LAST_TRACK_PIN_MAP[mob] || "", newPin: np })
    });
    if (j.ok) {
      if (np) LAST_TRACK_PIN_MAP[mob] = np;
      else delete LAST_TRACK_PIN_MAP[mob];
      if (out) { out.style.color = "#15803D"; out.textContent = j.pinEnabled ? "✅ ४ अंकी सुरक्षा PIN लॉक सुरू झाले!" : "🔓 ट्रॅक सुरक्षा PIN लॉक काढले."; }
    } else if (out) {
      out.style.color = "#DC2626";
      out.textContent = `${j.error || "PIN सेव्ह त्रुटी"}${j.correlationId ? ` (Ref: ${j.correlationId})` : ""}`;
    }
  };

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const urlStr = typeof input === "string" ? input : (input?.url || "");
    if (urlStr.startsWith("/api/track?")) {
      try {
        const u = new URL(urlStr, location.origin);
        const qk = String(u.searchParams.get("q") || "").trim().toUpperCase();
        const pin = LAST_TRACK_PIN_MAP[qk] || "";
        if (pin && !u.searchParams.has("pin")) u.searchParams.set("pin", pin);
        input = u.pathname + u.search;
      } catch {}
    }
    if (init && init.method === "POST" && (urlStr === "/api/submit-order" || urlStr === "/api/submit-cart") && typeof init.body === "string") {
      try {
        const obj = JSON.parse(init.body);
        obj.visitSlot = document.getElementById("selVisitSlot")?.value || "";
        obj.deliveryMode = document.getElementById("selDeliveryMode")?.value || "";
        init = { ...init, body: JSON.stringify(obj) };
      } catch {}
    }
    return origFetch.call(this, input, init);
  };

  const origTrackFn = window.runTrackSearch;
  if (typeof origTrackFn === "function") {
    window.runTrackSearch = async function (...args) {
      await origTrackFn.apply(this, args);
      const qRaw = String(document.getElementById("trackQIn")?.value || "").trim().toUpperCase().replace(/^#/, "");
      const out = document.getElementById("trackOut");
      const list = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS : [];
      if (!out) return;
      if (!list.length && qRaw) {
        try {
          const pin = LAST_TRACK_PIN_MAP[qRaw] || "";
          const chk = await origFetch(`/api/track?q=${encodeURIComponent(qRaw)}&pin=${encodeURIComponent(pin)}`).then((r) => r.json());
          if (chk.ok && chk.pinRequired) {
            out.innerHTML = getTrackPinPromptHtml(qRaw, chk.wrongPin, chk.mobileMasked);
            return;
          }
        } catch {}
      }
      if (!list.length) return;
      const pinVal = encodeURIComponent(LAST_TRACK_PIN_MAP[qRaw] || "");
      const cards = [...out.children].filter((el) => el.style && el.style.background === "rgb(255, 255, 255)" || el.className?.includes("card") || el.querySelector("[data-idx]") || el.innerHTML.includes("#WEB"));
      const orderCards = [...out.children].filter((el) => el.innerHTML.includes("#"));
      list.forEach((o, i) => {
        const card = orderCards[i];
        if (!card) return;
        const extraHtml = [];
        if (o.hasSubmissionProof) {
          extraHtml.push(`<div style="margin-top:6px;padding:7px 9px;border-radius:8px;background:#ECFDF5;border:1px solid #6EE7B7;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;font-weight:800;color:#065F46;">
            <span>🏛️ शासकीय पोर्टलवर अर्ज दाखल ✓ (${esc(o.submissionProofName || "पावती")})</span>
            <a class="cat" style="background:#15803D;color:#FFF;border-color:#15803D;text-decoration:none;padding:4px 9px;font-size:11px;min-height:44px;display:inline-flex;align-items:center;" href="${esc(o.mediaUrls?.proof || `/api/order-result?id=${encodeURIComponent(o.id)}&q=${encodeURIComponent(o.token)}&kind=proof`)}" data-media-id="${esc(o.id)}" data-media-kind="proof" data-media-q="${esc(o.token)}" onclick="return window.openSignedTrackMedia?.(event,this) ?? true" download>📥 पावती पहा</a>
          </div>`);
        }
        if (Number(o.dueAmt) > 0) {
          const upiPay = (typeof CFG !== "undefined" && CFG.upi) ? `upi://pay?pa=${encodeURIComponent(CFG.upi)}&pn=${encodeURIComponent(CFG.shop || "PARTH ONLINE SEVA")}&am=${Number(o.dueAmt)}&cu=INR` : "";
          extraHtml.push(`<div style="margin-top:6px;padding:7px 9px;border-radius:8px;background:#FFF7ED;border:1px solid #FDBA74;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;font-weight:800;color:#9A3412;">
            <span>📒 बाकी उधारी रक्कम: <b>₹${Number(o.dueAmt)}</b></span>
            ${upiPay ? `<a class="cat" style="background:#EA580C;color:#FFF;border-color:#EA580C;text-decoration:none;padding:4px 9px;font-size:11px;" href="${upiPay}">💳 ₹${Number(o.dueAmt)} UPI भरा</a>` : ""}
          </div>`);
        }
        if (o.visitSlot || o.deliveryMode || o.expectedReadyStr) {
          extraHtml.push(`<div style="margin-top:4px;font-size:11px;font-weight:800;color:#475569;">${o.expectedReadyStr ? `📅 अपेक्षित तयार: <b style="color:#15803D;">${esc(o.expectedReadyStr)}</b> • ` : ""}📦 ${esc(o.deliveryMode || "WhatsApp/पोर्टल")}${o.visitSlot ? ` • ⏰ ${esc(o.visitSlot)}` : ""}</div>`);
        }
        if (o.correctionTicket) {
          extraHtml.push(`<div style="margin-top:5px;padding:6px 8px;border-radius:8px;background:#FEF3C7;border:1px solid #F59E0B;font-size:11px;font-weight:800;color:#92400E;">🛠️ दुरुस्ती तिकीट नोंदवले: ${esc(o.correctionNote || "तपासणी सुरू")}</div>`);
        } else if (o.status === "Done") {
          extraHtml.push(`<div style="margin-top:5px;"><button type="button" class="cat" style="background:#FFFBEB;border-color:#F59E0B;color:#92400E;font-size:11px;padding:4px 8px;" onclick="sendCorrectionTicket('${esc(o.id)}','${esc(o.token)}','${esc(o.mobile || "")}')">🛠️ दुरुस्ती हवी (Correction Ticket)</button></div>`);
        }
        if (extraHtml.length) card.insertAdjacentHTML("beforeend", extraHtml.join(""));
      });
      const firstMob = String(list[0]?.mobile || "").replace(/\D/g, "").slice(-10);
      const firstTok = String(list[0]?.token || "");
      if (firstMob.length === 10) {
        out.insertAdjacentHTML("beforeend", `<div style="margin-top:10px;padding:10px;border-radius:11px;background:#F8FAFC;border:1px solid #CBD5E1;font-size:11.5px;">
          <div style="font-weight:900;color:#0b2543;margin-bottom:5px;">🔐 खाजगी सुरक्षा: ४-अंकी Track PIN सेट/बदला</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <input id="setTrackPinOld" type="password" inputmode="numeric" maxlength="4" placeholder="जुना PIN (असल्यास)" style="margin:0;flex:1;min-width:110px;padding:6px;font-size:11.5px;" />
            <input id="setTrackPinNew" type="password" inputmode="numeric" maxlength="4" placeholder="नवीन ४ अंकी PIN" style="margin:0;flex:1;min-width:110px;padding:6px;font-size:11.5px;" />
            <button type="button" class="cat act" onclick="savePortalTrackPin('${firstMob}','${esc(firstTok)}')">PIN सेव्ह</button>
          </div>
          <div id="setTrackPinMsg" style="font-size:11px;font-weight:800;margin-top:4px;"></div>
        </div>`);
      }
    };
  }

  // ==========================================================
  // 5. CORRECTION TICKET, CALLBACK LEADS, STATUS HUB & PRO TOOLS
  // ==========================================================
  window.sendCorrectionTicket = async (id, token, mobile) => {
    const note = window.prompt(`#${token} मध्ये नेमकी काय दुरुस्ती हवी आहे? (उदा. नावात चूक / स्पष्ट प्रिंट):`);
    if (!note || !note.trim()) return;
    const qRaw = String(document.getElementById("trackQIn")?.value || "").trim().toUpperCase().replace(/^#/, "");
    const pin = LAST_TRACK_PIN_MAP[qRaw] || LAST_TRACK_PIN_MAP[String(mobile || "")] || "";
    const j = await reqJson("/api/track/correction-ticket", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, token, mobile: mobile || "", pin, note: note.trim() })
    });
    if (!j.ok) {
      window.alert?.(`${j.error || "दुरुस्ती तिकीट त्रुटी."}${j.correlationId ? ` (Ref: ${j.correlationId})` : ""}`);
      return;
    }
    if (typeof runTrackSearch === "function") runTrackSearch();
  };

  const __leadLoadedAt = Date.now();
  window.submitCallbackLead = async (extraBot = {}) => {
    const name = (document.getElementById("cbNameIn")?.value || "").trim();
    const mobile = (document.getElementById("cbMobIn")?.value || "").replace(/\D/g, "").slice(-10);
    const service = document.getElementById("cbSvcIn")?.value || "माहिती हवी";
    const note = (document.getElementById("cbNoteIn")?.value || "").trim();
    const out = document.getElementById("cbLeadOut");
    const quiet = window.PortalMotion?.botShield?.getQuietFields ? window.PortalMotion.botShield.getQuietFields(__leadLoadedAt) : { _hp: "", _formLoadedAt: __leadLoadedAt };
    const j = await reqJson("/api/leads/callback", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mobile, service, note, ...quiet, ...extraBot })
    });
    if (j?.code === "BOT_CHALLENGE_REQUIRED" && j.challenge && window.PortalMotion?.botShield?.promptPuzzle && !extraBot.botChallengeToken) {
      const solved = await window.PortalMotion.botShield.promptPuzzle(j.challenge);
      if (solved) return window.submitCallbackLead(solved);
    }
    if (out) {
      out.style.color = j.ok ? "#15803D" : "#DC2626";
      out.textContent = j.ok ? "✅ तुमची विनंती पोहोचली! आमचे केंद्र लवकरच तुम्हाला कॉल करेल." : `${j.error || "त्रुटी"}${j.correlationId ? ` (Ref: ${j.correlationId})` : ""}`;
    }
    if (j.ok && document.getElementById("cbNoteIn")) document.getElementById("cbNoteIn").value = "";
  };

  window.runMaskedAadhaarPortal = async () => {
    const f = document.getElementById("toolMaskFile")?.files?.[0];
    const out = document.getElementById("toolMaskOut");
    if (!f) { if (out) out.textContent = "आधार कार्ड फोटो निवडा."; return; }
    const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); });
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = dataUrl; });
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0);
    const yBand = Number(document.getElementById("toolMaskBand")?.value || 72) / 100;
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(Math.round(c.width * 0.25), Math.round(c.height * yBand), Math.round(c.width * 0.34), Math.round(c.height * 0.11));
    ctx.fillStyle = "#FFF"; ctx.font = `bold ${Math.max(12, Math.round(c.width * 0.025))}px sans-serif`;
    ctx.fillText("XXXX XXXX", Math.round(c.width * 0.27), Math.round(c.height * (yBand + 0.07)));
    const url = c.toDataURL("image/jpeg", 0.92);
    if (out) out.innerHTML = `<img src="${url}" class="pm-img-doc" width="320" height="240" decoding="async" alt="मास्क केलेला आधार कार्ड प्रिव्ह्यू" onerror="window.PortalMotion?.handleImgError?.(this)" style="max-height:175px;" /><br/><a class="btn btn-pay" style="margin-top:6px;padding:7px;font-size:12px;" href="${url}" download="Masked_Aadhaar_${Date.now()}.jpg">⬇️ Masked Aadhaar डाउनलोड</a>`;
  };

  window.runStampedPhotoPortal = async () => {
    const f = document.getElementById("toolStampPicFile")?.files?.[0];
    const nm = (document.getElementById("toolStampName")?.value || "").trim().toUpperCase();
    const dt = (document.getElementById("toolStampDate")?.value || new Date().toLocaleDateString("en-GB").replace(/\//g, "-")).trim();
    const bg = document.getElementById("toolStampBg")?.value || "";
    const out = document.getElementById("toolStampPicOut");
    if (!f) { if (out) out.textContent = "कृपया पासपोर्ट फोटो निवडा."; return; }
    const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); });
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = dataUrl; });
    const c = document.createElement("canvas"); c.width = 413; c.height = 531;
    const ctx = c.getContext("2d");
    ctx.fillStyle = bg || "#FFFFFF"; ctx.fillRect(0, 0, 413, 531);
    const hasFooter = !!(nm || dt);
    const picH = hasFooter ? 430 : 531;
    const sc = Math.max(413 / img.width, picH / img.height);
    ctx.drawImage(img, (413 - img.width * sc) / 2, (picH - img.height * sc) / 2, img.width * sc, img.height * sc);
    if (hasFooter) {
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 430, 413, 101);
      ctx.strokeStyle = "#0F172A"; ctx.lineWidth = 2; ctx.strokeRect(1, 430, 411, 100);
      ctx.fillStyle = "#0F172A"; ctx.textAlign = "center";
      if (nm) { ctx.font = "bold 24px sans-serif"; ctx.fillText(nm.slice(0, 26), 206, 468); }
      if (dt) { ctx.font = "bold 22px sans-serif"; ctx.fillText(`DOP: ${dt}`, 206, nm ? 506 : 486); }
    }
    const url = c.toDataURL("image/jpeg", 0.90);
    if (out) out.innerHTML = `<img src="${url}" class="pm-img-passport" width="126" height="162" decoding="async" alt="नाव व तारखेसह पासपोर्ट फोटो" onerror="window.PortalMotion?.handleImgError?.(this)" /><br/><a class="btn btn-pay" style="margin-top:6px;padding:7px;font-size:12px;" href="${url}" download="Photo_NameDate_${Date.now()}.jpg">⬇️ भर्ती फोटो डाउनलोड</a>`;
  };

  window.calcPortalLandAge = () => {
    const guntha = parseFloat(document.getElementById("toolGunthaIn")?.value || "0") || 0;
    const dob = document.getElementById("toolAgeDobIn")?.value || "";
    const out = document.getElementById("toolCalcOut");
    const parts = [];
    if (guntha > 0) {
      const acre = (guntha / 40).toFixed(3);
      const sqFt = Math.round(guntha * 1089);
      const hecR = Math.floor(guntha / 100) + " हे. " + Math.round(guntha % 100) + " आर";
      parts.push(`🌾 <b>${guntha} गुंठे</b> = <b>${acre} एकर</b> • <b>${hecR}</b> • <b>${sqFt} चौ.फूट</b>`);
    }
    if (dob) {
      const b = new Date(dob), now = new Date();
      let y = now.getFullYear() - b.getFullYear(), m = now.getMonth() - b.getMonth(), d = now.getDate() - b.getDate();
      if (d < 0) { m--; d += 30; }
      if (m < 0) { y--; m += 12; }
      if (!isNaN(y)) parts.push(`🎂 अचूक वय: <b>${y} वर्षे, ${m} महिने, ${d} दिवस</b>`);
    }
    if (out) out.innerHTML = parts.join("<br/>") || "गुंठे किंवा जन्मतारीख टाका.";
  };

  window.openPortalAdPosterModal = () => {
    const mobIn = document.getElementById("adPostMob");
    if (mobIn && !mobIn.value && typeof CFG !== "undefined" && CFG.phone) mobIn.value = CFG.phone;
    document.getElementById("adPosterModalBg")?.classList.add("open");
    renderPortalAdPoster();
  };

  window.renderPortalAdPoster = () => {
    const cv = document.getElementById("adPosterCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const W = 1080, H = 1350;
    const preset = document.getElementById("adPostPreset")?.value || "all";
    const shop = (typeof CFG !== "undefined" && CFG.shop) || "PARTH ONLINE SEVA";
    const phone = (document.getElementById("adPostMob")?.value || (typeof CFG !== "undefined" && CFG.phone) || "").trim();
    const offer = (document.getElementById("adPostOffer")?.value || "").trim();

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#091d38");
    grad.addColorStop(0.55, "#174a78");
    grad.addColorStop(1, "#0b2543");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ff6a00"; ctx.fillRect(0, 0, W, 20); ctx.fillRect(0, H - 20, W, 20);

    ctx.fillStyle = "#15803D";
    ctx.fillRect(240, 54, 600, 56);
    ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.font = "bold 28px sans-serif";
    ctx.fillText("VERIFIED महा-ई-सेवा व CSC केंद्र", 540, 92);

    ctx.font = "bold 62px sans-serif"; ctx.fillStyle = "#FFFFFF";
    ctx.fillText(shop, 540, 188, 980);

    const titles = {
      all: ["घरबसल्या सर्व शासकीय सेवा एकाच क्लिकवर!", ["• नवीन / दुरुस्ती PAN कार्ड व e-PAN", "• डिजिटल ७/१२ व ८-अ (गाव यादीसह)", "• Farmer ID, महिला शेतकरी व Maha ID", "• गाडी RC डाउनलोड / मोबाईल लिंक / DL", "• Voter ID, आधार सेवा व स्मार्ट PVC कार्ड"]],
      farmer: ["🌾 शेतकरी बांधवांसाठी खास ऑनलाईन सेवा!", ["• Agristack Farmer ID नोंदणी व दुरुस्ती", "• डिजिटल ७/१२ व ८-अ अवघ्या १५ मिनिटांत", "• गट क्र. नोंदणी व PM-KISAN e-KYC", "• महिला शेतकरी प्रमाणपत्र व NPCI सीडिंग", "• शेतकरी सर्व ऑनलाइन सेवा एकाच ठिकाणी"]],
      student: ["🎓 विद्यार्थी व भर्ती विशेष सेवा पॅक!", ["• नॉन-क्रिमिलेअर व Maha ID नोंदणी", "• नवीन PAN कार्ड व Voter ID सेवा", "• भर्ती पासपोर्ट फोटो (नाव + तारीख + KB)", "• अनेक कागदपत्रांपासून १ पक्की PDF मोफत", "• स्मार्ट PVC कार्ड प्रिंट झटपट सुविधा!"]],
      pan: ["🪪 पॅन कार्ड, व्होटर व स्मार्ट PVC कार्ड!", ["• नवीन PAN कार्ड (फक्त १-२ दिवसांत)", "• PAN नाव / जन्मतारीख / फोटो दुरुस्ती", "• आधारवरून हरवलेला PAN व Maha ID शोध", "• Voter ID व गाडी RC मोबाईल लिंक", "• आधार / Voter / गाडी RC लॅमिनेशन कार्ड"]]
    }[preset] || [];

    ctx.fillStyle = "#FDE68A"; ctx.font = "bold 36px sans-serif";
    ctx.fillText(offer || titles[0], 540, 258, 980);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(72, 310, 936, 480);
    ctx.fillStyle = "#0b2543"; ctx.textAlign = "left"; ctx.font = "bold 34px sans-serif";
    let ly = 390;
    (titles[1] || []).forEach((line) => { ctx.fillText(line, 114, ly, 850); ly += 84; });

    ctx.fillStyle = "#FEF3C7"; ctx.fillRect(72, 825, 936, 360);
    const ag = sessionStorage.getItem("parth_agent_code_v1") || "";
    const shareUrl = location.origin + (ag ? `/?agent=${encodeURIComponent(ag)}` : "/");
    if (typeof drawQrOnCanvas === "function") {
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(108, 860, 290, 290);
      drawQrOnCanvas(ctx, shareUrl, 120, 872, 266);
    }
    ctx.fillStyle = "#0b2543"; ctx.font = "bold 36px sans-serif";
    ctx.fillText("📱 QR स्कॅन करा — अर्ज करा!", 435, 925, 550);
    ctx.fillStyle = "#15803D"; ctx.font = "bold 32px sans-serif";
    ctx.fillText("💳 सुरक्षित UPI / Razorpay पेमेंट", 435, 985, 550);
    ctx.fillText("📲 थेट WhatsApp वर PDF डिलिव्हरी", 435, 1042, 550);
    if (phone) {
      ctx.fillStyle = "#DC2626"; ctx.font = "bold 40px sans-serif";
      ctx.fillText(`📞 संपर्क: ${phone}`, 435, 1118, 550);
    }
    ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.font = "bold 26px sans-serif";
    ctx.fillText(shareUrl, 540, 1272, 980);

    const dl = document.getElementById("adPosterDlLink");
    if (dl) dl.href = cv.toDataURL("image/png");
  };

  window.copyPortalAdCaption = () => {
    const shop = (typeof CFG !== "undefined" && CFG.shop) || "PARTH ONLINE SEVA";
    const ph = (document.getElementById("adPostMob")?.value || (typeof CFG !== "undefined" && CFG.phone) || "").trim();
    const msg = `🏛️ *${shop}* — आता घरबसल्या मोबाईलवरून सरकारी सेवा व दाखले मिळवा!\n\n✅ नवीन व दुरुस्ती PAN कार्ड\n✅ डिजिटल ७/१२ व ८-अ (गाव यादीसह)\n✅ Farmer ID, PM-KISAN & NPCI सीडिंग\n✅ उत्पन्न, रहिवासी, जातीचा व NCL दाखला\n✅ सर्व स्मार्ट PVC कार्ड व पासपोर्ट सेवा\n\n🌐 आत्ताच ऑनलाईन अर्ज करा:\n${location.origin}\n🪪 आमचे डिजिटल कार्ड: ${location.origin}/card${ph ? `\n📞 संपर्क / WhatsApp: ${ph}` : ""}`;
    navigator.clipboard?.writeText(msg).catch(() => {});
    const el = document.getElementById("adPosterCopyMsg");
    if (el) el.textContent = "✅ जाहिरात मजकूर कॉपी झाला! आता WhatsApp / Facebook वर पेस्ट करा.";
  };

  // ==========================================================
  // 6. INJECT UI BLOCKS CLEANLY ON DOMContentLoaded
  // ==========================================================
  window.addEventListener("DOMContentLoaded", () => {
    const mobIn = document.getElementById("cMob");
    if (mobIn && !document.getElementById("dupOrderWarnBox")) {
      mobIn.insertAdjacentHTML("afterend", `<div id="dupOrderWarnBox" class="hid" style="background:#FFF7ED;border:1.5px solid #F97316;border-radius:9px;padding:7px 9px;margin:4px 0 8px;font-size:11.5px;font-weight:800;color:#9A3412;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;"></div>`);
      mobIn.addEventListener("input", () => checkDupAndVault(mobIn.value));
    }
    const tabPdfEl = document.querySelector("#wizStep1 .tabs");
    if (tabPdfEl && !document.getElementById("qrAutoFillBar")) {
      tabPdfEl.insertAdjacentHTML("afterend", `<div id="qrAutoFillBar" style="background:#EEF2FF;border:1px solid #C7D2FE;border-radius:10px;padding:7px 9px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <span style="font-size:11.5px;font-weight:900;color:#3730A3;">🪪 आधार QR स्कॅन करा — फॉर्म आपोआप भरा!</span>
          <div style="display:flex;gap:5px;">
            <label class="cat" style="background:#4F46E5;color:#FFF;border-color:#4F46E5;font-size:11px;padding:4px 8px;cursor:pointer;margin:0;">📷 QR फोटो स्कॅन<input type="file" accept="image/*" capture="environment" class="hid" onchange="scanAadhaarQrFile(this)" /></label>
            <button type="button" class="cat" style="background:#FFF;border-color:#6366F1;color:#3730A3;font-size:11px;padding:4px 8px;" onclick="pasteAadhaarQrText()">📋 QR मजकूर पेस्ट</button>
          </div>
        </div>
        <div id="qrPasteBoxWrap" class="hid" style="margin-top:6px;">
          <div style="display:flex;gap:5px;"><input id="qrPasteIn" placeholder="Google Lens ने कॉपी केलेला आधार QR मजकूर / XML पेस्ट करा" style="margin:0;flex:1;padding:6px;font-size:11.5px;" /><button type="button" class="cat act" onclick="applyAadhaarQrPaste()">भरा ✓</button></div>
        </div>
        <div id="qrAutoFillMsg" style="font-size:11px;font-weight:800;margin-top:3px;"></div>
      </div>`);
    }
    const slotsWrap = document.getElementById("slotUploadsWrap");
    if (slotsWrap && !document.getElementById("portalVaultBox")) {
      slotsWrap.insertAdjacentHTML("beforebegin", `<div id="portalVaultBox" class="hid" style="background:#ECFDF5;border:1.5px solid #6EE7B7;border-radius:10px;padding:8px 10px;margin-bottom:8px;font-size:11.5px;"></div><div id="vaultAttachMsg" style="font-size:11px;font-weight:800;margin-bottom:4px;"></div>`);
    }
    const payGate = document.getElementById("payGateBox");
    if (payGate && !document.getElementById("visitSlotRow")) {
      payGate.insertAdjacentHTML("beforebegin", `<div id="visitSlotRow" style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:8px 10px;margin-bottom:8px;">
        <div style="font-size:11.5px;font-weight:900;color:#0b2543;margin-bottom:5px;">📦 डिलिव्हरी व भेट वेळ (ऐच्छिक):</div>
        <div class="dyn-grid">
          <div class="dyn-field"><label>दाखला / कार्ड कसे हवे?</label><select id="selDeliveryMode"><option value="📱 WhatsApp + पोर्टल PDF">📱 WhatsApp + पोर्टल PDF</option><option value="🏪 केंद्रातून प्रिंट/लॅमिनेशन पिकअप">🏪 केंद्रातून प्रिंट/लॅमिनेशन पिकअप</option><option value="🚚 घरपोच / एजंटमार्फत">🚚 घरपोच / एजंटमार्फत</option></select></div>
          <div class="dyn-field"><label>दुकानात येण्याची वेळ (असल्यास)</label><select id="selVisitSlot"><option value="">ऑनलाईन (येण्याची गरज नाही)</option><option value="सकाळी १० ते १">सकाळी १० ते १</option><option value="दुपारी २ ते ५">दुपारी २ ते ५</option><option value="संध्याकाळी ५ ते ८">संध्याकाळी ५ ते ८</option></select></div>
        </div>
      </div>`);
    }
    const qt = document.getElementById("qtoolsBar");
    if (qt && !document.getElementById("btnQtoolCallback")) {
      qt.insertAdjacentHTML("beforeend", `<button id="btnQtoolCallback" type="button" class="qtool" style="background:#FFF7ED;border-color:#EA580C;color:#9A3412;" onclick="document.getElementById('cbLeadModalBg')?.classList.add('open')">📞 मोफत सल्ला / कॉल-बॅक</button><button type="button" class="qtool" style="background:#FAF5FF;border-color:#9333EA;color:#6B21A8;" onclick="document.getElementById('statusHubModalBg')?.classList.add('open')">🔍 स्टेटस तपासा</button><a class="qtool" style="text-decoration:none;background:#ECFDF5;border-color:#059669;color:#065F46;" href="/card" target="_blank">🪪 डिजिटल व्हिजिटिंग कार्ड</a>`);
    }
    const toolsCard = document.querySelector("#toolsModalBg .sample-modal-card");
    if (toolsCard && !document.getElementById("toolMaskFile")) {
      toolsCard.insertAdjacentHTML("beforeend", `
        <div style="background:#FFF7ED;border:1px solid #FDBA74;border-radius:11px;padding:10px;margin-top:10px;">
          <div style="font-weight:900;font-size:13px;color:#9A3412;margin-bottom:4px;">🪪 ३) Masked Aadhaar (सुरक्षित पहिले ८ अंक लपवा)</div>
          <input id="toolMaskFile" type="file" accept="image/*" style="padding:6px;font-size:12px;" />
          <select id="toolMaskBand" style="padding:6px;font-size:12px;margin-top:4px;"><option value="72">आधार क्रमांक खालच्या बाजूला (साधारण ७२%)</option><option value="44">आधार मधल्या भागात (४४%)</option><option value="80">PVC कार्ड खालच्या बाजूला (८०%)</option></select>
          <button type="button" class="btn" style="margin-top:6px;padding:8px;font-size:12px;background:#EA580C;color:#FFF;" onclick="runMaskedAadhaarPortal()">⬛ Masked Aadhaar बनवा</button>
          <div id="toolMaskOut" style="text-align:center;margin-top:6px;"></div>
        </div>
        <div style="background:#EFF6FF;border:1px solid #93C5FD;border-radius:11px;padding:10px;margin-top:10px;">
          <div style="font-weight:900;font-size:13px;color:#1D4ED8;margin-bottom:4px;">📷 ४) भर्ती फोटोवर नाव + तारीख (Name & Date Stamp)</div>
          <input id="toolStampPicFile" type="file" accept="image/*" style="padding:6px;font-size:12px;" />
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:4px;">
            <input id="toolStampName" placeholder="फोटोवर नाव (ENG)" style="padding:6px;font-size:12px;" />
            <input id="toolStampDate" placeholder="तारीख (DD-MM-YYYY)" style="padding:6px;font-size:12px;" />
          </div>
          <select id="toolStampBg" style="padding:6px;font-size:12px;margin-top:4px;"><option value="#FFFFFF">पांढरा बॅकग्राउंड</option><option value="#DBEAFE">फिकट निळा बॅकग्राउंड</option></select>
          <button type="button" class="btn" style="margin-top:6px;padding:8px;font-size:12px;background:#1D4ED8;color:#FFF;" onclick="runStampedPhotoPortal()">✨ नाव+तारीख फोटो बनवा</button>
          <div id="toolStampPicOut" style="text-align:center;margin-top:6px;"></div>
        </div>
        <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:11px;padding:10px;margin-top:10px;">
          <div style="font-weight:900;font-size:13px;color:#0b2543;margin-bottom:4px;">🌾 ५) जमीन गुंठे/एकर व वय कॅल्क्युलेटर</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">
            <input id="toolGunthaIn" type="number" placeholder="एकूण गुंठे (उदा. 40)" style="padding:6px;font-size:12px;" />
            <input id="toolAgeDobIn" type="date" style="padding:6px;font-size:12px;" />
          </div>
          <button type="button" class="btn" style="margin-top:6px;padding:8px;font-size:12px;background:#0b2543;color:#FFF;" onclick="calcPortalLandAge()">🔢 हिशोब करा</button>
          <div id="toolCalcOut" style="font-size:12px;margin-top:6px;color:#0F172A;"></div>
        </div>
      `);
    }
    if (!document.getElementById("cbLeadModalBg")) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="cbLeadModalBg" class="sample-modal-bg" onclick="if(event.target===this)this.classList.remove('open')">
          <div class="sample-modal-card" style="max-width:440px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="font-size:15px;color:#9A3412;">📞 मोफत सल्ला / कागदपत्र तपासणी विनंती</strong>
              <button type="button" class="back-btn" style="padding:4px 9px;" onclick="document.getElementById('cbLeadModalBg').classList.remove('open')">✕</button>
            </div>
            <p style="font-size:12px;color:#475569;margin:0 0 8px;">अर्जाची फी, लागणारे कागदपत्र किंवा पात्रता तपासून घेण्यासाठी नंबर द्या — आमचे केंद्र तुम्हाला कॉल करेल.</p>
            <input id="cbNameIn" placeholder="तुमचे पूर्ण नाव *" style="margin-bottom:6px;" />
            <input id="cbMobIn" type="tel" maxlength="10" placeholder="१० अंकी मोबाईल नंबर *" style="margin-bottom:6px;" />
            <input id="cbSvcIn" placeholder="कोणत्या सेवेबद्दल विचारायचे आहे? (उदा. Farmer ID / दाखला)" style="margin-bottom:6px;" />
            <input id="cbNoteIn" placeholder="तुमचा प्रश्न (ऐच्छिक)" style="margin-bottom:8px;" />
            <button type="button" class="btn btn-pay" style="margin:0;" onclick="submitCallbackLead()">📞 मोफत कॉल विनंती पाठवा</button>
            <div id="cbLeadOut" style="font-size:12px;font-weight:800;margin-top:6px;"></div>
          </div>
        </div>
        <div id="statusHubModalBg" class="sample-modal-bg" onclick="if(event.target===this)this.classList.remove('open')">
          <div class="sample-modal-card" style="max-width:460px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="font-size:15px;color:#6B21A8;">🔍 मोफत सरकारी स्टेटस तपासा</strong>
              <button type="button" class="back-btn" style="padding:4px 9px;" onclick="document.getElementById('statusHubModalBg').classList.remove('open')">✕</button>
            </div>
            <div style="display:grid;gap:7px;font-size:12.5px;">
              <a class="cat" target="_blank" href="https://pmkisan.gov.in/BeneficiaryStatus_New.aspx" style="text-decoration:none;padding:9px;display:flex;justify-content:space-between;"><span>🌾 PM-KISAN हप्ता स्टेटस</span><b>तपासा ↗</b></a>
              <a class="cat" target="_blank" href="https://eportal.incometax.gov.in/iec/foservices/#/pre-login/link-aadhaar-status" style="text-decoration:none;padding:9px;display:flex;justify-content:space-between;"><span>🪪 PAN-आधार लिंक स्टेटस</span><b>तपासा ↗</b></a>
              <a class="cat" target="_blank" href="https://myaadhaar.uidai.gov.in/" style="text-decoration:none;padding:9px;display:flex;justify-content:space-between;"><span>🏦 बँक NPCI / आधार सीडिंग</span><b>तपासा ↗</b></a>
              <a class="cat" target="_blank" href="https://echallan.parivahan.gov.in/index/accused-challan" style="text-decoration:none;padding:9px;display:flex;justify-content:space-between;"><span>🚨 गाडीचा ई-चलान दंड तपासा</span><b>तपासा ↗</b></a>
            </div>
            <div style="margin-top:10px;padding:9px;border-radius:10px;background:#ECFDF5;border:1px solid #86EFAC;font-size:12px;font-weight:800;color:#166534;">
              ⚠️ काही अडचण / लिंक नसेल तर घरबसल्या दुरुस्त करून घ्या!
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                <button type="button" class="cat act" onclick="document.getElementById('statusHubModalBg').classList.remove('open');jumpService('npci','seed')">🏦 NPCI लिंक ऑर्डर →</button>
                <button type="button" class="cat act" onclick="document.getElementById('statusHubModalBg').classList.remove('open');jumpService('farmercard','new')">🌾 Farmer ID ऑर्डर →</button>
              </div>
            </div>
          </div>
        </div>
      `);
    }
    if (!document.getElementById("adPosterModalBg")) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="adPosterModalBg" class="sample-modal-bg" onclick="if(event.target===this)this.classList.remove('open')">
          <div class="sample-modal-card" style="max-width:480px;max-height:88vh;overflow-y:auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="font-size:15px;color:#92400E;">📢 जाहिरात पोस्टर व WhatsApp स्टेटस मेकर</strong>
              <button type="button" class="back-btn" style="padding:4px 9px;" onclick="document.getElementById('adPosterModalBg').classList.remove('open')">✕</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
              <select id="adPostPreset" style="padding:7px;font-size:12px;" onchange="renderPortalAdPoster()">
                <option value="all">🏛️ सर्व ऑनलाइन सेवा केंद्र</option>
                <option value="farmer">🌾 शेतकरी (Farmer ID + ७/१२)</option>
                <option value="student">🎓 विद्यार्थी दाखले पॅक</option>
                <option value="pan">🪪 PAN + Voter + स्मार्ट कार्ड</option>
              </select>
              <input id="adPostMob" placeholder="संपर्क नंबर" style="padding:7px;font-size:12px;" oninput="renderPortalAdPoster()" />
            </div>
            <input id="adPostOffer" placeholder="विशेष जाहिरात ओळ (उदा. घरबसल्या १५ मिनिटांत ७/१२ मिळवा!)" style="padding:7px;font-size:12px;margin-bottom:8px;" oninput="renderPortalAdPoster()" />
            <canvas id="adPosterCanvas" width="1080" height="1350" style="width:100%;max-height:360px;object-fit:contain;border-radius:12px;border:1px solid #CBD5E1;background:#0b2543;"></canvas>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <a id="adPosterDlLink" class="btn btn-pay" style="flex:1;margin:0;padding:9px;font-size:12.5px;text-align:center;text-decoration:none;" download="Parth_Seva_Ad_Poster.png">⬇️ पोस्टर डाउनलोड (PNG)</a>
              <button type="button" class="cat act" style="padding:9px 11px;font-size:12px;" onclick="copyPortalAdCaption()">📋 जाहिरात मजकूर कॉपी</button>
            </div>
            <div id="adPosterCopyMsg" style="font-size:11.5px;font-weight:800;color:#15803D;margin-top:4px;"></div>
          </div>
        </div>
      `);
    }
  });
})();
