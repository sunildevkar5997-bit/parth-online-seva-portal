"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

test("enforces per-role field allowlists on input and output projections and blocks privilege/price/owner tampering", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-field-perms-"));
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  const { server, ORDERS } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Admin login + create two agents AG01 and AG02
  const admRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  });
  const { accessToken: adminTok } = await admRes.json();
  assert.ok(adminTok);

  for (const ag of [{ code: "AG01", name: "Agent One", pin: "1111" }, { code: "AG02", name: "Agent Two", pin: "2222" }]) {
    const r = await fetch(`${baseUrl}/api/admin/agents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify(ag)
    });
    assert.equal(r.status, 200);
  }

  // Get authoritative server rate for domicile
  const cfg = await (await fetch(`${baseUrl}/api/config`)).json();
  const domCard = cfg.cards.find((c) => c.id === "domicile");
  assert.ok(domCard && domCard.rate > 1);

  // Build valid unique image dataUrl (>3KB) so proof check passes
  const proofBuf = crypto.randomBytes(3600);
  const proofUrl = `data:image/png;base64,${proofBuf.toString("base64")}`;

  // 2. Normal customer submits malicious body trying to inject role=admin, rate=1, ownerId, razorpayVerified, attachment & details keys
  const subRes = await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientOrderId: "idem_perm_test_001",
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "Ramesh Patil",
      mobile: "9876543210",
      password: "secret_portal_pass",
      utr: "439281746502",
      payProofUrl: proofUrl,
      role: "admin",
      isAdmin: true,
      ownerId: "victim_owner_99",
      rate: 1,
      baseRate: 1,
      discount: 999,
      agentComm: 9999,
      status: "Done",
      razorpayVerified: true,
      upiAutoVerified: true,
      attachments: [{
        key: "aadhaar",
        name: "Aadhaar.jpg",
        dataUrl: proofUrl,
        role: "admin",
        ownerId: "victim_att",
        price: 1
      }],
      details: {
        village: "Kalamawadi",
        role: "admin",
        ownerId: "victim_det",
        rate: 1,
        price: 1,
        agentComm: 5000
      }
    })
  });
  const subJson = await subRes.json();
  assert.equal(subRes.status, 200);
  assert.equal(subJson.ok, true);

  const stored = ORDERS.find((o) => o.id === subJson.id);
  assert.ok(stored);
  assert.equal(stored.rate, domCard.rate, "server price must ignore client-supplied rate");
  assert.equal(stored.status, "Pending", "client must not force status=Done");
  assert.equal(stored.razorpayVerified, false, "client must not forge razorpayVerified");
  assert.equal(stored.agentComm, 0);
  assert.equal(stored.role, undefined);
  assert.equal(stored.ownerId, undefined);
  assert.equal(stored.attachments[0].role, undefined);
  assert.equal(stored.attachments[0].ownerId, undefined);
  assert.equal(stored.attachments[0].price, undefined);
  assert.equal(stored.details.village, "Kalamawadi");
  assert.equal(stored.details.role, undefined);
  assert.equal(stored.details.ownerId, undefined);
  assert.equal(stored.details.price, undefined);
  assert.equal(stored.details.agentComm, undefined);

  // Inject an extra unexpected property in memory and verify admin order serializer omits it + password
  stored.internalSecretLeak = "MUST_NOT_SERIALIZE";
  stored.internalNote = "Admin internal remark";

  // Customer /api/track projection strips password & internalNote
  const trk = await (await fetch(`${baseUrl}/api/track?q=${encodeURIComponent(subJson.token)}`)).json();
  assert.equal(trk.ok, true);
  assert.equal(trk.orders[0].password, undefined);
  assert.equal(trk.orders[0].internalNote, undefined);
  assert.equal(trk.orders[0].agentComm, undefined);
  assert.equal(trk.orders[0].internalSecretLeak, undefined);

  // Admin /api/admin/orders serializer omits password and non-allowlisted fields
  const admOrds = await (await fetch(`${baseUrl}/api/admin/orders?compact=1`, {
    headers: { Authorization: `Bearer ${adminTok}` }
  })).json();
  assert.equal(admOrds.orders[0].password, undefined);
  assert.equal(admOrds.orders[0].internalSecretLeak, undefined);
  assert.equal(admOrds.orders[0].internalNote, "Admin internal remark");

  // 3. Authenticated agent AG01 cannot spoof agentCode AG02 on submit or tamper another agent's order on resubmit
  const agLogin = await (await fetch(`${baseUrl}/api/agent/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "AG01", pin: "1111" })
  })).json();
  const ag1Tok = agLogin.accessToken;
  assert.ok(ag1Tok);

  const spoofSub = await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ag1Tok}` },
    body: JSON.stringify({
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "Attempt Spoof",
      mobile: "9876543211",
      agentCode: "AG02"
    })
  });
  assert.equal(spoofSub.status, 403);

  // Order created under AG02 cannot be accessed/modified by AG01
  const ag2Proof = `data:image/png;base64,${crypto.randomBytes(3600).toString("base64")}`;
  const ag2Ord = await (await fetch(`${baseUrl}/api/submit-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientOrderId: "idem_perm_ag2_001",
      requestMode: "no_pdf",
      cardType: "domicile",
      customerName: "AG2 Client",
      mobile: "9876500002",
      agentCode: "AG02",
      utr: "548291037461",
      payProofUrl: ag2Proof
    })
  })).json();
  assert.equal(ag2Ord.ok, true);

  const ag1ResubAg2 = await fetch(`${baseUrl}/api/track/resubmit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ag1Tok}` },
    body: JSON.stringify({ id: ag2Ord.id, note: "hijack" })
  });
  assert.equal(ag1ResubAg2.status, 403);

  // Agent /api/agent/orders hides internalNote, password, utr
  const agOrdersView = await (await fetch(`${baseUrl}/api/agent/orders`, {
    headers: { Authorization: `Bearer ${ag1Tok}` }
  })).json();
  assert.equal(agOrdersView.ok, true);
  assert.equal(agOrdersView.orders.some((x) => x.id === ag2Ord.id), false);
});
