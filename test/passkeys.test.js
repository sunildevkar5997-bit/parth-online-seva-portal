"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

function makeAuthData(rpId, flagsByte, signCount) {
  const rpHash = crypto.createHash("sha256").update(rpId).digest();
  const rest = Buffer.alloc(5);
  rest[0] = flagsByte;
  rest.writeUInt32BE(signCount, 1);
  return Buffer.concat([rpHash, rest]);
}

test("passkeys work beside PIN login, verify ECDSA P-256 assertions, block cloned counters, and recover safely when phone is lost", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-passkeys-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const origin = baseUrl;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Admin logs in with existing PIN and registers a hardware Passkey (ECDSA P-256)
  const adm = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();
  assert.ok(adm.accessToken);

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spkiB64 = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const credId = "cred_" + crypto.randomBytes(8).toString("base64url");

  const regOpt = await (await fetch(`${baseUrl}/api/passkeys/register/options`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adm.accessToken}`, Origin: origin, "Content-Type": "application/json" },
    body: "{}"
  })).json();
  assert.equal(regOpt.ok, true);

  const regClientData = Buffer.from(JSON.stringify({
    type: "webauthn.create",
    challenge: regOpt.publicKey.challenge,
    origin
  }));
  const regFin = await (await fetch(`${baseUrl}/api/passkeys/register/finish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adm.accessToken}`, Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      challengeToken: regOpt.challengeToken,
      credId,
      label: "Owner Samsung Phone",
      publicKeySpki: spkiB64,
      clientDataJSON: regClientData.toString("base64url"),
      authenticatorData: makeAuthData(regOpt.publicKey.rp.id, 0x05, 1).toString("base64url"),
      signCount: 1
    })
  })).json();
  assert.equal(regFin.ok, true);
  assert.equal(regFin.recoveryCodes.length, 6, "must issue backup recovery codes when passkey is registered");

  // 2. Passkey login succeeds beside PIN login and increments signCount cleanly
  const authOpt = await (await fetch(`${baseUrl}/api/passkeys/login/options`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin" })
  })).json();
  assert.equal(authOpt.ok, true);

  const signAssertion = (chal, count) => {
    const cdBuf = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: chal, origin }));
    const authBuf = makeAuthData(authOpt.publicKey.rpId, 0x05, count);
    const msg = Buffer.concat([authBuf, crypto.createHash("sha256").update(cdBuf).digest()]);
    const sig = crypto.sign("sha256", msg, privateKey);
    return { cdBuf, authBuf, sig };
  };

  const a1 = signAssertion(authOpt.publicKey.challenge, 2);
  const loginRes = await fetch(`${baseUrl}/api/passkeys/login/finish`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      role: "admin",
      challengeToken: authOpt.challengeToken,
      credId,
      clientDataJSON: a1.cdBuf.toString("base64url"),
      authenticatorData: a1.authBuf.toString("base64url"),
      signature: a1.sig.toString("base64url")
    })
  });
  assert.equal(loginRes.status, 200);
  const loginBody = await loginRes.json();
  assert.equal(loginBody.via, "passkey");
  assert.ok(loginBody.accessToken);

  // 3. Replaying/cloning with stale signCount <= 2 is blocked!
  const authOpt2 = await (await fetch(`${baseUrl}/api/passkeys/login/options`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin" })
  })).json();
  const stale = signAssertion(authOpt2.publicKey.challenge, 2);
  const cloneRes = await fetch(`${baseUrl}/api/passkeys/login/finish`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      role: "admin",
      challengeToken: authOpt2.challengeToken,
      credId,
      clientDataJSON: stale.cdBuf.toString("base64url"),
      authenticatorData: stale.authBuf.toString("base64url"),
      signature: stale.sig.toString("base64url")
    })
  });
  assert.equal(cloneRes.status, 403);
  assert.equal((await cloneRes.json()).code, "CLONED_PASSKEY_COUNTER");

  // 4. Phone lost: single-use recovery code restores session + revokes lost passkey, and cannot be reused!
  const lostCode = regFin.recoveryCodes[0];
  const recRes = await fetch(`${baseUrl}/api/passkeys/recovery-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", recoveryCode: lostCode, revokeLostPasskeys: true })
  });
  assert.equal(recRes.status, 200);
  const recBody = await recRes.json();
  assert.equal(recBody.via, "recovery_code");
  assert.ok(recBody.accessToken);

  // Reusing same recovery code fails (single-use!) & lost passkey is revoked
  const reuseRes = await fetch(`${baseUrl}/api/passkeys/recovery-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", recoveryCode: lostCode })
  });
  assert.equal(reuseRes.status, 401);

  const listAfter = await (await fetch(`${baseUrl}/api/passkeys/list`, {
    headers: { Authorization: `Bearer ${recBody.accessToken}` }
  })).json();
  assert.equal(listAfter.passkeys.length, 0);
  assert.equal(listAfter.unusedRecoveryCodes, 5);
});
