"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("queue workers scale up when oldest job waits too long, cap at maxWorkers, run idempotently, drain queue, and scale slowly back down", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-queue-workers-"));
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  const { server, QUEUE_LIMITS, createQueueWorkerManager, ORDERS } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Verify production defaults: 1 minute (60,000ms) oldest-job wait threshold and bounded ceiling
  assert.equal(QUEUE_LIMITS.minWorkers, 1);
  assert.ok(QUEUE_LIMITS.maxWorkers >= 2 && QUEUE_LIMITS.maxWorkers <= 8);
  assert.equal(QUEUE_LIMITS.scaleUpWaitMs, 60000);

  // 2. Unit test with 12 jobs on isolated manager: scales up 1 -> 4, drains queue, then steps down slowly 4 -> 3 -> 2 -> 1
  const fakeJobs = [];
  const execCounts = new Map();
  let maxObservedConcurrent = 0;
  let curConcurrent = 0;

  const mgr = createQueueWorkerManager({
    minWorkers: 1,
    maxWorkers: 4,
    scaleUpWaitMs: 60,
    scaleDownDelayMs: 60,
    pollIntervalMs: 20,
    jobs: fakeJobs,
    persistFn: async () => {}
  });

  for (let i = 0; i < 12; i++) {
    const k = `batch_job_${i}`;
    mgr.enqueue("test_task", 1, async () => {
      curConcurrent++;
      if (curConcurrent > maxObservedConcurrent) maxObservedConcurrent = curConcurrent;
      await new Promise((r) => setTimeout(r, 55));
      execCounts.set(k, (execCounts.get(k) || 0) + 1);
      curConcurrent--;
      return { count: 1, idx: i };
    }, { idempotencyKey: k });
  }

  // Enqueueing duplicate key must deduplicate without double-running
  const dupRes = mgr.enqueue("test_task", 1, async () => {
    execCounts.set("batch_job_0", (execCounts.get("batch_job_0") || 0) + 100);
    return { count: 99 };
  }, { idempotencyKey: "batch_job_0" });
  assert.equal(dupRes.deduplicated, true);

  // Wait until all 12 jobs finish
  for (let t0 = 0; t0 < 80; t0++) {
    if (fakeJobs.every((j) => j.status === "done")) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.equal(fakeJobs.filter((j) => j.status === "done").length, 12, "all queued jobs must finish cleanly");
  assert.ok(mgr.getStats().peakWorkers > 1, `expected scale-up > 1 worker, saw peak=${mgr.getStats().peakWorkers}`);
  assert.ok(mgr.getStats().peakWorkers <= 4 && maxObservedConcurrent <= 4, "must respect maxWorkers=4 ceiling");

  // Re-executing an already finished job a second time must be a safe no-op
  const rerunRes = await mgr.executeSingleJob(fakeJobs[0], async () => {
    execCounts.set("batch_job_11_extra", 999);
    return { count: 999 };
  });
  assert.equal(rerunRes.skippedDuplicate, true);
  assert.equal(execCounts.has("batch_job_11_extra"), false);
  for (let i = 0; i < 12; i++) assert.equal(execCounts.get(`batch_job_${i}`), 1);

  // Wait for gradual step-down back to minWorkers (1)
  for (let t0 = 0; t0 < 40; t0++) {
    if (mgr.getStats().targetWorkers === 1) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  mgr.stop();
  const finalStats = mgr.getStats();
  assert.equal(finalStats.targetWorkers, 1, "workers must return down to minWorkers=1 after queue drains");
  const downSteps = finalStats.scaleHistory.filter((s) => s.reason === "idle_step_down");
  assert.ok(downSteps.length >= 1);
  for (const st of downSteps) {
    assert.equal(st.from - st.to, 1, "must remove workers slowly one at a time");
  }

  // 3. Live HTTP check: POST /api/admin/bulk-orders?async=1 with X-Idempotency-Key deduplicates & reports workerPool
  const login = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();

  const b1 = await fetch(`${baseUrl}/api/admin/bulk-orders?async=1`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.accessToken}`,
      "X-Idempotency-Key": "bulk_idem_001"
    },
    body: JSON.stringify({
      rows: [
        { customerName: "Camp User 1", mobile: "9876543210", cardType: "domicile" },
        { customerName: "Camp User 2", mobile: "9876543211", cardType: "domicile" }
      ]
    })
  });
  assert.equal(b1.status, 202);
  const b1Json = await b1.json();
  assert.ok(b1Json.workerPool && b1Json.workerPool.maxWorkers >= 2);

  // Sending exact same idempotency key returns deduplicated=true for same jobId without adding duplicate orders
  const b2 = await fetch(`${baseUrl}/api/admin/bulk-orders?async=1`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.accessToken}`,
      "X-Idempotency-Key": "bulk_idem_001"
    },
    body: JSON.stringify({
      rows: [
        { customerName: "Camp User 1", mobile: "9876543210", cardType: "domicile" },
        { customerName: "Camp User 2", mobile: "9876543211", cardType: "domicile" }
      ]
    })
  });
  assert.equal(b2.status, 202);
  const b2Json = await b2.json();
  assert.equal(b2Json.deduplicated, true);
  assert.equal(b2Json.jobId, b1Json.jobId);

  for (let i = 0; i < 30; i++) {
    const jRes = await (await fetch(`${baseUrl}/api/admin/jobs/${encodeURIComponent(b1Json.jobId)}`, {
      headers: { Authorization: `Bearer ${login.accessToken}` }
    })).json();
    if (jRes.job?.status === "done") break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const bulkCreated = ORDERS.filter((o) => String(o.id || "").startsWith(`web_bulk_${b1Json.jobId}_`));
  assert.equal(bulkCreated.length, 2, "must create exactly 2 orders even on duplicate bulk submission");
});
