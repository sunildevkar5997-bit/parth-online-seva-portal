"use strict";

const http = require("http");
const os = require("os");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { getFreePort, requestJson } = require("./blue_green_deploy.js");

const PROD_HOST_RE = /parth-online-seva-portal(?:-k6r7)?\.onrender\.com/i;

function assertStagingSafeTarget({ nodeEnv = process.env.NODE_ENV, targetUrl = "" } = {}) {
  if (String(nodeEnv || "").toLowerCase() === "production") {
    throw new Error("Chaos test blocked: refusing to run when NODE_ENV=production");
  }
  const u = String(targetUrl || "").trim();
  if (u) {
    if (PROD_HOST_RE.test(u)) {
      throw new Error(`Chaos test blocked: refusing to target production URL (${u})`);
    }
    const parsed = new URL(u);
    const isLocal = /^(127\.0\.0\.1|localhost|::1)$/i.test(parsed.hostname);
    if (!isLocal && process.env.CHAOS_ALLOW_STAGING !== "1") {
      throw new Error(`Chaos test blocked: non-local staging URL (${u}) requires CHAOS_ALLOW_STAGING=1`);
    }
  }
  return { ok: true };
}

function postJson(urlStr, bodyObj, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const bodyStr = JSON.stringify(bodyObj || {});
      const req = http.request({
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: "POST",
        timeout: timeoutMs,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyStr)
        }
      }, (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = JSON.parse(text || "{}"); } catch {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json });
        });
      });
      req.on("error", (e) => resolve({ ok: false, status: 0, error: e.message }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, status: 0, error: "timeout" }); });
      req.write(bodyStr);
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e.message });
    }
  });
}

async function waitForServer(baseUrl, child) {
  for (let i = 0; i < 30; i++) {
    if (child.exitCode !== null) throw new Error(`Staging server exited early with code ${child.exitCode}`);
    const h = await requestJson(`${baseUrl}/health`, 1000);
    if (h.ok && h.json && h.json.ok) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Staging server did not become healthy in time");
}

function stopProcess(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} resolve(); }, 1500);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
    try { child.kill("SIGTERM"); } catch { clearTimeout(timer); resolve(); }
  });
}

/**
 * Runs controlled fault-injection experiments (cache failure + payment gateway failure)
 * against an isolated local staging instance to verify user-visible graceful degradation.
 */
async function runStagingChaosSuite(opts = {}) {
  assertStagingSafeTarget({
    nodeEnv: opts.nodeEnv ?? process.env.NODE_ENV ?? "staging",
    targetUrl: opts.targetUrl || "http://127.0.0.1"
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth_chaos_"));
  const serverPort = await getFreePort();
  const deadRedisPort = await getFreePort();
  const rzpMockPort = await getFreePort();
  let rzpMode = "error_503";

  const mockRzp = http.createServer((req, res) => {
    if (rzpMode === "stall") {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id: "order_mock_late" }));
        }
      }, 2500);
      return;
    }
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { code: "BAD_REQUEST_ERROR", description: "Simulated gateway outage" } }));
  });

  await new Promise((r) => mockRzp.listen(rzpMockPort, "127.0.0.1", r));

  const stagingChild = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      NODE_ENV: "staging",
      PORT: String(serverPort),
      DB_FILE: path.join(tmpDir, "db.json"),
      PITR_DIR: path.join(tmpDir, "pitr"),
      UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${deadRedisPort}`,
      UPSTASH_REDIS_REST_TOKEN: "test_upstash_chaos_token",
      RAZORPAY_API_BASE: `http://127.0.0.1:${rzpMockPort}`,
      RAZORPAY_KEY_ID: "test_rzp_key_chaos",
      RAZORPAY_KEY_SECRET: "test_rzp_secret_chaos",
      RAZORPAY_TIMEOUT_MS: "500",
      REQUEST_DEADLINE_MS: "900"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  const baseUrl = `http://127.0.0.1:${serverPort}`;
  try {
    await waitForServer(baseUrl, stagingChild);

    // Fault 1: Cache outage (dead Upstash port) -> public catalog falls back cleanly to primary DB
    const configRes = await requestJson(`${baseUrl}/api/config`);
    const healthDuringCacheFault = await requestJson(`${baseUrl}/health`);

    // Fault 2a: Payment gateway returns 503 -> bounded error JSON, no server crash
    rzpMode = "error_503";
    const cardId = configRes.json?.cards?.[0]?.id || "pan_card";
    const payOutageRes = await postJson(`${baseUrl}/api/create-razorpay-order`, {
      cardType: cardId,
      buyerMobile: "9876543210",
      clientOrderId: `chaos_503_${Date.now()}`
    });

    // Fault 2b: Payment gateway hangs past request deadline -> clean 504 timeout JSON
    rzpMode = "stall";
    const payTimeoutRes = await postJson(`${baseUrl}/api/create-razorpay-order`, {
      cardType: cardId,
      buyerMobile: "9876543210",
      clientOrderId: `chaos_stall_${Date.now()}`
    });

    // Verify Cash/Counter fallback order submission and /health stay operational during gateway outage
    const healthAfter = await requestJson(`${baseUrl}/health`);
    const dummyProofBytes = require("crypto").randomBytes(3600);
    const dummyProofDataUrl = `data:image/png;base64,${dummyProofBytes.toString("base64")}`;
    const manualFallbackOrder = await postJson(`${baseUrl}/api/submit-order`, {
      cardType: "scan_print",
      customerName: "Chaos Staging Customer",
      mobile: "9876543210",
      payMethod: "cash_counter",
      requestMode: "no_pdf",
      dataUrl: dummyProofDataUrl,
      details: { printSpec: { pages: 1, copies: 1, color: "bw" } },
      _formLoadedAt: Date.now() - 2000
    });

    return {
      ok: !!(configRes.ok && healthDuringCacheFault.ok && healthAfter.ok && payOutageRes.json?.ok === false && payTimeoutRes.json?.ok === false && manualFallbackOrder.ok),
      environment: "staging",
      scenarios: {
        cacheOutageFallback: {
          ok: configRes.ok && Array.isArray(configRes.json?.cards) && configRes.json.cards.length > 0,
          status: configRes.status,
          cardsCount: configRes.json?.cards?.length || 0,
          userExperience: "Catalog loads normally from primary state when Upstash Redis is offline"
        },
        paymentGateway503: {
          ok: payOutageRes.status >= 500 && payOutageRes.json?.ok === false && typeof payOutageRes.json?.error === "string",
          status: payOutageRes.status,
          errorMessage: payOutageRes.json?.error || "",
          userExperience: "Online checkout stops cleanly with retry guidance instead of crashing"
        },
        paymentGatewayTimeout: {
          ok: payTimeoutRes.status === 504 && payTimeoutRes.json?.ok === false,
          status: payTimeoutRes.status,
          errorMessage: payTimeoutRes.json?.error || "",
          userExperience: "Stalled Razorpay call aborts inside bounded deadline with clear 504 message"
        },
        manualFallbackCheckout: {
          ok: manualFallbackOrder.ok && !!manualFallbackOrder.json?.token,
          status: manualFallbackOrder.status,
          token: manualFallbackOrder.json?.token || "",
          userExperience: "Customers can still place Cash/Counter orders while online payment gateway is down"
        }
      },
      serverSurvivedAllFaults: stagingChild.exitCode === null && !!healthAfter.ok
    };
  } finally {
    await stopProcess(stagingChild);
    await new Promise((r) => mockRzp.close(() => r()));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

if (require.main === module) {
  runStagingChaosSuite().then((report) => {
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exit(1);
  }).catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err?.message || "chaos error" }));
    process.exit(1);
  });
}

module.exports = {
  assertStagingSafeTarget,
  runStagingChaosSuite
};
