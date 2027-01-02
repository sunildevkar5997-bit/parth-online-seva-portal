"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-trace-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";
process.env.RAZORPAY_KEY_ID = "rzp_test_trace";
process.env.RAZORPAY_KEY_SECRET = "rzp_sec_trace";

describe("OpenTelemetry W3C traceparent and span propagation (HTTP -> DB -> Razorpay -> OTLP)", () => {
  let server;
  let mockRzp;
  let mockOtlp;
  let baseUrl = "";
  const rzpHeadersSeen = [];
  const otlpExports = [];

  before(async () => {
    mockRzp = http.createServer((req, res) => {
      rzpHeadersSeen.push(req.headers);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "order_tr_1", amount: 10000, currency: "INR", status: "created" }));
    });
    await new Promise((r) => mockRzp.listen(0, "127.0.0.1", r));
    process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${mockRzp.address().port}`;

    mockOtlp = http.createServer((req, res) => {
      const ch = [];
      req.on("data", (d) => ch.push(d));
      req.on("end", () => {
        try { otlpExports.push(JSON.parse(Buffer.concat(ch).toString("utf8"))); } catch {}
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      });
    });
    await new Promise((r) => mockOtlp.listen(0, "127.0.0.1", r));
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${mockOtlp.address().port}`;

    ({ server } = require("../server"));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (mockRzp) await new Promise((r) => mockRzp.close(r));
    if (mockOtlp) await new Promise((r) => mockOtlp.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("propagates incoming traceparent across HTTP, DB write, and Razorpay API, and exports OTLP spans", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const clientSpanId = "00f067aa0ba902b7";
    const tpIn = `00-${traceId}-${clientSpanId}-01`;

    const res = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ cardType: "domicile", mobile: "9812345678", clientOrderId: "tr_1" });
      const req = http.request(`${baseUrl}/api/create-razorpay-order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          traceparent: tpIn
        }
      }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, body: JSON.parse(Buffer.concat(ch).toString("utf8")) }));
      });
      req.on("error", reject);
      req.write(body);
      req.end();
    });

    assert.equal(res.status, 200);
    assert.ok(String(res.headers.traceparent || "").startsWith(`00-${traceId}-`));

    // Outbound Razorpay HTTP request received child traceparent with same traceId
    assert.equal(rzpHeadersSeen.length, 1);
    assert.ok(String(rzpHeadersSeen[0].traceparent || "").startsWith(`00-${traceId}-`));
    assert.notEqual(rzpHeadersSeen[0].traceparent, tpIn);

    // Give OTLP async POST a brief moment to arrive
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(otlpExports.length >= 1, "OTLP JSON trace must be exported");
    const spans = otlpExports[0].resourceSpans[0].scopeSpans[0].spans;
    const names = spans.map((s) => s.name);
    assert.ok(names.includes("http.server"));
    assert.ok(names.includes("razorpay.api"));
    assert.ok(names.includes("db.local.write"));

    // All spans in trace share the root traceId and link to parentSpanId
    for (const sp of spans) assert.equal(sp.traceId, traceId);
    const srvSpan = spans.find((s) => s.name === "http.server");
    const rzpSpan = spans.find((s) => s.name === "razorpay.api");
    assert.equal(rzpSpan.parentSpanId, srvSpan.spanId);

    // Admin metrics also exposes recentTraces
    const adm = await new Promise((resolve, reject) => {
      const b = JSON.stringify({ pin: "4321" });
      const rq = http.request(`${baseUrl}/api/admin/session`, { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": b.length } }, (r) => {
        const ch = []; r.on("data", (d) => ch.push(d)); r.on("end", () => resolve(JSON.parse(Buffer.concat(ch).toString("utf8"))));
      });
      rq.on("error", reject); rq.write(b); rq.end();
    });
    const met = await new Promise((resolve, reject) => {
      const rq = http.request(`${baseUrl}/api/admin/metrics`, { method: "GET", headers: { Authorization: `Bearer ${adm.accessToken}` } }, (r) => {
        const ch = []; r.on("data", (d) => ch.push(d)); r.on("end", () => resolve(JSON.parse(Buffer.concat(ch).toString("utf8"))));
      });
      rq.on("error", reject); rq.end();
    });
    assert.ok(met.recentTraces.some((t) => t.traceId === traceId));
  });
});
