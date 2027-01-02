"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("batched database writes group mutations in safe bounded chunks and report per-row failures without losing valid rows", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-batch-writes-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server, executeBatchWrites } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Unit check: 25 rows with batchSize=10 commits in 3 bounded chunks, isolating row 12 failure
  const committedSizes = [];
  const uRes = await executeBatchWrites(
    Array.from({ length: 25 }, (_, i) => ({ idx: i })),
    async (item) => {
      if (item.idx === 12) return { ok: false, error: "simulated invalid row 12" };
      return { ok: true, item };
    },
    {
      batchSize: 10,
      allowPartial: true,
      commitChunkFn: async (chunk) => { committedSizes.push(chunk.length); }
    }
  );
  assert.equal(uRes.batchesExecuted, 3);
  assert.deepEqual(committedSizes, [10, 9, 5]);
  assert.equal(uRes.succeededCount, 24);
  assert.equal(uRes.failedCount, 1);
  assert.equal(uRes.failedRows[0].rowIndex, 12);

  // 2. HTTP bulk-orders with 45 mixed rows (2 invalid rows inside) using batchSize=20 -> 3 chunks, 43 saved, 2 clearly reported!
  const adm = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();

  const rows = [];
  for (let i = 0; i < 45; i++) {
    if (i === 5) rows.push({ customerName: "", mobile: "9876543210", cardType: "domicile" }); // bad row: empty name
    else if (i === 28) rows.push({ customerName: "Bad Rate", mobile: "9876543211", rate: -10 }); // bad row: negative rate
    else rows.push({ customerName: `Batch Customer ${i}`, mobile: "9876543210", cardType: "domicile" });
  }

  const bulkRes = await fetch(`${baseUrl}/api/admin/bulk-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adm.accessToken}` },
    body: JSON.stringify({ rows, allowPartial: true, batchSize: 20 })
  });
  assert.equal(bulkRes.status, 200);
  const bulkJson = await bulkRes.json();
  assert.equal(bulkJson.ok, true);
  assert.equal(bulkJson.batchSize, 20);
  assert.equal(bulkJson.batchesExecuted, 3);
  assert.equal(bulkJson.count, 43);
  assert.equal(bulkJson.failedCount, 2);
  assert.deepEqual(bulkJson.failedRows.map((x) => x.rowIndex), [5, 28]);
});
