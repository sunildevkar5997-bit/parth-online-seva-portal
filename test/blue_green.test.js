"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const os = require("os");
const path = require("path");
const fs = require("fs");

const { createBlueGreenManager, requestJson } = require("../scripts/blue_green_deploy.js");

test("blue-green deployment switches cleanly to healthy Green, blocks broken Green, and supports instant rollback to warm Blue", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth_bg_"));
  const dbBlue = path.join(tmpDir, "db_blue.json");
  const dbGreen = path.join(tmpDir, "db_green.json");
  const mgr = createBlueGreenManager({ probeAttempts: 20, probeRetryMs: 80 });

  try {
    const proxy = await mgr.startProxy(0);

    // 1. Deploy initial healthy Blue slot using real server.js process
    const blue = await mgr.deployCandidate({
      version: "v1-blue",
      env: { DB_FILE: dbBlue, PITR_DIR: path.join(tmpDir, "pitr_b") }
    });
    assert.equal(blue.ok, true, `Blue failed: ${blue.reason}`);
    assert.equal(blue.activeSlot, "blue");

    // Verify live proxy traffic hits Blue
    const r1 = await new Promise((resolve) => {
      http.get(`${proxy.url}/health`, (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => resolve({ status: res.statusCode, slot: res.headers["x-served-slot"], body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
      });
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.slot, "blue");
    assert.equal(r1.body.ok, true);

    // 2. Attempt deploying a broken Green candidate -> must refuse cutover & keep Blue active
    const brokenGreen = await mgr.deployCandidate({
      version: "v2-broken",
      probeAttempts: 3,
      probeRetryMs: 30,
      startFn: (port) => new Promise((resolve) => {
        const badSrv = http.createServer((req, res) => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "broken startup" }));
        });
        badSrv.listen(port, "127.0.0.1", () => {
          resolve({ stop: () => new Promise((r) => badSrv.close(() => r())), isAlive: () => badSrv.listening });
        });
      })
    });
    assert.equal(brokenGreen.ok, false);
    assert.equal(brokenGreen.abortedCutover, true);
    assert.equal(mgr.getStatus().activeSlot, "blue");

    // Proxy must still serve 200 from Blue after rejected Green deploy
    const afterReject = await requestJson(`${proxy.url}/health`);
    assert.equal(afterReject.ok, true);

    // 3. Deploy healthy Green candidate beside Blue & atomically switch traffic
    const green = await mgr.deployCandidate({
      version: "v2-green",
      env: { DB_FILE: dbGreen, PITR_DIR: path.join(tmpDir, "pitr_g") }
    });
    assert.equal(green.ok, true, `Green failed: ${green.reason}`);
    assert.equal(green.activeSlot, "green");
    assert.equal(green.standbySlot, "blue");
    assert.equal(mgr.getStatus().slots.blue.alive, true, "Blue must stay warm for instant rollback");

    // Live traffic now routes to Green
    const r2 = await new Promise((resolve) => {
      http.get(`${proxy.url}/api/config`, (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => resolve({ status: res.statusCode, slot: res.headers["x-served-slot"], body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
      });
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.slot, "green");
    assert.equal(Array.isArray(r2.body.cards), true);

    // 4. Instant rollback back to warm Blue without downtime
    const rb = mgr.rollback();
    assert.equal(rb.ok, true);
    assert.equal(rb.activeSlot, "blue");
    const r3 = await new Promise((resolve) => {
      http.get(`${proxy.url}/health`, (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode, slot: res.headers["x-served-slot"] }));
      });
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.slot, "blue");
  } finally {
    await mgr.shutdown();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
