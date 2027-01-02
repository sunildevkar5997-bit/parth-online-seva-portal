"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-p95-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";
process.env.P95_ALERT_THRESHOLD_MS = "500";
process.env.P95_SUSTAIN_MS = "300000";
process.env.P95_WINDOW_MS = "600000";
process.env.P95_MIN_SAMPLES = "3";
process.env.P95_NOTIFY_OWNER = "0";

const { server, setLogSink, recordRouteLatency, getRouteLatencySummary } = require("../server");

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

describe("Per-route p95 latency tracking and 5-minute sustained alert", () => {
  let baseUrl = "";
  const alerts = [];

  before(async () => {
    setLogSink((rec) => {
      if (rec && rec.event === "perf.p95_sustained_high") alerts.push(rec);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    setLogSink(null);
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("measures per-route p95 via /api/admin/metrics and alerts only after p95 stays high for 5 minutes", () => {
    const t0 = Date.now() - 360000;
    // Brief high latency (< 5 min) should NOT alert
    recordRouteLatency("GET /api/config", 900, t0);
    recordRouteLatency("GET /api/config", 950, t0 + 1000);
    const rEarly = recordRouteLatency("GET /api/config", 980, t0 + 60000);
    assert.equal(rEarly.alerted, false);
    assert.equal(alerts.length, 0);

    // Drop back below threshold resets highSinceTs
    const rDrop = recordRouteLatency("GET /api/config", 40, t0 + 90000);
    for (let i = 0; i < 18; i++) recordRouteLatency("GET /api/config", 35, t0 + 91000 + i * 10);
    assert.ok(rDrop.alerted === false);
    assert.equal(alerts.length, 0);

    // Now simulate sustained high p95 on /api/submit-order for >= 5 minutes (300,000 ms)
    const s0 = Date.now() - 310000;
    recordRouteLatency("POST /api/submit-order", 1100, s0);
    recordRouteLatency("POST /api/submit-order", 1200, s0 + 1000);
    recordRouteLatency("POST /api/submit-order", 1250, s0 + 2000);
    const rMid = recordRouteLatency("POST /api/submit-order", 1300, s0 + 120000);
    assert.equal(rMid.alerted, false);

    const rSustained = recordRouteLatency("POST /api/submit-order", 1400, s0 + 305000);
    assert.equal(rSustained.alerted, true);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].route, "POST /api/submit-order");
    assert.ok(alerts[0].p95Ms > 500);

    const summary = getRouteLatencySummary(s0 + 305000);
    const row = summary.routes.find((r) => r.route === "POST /api/submit-order");
    assert.ok(row && row.p95Ms === 1400 && row.sustainedHighMs >= 300000);
  });

  it("exposes protected /api/admin/metrics endpoint after real HTTP traffic", async () => {
    const unauth = await reqJson(baseUrl, "GET", "/api/admin/metrics");
    assert.equal(unauth.status, 401);

    const adm = await reqJson(baseUrl, "POST", "/api/admin/session", { pin: "4321" });
    assert.equal(adm.status, 200);
    await reqJson(baseUrl, "GET", "/api/config");

    const met = await reqJson(baseUrl, "GET", "/api/admin/metrics", null, {
      Authorization: `Bearer ${adm.body.accessToken}`
    });
    assert.equal(met.status, 200);
    assert.ok(Array.isArray(met.body.routes));
    assert.ok(met.body.routes.some((r) => r.route === "GET /api/config"));
  });
});
