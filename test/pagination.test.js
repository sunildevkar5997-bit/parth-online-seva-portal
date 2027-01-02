"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-pg-test-"));
const agents = Array.from({ length: 6 }, (_, i) => ({
  code: `AG_${i + 1}`,
  name: `Agent ${i + 1}`,
  mobile: `980000000${i}`,
  pin: "1234",
  commissionPct: 10
}));
const leads = Array.from({ length: 7 }, (_, i) => ({
  id: `lead_${i + 1}`,
  name: `Lead ${i + 1}`,
  mobile: `970000000${i}`,
  service: "PAN Card",
  ts: Date.now() - i * 1000
}));
fs.writeFileSync(path.join(tmpDir, "portal_db.json"), JSON.stringify({
  meta: {},
  rates: {},
  agents,
  leads,
  orders: Array.from({ length: 5 }, (_, i) => ({
    id: `ord_${i + 1}`,
    token: `WEB-PG0${i + 1}`,
    agentCode: "AG_1",
    mobile: "9900000001",
    customerName: `Cust ${i + 1}`,
    rate: 100,
    status: "Pending",
    ts: Date.now() - i * 1000
  }))
}), "utf8");

process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";

const { server } = require("../server");

function reqJson(baseUrl, method, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body != null ? JSON.stringify(body) : "";
    const req = http.request(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
        ...headers
      }
    }, (res) => {
      const ch = [];
      res.on("data", (d) => ch.push(d));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(ch).toString("utf8") || "{}") }));
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

describe("Server-side pagination & max page size enforcement on list APIs", () => {
  let baseUrl = "";
  let admAuth = {};
  let agAuth = {};

  before(async () => {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const adm = await reqJson(baseUrl, "POST", "/api/admin/session", { pin: "4321" });
    admAuth = { Authorization: `Bearer ${adm.body.accessToken}` };
    const ag = await reqJson(baseUrl, "POST", "/api/agent/login", { code: "AG_1", pin: "1234" });
    agAuth = { Authorization: `Bearer ${ag.body.accessToken}` };
  });

  after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("paginates /api/admin/agents, /api/admin/leads, /api/admin/jobs, /api/admin/upi-receipts & /api/pending-orders and caps oversized limits", async () => {
    const agPage = await reqJson(baseUrl, "GET", "/api/admin/agents?offset=2&limit=2", null, admAuth);
    assert.equal(agPage.status, 200);
    assert.equal(agPage.body.agents.length, 2);
    assert.equal(agPage.body.totalCount, 6);
    assert.equal(agPage.body.offset, 2);
    assert.equal(agPage.body.limit, 2);
    assert.equal(agPage.body.hasMore, true);
    assert.equal(agPage.body.nextOffset, 4);

    const leadCap = await reqJson(baseUrl, "GET", "/api/admin/leads?limit=999999", null, admAuth);
    assert.equal(leadCap.status, 200);
    assert.equal(leadCap.body.limit, 100);
    assert.equal(leadCap.body.totalCount, 7);

    const jobsCap = await reqJson(baseUrl, "GET", "/api/admin/jobs?limit=9999", null, admAuth);
    assert.equal(jobsCap.status, 200);
    assert.equal(jobsCap.body.limit, 50);

    const rxPage = await reqJson(baseUrl, "GET", "/api/admin/upi-receipts?limit=9999", null, admAuth);
    assert.equal(rxPage.status, 200);
    assert.equal(rxPage.body.limit, 100);

    const pendPage = await reqJson(baseUrl, "GET", "/api/pending-orders?offset=1&limit=2", null, admAuth);
    assert.equal(pendPage.status, 200);
    assert.equal(pendPage.body.orders.length, 2);
    assert.equal(pendPage.body.hasMore, true);
  });

  it("paginates /api/agent/orders and caps limit at 60", async () => {
    const p1 = await reqJson(baseUrl, "GET", "/api/agent/orders?offset=0&limit=2", null, agAuth);
    assert.equal(p1.status, 200);
    assert.equal(p1.body.orders.length, 2);
    assert.equal(p1.body.totalCount, 5);
    assert.equal(p1.body.hasMore, true);

    const pCap = await reqJson(baseUrl, "GET", "/api/agent/orders?limit=9999", null, agAuth);
    assert.equal(pCap.status, 200);
    assert.equal(pCap.body.limit, 60);
  });
});
