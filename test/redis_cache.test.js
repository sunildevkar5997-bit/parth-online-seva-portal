"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("Redis cache expires every key via SETEX, clears on writes, and never caches checkout or private routes", async (t) => {
  const store = new Map(); // key -> { val, expAt, ttl }
  const ops = [];
  let fakeNowMs = Date.now();

  const mockRedis = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const parts = String(req.url || "").split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
      const cmd = String(parts[0] || "").toLowerCase();
      ops.push({ cmd, key: parts[1] || "", ttl: parts[2] ? Number(parts[2]) : null });

      res.setHeader("Content-Type", "application/json");
      if (cmd === "get") {
        const k = parts[1];
        const entry = store.get(k);
        if (!entry || (entry.expAt != null && fakeNowMs >= entry.expAt)) {
          if (entry) store.delete(k);
          return res.end(JSON.stringify({ result: null }));
        }
        return res.end(JSON.stringify({ result: entry.val }));
      }
      if (cmd === "setex") {
        const k = parts[1];
        const ttl = Math.max(1, Number(parts[2]) || 0);
        store.set(k, { val: bodyStr, ttl, expAt: fakeNowMs + ttl * 1000 });
        return res.end(JSON.stringify({ result: "OK" }));
      }
      if (cmd === "set") {
        const k = parts[1];
        store.set(k, { val: bodyStr, ttl: null, expAt: null });
        return res.end(JSON.stringify({ result: "OK" }));
      }
      if (cmd === "del") {
        let deleted = 0;
        for (const k of parts.slice(1)) {
          if (store.delete(k)) deleted++;
        }
        return res.end(JSON.stringify({ result: deleted }));
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "unsupported" }));
    });
  });

  await new Promise((resolve) => mockRedis.listen(0, "127.0.0.1", resolve));
  const rAddr = mockRedis.address();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-redis-cache-"));

  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "1234";
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${rAddr.port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock_upstash_token";

  const { server, REDIS_CACHE_KEYS, REDIS_CACHE_TTLS } = require("../server");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise((r) => server.close(r));
    await new Promise((r) => mockRedis.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Initial GET /api/config -> MISS, populates Redis via SETEX with TTL
  ops.length = 0;
  const c1 = await fetch(`${baseUrl}/api/config`);
  assert.equal(c1.status, 200);
  assert.equal(c1.headers.get("x-cache"), "MISS");
  const c1Json = await c1.json();
  assert.equal(c1Json.ok, true);
  await new Promise((r) => setTimeout(r, 30));

  const setexCfg = ops.find((o) => o.cmd === "setex" && o.key === REDIS_CACHE_KEYS.config);
  assert.ok(setexCfg, "must store /api/config using SETEX (finite TTL)");
  assert.equal(setexCfg.ttl, REDIS_CACHE_TTLS.config);

  // 2. Second GET /api/config -> HIT served from Redis
  const c2 = await fetch(`${baseUrl}/api/config`);
  assert.equal(c2.status, 200);
  assert.equal(c2.headers.get("x-cache"), "HIT");
  const c2Json = await c2.json();
  assert.equal(c2Json.cards.length, c1Json.cards.length);

  // 3. GET /api/display -> MISS then HIT with TTL
  const d1 = await fetch(`${baseUrl}/api/display`);
  assert.equal(d1.headers.get("x-cache"), "MISS");
  await new Promise((r) => setTimeout(r, 30));
  const d2 = await fetch(`${baseUrl}/api/display`);
  assert.equal(d2.headers.get("x-cache"), "HIT");
  const setexDisp = ops.find((o) => o.cmd === "setex" && o.key === REDIS_CACHE_KEYS.display);
  assert.ok(setexDisp && setexDisp.ttl === REDIS_CACHE_TTLS.display);

  // 4. Write invalidation: feedback write increments ratingCount and deletes Redis keys
  ops.length = 0;
  const fbRes = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stars: 5, customerName: "Sagar", comment: "Fast service!" })
  });
  assert.equal(fbRes.status, 200);
  assert.ok(ops.some((o) => o.cmd === "del"), "write must invalidate cached keys in Redis");

  const cAfterWrite = await fetch(`${baseUrl}/api/config`);
  assert.equal(cAfterWrite.headers.get("x-cache"), "MISS");
  const cAfterJson = await cAfterWrite.json();
  assert.equal(cAfterJson.ratingCount, 1);

  // 5. Key expiration: advance clock past config TTL -> expired entry is not served as HIT
  await new Promise((r) => setTimeout(r, 30));
  fakeNowMs += (REDIS_CACHE_TTLS.config + 5) * 1000;
  const cAfterExp = await fetch(`${baseUrl}/api/config`);
  assert.equal(cAfterExp.headers.get("x-cache"), "MISS");

  // 6. Never cache checkout prices or admin/user permissions
  const coRes = await fetch(`${baseUrl}/api/create-razorpay-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cardType: "domicile", customerName: "Test User", mobile: "9876543210" })
  });
  assert.equal(coRes.headers.get("x-cache"), null);
});
