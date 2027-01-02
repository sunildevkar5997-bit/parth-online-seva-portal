"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("RTO (<=15m) and RPO (<=1m) verification restores latest WAL orders into isolated DB within budget", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-rto-rpo-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = path.join(tmpDir, "data");
  process.env.PITR_DIR = path.join(tmpDir, "pitr");
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { ORDERS, recordPitrChange } = require("../server");
  const { verifyRtoRpo } = require("../scripts/verify_rto_rpo");
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  const tBase = Date.now() - 120000;
  ORDERS.unshift({ id: "ord_1", token: "WEB-1", customerName: "Customer One", ts: tBase });
  recordPitrChange({ pitrDir: process.env.PITR_DIR, ts: tBase });

  const tLatest = Date.now() - 15000; // 15s ago -> well inside 1-min RPO
  ORDERS.unshift({ id: "ord_2", token: "WEB-2", customerName: "Customer Two", ts: tLatest });
  recordPitrChange({ pitrDir: process.env.PITR_DIR, ts: tLatest });

  const res = verifyRtoRpo({
    pitrDir: process.env.PITR_DIR,
    lastWriteTs: tLatest,
    targetRtoMs: 15 * 60 * 1000,
    targetRpoMs: 60 * 1000
  });
  assert.equal(res.ok, true);
  assert.equal(res.rtoMet, true);
  assert.equal(res.rpoMet, true);
  assert.ok(res.measuredRtoMs < 5000, `Expected fast recovery, took ${res.measuredRtoMs}ms`);
  assert.equal(res.measuredRpoMs, 0);
  assert.equal(res.restoredOrderCount, 2);
});
