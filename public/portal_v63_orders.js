(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));

  // Wrap getPayableRate cleanly to include Express rush fee & 50% Advance Pay-to-Unlock option
  const origRateFn = window.getPayableRate;
  if (typeof origRateFn === "function") {
    window.getPayableRate = function (act) {
      let amt = origRateFn.call(this, act);
      const urgChk = document.getElementById("chkPortalExpress");
      const advChk = document.getElementById("chkPortalAdvance");
      const advWrap = document.getElementById("portalAdvWrap");
      const expFee = Number((typeof CFG !== "undefined" && CFG.expressFee) || 20);
      if (urgChk && urgChk.checked) amt += expFee;
      if (advWrap) advWrap.style.display = amt >= 150 ? "flex" : "none";
      if (advChk && advChk.checked && amt >= 150) amt = Math.ceil(amt / 2);
      return amt;
    };
  }

  // Wrap fetch to inject isUrgent & advanceMode on create-razorpay-order and submit-order
  const prevFetch = window.fetch;
  window.fetch = function (input, init) {
    const urlStr = typeof input === "string" ? input : (input?.url || "");
    if (init && init.method === "POST" && (urlStr === "/api/submit-order" || urlStr === "/api/create-razorpay-order") && typeof init.body === "string") {
      try {
        const obj = JSON.parse(init.body);
        obj.isUrgent = !!document.getElementById("chkPortalExpress")?.checked;
        obj.advanceMode = !!document.getElementById("chkPortalAdvance")?.checked;
        init = { ...init, body: JSON.stringify(obj) };
      } catch {}
    }
    return prevFetch.call(this, input, init);
  };

  const reqJson = (u, o) => window.PortalMotion?.http?.requestJson
    ? window.PortalMotion.http.requestJson(u, o)
    : fetch(u, o).then(async (r) => {
        const d = await r.json().catch(() => ({ ok: false }));
        return r.ok && d?.ok !== false ? { ...d, ok: true, status: r.status } : { ...d, ok: false, status: r.status, error: d?.error || `HTTP ${r.status}` };
      }).catch(() => ({ ok: false, status: 0, error: "नेटवर्क त्रुटी — कृपया पुन्हा प्रयत्न करा." }));

  window.submitTrackLiveOtp = async (id, token, idx, mobile) => {
    const inp = document.getElementById("trkOtpIn_" + idx);
    const out = document.getElementById("trkOtpMsg_" + idx);
    const otp = (inp?.value || "").replace(/\D/g, "");
    const qRaw = String(document.getElementById("trackQIn")?.value || "").trim().toUpperCase().replace(/^#/, "");
    const pin = (typeof LAST_TRACK_PIN_MAP !== "undefined" ? (LAST_TRACK_PIN_MAP[qRaw] || LAST_TRACK_PIN_MAP[String(mobile || "")] || "") : "");
    const j = await reqJson("/api/track/submit-otp", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, token, mobile: mobile || "", pin, otp })
    });
    if (out) {
      out.setAttribute("role", "status");
      out.style.color = j.ok ? "#15803D" : "#DC2626";
      out.textContent = j.ok ? "✅ OTP ऑपरेटरकडे पोहोचला आहे!" : `${j.error || "OTP त्रुटी"}${j.correlationId ? ` (Ref: ${j.correlationId})` : ""}`;
    }
    if (j.ok && typeof runTrackSearch === "function") setTimeout(runTrackSearch, 900);
  };

  window.requestTrackEdit = async (id, token, mobile) => {
    const note = window.prompt(`#${token} मध्ये नाव, गाव, गट क्र. किंवा पत्ता बदलायचा असल्यास लिहा:`);
    if (!note || !note.trim()) return;
    const qRaw = String(document.getElementById("trackQIn")?.value || "").trim().toUpperCase().replace(/^#/, "");
    const pin = (typeof LAST_TRACK_PIN_MAP !== "undefined" ? (LAST_TRACK_PIN_MAP[qRaw] || LAST_TRACK_PIN_MAP[String(mobile || "")] || "") : "");
    const j = await reqJson("/api/track/request-edit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, token, mobile: mobile || "", pin, note: note.trim() })
    });
    if (!j.ok) {
      window.alert?.(`${j.error || "दुरुस्ती विनंती पाठवताना त्रुटी."}${j.correlationId ? ` (Ref: ${j.correlationId})` : ""}`);
      return;
    }
    if (typeof runTrackSearch === "function") runTrackSearch();
  };

  window.payTrackDueBalance = async (idx) => {
    const o = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS[idx] : null;
    if (!o) return;
    const msgEl = document.getElementById("dueMsg_" + idx);
    const sendPay = async (extra = {}) => {
      const r = await reqJson("/api/pay-due", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: o.id, ...extra })
      });
      if (r.ok) {
        if (msgEl) { msgEl.style.color = "#15803D"; msgEl.textContent = "✅ बाकी रक्कम जमा! PDF अनलॉक होत आहे..."; }
        setTimeout(() => typeof runTrackSearch === "function" && runTrackSearch(), 700);
      } else if (msgEl) {
        msgEl.style.color = "#DC2626";
        msgEl.textContent = `${r.error || "पेमेंट त्रुटी"}${r.correlationId ? ` (Ref: ${r.correlationId})` : ""}`;
      }
    };
    const utr = (document.getElementById("dueUtr_" + idx)?.value || "").trim();
    const f = document.getElementById("dueFile_" + idx)?.files?.[0];
    if (utr || f) {
      if (!f) { if (msgEl) { msgEl.style.color = "#DC2626"; msgEl.textContent = "कृपया पेमेंट स्क्रीनशॉट निवडा."; } return; }
      const b64 = await readB64(f);
      return sendPay({ utr, payProofUrl: b64 });
    }
    if (typeof CFG !== "undefined" && CFG.razorpayEnabled && typeof Razorpay === "function") {
      const r = await reqJson("/api/create-razorpay-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dueOrderId: o.id }) });
      if (r.ok && r.orderId) {
        new Razorpay({
          key: r.keyId, amount: Number(o.dueAmt) * 100, currency: "INR", name: CFG.shop,
          description: `Balance Unlock #${o.token}`, order_id: r.orderId,
          handler: (resp) => sendPay({ razorpayOrderId: resp.razorpay_order_id, razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature })
        }).open();
        return;
      } else if (!r.ok && msgEl) {
        msgEl.style.color = "#DC2626";
        msgEl.textContent = r.error || "पेमेंट गेटवे सुरू होऊ शकला नाही.";
        return;
      }
    }
    if (msgEl) { msgEl.style.color = "#DC2626"; msgEl.textContent = "कृपया १२ अंकी UTR व स्क्रीनशॉट निवडा."; }
  };

  // Enhance Track cards with Lock/Unlock, OTP Box, Per-Doc Status, Combo Bar, Post Tracking, Audit Log & Pre-Start Edit
  const origTrack = window.runTrackSearch;
  if (typeof origTrack === "function") {
    window.runTrackSearch = async function (...args) {
      await origTrack.apply(this, args);
      const out = document.getElementById("trackOut");
      const list = typeof LAST_TRACK_ORDERS !== "undefined" ? LAST_TRACK_ORDERS : [];
      if (!out || !list.length) return;
      const cards = [...out.children].filter((el) => el.innerHTML.includes("#"));
      list.forEach((o, idx) => {
        const card = cards[idx];
        if (!card) return;
        const blocks = [];

        // Pay-to-Unlock PDF lock notice when dueAmt > 0 and Ready PDF exists
        if (Number(o.dueAmt) > 0 && o.hasReadyPdf) {
          card.querySelectorAll('a[href*="/api/order-result"]').forEach((a) => {
            if (!a.href.includes("kind=proof") && !a.href.includes("kind=challan")) {
              a.style.opacity = "0.45";
              a.style.pointerEvents = "none";
              a.textContent = `🔒 ₹${o.dueAmt} बाकी — भरल्यावर डाउनलोड अनलॉक`;
            }
          });
          const rzpOn = !!(typeof CFG !== "undefined" && CFG.razorpayEnabled);
          blocks.push(`<div style="margin-top:7px;padding:9px;border-radius:10px;background:#FEF2F2;border:1.5px solid #EF4444;font-size:12px;">
            <div style="font-weight:900;color:#B91C1C;">🔓 तुमची तयार PDF रेडी आहे — डाउनलोडसाठी बाकी ₹${o.dueAmt} भरा</div>
            ${!rzpOn || !CFG.manualUpiDisabled ? `<div style="margin:5px 0;">
              <input id="dueUtr_${idx}" inputmode="numeric" maxlength="25" placeholder="१२ अंकी UTR क्र. (UPI असल्यास)" style="padding:6px;font-size:11.5px;margin-bottom:4px;" />
              <input id="dueFile_${idx}" type="file" accept="image/*" style="font-size:11px;" />
            </div>` : ""}
            <button type="button" class="btn" style="margin:0;padding:8px;font-size:12px;background:#15803D;color:#FFF;" onclick="payTrackDueBalance(${idx})">💳 ₹${o.dueAmt} भरून PDF अनलॉक करा</button>
            <div id="dueMsg_${idx}" style="font-size:11px;font-weight:800;margin-top:4px;"></div>
          </div>`);
        }

        // Live OTP input box
        if (o.otpRequested) {
          blocks.push(`<div style="margin-top:7px;padding:9px;border-radius:10px;background:#EFF6FF;border:1.5px solid #2563EB;font-size:12px;">
            <div style="font-weight:900;color:#1E3A8A;">🔐 ऑपरेटरने अर्जासाठी OTP मागवला आहे!</div>
            <div style="font-size:11px;color:#334155;margin:2px 0 5px;">${esc(o.otpRequestNote || "तुमच्या मोबाईलवर आलेला OTP खाली टाका:")}</div>
            <div style="display:flex;gap:5px;">
              <input id="trkOtpIn_${idx}" inputmode="numeric" maxlength="8" placeholder="येथे OTP टाका" style="margin:0;flex:1;padding:6px;font-size:13px;font-weight:900;text-align:center;" />
              <button type="button" class="cat act" onclick="submitTrackLiveOtp('${esc(o.id)}','${esc(o.token)}',${idx},'${esc(o.mobile || "")}')">पाठवा ✓</button>
            </div>
            <div id="trkOtpMsg_${idx}" style="font-size:11px;font-weight:800;margin-top:4px;"></div>
          </div>`);
        }

        // Combo Pack Progress Checklist
        if (Array.isArray(o.comboSteps) && o.comboSteps.length) {
          const doneCnt = o.comboSteps.filter((s) => s.done).length;
          const pct = Math.round((doneCnt / o.comboSteps.length) * 100);
          blocks.push(`<div style="margin-top:7px;padding:8px;border-radius:9px;background:#F5F3FF;border:1px solid #C4B5FD;font-size:11.5px;">
            <div style="font-weight:900;color:#5B21B6;margin-bottom:4px;">🧩 कॉम्बो पॅक प्रगती: ${pct}% (${doneCnt}/${o.comboSteps.length} पूर्ण)</div>
            <div style="height:6px;background:#E2E8F0;border-radius:999px;overflow:hidden;margin-bottom:5px;"><div style="height:100%;width:${pct}%;background:#7C3AED;"></div></div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">${o.comboSteps.map((s) => `<span style="padding:2px 7px;border-radius:6px;background:${s.done ? "#DCFCE7;color:#15803D" : "#FFF;color:#475569"};border:1px solid #CBD5E1;font-size:10.5px;font-weight:800;">${s.done ? "✅" : "⏳"} ${esc(s.l)}</span>`).join("")}</div>
          </div>`);
        }

        // Per-document Review Badges
        if (o.docStatus && typeof o.docStatus === "object" && Object.keys(o.docStatus).length) {
          const dsHtml = Object.entries(o.docStatus).map(([k, st]) => `<span style="padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:800;background:${st === "ok" ? "#DCFCE7;color:#15803D" : "#FEE2E2;color:#B91C1C"};">${st === "ok" ? "✓ स्पष्ट" : "❌ अस्पष्ट/पुन्हा द्या"}: ${esc(k)}</span>`).join(" ");
          blocks.push(`<div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap;">${dsHtml}</div>`);
        }

        // Speed Post / Courier Tracking
        if (o.postTrackingNo) {
          blocks.push(`<div style="margin-top:6px;padding:7px 9px;border-radius:8px;background:#EFF6FF;border:1px solid #93C5FD;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;font-weight:800;color:#1E3A8A;">
            <span>🚚 ${esc(o.postCarrier || "India Post")}: <b>${esc(o.postTrackingNo)}</b></span>
            <a class="cat act" style="text-decoration:none;padding:3px 9px;font-size:11px;" target="_blank" href="https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx">ट्रॅक करा ↗</a>
          </div>`);
        }

        // Refund UTR Transparency
        if (o.refundInfo) {
          blocks.push(`<div style="margin-top:6px;padding:7px 9px;border-radius:8px;background:#FEF2F2;border:1px solid #FCA5A5;font-size:11.5px;font-weight:800;color:#991B1B;">
            💸 रिफंड नोंद: ₹${o.refundInfo.amt} (${esc(o.refundInfo.mode)})${o.refundInfo.utr ? ` • UTR: <b>${esc(o.refundInfo.utr)}</b>` : ""}
          </div>`);
        }

        // Pre-start edit request button for Pending orders
        if (o.status === "Pending") {
          blocks.push(`<div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="cat" style="background:#FFF;border-color:#0284C7;color:#0369A1;font-size:11px;padding:4px 8px;" onclick="requestTrackEdit('${esc(o.id)}','${esc(o.token)}','${esc(o.mobile || "")}')">✏️ माहिती दुरुस्ती विनंती</button>
            ${o.editRequest ? `<span style="font-size:10.5px;font-weight:800;color:#92400E;">विनंती: ${esc(o.editRequest.status)}</span>` : ""}
          </div>`);
        }

        // Audit Timeline collapsible
        if (Array.isArray(o.auditLog) && o.auditLog.length) {
          blocks.push(`<details style="margin-top:6px;font-size:11px;color:#475569;"><summary style="cursor:pointer;font-weight:800;">🕒 ऑर्डर हिस्ट्री पहा (${o.auditLog.length})</summary><div style="padding:4px 0 0 8px;">${o.auditLog.map((lg) => `<div>• ${new Date(lg.at).toLocaleString("en-IN")} — <b>${esc(lg.by)}:</b> ${esc(lg.action)}</div>`).join("")}</div></details>`);
        }

        if (blocks.length) card.insertAdjacentHTML("beforeend", blocks.join(""));
      });
    };
  }

  window.addEventListener("DOMContentLoaded", () => {
    const payGate = document.getElementById("payGateBox");
    if (payGate && !document.getElementById("portalExpressOpts")) {
      const expFee = Number((typeof CFG !== "undefined" && CFG.expressFee) || 20);
      payGate.insertAdjacentHTML("beforebegin", `<div id="portalExpressOpts" style="background:#FFFBEB;border:1px solid #FDE047;border-radius:10px;padding:8px 10px;margin-bottom:8px;font-size:12px;font-weight:800;color:#92400E;display:flex;flex-direction:column;gap:5px;">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input id="chkPortalExpress" type="checkbox" style="width:auto;" onchange="renderPaySection()" /> <span>⚡ तातडीचे काम (Express प्राधान्य +₹${expFee})</span></label>
        <label id="portalAdvWrap" style="display:none;align-items:center;gap:6px;cursor:pointer;color:#1D4ED8;"><input id="chkPortalAdvance" type="checkbox" style="width:auto;" onchange="renderPaySection()" /> <span>💳 फक्त ५०% Advance भरा (उरलेले ५०% PDF तयार झाल्यावर भरा)</span></label>
      </div>`);
    }
    const checkCap = () => {
      if (typeof CFG !== "undefined" && Number(CFG.dailyOrderCap) > 0 && Number(CFG.todayOrdersCount) >= Number(CFG.dailyOrderCap)) {
        const hol = document.getElementById("holidayAlertBox");
        if (hol && !hol.textContent) {
          hol.textContent = `ℹ️ आजचे ${CFG.dailyOrderCap} जलद अर्ज पूर्ण झाले आहेत — नवीन अर्ज उद्या सकाळी प्राधान्याने पूर्ण केले जातील.`;
          hol.className = "";
        }
      }
    };
    setTimeout(checkCap, 1200);
  });
})();
