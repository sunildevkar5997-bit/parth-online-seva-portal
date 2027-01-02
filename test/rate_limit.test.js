"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-rl-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";
process.env.RATE_LIMIT_WINDOW_MS = "15000";
process.env.RATE_LIMIT_AUTH_MAX = "3";
process.env.RATE_LIMIT_WRITE_MAX = "4";
process.env.RATE_LIMIT_API_MAX = "5";

const { server } = require("../server");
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

describe("Rate limiting (per-IP, per-user, strict auth/write, 429 + Retry-After)", () => {
  before(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("enforces strict rate limit on login attempts with 429 and numeric Retry-After", async () => {
    const ip = "203.0.113.10";
    for (let i = 0; i < 3; i++) {
      const r = await reqJson("POST", "/api/admin/session", { pin: "0000" }, { "X-Forwarded-For": ip });
      assert.equal(r.status, 401);
    }
    const blocked = await reqJson("POST", "/api/admin/session", { pin: "4321" }, { "X-Forwarded-For": ip });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, "RATE_LIMITED");
    const ra = Number(blocked.headers["retry-after"]);
    assert.ok(Number.isFinite(ra) && ra >= 1, `expected numeric Retry-After >= 1, got ${blocked.headers["retry-after"]}`);
  });

  it("enforces stricter rate limit on public write endpoints per IP", async () => {
    const ip = "203.0.113.11";
    for (let i = 0; i < 4; i++) {
      const r = await reqJson("POST", "/api/feedback", { stars: 5, customerName: "Test", comment: "Good" }, { "X-Forwarded-For": ip });
      assert.equal(r.status, 200);
    }
    const blocked = await reqJson("POST", "/api/feedback", { stars: 5, customerName: "Test", comment: "Spam" }, { "X-Forwarded-For": ip });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers["retry-after"]) >= 1);
  });

  it("enforces per-user rate limit across changing IPs while keeping /health exempt", async () => {
    const adm = await reqJson("POST", "/api/admin/session", { pin: "4321" }, { "X-Forwarded-For": "203.0.113.20" });
    assert.equal(adm.status, 200);
    const tok = adm.body.accessToken;

    // 5 allowed API requests from 5 different spoofed X-Forwarded-For IPs share the same user bucket
    for (let i = 0; i < 5; i++) {
      const r = await reqJson("GET", "/api/admin/leads", null, {
        Authorization: `Bearer ${tok}`,
        "X-Forwarded-For": `198.51.100.${10 + i}`
      });
      assert.equal(r.status, 200);
    }
    const blocked = await reqJson("GET", "/api/admin/leads", null, {
      Authorization: `Bearer ${tok}`,
      "X-Forwarded-For": "198.51.100.99"
    });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers["retry-after"]) >= 1);

    const h = await reqJson("GET", "/health", null, { "X-Forwarded-For": "198.51.100.99" });
    assert.equal(h.status, 200);
  });
});
