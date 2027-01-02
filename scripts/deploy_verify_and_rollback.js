"use strict";

const http = require("http");
const https = require("https");

function httpReqJson(urlStr, method = "GET", headers = {}, bodyObj = null, timeoutMs = 8000) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const lib = u.protocol === "http:" ? http : https;
      const bodyStr = bodyObj != null ? JSON.stringify(bodyObj) : null;
      const req = lib.request({
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method,
        timeout: timeoutMs,
        headers: {
          ...(bodyStr ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr) } : {}),
          ...headers
        }
      }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => {
          const text = Buffer.concat(ch).toString("utf8");
          let json = null;
          try { json = JSON.parse(text || "{}"); } catch {}
          resolve({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json, text: text.slice(0, 160) });
        });
      });
      req.on("error", (e) => resolve({ ok: false, status: 0, error: e.message }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, status: 0, error: "timeout" }); });
      if (bodyStr) req.write(bodyStr);
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e.message });
    }
  });
}

async function triggerAutoRollback(opts = {}) {
  const apiBase = String(opts.renderApiBase || process.env.RENDER_API_BASE || "https://api.render.com").replace(/\/+$/, "");
  const renderKey = String(opts.renderApiKey ?? process.env.RENDER_API_KEY ?? "").trim();
  const serviceId = String(opts.renderServiceId ?? process.env.RENDER_SERVICE_ID ?? "").trim();
  const hookUrl = String(opts.rollbackWebhookUrl ?? process.env.ROLLBACK_WEBHOOK_URL ?? "").trim();

  if (renderKey && serviceId) {
    const authHdr = { Authorization: `Bearer ${renderKey}`, Accept: "application/json" };
    const listRes = await httpReqJson(`${apiBase}/v1/services/${encodeURIComponent(serviceId)}/deploys?limit=10`, "GET", authHdr);
    const items = Array.isArray(listRes.json) ? listRes.json : (Array.isArray(listRes.json?.deploys) ? listRes.json.deploys : []);
    // Pick the most recent deactivated/previous live deploy that isn't the current broken head
    const deploys = items.map((x) => x?.deploy || x).filter((d) => d && d.id);
    const prevHealthy = deploys.slice(1).find((d) => /deactivated|live/i.test(String(d.status || ""))) || deploys[1];
    if (prevHealthy?.id) {
      const rb = await httpReqJson(`${apiBase}/v1/services/${encodeURIComponent(serviceId)}/deploys/${encodeURIComponent(prevHealthy.id)}/rollback`, "POST", authHdr, {});
      return { ok: rb.ok, via: "render_api", targetDeployId: prevHealthy.id, status: rb.status };
    }
    return { ok: false, via: "render_api", error: "No previous deploy found to roll back to" };
  }

  if (hookUrl) {
    const hr = await httpReqJson(hookUrl, "POST", {}, { reason: "post_deploy_health_failed", ts: Date.now() });
    return { ok: hr.ok, via: "webhook", status: hr.status };
  }

  return { ok: false, via: "none", error: "Neither RENDER_API_KEY+RENDER_SERVICE_ID nor ROLLBACK_WEBHOOK_URL configured" };
}

async function verifyDeployAndRollback(opts = {}) {
  const baseUrl = String(opts.baseUrl || process.env.DEPLOY_URL || "https://parth-online-seva-portal-k6r7.onrender.com").replace(/\/+$/, "");
  const attempts = Math.max(1, Number(opts.attempts ?? process.env.HEALTH_ATTEMPTS) || 5);
  const delayMs = Math.max(10, Number(opts.delayMs ?? process.env.HEALTH_RETRY_MS) || 4000);
  let lastFail = "";

  for (let i = 0; i < attempts; i++) {
    const h = await httpReqJson(`${baseUrl}/health`);
    const c = h.ok ? await httpReqJson(`${baseUrl}/api/config`) : { ok: false, status: h.status };
    const cardsOk = !!(c.ok && c.json && c.json.ok && Array.isArray(c.json.cards) && c.json.cards.length > 0);
    if (h.ok && h.json?.ok && cardsOk) {
      return { ok: true, rolledBack: false, attemptsUsed: i + 1, cardsCount: c.json.cards.length };
    }
    lastFail = `health=${h.status} config=${c.status}`;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs));
  }

  const rb = await triggerAutoRollback(opts);
  return { ok: false, reason: lastFail, rolledBack: !!rb.ok, rollback: rb };
}

if (require.main === module) {
  verifyDeployAndRollback().then((res) => {
    console.log(JSON.stringify(res));
    if (!res.ok) process.exit(1);
  }).catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err?.message || "verify error" }));
    process.exit(1);
  });
}

module.exports = { verifyDeployAndRollback, triggerAutoRollback };
