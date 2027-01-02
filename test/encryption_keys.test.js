"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

test("encryption keys rotate on schedule and still decrypt older records while migrating lazily to the new active key", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-enc-keys-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server, encryptSensitiveValue, decryptSensitiveValue, getEncryptionKeyStatus } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Encrypt under initial key k1
  const s1 = encryptSensitiveValue("data:image/png;base64,SENSITIVE_DOC_V1");
  assert.match(s1, /^enc:v1:k1:/);

  // 2. Submit order so document goes into encrypted DB.vault under k1 (before rotation)
  const proofUrl = `data:image/png;base64,${crypto.randomBytes(3600).toString("base64")}`;
  const ordRes = await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientOrderId: "idem_enc_001",
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "Kiran More",
      mobile: "9876543212",
      utr: "439281746111",
      payProofUrl: proofUrl,
      attachments: [{ key: "aadhaar", name: "Aadhaar.png", mime: "image/png", dataUrl: proofUrl }],
      details: { village: "Satara" }
    })
  });
  assert.equal(ordRes.status, 200);
  const ordBody = await ordRes.json();

  // Verify stored DB file does NOT contain raw plaintext vault base64!
  const diskJson = fs.readFileSync(path.join(tmpDir, "portal_db.json"), "utf8");
  const diskDb = JSON.parse(diskJson);
  assert.ok(diskDb.vault["9876543212"][0].dataUrl.startsWith("enc:v1:k1:"));
  assert.equal(diskDb.vault["9876543212"][0].dataUrl.includes(proofUrl), false);

  // 3. Scheduled rotation (90-day boundary crossed) -> new writes use k2, old k1 record STILL decrypts!
  const after91Days = Date.now() + 91 * 86400000;
  const stAfterSchedule = getEncryptionKeyStatus(after91Days);
  assert.equal(stAfterSchedule.activeKid, "k2");
  assert.equal(stAfterSchedule.keys.find((x) => x.kid === "k1")?.status, "retired");

  // New data encrypts under k2 while k1 payload still decrypts cleanly and flags needsReencrypt=true
  const s2 = encryptSensitiveValue("NEW_SECRET", { now: after91Days });
  assert.match(s2, /^enc:v1:k2:/);
  const decOld = decryptSensitiveValue(s1, { now: after91Days });
  assert.equal(decOld.plaintext, "data:image/png;base64,SENSITIVE_DOC_V1");
  assert.equal(decOld.kid, "k1");
  assert.equal(decOld.needsReencrypt, true);

  // 4. Customer fetches vault while rotated to k2 (or after manual k3 rotation via Admin API): still readable and upgrades!
  const adm = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();
  const rotRes = await fetch(`${baseUrl}/api/admin/rotate-encryption-key`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adm.accessToken}` }
  });
  assert.equal(rotRes.status, 200);
  const rotBody = await rotRes.json();
  assert.equal(rotBody.activeKid, "k3");
  assert.equal(rotBody.keys.length >= 3, true);
  assert.equal(rotBody.keys.some((k) => "keyB64" in k), false, "status endpoint must never expose key bytes");

  // Reading vault encrypted under k1 works seamlessly under k3 and lazily re-encrypts disk record to k3!
  const vltRes = await fetch(`${baseUrl}/api/vault?mobile=9876543212&token=${encodeURIComponent(ordBody.token)}`);
  assert.equal(vltRes.status, 200);
  const vltJson = await vltRes.json();
  assert.equal(vltJson.docs.length, 1);
  assert.equal(vltJson.docs[0].dataUrl, proofUrl);

  const diskDbAfter = JSON.parse(fs.readFileSync(path.join(tmpDir, "portal_db.json"), "utf8"));
  assert.ok(diskDbAfter.vault["9876543212"][0].dataUrl.startsWith("enc:v1:k3:"));
});
