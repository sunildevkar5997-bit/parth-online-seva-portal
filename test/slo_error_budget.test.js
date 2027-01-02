"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("30-day 99.9% SLO calculates allowed error budget and pauses non-essential jobs and deploys when exhausted", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-slo-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  process.env.SLO_MIN_ERROR_FLOOR = "3";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server, SLO_POLICY, recordSloOutcome, getSloStatus, resetSloWindow } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Verify clear 30-day 99.9% SLO goal (~43.2 min downtime allowed)
  assert.equal(SLO_POLICY.windowDays, 30);
  assert.equal(SLO_POLICY.targetAvailabilityPct, 99.9);
  assert.equal(SLO_POLICY.allowedFailureRatio, 0.001);
  assert.equal(SLO_POLICY.allowedDowntimeMinutes30d, 43.2);

  resetSloWindow();
  for (let i = 0; i < 10; i++) recordSloOutcome(200, 12, "/api/config");
  let s = getSloStatus();
  assert.equal(s.availabilityPct, 100);
  assert.equal(s.allowedErrorBudget, 3);
  assert.equal(s.budgetExhausted, false);

  // 2. Exhaust error budget with 3 server failures (5xx) -> triggers freeze & pauses non-essential bulk jobs
  recordSloOutcome(500, 50, "/api/submit-order");
  recordSloOutcome(502, 50, "/api/config");
  recordSloOutcome(504, 50, "/api/create-razorpay-order");
  s = getSloStatus();
  assert.equal(s.budgetExhausted, true);
  assert.equal(s.deployFreeze, true);
  assert.equal(s.pauseNonEssentialJobs, true);
  assert.ok(s.stoppedActions.includes("pause_non_essential_bulk_jobs"));

  const adm = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();

  const sloApi = await (await fetch(`${baseUrl}/api/admin/slo`, {
    headers: { Authorization: `Bearer ${adm.accessToken}` }
  })).json();
  assert.equal(sloApi.deployFreeze, true);
  assert.equal(sloApi.remainingErrorBudget, 0);

  // Non-essential async bulk job is paused (503 SLO_BUDGET_EXHAUSTED) while budget is out
  const bulkBlocked = await fetch(`${baseUrl}/api/admin/bulk-orders?async=1`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adm.accessToken}` },
    body: JSON.stringify({ rows: [{ customerName: "A", mobile: "9876543210", cardType: "domicile" }] })
  });
  assert.equal(bulkBlocked.status, 503);
  assert.equal((await bulkBlocked.json()).code, "SLO_BUDGET_EXHAUSTED");

  // 3. Reset budget after fixing incident -> non-essential bulk queue resumes cleanly
  const rst = await fetch(`${baseUrl}/api/admin/slo/reset`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adm.accessToken}` }
  });
  assert.equal(rst.status, 200);
  assert.equal((await rst.json()).budgetExhausted, false);

  const bulkOk = await fetch(`${baseUrl}/api/admin/bulk-orders?async=1`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adm.accessToken}` },
    body: JSON.stringify({ rows: [{ customerName: "A", mobile: "9876543210", cardType: "domicile" }] })
  });
  assert.equal(bulkOk.status, 202);
});
