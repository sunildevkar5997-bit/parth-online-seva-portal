"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-log-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";

const { server, setLogSink, logStructured } = require("../server");

function reqHttp(baseUrl, method, pathname, body, headers = {}) {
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
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(ch).toString("utf8") }));
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

describe("Structured JSON logs with requestId and secret/PII redaction", () => {
  let baseUrl = "";
  const lines = [];

  before(async () => {
    setLogSink((_rec, rawLine) => lines.push(rawLine));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    setLogSink(null);
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("emits one JSON line per HTTP request with requestId and excludes query/secrets/PII", async () => {
    lines.length = 0;
    const adm = await reqHttp(baseUrl, "POST", "/api/admin/session", { pin: "4321" }, { "X-Request-Id": "req_custom_99" });
    assert.equal(adm.status, 200);
    const tok = JSON.parse(adm.body).accessToken;

    await reqHttp(baseUrl, "GET", "/api/track?q=9876543210&pin=4321", null);
    await reqHttp(baseUrl, "GET", "/api/admin/orders", null, { Authorization: `Bearer ${tok}` });

    assert.ok(lines.length >= 3);
    for (const raw of lines) {
      assert.equal(raw.includes("\n"), false, "must be a single JSON line");
      const parsed = JSON.parse(raw);
      assert.ok(parsed.ts);
      assert.ok(parsed.event === "http.request");
      assert.ok(parsed.requestId);
      assert.equal(typeof parsed.durationMs, "number");
      assert.equal(raw.includes("4321"), false, "must never log PIN");
      assert.equal(raw.includes("9876543210"), false, "must never log mobile/query");
      assert.equal(raw.includes(tok), false, "must never log bearer access token");
    }
    const first = JSON.parse(lines[0]);
    assert.equal(first.requestId, "req_custom_99");
    assert.equal(first.path, "/api/admin/session");
  });

  it("redacts sensitive fields in event logs", () => {
    const rec = logStructured("info", "test.redact", {
      token: "tok_secret_123",
      aadhaarNo: "123456789012",
      customerMobile: "9876543210",
      note: "Bearer abc.def.ghi and https://u:pass@example.com/hook?pin=9999"
    });
    const txt = JSON.stringify(rec);
    assert.equal(txt.includes("tok_secret_123"), false);
    assert.equal(txt.includes("123456789012"), false);
    assert.equal(txt.includes("9876543210"), false);
    assert.equal(txt.includes("abc.def.ghi"), false);
    assert.equal(txt.includes("9999"), false);
    assert.equal(rec.token, "[redacted]");
    assert.equal(rec.aadhaarNo, "[redacted]");
    assert.equal(rec.customerMobile, "[redacted]");
  });
});
