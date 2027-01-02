"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-pwd-test-"));
const dbPath = path.join(tmpDir, "portal_db.json");

// Seed legacy plaintext agent PIN & legacy plaintext customer Track PIN
const seededOrder = {
  id: "ord_seed_1",
  token: "WEB-TEST01",
  mobile: "9900112233",
  customerName: "Test Customer",
  cardType: "income",
  cardLabel: "उत्पन्न दाखला",
  rate: 100,
  status: "Pending",
  ts: Date.now()
};
fs.writeFileSync(dbPath, JSON.stringify({
  meta: {},
  rates: {},
  orders: [seededOrder],
  agents: [{ code: "AG_OLD", name: "Legacy Agent", mobile: "9800000001", pin: "5678", commissionPct: 10 }],
  trackPins: { "9900112233": "4321" }
}), "utf8");

process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";

// Pre-compute an Argon2id SHOP_PIN_HASH dynamically after loading helper or test both via separate check
const srvMod = require("../server");
const { server, hashSecretPin, verifySecretPin } = srvMod;

let baseUrl = "";

function reqJson(method, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body != null ? JSON.stringify(body) : "";
    const req = http.request(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(raw || "{}") }); }
        catch { resolve({ status: res.statusCode, headers: res.headers, body: raw }); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

describe("Passwords & PINs (Argon2id + per-user salt + login upgrade)", () => {
  before(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("hashes with Argon2id and a unique random salt per call", () => {
    const h1 = hashSecretPin("9876");
    const h2 = hashSecretPin("9876");
    assert.ok(h1.startsWith("$argon2id$v=19$m=19456,t=2,p=1$"), `expected argon2id PHC prefix, got ${h1}`);
    assert.ok(h2.startsWith("$argon2id$v=19$m=19456,t=2,p=1$"));
    assert.notEqual(h1, h2, "same PIN must produce distinct salted hashes");
    assert.equal(verifySecretPin(h1, "9876").ok, true);
    assert.equal(verifySecretPin(h1, "9876").needsUpgrade, false);
    assert.equal(verifySecretPin(h1, "0000").ok, false);
  });

  it("creates agents with Argon2id pinHash and never exposes PIN or pinHash on GET", async () => {
    const adm = await reqJson("POST", "/api/admin/session", { pin: "4321" });
    assert.equal(adm.status, 200);
    const auth = { Authorization: `Bearer ${adm.body.accessToken}` };

    const cr = await reqJson("POST", "/api/admin/agents", {
      code: "AG_NEW",
      name: "New Agent",
      mobile: "9811112222",
      pin: "7788",
      commissionPct: 12
    }, auth);
    assert.equal(cr.status, 200);

    const ls = await reqJson("GET", "/api/admin/agents", null, auth);
    assert.equal(ls.status, 200);
    const agNew = ls.body.agents.find((a) => a.code === "AG_NEW");
    assert.ok(agNew);
    assert.equal(agNew.pinSet, true);
    assert.equal(agNew.pin, undefined);
    assert.equal(agNew.pinHash, undefined);

    const disk = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    const storedNew = disk.agents.find((a) => a.code === "AG_NEW");
    assert.equal(storedNew.pin, undefined);
    assert.ok(storedNew.pinHash.startsWith("$argon2id$"));
  });

  it("upgrades legacy plaintext agent PIN to Argon2id on next login and preserves session", async () => {
    const bad = await reqJson("POST", "/api/agent/login", { code: "AG_OLD", pin: "9999" });
    assert.equal(bad.status, 401);

    const login = await reqJson("POST", "/api/agent/login", { code: "AG_OLD", pin: "5678" });
    assert.equal(login.status, 200);
    assert.ok(login.body.accessToken);
    const setCookie = String(login.headers["set-cookie"] || "");
    assert.ok(/parth_agent_rt=/.test(setCookie));

    const disk = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    const storedOld = disk.agents.find((a) => a.code === "AG_OLD");
    assert.equal(storedOld.pin, undefined);
    assert.ok(storedOld.pinHash.startsWith("$argon2id$"), "legacy agent pin must upgrade to argon2id");

    // Verify minted token still validates against upgraded pinHash
    const orders = await reqJson("GET", "/api/agent/orders", null, {
      Authorization: `Bearer ${login.body.accessToken}`
    });
    assert.equal(orders.status, 200);
    assert.equal(orders.body.subject, "AG_OLD");

    // Verify subsequent login works with the upgraded Argon2id hash
    const login2 = await reqJson("POST", "/api/agent/login", { code: "AG_OLD", pin: "5678" });
    assert.equal(login2.status, 200);
  });

  it("upgrades legacy customer Track PIN on next /api/track verification and hashes new Track PINs", async () => {
    const denied = await reqJson("GET", "/api/track?q=9900112233&pin=0000");
    assert.equal(denied.status, 200);
    assert.equal(denied.body.pinRequired, true);
    assert.equal(denied.body.wrongPin, true);

    const okRes = await reqJson("GET", "/api/track?q=9900112233&pin=4321");
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.orders.length, 1);

    let disk = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    assert.ok(String(disk.trackPins["9900112233"]).startsWith("$argon2id$"), "legacy trackPin must upgrade");

    const upd = await reqJson("POST", "/api/track/set-pin", {
      mobile: "9900112233",
      oldPin: "4321",
      newPin: "8899",
      token: "WEB-TEST01"
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.pinEnabled, true);

    disk = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    assert.ok(String(disk.trackPins["9900112233"]).startsWith("$argon2id$"));
    assert.notEqual(disk.trackPins["9900112233"], "8899");

    const okNew = await reqJson("GET", "/api/track?q=9900112233&pin=8899");
    assert.equal(okNew.status, 200);
    assert.equal(okNew.body.orders.length, 1);
  });
});
