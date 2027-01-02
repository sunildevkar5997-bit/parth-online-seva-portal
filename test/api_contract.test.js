"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

function checkType(val, expectedType) {
  if (expectedType === "array") return Array.isArray(val);
  if (expectedType === "object") return val !== null && typeof val === "object" && !Array.isArray(val);
  return typeof val === expectedType;
}

function validateContractShape(contractEntry, payload) {
  for (const [k, tp] of Object.entries(contractEntry.requiredFields || {})) {
    assert.ok(Object.prototype.hasOwnProperty.call(payload, k), `Contract ${contractEntry.method} ${contractEntry.path} missing field "${k}"`);
    assert.ok(checkType(payload[k], tp), `Contract ${contractEntry.method} ${contractEntry.path} field "${k}" expected ${tp}, got ${typeof payload[k]}`);
  }
  if (contractEntry.metaRequiredFields) {
    for (const [k, tp] of Object.entries(contractEntry.metaRequiredFields)) {
      assert.ok(Object.prototype.hasOwnProperty.call(payload.meta || {}, k), `Contract ${contractEntry.path} meta missing "${k}"`);
      assert.ok(checkType(payload.meta[k], tp), `Contract ${contractEntry.path} meta.${k} expected ${tp}`);
    }
  }
}

test("API contract tests ensure every frontend route exists in server.js and all JSON shapes match consumer expectations", async (t) => {
  const rootDir = path.resolve(__dirname, "..");
  const serverSrc = fs.readFileSync(path.join(rootDir, "server.js"), "utf8");
  const contract = JSON.parse(fs.readFileSync(path.join(rootDir, "contracts/api_contract.json"), "utf8"));

  // 1. Static check: every /api/... path referenced in public/ HTML & JS files exists in server.js
  const pubDir = path.join(rootDir, "public");
  const frontendPaths = new Set();
  for (const name of fs.readdirSync(pubDir)) {
    if (!/\.(html|js)$/i.test(name) || name === "jsQR.min.js") continue;
    const txt = fs.readFileSync(path.join(pubDir, name), "utf8");
    const matches = txt.match(/\/api\/[A-Za-z0-9_/-]+/g) || [];
    for (const m of matches) {
      frontendPaths.add(m.replace(/\/$/, ""));
    }
  }
  assert.ok(frontendPaths.size >= 30, "expected frontend API routes discovered");
  for (const ep of frontendPaths) {
    assert.ok(serverSrc.includes(ep), `Frontend calls "${ep}" but server.js does not handle it (breaking change!)`);
  }

  // 2. Runtime contract verification against isolated server
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-api-contract-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  const byKey = Object.fromEntries(contract.endpoints.map((e) => [`${e.method} ${e.path}`, e]));

  // GET /api/health, /api/config, /api/display, /api/bot-challenge
  for (const p of ["/api/health", "/api/config", "/api/display", "/api/bot-challenge"]) {
    const r = await fetch(`${baseUrl}${p}`);
    const c = byKey[`GET ${p}`];
    assert.equal(r.status, c.status);
    validateContractShape(c, await r.json());
  }

  // POST /api/admin/session & GET /api/admin/orders
  const admRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  });
  assert.equal(admRes.status, 200);
  const admJson = await admRes.json();
  validateContractShape(byKey["POST /api/admin/session"], admJson);

  // Create AG01 for agent login contract
  await fetch(`${baseUrl}/api/admin/agents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admJson.accessToken}` },
    body: JSON.stringify({ code: "AG01", name: "Contract Agent", pin: "1111" })
  });

  const ordListRes = await fetch(`${baseUrl}/api/admin/orders?compact=1`, {
    headers: { Authorization: `Bearer ${admJson.accessToken}` }
  });
  assert.equal(ordListRes.status, 200);
  validateContractShape(byKey["GET /api/admin/orders"], await ordListRes.json());

  // POST /api/submit-order & GET /api/track
  const proofUrl = `data:image/png;base64,${crypto.randomBytes(3600).toString("base64")}`;
  const subRes = await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientOrderId: "idem_contract_001",
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "Contract User",
      mobile: "9876543219",
      utr: "439281746919",
      payProofUrl: proofUrl,
      attachments: [{ key: "aadhaar", name: "Aadhaar.png", mime: "image/png", dataUrl: proofUrl }],
      details: { village: "Pune" }
    })
  });
  assert.equal(subRes.status, 200);
  const subJson = await subRes.json();
  validateContractShape(byKey["POST /api/submit-order"], subJson);

  const trkRes = await fetch(`${baseUrl}/api/track?q=${encodeURIComponent(subJson.token)}`);
  assert.equal(trkRes.status, 200);
  validateContractShape(byKey["GET /api/track"], await trkRes.json());

  // POST /api/agent/login
  const agRes = await fetch(`${baseUrl}/api/agent/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "AG01", pin: "1111" })
  });
  assert.equal(agRes.status, 200);
  validateContractShape(byKey["POST /api/agent/login"], await agRes.json());

  // Negative check: contract validator catches broken/missing field mutations!
  assert.throws(() => validateContractShape(byKey["POST /api/submit-order"], { ok: true, id: "x" }), /missing field "token"/);
});
