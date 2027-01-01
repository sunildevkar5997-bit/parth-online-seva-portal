/* Parth Online Seva Portal — Website Document Scanner, Crop, Clean, Compress & Sign Pad */
(() => {
  "use strict";

  const st = {
    mode: "scan", // "scan" | "sign"
    img: null,
    backImg: null,
    rot: 0, // 0, 90, 180, 270
    filter: "auto", // "auto" | "bw" | "sign" | "orig"
    corners: null, // [{x,y} tl, tr, br, bl] normalized 0..1 on rotated view
    dragIdx: -1,
    dispRect: { w: 1, h: 1, ow: 1, oh: 1 },
    fileName: "Scanned_Doc.jpg",
    onCommit: null, // ({ dataUrl, kb, name, mime, qualityWarn, lowQuality, qrFound }) => void
    sigStrokes: [],
    sigCur: null,
    sigColor: "#0F172A"
  };

  function ensureScannerUi() {
    if (document.getElementById("portalScanModal")) return;
    const modal = document.createElement("div");
    modal.id = "portalScanModal";
    modal.style.cssText = "display:none;position:fixed;inset:0;background:rgba(15,23,42,.82);z-index:10060;align-items:center;justify-content:center;padding:8px;";
    modal.innerHTML = `
      <div style="background:#FFF;border-radius:16px;width:100%;max-width:480px;max-height:94vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.35);">
        <div style="padding:11px 14px;background:linear-gradient(135deg,var(--brand,#0B2543),var(--brand-2,#174A78));color:#FFF;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:3px solid var(--brand-accent-bar,#FF6A00);">
          <b id="psModalTitle" style="font-size:14px;">📷 स्मार्ट डॉक्युमेंट स्कॅनर</b>
          <button type="button" id="psCloseBtn" style="border:none;background:rgba(255,255,255,.2);color:#FFF;border-radius:8px;padding:4px 10px;font-weight:900;cursor:pointer;">✕</button>
        </div>
        <div style="padding:10px 12px;overflow-y:auto;flex:1;">
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <button type="button" id="psTabScan" class="cat" style="flex:1;padding:7px;font-weight:900;background:#1D4ED8;color:#FFF;border-color:#1D4ED8;">📷 स्कॅन / क्रॉप</button>
            <button type="button" id="psTabSign" class="cat" style="flex:1;padding:7px;font-weight:900;">✍️ बोटाने सही काढा</button>
          </div>

          <div id="psScanPane">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:7px;">
              <label class="slot-btn" style="margin:0;padding:6px 10px;font-size:12px;cursor:pointer;">📷 कॅमेरा (Front)<input id="psCamIn" type="file" accept="image/*" capture="environment" style="display:none;" /></label>
              <label class="slot-btn" style="margin:0;padding:6px 10px;font-size:12px;cursor:pointer;">🖼️ गॅलरी<input id="psGalIn" type="file" accept="image/*" style="display:none;" /></label>
              <label class="slot-btn" id="psBackLbl" style="margin:0;padding:6px 10px;font-size:12px;background:#FFF7ED;border-color:#FB923C;color:#C2410C;cursor:pointer;">🪪 +मागची बाजू (Back)<input id="psBackIn" type="file" accept="image/*" style="display:none;" /></label>
            </div>
            <div id="psBackBadge" style="display:none;font-size:11.5px;font-weight:800;color:#15803D;background:#ECFDF5;border:1px solid #86EFAC;border-radius:8px;padding:5px 8px;margin-bottom:7px;justify-content:space-between;align-items:center;">
              <span>✅ Front + Back एकत्र जोडले जाईल</span>
              <button type="button" id="psRmBackBtn" style="border:none;background:#FEE2E2;color:#DC2626;border-radius:6px;padding:2px 7px;font-weight:900;cursor:pointer;">काढा</button>
            </div>
            <div style="position:relative;background:#0F172A;border-radius:12px;padding:6px;text-align:center;">
              <canvas id="psEditCanvas" style="max-width:100%;max-height:290px;display:block;margin:0 auto;touch-action:none;border-radius:8px;cursor:crosshair;"></canvas>
              <div style="font-size:10.5px;color:#CBD5E1;margin-top:4px;">👆 निळे ४ कोपरे बोटाने ओढून फक्त कागद तेवढा निवडा</div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="cat" id="psRotBtn" style="padding:6px 9px;font-size:11.5px;">↻ 90° फिरवा</button>
              <button type="button" class="cat" id="psFullQuadBtn" style="padding:6px 9px;font-size:11.5px;">⬜ पूर्ण पान</button>
              <button type="button" class="cat" id="psPreviewOutBtn" style="padding:6px 9px;font-size:11.5px;background:#EFF6FF;border-color:#93C5FD;color:#1D4ED8;">👁️ फिल्टर प्रीव्ह्यू</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:7px;" id="psFilterBar">
              <button type="button" data-psf="auto" class="cat" style="padding:6px 4px;font-size:11px;font-weight:900;">✨ Auto Clean</button>
              <button type="button" data-psf="bw" class="cat" style="padding:6px 4px;font-size:11px;font-weight:900;">🖨️ B&amp;W Xerox</button>
              <button type="button" data-psf="sign" class="cat" style="padding:6px 4px;font-size:11px;font-weight:900;">✍️ Sign क्लीन</button>
              <button type="button" data-psf="orig" class="cat" style="padding:6px 4px;font-size:11px;font-weight:900;">🎨 Original</button>
            </div>
            <div id="psQualityOut" style="margin-top:7px;font-size:11.5px;font-weight:800;padding:6px 9px;border-radius:8px;background:#F8FAFC;border:1px solid #E2E8F0;color:#334155;">फोटो निवडा किंवा स्कॅन करा — ऑटो-कॉम्प्रेस ~220 KB होईल.</div>
          </div>

          <div id="psSignPane" style="display:none;">
            <div style="font-size:12px;font-weight:800;color:#1E3A8A;margin-bottom:6px;">✍️ पांढऱ्या बॉक्समध्ये बोटाने स्पष्ट सही काढा:</div>
            <canvas id="psSignCanvas" width="600" height="240" style="width:100%;height:190px;background:#FFF;border:2px dashed #94A3B8;border-radius:12px;touch-action:none;display:block;"></canvas>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" id="psSigInkBlack" class="cat" style="padding:6px 10px;font-size:11.5px;background:#0F172A;color:#FFF;">⚫ काळी शाई</button>
              <button type="button" id="psSigInkBlue" class="cat" style="padding:6px 10px;font-size:11.5px;background:#EFF6FF;color:#1D4ED8;border-color:#1D4ED8;">🔵 निळी शाई</button>
              <button type="button" id="psSigUndo" class="cat" style="padding:6px 10px;font-size:11.5px;">↩ Undo</button>
              <button type="button" id="psSigClr" class="cat" style="padding:6px 10px;font-size:11.5px;color:#DC2626;">🗑 साफ करा</button>
            </div>
          </div>
        </div>
        <div style="padding:10px 12px;background:#F8FAFC;border-top:1px solid #E2E8F0;display:flex;gap:8px;">
          <button type="button" id="psCancelBtn" class="cat" style="flex:1;padding:10px;font-weight:900;">रद्द करा</button>
          <button type="button" id="psUseBtn" class="btn" style="flex:2;margin:0;padding:10px;font-size:13.5px;background:#15803D;color:#FFF;">✅ क्लीन करून जोडा</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const zoomModal = document.createElement("div");
    zoomModal.id = "portalZoomModal";
    zoomModal.style.cssText = "display:none;position:fixed;inset:0;background:rgba(2,6,23,.9);z-index:10070;align-items:center;justify-content:center;flex-direction:column;padding:12px;";
    zoomModal.innerHTML = `
      <div style="width:100%;max-width:520px;display:flex;justify-content:space-between;align-items:center;color:#FFF;margin-bottom:8px;">
        <b id="pzTitle" style="font-size:13px;">👁️ डॉक्युमेंट प्रीव्ह्यू</b>
        <div style="display:flex;gap:6px;">
          <button type="button" id="pzZoomOut" aria-label="लहान करा (Zoom out)" style="border:none;background:#334155;color:#FFF;border-radius:8px;min-width:44px;min-height:44px;padding:6px 12px;font-weight:900;cursor:pointer;">➖</button>
          <button type="button" id="pzZoomIn" aria-label="मोठे करा (Zoom in)" style="border:none;background:#334155;color:#FFF;border-radius:8px;min-width:44px;min-height:44px;padding:6px 12px;font-weight:900;cursor:pointer;">➕</button>
          <button type="button" id="pzClose" aria-label="प्रीव्ह्यू बंद करा" style="border:none;background:#DC2626;color:#FFF;border-radius:8px;min-width:44px;min-height:44px;padding:6px 14px;font-weight:900;cursor:pointer;">✕</button>
        </div>
      </div>
      <div style="overflow:auto;width:min(100%,520px);min-height:240px;max-height:82vh;background:#0F172A;border-radius:12px;padding:8px;display:flex;align-items:center;justify-content:center;">
        <img id="pzImg" alt="डॉक्युमेंट प्रीव्ह्यू" decoding="async" onerror="window.PortalMotion?.handleImgError?.(this,'डॉक्युमेंट प्रीव्ह्यू लोड झाला नाही')" style="max-width:100%;max-height:78vh;object-fit:contain;transform-origin:center center;transition:transform .15s;" />
      </div>`;
    document.body.appendChild(zoomModal);

    let zoomScale = 1;
    document.getElementById("pzZoomIn").onclick = () => { zoomScale = Math.min(3, zoomScale + 0.4); document.getElementById("pzImg").style.transform = `scale(${zoomScale})`; };
    document.getElementById("pzZoomOut").onclick = () => { zoomScale = Math.max(1, zoomScale - 0.4); document.getElementById("pzImg").style.transform = `scale(${zoomScale})`; };
    document.getElementById("pzClose").onclick = () => { zoomModal.style.display = "none"; zoomScale = 1; document.getElementById("pzImg").style.transform = "scale(1)"; };
    zoomModal.onclick = (e) => { if (e.target === zoomModal) document.getElementById("pzClose").click(); };

    bindScannerEvents();
  }

  function loadImageEl(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    });
  }

  function fileToDataUrl(f) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsDataURL(f);
    });
  }

  function makeRotatedCanvas(img, rotDeg, maxEdge) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const sc = maxEdge ? Math.min(1, maxEdge / Math.max(w, h)) : 1;
    const rw = Math.max(1, Math.round(w * sc)), rh = Math.max(1, Math.round(h * sc));
    const swap = rotDeg === 90 || rotDeg === 270;
    const c = document.createElement("canvas");
    c.width = swap ? rh : rw;
    c.height = swap ? rw : rh;
    const ctx = c.getContext("2d");
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.drawImage(img, -rw / 2, -rh / 2, rw, rh);
    return c;
  }

  // Computes sharpness (mean gradient magnitude) and average luminance on a quick thumbnail
  function analyzeImageQuality(imgOrCanvas) {
    const w = imgOrCanvas.width || imgOrCanvas.naturalWidth || 0;
    const h = imgOrCanvas.height || imgOrCanvas.naturalHeight || 0;
    if (!w || !h) return { lowQuality: true, msg: "⚠️ इमेज वाचता आली नाही.", lum: 0, edge: 0 };
    const sc = Math.min(1, 320 / Math.max(w, h));
    const sw = Math.max(40, Math.round(w * sc)), sh = Math.max(40, Math.round(h * sc));
    const cv = document.createElement("canvas");
    cv.width = sw; cv.height = sh;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(imgOrCanvas, 0, 0, sw, sh);
    const d = ctx.getImageData(0, 0, sw, sh).data;
    let lumSum = 0, edgeSum = 0, cnt = 0;
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        const i = (y * sw + x) * 4;
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const lR = 0.299 * d[i + 4] + 0.587 * d[i + 5] + 0.114 * d[i + 6];
        const lD = 0.299 * d[i + sw * 4] + 0.587 * d[i + sw * 4 + 1] + 0.114 * d[i + sw * 4 + 2];
        lumSum += l;
        edgeSum += Math.abs(l - lR) + Math.abs(l - lD);
        cnt++;
      }
    }
    const lum = lumSum / Math.max(1, cnt);
    const edge = edgeSum / Math.max(1, cnt);
    if (w < 220 || h < 220) return { lowQuality: true, msg: "⚠️ फोटो खूप लहान आहे — मोठा स्पष्ट फोटो घ्या.", lum, edge };
    if (lum < 58) return { lowQuality: true, msg: "⚠️ फोटो खूप काळोखा/अंधारात आहे — उजेडात फोटो काढा किंवा '✨ Auto Clean' वापरा.", lum, edge };
    if (edge < 8.5) return { lowQuality: true, msg: "⚠️ फोटो अंधूक/ब्लर वाटतोय — कॅमेरा स्थिर ठेवून पुन्हा स्कॅन करा.", lum, edge };
    return { lowQuality: false, msg: `✅ फोटो स्पष्ट आहे (${w}×${h}px)`, lum, edge };
  }

  // Solves 8-DOF homography from unit square (0..1, 0..1) -> dst quad (tl, tr, br, bl)
  function solveHomography(dst) {
    const [p0, p1, p2, p3] = dst;
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x;
    const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-6;
    const g = (sx * dy2 - dx2 * sy) / den;
    const h = (dx1 * sy - sx * dy1) / den;
    const a = p1.x - p0.x + g * p1.x;
    const b = p3.x - p0.x + h * p3.x;
    const c = p0.x;
    const d = p1.y - p0.y + g * p1.y;
    const e = p3.y - p0.y + h * p3.y;
    const f = p0.y;
    return [a, b, c, d, e, f, g, h];
  }

  function warpQuadToCanvas(srcCanvas, corners, maxEdge = 1500) {
    const sw = srcCanvas.width, sh = srcCanvas.height;
    const q = corners.map((p) => ({ x: p.x * sw, y: p.y * sh }));
    const isFull = q[0].x < 3 && q[0].y < 3 && q[1].x > sw - 3 && q[1].y < 3 && q[2].x > sw - 3 && q[2].y > sh - 3 && q[3].x < 3 && q[3].y > sh - 3;
    if (isFull) {
      const sc = Math.min(1, maxEdge / Math.max(sw, sh));
      if (sc >= 0.999) return srcCanvas;
      const out = document.createElement("canvas");
      out.width = Math.round(sw * sc); out.height = Math.round(sh * sc);
      out.getContext("2d").drawImage(srcCanvas, 0, 0, out.width, out.height);
      return out;
    }
    const wTop = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y);
    const wBot = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y);
    const hLft = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y);
    const hRgt = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y);
    let ow = Math.max(120, Math.round(Math.max(wTop, wBot)));
    let oh = Math.max(120, Math.round(Math.max(hLft, hRgt)));
    const sc = Math.min(1, maxEdge / Math.max(ow, oh));
    ow = Math.round(ow * sc); oh = Math.round(oh * sc);

    const out = document.createElement("canvas");
    out.width = ow; out.height = oh;
    const sData = srcCanvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
    const oCtx = out.getContext("2d");
    const oImg = oCtx.createImageData(ow, oh);
    const oData = oImg.data;
    const [a, b, c, d, e, f, g, h] = solveHomography(q);
    for (let y = 0; y < oh; y++) {
      const v = y / (oh - 1 || 1);
      for (let x = 0; x < ow; x++) {
        const u = x / (ow - 1 || 1);
        const wDen = g * u + h * v + 1 || 1e-6;
        const sx = Math.min(sw - 1, Math.max(0, Math.round((a * u + b * v + c) / wDen)));
        const sy = Math.min(sh - 1, Math.max(0, Math.round((d * u + e * v + f) / wDen)));
        const si = (sy * sw + sx) * 4;
        const di = (y * ow + x) * 4;
        oData[di] = sData[si];
        oData[di + 1] = sData[si + 1];
        oData[di + 2] = sData[si + 2];
        oData[di + 3] = 255;
      }
    }
    oCtx.putImageData(oImg, 0, 0);
    return out;
  }

  function applyDocFilter(canvas, mode) {
    if (!mode || mode === "orig") return canvas;
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    // Estimate paper white percentile (top 90th luminance sample) to lift dim lighting cleanly
    let sum = 0;
    for (let i = 0; i < d.length; i += 16) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const avg = sum / Math.max(1, d.length / 16);
    const lift = mode === "sign" ? 1 : Math.min(1.55, Math.max(1.0, 210 / Math.max(85, avg)));

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (mode === "sign") {
        if (lum > 168) {
          d[i] = 255; d[i + 1] = 255; d[i + 2] = 255;
        } else {
          const ink = Math.max(0, Math.round(lum * 0.45));
          d[i] = ink; d[i + 1] = Math.min(55, ink + 10); d[i + 2] = Math.min(140, ink + 45);
        }
      } else if (mode === "bw") {
        const adj = lum * lift;
        const v = adj > 142 ? 255 : Math.max(0, Math.round((adj - 40) * 1.45));
        d[i] = v; d[i + 1] = v; d[i + 2] = v;
      } else {
        // auto clean: lift white paper, boost contrast gently while retaining color stamps/photos
        const k = lum * lift > 195 ? 1.18 * lift : 1.04 * lift;
        const nr = Math.min(255, Math.max(0, Math.round((r - 128) * 1.15 + 128 * k)));
        const ng = Math.min(255, Math.max(0, Math.round((g - 128) * 1.15 + 128 * k)));
        const nb = Math.min(255, Math.max(0, Math.round((b - 128) * 1.15 + 128 * k)));
        d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  function combineFrontBackCanvases(frontCv, backCv) {
    const W = 1240;
    const fSc = Math.min((W - 80) / frontCv.width, 760 / frontCv.height);
    const bSc = Math.min((W - 80) / backCv.width, 760 / backCv.height);
    const fw = Math.round(frontCv.width * fSc), fh = Math.round(frontCv.height * fSc);
    const bw = Math.round(backCv.width * bSc), bh = Math.round(backCv.height * bSc);
    const H = fh + bh + 150;
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1E3A8A";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FRONT SIDE (समोरील बाजू)", W / 2, 34);
    ctx.drawImage(frontCv, Math.round((W - fw) / 2), 48, fw, fh);
    ctx.strokeStyle = "#94A3B8";
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, fh + 74);
    ctx.lineTo(W - 40, fh + 74);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillText("BACK SIDE (मागची बाजू)", W / 2, fh + 106);
    ctx.drawImage(backCv, Math.round((W - bw) / 2), fh + 118, bw, bh);
    return out;
  }

  function compressCanvasToTargetKb(canvas, maxKb = 280) {
    const qualities = [0.88, 0.80, 0.72, 0.64, 0.56];
    let bestUrl = "";
    for (const q of qualities) {
      bestUrl = canvas.toDataURL("image/jpeg", q);
      const kb = Math.round((bestUrl.length * 3) / 4 / 1024);
      if (kb <= maxKb) return { dataUrl: bestUrl, kb };
    }
    const kb = Math.max(1, Math.round((bestUrl.length * 3) / 4 / 1024));
    return { dataUrl: bestUrl, kb };
  }

  function renderCornerEditor() {
    const cv = document.getElementById("psEditCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!st.img) {
      cv.width = 420; cv.height = 240;
      ctx.fillStyle = "#1E293B"; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = "#E2E8F0"; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("📷 वरून कॅमेरा किंवा गॅलरीतून फोटो निवडा", cv.width / 2, cv.height / 2);
      return;
    }
    const rotCv = makeRotatedCanvas(st.img, st.rot, 900);
    cv.width = rotCv.width;
    cv.height = rotCv.height;
    ctx.drawImage(rotCv, 0, 0);
    if (!st.corners) {
      st.corners = [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];
    }
    const pts = st.corners.map((p) => ({ x: p.x * cv.width, y: p.y * cv.height }));
    // Dim outside quad
    ctx.save();
    ctx.fillStyle = "rgba(15,23,42,0.45)";
    ctx.beginPath();
    ctx.rect(0, 0, cv.width, cv.height);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.closePath();
    ctx.fill("evenodd");
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = Math.max(3, cv.width * 0.006);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.stroke();
    const r = Math.max(12, Math.round(cv.width * 0.025));
    pts.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = i === st.dragIdx ? "#F97316" : "#2563EB";
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = Math.max(2, r * 0.25);
      ctx.stroke();
    });
    ctx.restore();
  }

  function syncFilterButtons() {
    document.querySelectorAll("#psFilterBar button[data-psf]").forEach((b) => {
      const active = b.getAttribute("data-psf") === st.filter;
      b.style.background = active ? "#1D4ED8" : "#FFF";
      b.style.color = active ? "#FFF" : "#0F172A";
      b.style.borderColor = active ? "#1D4ED8" : "#CBD5E1";
    });
  }

  function switchScannerTab(mode) {
    st.mode = mode;
    const isScan = mode === "scan";
    document.getElementById("psScanPane").style.display = isScan ? "block" : "none";
    document.getElementById("psSignPane").style.display = isScan ? "none" : "block";
    const tScan = document.getElementById("psTabScan"), tSign = document.getElementById("psTabSign");
    tScan.style.background = isScan ? "#1D4ED8" : "#FFF"; tScan.style.color = isScan ? "#FFF" : "#0F172A";
    tSign.style.background = !isScan ? "#1D4ED8" : "#FFF"; tSign.style.color = !isScan ? "#FFF" : "#0F172A";
  }

  function redrawSignPad() {
    const c = document.getElementById("psSignCanvas");
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, c.width, c.height);
    st.sigStrokes.forEach((s) => {
      if (!s.pts.length) return;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
      if (s.pts.length === 1) ctx.lineTo(s.pts[0].x + 0.1, s.pts[0].y + 0.1);
      ctx.stroke();
    });
  }

  function buildScannedCanvas() {
    const fullFront = makeRotatedCanvas(st.img, st.rot, 1600);
    let frontOut = warpQuadToCanvas(fullFront, st.corners || [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], 1500);
    frontOut = applyDocFilter(frontOut, st.filter);
    if (st.backImg) {
      let backOut = makeRotatedCanvas(st.backImg, 0, 1400);
      backOut = applyDocFilter(backOut, st.filter);
      return combineFrontBackCanvases(frontOut, backOut);
    }
    return frontOut;
  }

  function bindScannerEvents() {
    const closeModal = () => { document.getElementById("portalScanModal").style.display = "none"; };
    document.getElementById("psCloseBtn").onclick = closeModal;
    document.getElementById("psCancelBtn").onclick = closeModal;
    document.getElementById("psTabScan").onclick = () => switchScannerTab("scan");
    document.getElementById("psTabSign").onclick = () => { switchScannerTab("sign"); redrawSignPad(); };

    const handlePickFront = async (inp) => {
      const f = inp.files?.[0]; inp.value = "";
      if (!f) return;
      st.fileName = f.name || "Scanned_Doc.jpg";
      st.rot = 0;
      st.corners = [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];
      st.img = await loadImageEl(await fileToDataUrl(f));
      renderCornerEditor();
      const q = analyzeImageQuality(st.img);
      const qo = document.getElementById("psQualityOut");
      qo.textContent = q.msg;
      qo.style.color = q.lowQuality ? "#B45309" : "#15803D";
      qo.style.background = q.lowQuality ? "#FFFBEB" : "#ECFDF5";
    };
    document.getElementById("psCamIn").onchange = (e) => handlePickFront(e.target);
    document.getElementById("psGalIn").onchange = (e) => handlePickFront(e.target);
    document.getElementById("psBackIn").onchange = async (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f) return;
      st.backImg = await loadImageEl(await fileToDataUrl(f));
      document.getElementById("psBackBadge").style.display = "flex";
    };
    document.getElementById("psRmBackBtn").onclick = () => {
      st.backImg = null;
      document.getElementById("psBackBadge").style.display = "none";
    };
    document.getElementById("psRotBtn").onclick = () => {
      if (!st.img) return;
      st.rot = (st.rot + 90) % 360;
      renderCornerEditor();
    };
    document.getElementById("psFullQuadBtn").onclick = () => {
      st.corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
      renderCornerEditor();
    };
    document.getElementById("psFilterBar").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-psf]");
      if (!b) return;
      st.filter = b.getAttribute("data-psf");
      syncFilterButtons();
    });
    document.getElementById("psPreviewOutBtn").onclick = () => {
      if (!st.img) return;
      const out = buildScannedCanvas();
      openPortalDocZoom(out.toDataURL("image/jpeg", 0.9), "फिल्टर व क्रॉप प्रीव्ह्यू");
    };

    // Draggable 4-corner points
    const cv = document.getElementById("psEditCanvas");
    const getNormPt = (e) => {
      const r = cv.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))),
        y: Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)))
      };
    };
    cv.addEventListener("pointerdown", (e) => {
      if (!st.img || !st.corners) return;
      const p = getNormPt(e);
      let best = -1, bestD = 0.14;
      st.corners.forEach((c, i) => {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) {
        st.dragIdx = best;
        cv.setPointerCapture(e.pointerId);
        renderCornerEditor();
      }
    });
    cv.addEventListener("pointermove", (e) => {
      if (st.dragIdx < 0 || !st.corners) return;
      st.corners[st.dragIdx] = getNormPt(e);
      renderCornerEditor();
    });
    const endDrag = () => { if (st.dragIdx >= 0) { st.dragIdx = -1; renderCornerEditor(); } };
    cv.addEventListener("pointerup", endDrag);
    cv.addEventListener("pointercancel", endDrag);

    // Signature pad drawing
    const scv = document.getElementById("psSignCanvas");
    const getSigPt = (e) => {
      const r = scv.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * scv.width) / Math.max(1, r.width), y: ((e.clientY - r.top) * scv.height) / Math.max(1, r.height) };
    };
    scv.addEventListener("pointerdown", (e) => {
      st.sigCur = { color: st.sigColor, pts: [getSigPt(e)] };
      st.sigStrokes.push(st.sigCur);
      scv.setPointerCapture(e.pointerId);
      redrawSignPad();
    });
    scv.addEventListener("pointermove", (e) => {
      if (!st.sigCur) return;
      st.sigCur.pts.push(getSigPt(e));
      redrawSignPad();
    });
    scv.addEventListener("pointerup", () => { st.sigCur = null; });
    scv.addEventListener("pointercancel", () => { st.sigCur = null; });
    document.getElementById("psSigInkBlack").onclick = () => { st.sigColor = "#0F172A"; };
    document.getElementById("psSigInkBlue").onclick = () => { st.sigColor = "#1D4ED8"; };
    document.getElementById("psSigUndo").onclick = () => { st.sigStrokes.pop(); redrawSignPad(); };
    document.getElementById("psSigClr").onclick = () => { st.sigStrokes = []; redrawSignPad(); };

    document.getElementById("psUseBtn").onclick = async () => {
      const btn = document.getElementById("psUseBtn");
      btn.disabled = true;
      btn.textContent = "⏳ प्रक्रिया सुरू...";
      try {
        let outCanvas;
        let qCheck = { lowQuality: false };
        let fname = st.fileName;
        if (st.mode === "sign") {
          if (!st.sigStrokes.length) {
            btn.disabled = false; btn.textContent = "✅ क्लीन करून जोडा";
            return;
          }
          outCanvas = document.getElementById("psSignCanvas");
          fname = "Digital_Signature.jpg";
        } else {
          if (!st.img) {
            btn.disabled = false; btn.textContent = "✅ क्लीन करून जोडा";
            return;
          }
          outCanvas = buildScannedCanvas();
          qCheck = analyzeImageQuality(outCanvas);
          fname = (st.fileName.replace(/\.[^.]+$/, "") || "Scanned_Doc") + ".jpg";
        }
        const comp = compressCanvasToTargetKb(outCanvas, 260);
        let qrFound = false;
        if (st.mode === "scan" && typeof window.tryDecodeAadhaarFromImage === "function") {
          try { qrFound = await window.tryDecodeAadhaarFromImage(outCanvas, true); } catch {}
        }
        closeModal();
        if (st.onCommit) {
          st.onCommit({
            dataUrl: comp.dataUrl,
            kb: comp.kb,
            name: fname,
            mime: "image/jpeg",
            lowQuality: qCheck.lowQuality,
            qualityMsg: qCheck.lowQuality ? qCheck.msg : "",
            qrFound
          });
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "✅ क्लीन करून जोडा";
      }
    };
  }

  window.openPortalDocScanner = (opts = {}) => {
    ensureScannerUi();
    st.rot = 0;
    st.backImg = null;
    st.filter = opts.defaultFilter || (/सही|sign/i.test(opts.label || "") ? "sign" : (/फोटो|photo/i.test(opts.label || "") ? "orig" : "auto"));
    st.corners = [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];
    st.fileName = opts.fileName || "Scanned_Doc.jpg";
    st.onCommit = opts.onCommit || null;
    st.img = null;
    st.sigStrokes = [];
    document.getElementById("psBackBadge").style.display = "none";
    document.getElementById("psModalTitle").textContent = opts.title || "📷 स्मार्ट डॉक्युमेंट स्कॅनर";
    document.getElementById("psQualityOut").textContent = "कॅमेऱ्याने स्कॅन करा — ऑटो क्लीन व ~250 KB कॉम्प्रेस होईल.";
    document.getElementById("psQualityOut").style.color = "#334155";
    document.getElementById("psQualityOut").style.background = "#F8FAFC";
    syncFilterButtons();
    switchScannerTab(opts.openSign ? "sign" : "scan");
    document.getElementById("portalScanModal").style.display = "flex";

    const finalizeImg = (im) => {
      st.img = im;
      renderCornerEditor();
      const q = analyzeImageQuality(im);
      const qo = document.getElementById("psQualityOut");
      qo.textContent = q.msg;
      qo.style.color = q.lowQuality ? "#B45309" : "#15803D";
      qo.style.background = q.lowQuality ? "#FFFBEB" : "#ECFDF5";
    };
    if (opts.src) {
      loadImageEl(opts.src).then(finalizeImg).catch(() => renderCornerEditor());
    } else if (opts.file) {
      fileToDataUrl(opts.file).then(loadImageEl).then(finalizeImg).catch(() => renderCornerEditor());
    } else {
      renderCornerEditor();
      redrawSignPad();
    }
  };

  window.openPortalDocZoom = (src, title) => {
    ensureScannerUi();
    if (!src) return;
    document.getElementById("pzTitle").textContent = title || "👁️ डॉक्युमेंट प्रीव्ह्यू";
    document.getElementById("pzImg").src = src;
    document.getElementById("portalZoomModal").style.display = "flex";
  };

  // Smart file processor for normal file picker (quality check + auto compress + Aadhaar QR auto-fill)
  window.processSmartUploadFile = async (file, opts = {}) => {
    const rawUrl = await fileToDataUrl(file);
    if (!String(file.type || "").startsWith("image/")) {
      return { dataUrl: rawUrl, kb: Math.max(1, Math.round(file.size / 1024)), name: file.name, mime: file.type || "application/pdf", lowQuality: false, qualityMsg: "", qrFound: false };
    }
    const im = await loadImageEl(rawUrl);
    const q = analyzeImageQuality(im);
    let finalUrl = rawUrl;
    let finalKb = Math.max(1, Math.round(file.size / 1024));
    const maxEdge = 1500;
    if (finalKb > 280 || im.naturalWidth > maxEdge || im.naturalHeight > maxEdge) {
      const cv = makeRotatedCanvas(im, 0, maxEdge);
      const comp = compressCanvasToTargetKb(cv, 260);
      finalUrl = comp.dataUrl;
      finalKb = comp.kb;
    }
    let qrFound = false;
    if (/आधार|aadhaar/i.test(opts.label || "") && typeof window.tryDecodeAadhaarFromImage === "function") {
      try { qrFound = await window.tryDecodeAadhaarFromImage(im, true); } catch {}
    }
    return {
      dataUrl: finalUrl,
      kb: finalKb,
      name: file.name,
      mime: "image/jpeg",
      lowQuality: q.lowQuality,
      qualityMsg: q.lowQuality ? q.msg : "",
      qrFound
    };
  };

  window.__PortalScannerApi = { analyzeImageQuality, solveHomography, compressCanvasToTargetKb, applyDocFilter };
})();
