"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const crypto = require("node:crypto");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-integ-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";
process.env.RAZORPAY_KEY_ID = "rzp_test_local123";
process.env.RAZORPAY_KEY_SECRET = "rzp_secret_test_abc";
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_xyz";

let mockRzpSrv;
let mockRzpPort = 0;

function reqRaw(urlStr, method, bodyBuf, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(urlStr, {
      method,
      headers: {
        ...(bodyBuf ? { "Content-Length": bodyBuf.length } : {}),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, buf, text, json });
      });
    });
    req.on("error", reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function reqJson(baseUrl, method, pathname, body, headers = {}) {
  const buf = body != null ? Buffer.from(JSON.stringify(body), "utf8") : null;
  return reqRaw(`${baseUrl}${pathname}`, method, buf, {
    ...(buf ? { "Content-Type": "application/json" } : {}),
    ...headers
  });
}

describe("End-to-end integration: auth, agent signup/RBAC, order flow, Razorpay & webhook", () => {
  let server;
  let baseUrl = "";

  before(async () => {
    mockRzpSrv = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (d) => chunks.push(d));
      req.on("end", () => {
        const bodyStr = Buffer.concat(chunks).toString("utf8");
        let parsed = {};
        try { parsed = JSON.parse(bodyStr || "{}"); } catch {}
        if (req.method === "POST" && req.url === "/v1/orders") {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ id: "order_mock_101", amount: parsed.amount, currency: "INR", status: "created" }));
        }
        if (req.method === "GET" && req.url.startsWith("/v1/payments/pay_mock_101")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ id: "pay_mock_101", order_id: "order_mock_101", amount: 10000, currency: "INR", status: "captured" }));
        }
        if (req.method === "GET" && req.url === "/v1/orders/order_mock_101") {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ id: "order_mock_101", amount: 10000, currency: "INR", status: "paid" }));
        }
        if (req.method === "GET" && req.url === "/v1/orders/order_mock_101/payments") {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ items: [{ id: "pay_mock_101", order_id: "order_mock_101", amount: 10000, currency: "INR", status: "captured" }] }));
        }
        res.writeHead(404);
        res.end("{}");
      });
    });
    await new Promise((r) => mockRzpSrv.listen(0, "127.0.0.1", r));
    mockRzpPort = mockRzpSrv.address().port;
    process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${mockRzpPort}`;

    ({ server } = require("../server"));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (mockRzpSrv) await new Promise((r) => mockRzpSrv.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("completes admin login, refresh rotation, logout revocation, agent signup & RBAC", async () => {
    // 1. Admin login
    const adm = await reqJson(baseUrl, "POST", "/api/admin/session", { pin: "4321" });
    assert.equal(adm.status, 200);
    const admTok = adm.json.accessToken;
    const rawCookie = String(adm.headers["set-cookie"] || "");
    assert.ok(rawCookie.includes("HttpOnly"));
    assert.ok(rawCookie.includes("SameSite=Strict"));
    const cookiePair = rawCookie.split(";")[0];

    // 2. Refresh rotation issues new cookie and invalidates reused old cookie
    const ref1 = await reqJson(baseUrl, "POST", "/api/admin/session/refresh", {}, { Cookie: cookiePair });
    assert.equal(ref1.status, 200);
    assert.ok(ref1.json.accessToken);
    const rotatedCookie = String(ref1.headers["set-cookie"] || "").split(";")[0];
    assert.notEqual(rotatedCookie, cookiePair);

    const replayOld = await reqJson(baseUrl, "POST", "/api/admin/session/refresh", {}, { Cookie: cookiePair });
    assert.equal(replayOld.status, 401);

    // 3. Re-login cleanly, create agent, verify agent RBAC blocks admin endpoints
    const adm2 = await reqJson(baseUrl, "POST", "/api/admin/session", { pin: "4321" });
    const adm2Tok = adm2.json.accessToken;
    const adm2Cookie = String(adm2.headers["set-cookie"] || "").split(";")[0];

    const addAg = await reqJson(baseUrl, "POST", "/api/admin/agents", {
      code: "AG_INT",
      name: "Integration Agent",
      mobile: "9700001111",
      pin: "2580",
      commissionPct: 10
    }, { Authorization: `Bearer ${adm2Tok}` });
    assert.equal(addAg.status, 200);

    const agLogin = await reqJson(baseUrl, "POST", "/api/agent/login", { code: "AG_INT", pin: "2580" });
    assert.equal(agLogin.status, 200);
    const agTok = agLogin.json.accessToken;

    const forbidden = await reqJson(baseUrl, "GET", "/api/admin/orders", null, { Authorization: `Bearer ${agTok}` });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json.code, "FORBIDDEN");

    // 4. Logout revokes cookie
    const out = await reqJson(baseUrl, "POST", "/api/admin/logout", {}, { Cookie: adm2Cookie });
    assert.equal(out.status, 200);
    const afterOut = await reqJson(baseUrl, "POST", "/api/admin/session/refresh", {}, { Cookie: adm2Cookie });
    assert.equal(afterOut.status, 401);
  });

  it("handles catalog -> Razorpay checkout idempotency -> order submit -> webhook dedupe -> fulfill -> signed PDF download", async () => {
    const cfg = await reqJson(baseUrl, "GET", "/api/config");
    assert.equal(cfg.status, 200);
    assert.equal(cfg.json.razorpayEnabled, true);
    const dom = cfg.json.cards.find((c) => c.id === "domicile");
    assert.ok(dom && dom.rate === 100);

    // 1. Checkout with stable clientOrderId + conflict guard
    const clientOrderId = "idem_integ_dom_1";
    const co1 = await reqJson(baseUrl, "POST", "/api/create-razorpay-order", {
      cardType: "domicile",
      mobile: "9822001122",
      clientOrderId
    });
    assert.equal(co1.status, 200);
    assert.equal(co1.json.orderId, "order_mock_101");
    assert.equal(co1.json.amount, 10000);

    const coConflict = await reqJson(baseUrl, "POST", "/api/create-razorpay-order", {
      cardType: "caste",
      mobile: "9822001122",
      clientOrderId
    });
    assert.equal(coConflict.status, 422);

    // 2. Submit order with valid Razorpay HMAC signature + 1px PNG attachment
    const sig = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update("order_mock_101|pay_mock_101")
      .digest("hex");
    const tinyPdf = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");

    const subRes = await reqJson(baseUrl, "POST", "/api/submit-order", {
      clientOrderId,
      cardType: "domicile",
      requestMode: "no_pdf",
      customerName: "Ramesh Patil",
      mobile: "9822001122",
      agentCode: "AG_INT",
      details: { aadhaarNo: "123456789012", address: "Pune" },
      attachments: [{ name: "aadhaar.pdf", mime: "application/pdf", dataUrl: tinyPdf }],
      razorpayOrderId: "order_mock_101",
      razorpayPaymentId: "pay_mock_101",
      razorpaySignature: sig
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.json.ok, true);
    assert.equal(subRes.json.paymentStatus, "captured");
    const tok = subRes.json.token;
    const ordId = subRes.json.id;

    // Duplicate submission with same clientOrderId blocked as idempotent replay
    const dupSub = await reqJson(baseUrl, "POST", "/api/submit-order", {
      clientOrderId,
      cardType: "domicile",
      requestMode: "no_pdf",
      customerName: "Ramesh Patil",
      mobile: "9822001122"
    });
    assert.equal(dupSub.status, 409);
    assert.equal(dupSub.json.duplicate, true);

    // 3. Razorpay Webhook HMAC check + deduplication
    const whPayload = Buffer.from(JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_mock_101", order_id: "order_mock_101", amount: 10000, currency: "INR", status: "captured" } } }
    }), "utf8");
    const whSig = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(whPayload).digest("hex");

    const badWh = await reqRaw(`${baseUrl}/api/razorpay-webhook`, "POST", whPayload, {
      "Content-Type": "application/json",
      "X-Razorpay-Signature": "deadbeef",
      "X-Razorpay-Event-Id": "evt_1"
    });
    assert.equal(badWh.status, 403);

    const wh1 = await reqRaw(`${baseUrl}/api/razorpay-webhook`, "POST", whPayload, {
      "Content-Type": "application/json",
      "X-Razorpay-Signature": whSig,
      "X-Razorpay-Event-Id": "evt_1"
    });
    assert.equal(wh1.status, 200);

    const whDup = await reqRaw(`${baseUrl}/api/razorpay-webhook`, "POST", whPayload, {
      "Content-Type": "application/json",
      "X-Razorpay-Signature": whSig,
      "X-Razorpay-Event-Id": "evt_1"
    });
    assert.equal(whDup.status, 200);
    assert.equal(whDup.json.duplicateEvent, true);

    // 4. Customer Track masks Aadhaar
    const trk = await reqJson(baseUrl, "GET", `/api/track?q=${encodeURIComponent(tok)}`);
    assert.equal(trk.status, 200);
    assert.equal(trk.json.orders.length, 1);
    assert.equal(trk.json.orders[0].details.aadhaarNo, "XXXX-XXXX-9012");

    // 5. Admin fulfills order with final PDF -> Customer gets signed media URL & downloads it
    const adm = await reqJson(baseUrl, "POST", "/api/admin/session", { pin: "4321" });
    const ful = await reqJson(baseUrl, "POST", "/api/admin/fulfill", {
      id: ordId,
      dataUrl: tinyPdf,
      fileName: "domicile_final.pdf",
      mime: "application/pdf",
      note: "Ready!"
    }, { Authorization: `Bearer ${adm.json.accessToken}` });
    assert.equal(ful.status, 200);

    const trk2 = await reqJson(baseUrl, "GET", `/api/track?q=${encodeURIComponent(tok)}`);
    const signedUrl = trk2.json.orders[0].mediaUrls.ready;
    assert.ok(signedUrl && signedUrl.includes("sig="));

    const dlOk = await reqRaw(`${baseUrl}${signedUrl}`, "GET", null);
    assert.equal(dlOk.status, 200);
    assert.ok(dlOk.text.startsWith("%PDF-1.4"));

    const dlTampered = await reqRaw(`${baseUrl}${signedUrl}x`, "GET", null);
    assert.equal(dlTampered.status, 403);
  });
});
