"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

test("version column prevents silent overwrites across concurrent order and config saves and preserves typed drafts", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-version-col-"));
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.FIREBASE_DB_URL;

  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Admin logs in (two operators Admin A & Admin B share session role)
  const loginRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  });
  const { accessToken: adminTok } = await loginRes.json();
  assert.ok(adminTok);

  // 2. Customer creates an order (starts at version 1)
  const proofUrl = `data:image/png;base64,${crypto.randomBytes(3600).toString("base64")}`;
  const subRes = await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientOrderId: "idem_ver_col_001",
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "Suresh Shinde",
      mobile: "9876543211",
      utr: "439281746999",
      payProofUrl: proofUrl,
      attachments: [{ key: "aadhaar", name: "Aadhaar.png", mime: "image/png", dataUrl: proofUrl }],
      details: { village: "Kalamawadi" }
    })
  });
  assert.equal(subRes.status, 200);
  const subBody = await subRes.json();
  assert.equal(subBody.ok, true);

  // Both Admin A and Admin B read the order at version 1
  const listA = await (await fetch(`${baseUrl}/api/admin/orders?compact=1`, {
    headers: { Authorization: `Bearer ${adminTok}` }
  })).json();
  assert.equal(listA.meta.version, 1);
  const ordA = listA.orders.find((x) => (subBody.id && x.id === subBody.id) || (subBody.token && x.token === subBody.token));
  assert.ok(ordA);
  assert.equal(ordA.version, 1);

  const ordB = JSON.parse(JSON.stringify(ordA)); // Admin B opened same v1 copy

  // 3. Admin A saves an order note + name change with expectedVersion: 1 -> succeeds & bumps to v2
  const saveARes = await fetch(`${baseUrl}/api/admin/update-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({
      id: ordA.id,
      expectedVersion: ordA.version,
      customerName: "Suresh R. Shinde",
      internalNote: "Admin A verified Aadhaar"
    })
  });
  assert.equal(saveARes.status, 200);
  const saveABody = await saveARes.json();
  assert.equal(saveABody.ok, true);
  assert.equal(saveABody.version, 2);

  // 4. Admin B tries to save concurrent update with stale expectedVersion: 1 -> 409 conflict with BOTH versions returned!
  const bTypedNote = "Admin B urgent print note";
  const saveBRes = await fetch(`${baseUrl}/api/admin/update-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({
      id: ordB.id,
      expectedVersion: ordB.version, // stale v1
      internalNote: bTypedNote
    })
  });
  assert.equal(saveBRes.status, 409);
  const saveBBody = await saveBRes.json();
  assert.equal(saveBBody.ok, false);
  assert.equal(saveBBody.conflict, true);
  assert.equal(saveBBody.code, "VERSION_CONFLICT");
  assert.equal(saveBBody.expectedVersion, 1);
  assert.equal(saveBBody.currentVersion, 2);
  assert.equal(saveBBody.serverRecord.internalNote, "Admin A verified Aadhaar");
  assert.equal(saveBBody.yourDraft.internalNote, bTypedNote);

  // Verify Admin A's edit was NOT overwritten on server
  const listAfterB = await (await fetch(`${baseUrl}/api/admin/orders?compact=1`, {
    headers: { Authorization: `Bearer ${adminTok}` }
  })).json();
  const curOrd = listAfterB.orders.find((x) => x.id === ordA.id);
  assert.equal(curOrd.version, 2);
  assert.equal(curOrd.internalNote, "Admin A verified Aadhaar");

  // 5. Admin B retries against currentVersion (v2) merging both notes -> succeeds & bumps to v3
  const mergedNote = `${saveBBody.serverRecord.internalNote} | ${saveBBody.yourDraft.internalNote}`;
  const retryBRes = await fetch(`${baseUrl}/api/admin/update-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({
      id: ordB.id,
      expectedVersion: saveBBody.currentVersion,
      internalNote: mergedNote
    })
  });
  assert.equal(retryBRes.status, 200);
  const retryBBody = await retryBRes.json();
  assert.equal(retryBBody.version, 3);

  // 6. Test update-status & order-extra-meta version enforcement (stale v2 rejected, v3->v4 succeeds)
  const staleStatus = await fetch(`${baseUrl}/api/admin/update-status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ id: ordA.id, expectedVersion: 2, status: "Accepted", statusNote: "Stale" })
  });
  assert.equal(staleStatus.status, 409);

  const okStatus = await fetch(`${baseUrl}/api/admin/update-status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ id: ordA.id, expectedVersion: 3, status: "Accepted", statusNote: "Checked OK" })
  });
  assert.equal(okStatus.status, 200);
  assert.equal((await okStatus.json()).version, 4);

  const staleExtra = await fetch(`${baseUrl}/api/admin/order-extra-meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ id: ordA.id, expectedVersion: 3, govtAppNo: "MH999" })
  });
  assert.equal(staleExtra.status, 409);

  const okExtra = await fetch(`${baseUrl}/api/admin/order-extra-meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ id: ordA.id, expectedVersion: 4, govtAppNo: "MH999", expectedReadyStr: "२ दिवस" })
  });
  assert.equal(okExtra.status, 200);
  assert.equal((await okExtra.json()).version, 5);

  // 7. Config sync optimistic concurrency (/api/sync-config): two concurrent editors
  const cfgSave1 = await fetch(`${baseUrl}/api/sync-config`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ expectedVersion: 1, banner: "Shop Open Today" })
  });
  assert.equal(cfgSave1.status, 200);
  assert.equal((await cfgSave1.json()).version, 2);

  const cfgStale2 = await fetch(`${baseUrl}/api/sync-config`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ expectedVersion: 1, banner: "Holiday Tomorrow" })
  });
  assert.equal(cfgStale2.status, 409);
  const cfgConflict = await cfgStale2.json();
  assert.equal(cfgConflict.code, "VERSION_CONFLICT");
  assert.equal(cfgConflict.serverRecord.banner, "Shop Open Today");
  assert.equal(cfgConflict.yourDraft.banner, "Holiday Tomorrow");

  // 8. Admin UI includes conflict modal and expectedVersion wiring
  const admHtml = fs.readFileSync(path.join(__dirname, "../public/admin.html"), "utf8");
  assert.match(admHtml, /showVersionConflictModal/);
  assert.match(admHtml, /CFG_META_VERSION/);
  assert.match(admHtml, /VERSION_CONFLICT/);
});
