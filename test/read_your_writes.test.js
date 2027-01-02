"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

function extractRwyCookie(setCookieHdr) {
  const list = Array.isArray(setCookieHdr) ? setCookieHdr : (setCookieHdr ? [setCookieHdr] : []);
  for (const c of list) {
    const m = /^parth_ryw=([^;]+)/.exec(String(c || "").trim());
    if (m) return `parth_ryw=${m[1]}`;
  }
  return "";
}

test("read your writes bypasses a 5-second delayed read copy for the writer after save and resumes copy reads once caught up", async (t) => {
  const copyStore = new Map();
  let replicaLagActive = false;
  const lagTimers = new Set();

  // Simulated Redis read copy with explicit 5-second replication lag toggle
  const mockDelayedCopy = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const parts = String(req.url || "").split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
      const cmd = String(parts[0] || "").toLowerCase();
      res.setHeader("Content-Type", "application/json");

      if (cmd === "get") {
        const entry = copyStore.get(parts[1]);
        return res.end(JSON.stringify({ result: entry != null ? entry : null }));
      }
      if (cmd === "setex") {
        const k = parts[1];
        if (replicaLagActive && k.startsWith("cache:")) {
          // Simulate 5-second propagation delay before read copy reflects new write
          const tm = setTimeout(() => { lagTimers.delete(tm); copyStore.set(k, bodyStr); }, 5000);
          tm.unref();
          lagTimers.add(tm);
          return res.end(JSON.stringify({ result: "OK" }));
        }
        copyStore.set(k, bodyStr);
        return res.end(JSON.stringify({ result: "OK" }));
      }
      if (cmd === "set") {
        copyStore.set(parts[1], bodyStr);
        return res.end(JSON.stringify({ result: "OK" }));
      }
      if (cmd === "del") {
        if (replicaLagActive) {
          // Simulate 5-second delayed invalidation on read copy
          const tm = setTimeout(() => { lagTimers.delete(tm); for (const k of parts.slice(1)) copyStore.delete(k); }, 5000);
          tm.unref();
          lagTimers.add(tm);
          return res.end(JSON.stringify({ result: 0 }));
        }
        let deleted = 0;
        for (const k of parts.slice(1)) if (copyStore.delete(k)) deleted++;
        return res.end(JSON.stringify({ result: deleted }));
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "unsupported" }));
    });
  });

  await new Promise((r) => mockDelayedCopy.listen(0, "127.0.0.1", r));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-ryw-"));
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${mockDelayedCopy.address().port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock_ryw_token";
  process.env.RYW_WINDOW_MS = "15000";

  const { server, REDIS_CACHE_KEYS } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    for (const tm of lagTimers) clearTimeout(tm);
    lagTimers.clear();
    await new Promise((r) => server.close(r));
    await new Promise((r) => mockDelayedCopy.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Prime initial stale read copy (0 reviews)
  const initCfg = await fetch(`${baseUrl}/api/config`);
  assert.equal(initCfg.status, 200);
  const initJson = await initCfg.json();
  assert.equal(initJson.ratingCount, 0);
  const initDisp = await fetch(`${baseUrl}/api/display`);
  assert.equal(initDisp.status, 200);
  await new Promise((r) => setTimeout(r, 30));

  // Turn on 5-second replica lag!
  replicaLagActive = true;

  // 2. Writer submits a new feedback post -> gets HttpOnly SameSite=Lax parth_ryw cookie
  const postRes = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Anil Deshmukh",
      cardLabel: "उत्पन्नाचा दाखला",
      stars: 5,
      comment: "अतिशय वेगवान व विश्वासू सेवा!"
    })
  });
  assert.equal(postRes.status, 200);
  const writerCookie = extractRwyCookie(postRes.headers.getSetCookie ? postRes.headers.getSetCookie() : postRes.headers.get("set-cookie"));
  assert.ok(writerCookie.startsWith("parth_ryw="), "write response must issue parth_ryw cookie");

  // 3. Another reader without cookie hits the 5s-stale read copy (still 0 reviews)
  const bystanderRes = await fetch(`${baseUrl}/api/config`);
  assert.equal(bystanderRes.status, 200);
  assert.equal(bystanderRes.headers.get("x-read-source"), "copy");
  assert.equal(bystanderRes.headers.get("x-cache"), "HIT");
  const bystanderJson = await bystanderRes.json();
  assert.equal(bystanderJson.ratingCount, 0);

  // 4. Writer immediately refreshes with parth_ryw cookie -> bypasses 5s-delayed copy, reads primary, sees new post!
  const writerRefresh = await fetch(`${baseUrl}/api/config`, {
    headers: { Cookie: writerCookie }
  });
  assert.equal(writerRefresh.status, 200);
  assert.equal(writerRefresh.headers.get("x-read-source"), "primary");
  assert.equal(writerRefresh.headers.get("x-cache"), "RYW_PRIMARY");
  const writerJson = await writerRefresh.json();
  assert.equal(writerJson.ratingCount, 1);
  assert.equal(writerJson.recentReviews[0].comment, "अतिशय वेगवान व विश्वासू सेवा!");

  // 5. Admin updates banner under 5s copy lag & refreshes /api/display with admin's RYW cookie
  const admLogin = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();
  const cfgWrite = await fetch(`${baseUrl}/api/sync-config`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admLogin.accessToken}` },
    body: JSON.stringify({ banner: "नवीन लाइव्ह सूचना २०२७" })
  });
  assert.equal(cfgWrite.status, 200);
  const admRwyCookie = extractRwyCookie(cfgWrite.headers.getSetCookie ? cfgWrite.headers.getSetCookie() : cfgWrite.headers.get("set-cookie"));
  assert.ok(admRwyCookie);

  const admDispRefresh = await fetch(`${baseUrl}/api/display`, {
    headers: { Cookie: admRwyCookie }
  });
  assert.equal(admDispRefresh.status, 200);
  assert.equal(admDispRefresh.headers.get("x-read-source"), "primary");
  const admDispJson = await admDispRefresh.json();
  assert.equal(admDispJson.banner, "नवीन लाइव्ह सूचना २०२७");

  // 6. Once copy catches up to current _rywSeq, writer's next read naturally serves from copy again
  replicaLagActive = false;
  const seqNum = Number(cfgWrite.headers.get("x-ryw-seq") || 999);
  copyStore.set(REDIS_CACHE_KEYS.display, JSON.stringify({ ...admDispJson, _rywSeq: seqNum }));
  const caughtUpRes = await fetch(`${baseUrl}/api/display`, {
    headers: { Cookie: admRwyCookie }
  });
  assert.equal(caughtUpRes.status, 200);
  assert.equal(caughtUpRes.headers.get("x-read-source"), "copy");
  assert.equal(caughtUpRes.headers.get("x-cache"), "HIT");
});
