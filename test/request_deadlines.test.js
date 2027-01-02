"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("request deadlines enforce bounded budget, cancel stalled downstream sockets, and check payment status on timeout", async (t) => {
  let downstreamDestroyedEarly = false;
  let downstreamHitCount = 0;
  let reconcileQuerySeen = false;
  let fakeOrderToRecover = null;
  let delayMs = 3000;

  const slowRzp = http.createServer((req, res) => {
    downstreamHitCount++;
    if (req.url && req.url.startsWith("/v1/orders?receipt=")) {
      reconcileQuerySeen = true;
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ items: fakeOrderToRecover ? [fakeOrderToRecover] : [] }));
    }
    req.resume();
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ id: "order_slow_1", amount: 9900, currency: "INR" }));
    }, delayMs);
    const onAbortClose = () => {
      if (!finished) {
        downstreamDestroyedEarly = true;
        clearTimeout(timer);
      }
    };
    req.on("close", onAbortClose);
    res.on("close", onAbortClose);
    req.socket?.on("close", onAbortClose);
  });

  await new Promise((r) => slowRzp.listen(0, "127.0.0.1", r));
  const rzpAddr = slowRzp.address();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-deadlines-"));

  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  process.env.RAZORPAY_KEY_ID = "rzp_test_dl";
  process.env.RAZORPAY_KEY_SECRET = "rzp_sec_dl";
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${rzpAddr.port}`;
  process.env.RAZORPAY_TIMEOUT_MS = "5000";
  process.env.REQUEST_DEADLINE_MS = "240";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await new Promise((r) => slowRzp.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Slow external Razorpay exceeds 240ms deadline -> fast clear 504 + payment reconcile lookup + socket destroyed early
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/api/create-razorpay-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cardType: "domicile",
      customerName: "Slow Test",
      mobile: "9876543210",
      clientOrderId: "idem_dl_001"
    })
  });
  const elapsed = Date.now() - t0;
  const body = await res.json();
  assert.equal(res.status, 504);
  assert.equal(body.ok, false);
  assert.ok(elapsed < 2200, `Expected fast deadline termination well before ${delayMs}ms upstream delay, took ${elapsed}ms`);
  assert.equal(reconcileQuerySeen, true, "payment timeout must query provider status before retrying");
  for (let i = 0; i < 12 && !downstreamDestroyedEarly; i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(downstreamDestroyedEarly, true, "downstream stalled socket must be destroyed when deadline expires");

  // 2. When provider actually created the order during slow response, reconciliation recovers it safely (no duplicate order!)
  reconcileQuerySeen = false;
  fakeOrderToRecover = { id: "order_recovered_77", amount: 9900, currency: "INR", receipt: "rec" };
  const recRes = await fetch(`${baseUrl}/api/create-razorpay-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cardType: "domicile",
      customerName: "Recover Test",
      mobile: "9876543210",
      clientOrderId: "idem_dl_recover"
    })
  });
  const recJson = await recRes.json();
  assert.equal(recRes.status, 200);
  assert.equal(recJson.orderId, "order_recovered_77");
  assert.equal(reconcileQuerySeen, true);

  // 3. Client disconnects mid-flight after 70ms -> server aborts downstream socket immediately before 240ms deadline
  downstreamDestroyedEarly = false;
  fakeOrderToRecover = null;
  delayMs = 2000;
  const clientAc = new AbortController();
  setTimeout(() => clientAc.abort(), 70);
  await assert.rejects(() => fetch(`${baseUrl}/api/create-razorpay-order`, {
    method: "POST",
    signal: clientAc.signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cardType: "domicile",
      customerName: "Disconnect Test",
      mobile: "9876543210",
      clientOrderId: "idem_dl_abort"
    })
  }));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(downstreamDestroyedEarly, true, "client disconnect must cancel downstream work immediately");
  assert.ok(downstreamHitCount >= 3);
});
