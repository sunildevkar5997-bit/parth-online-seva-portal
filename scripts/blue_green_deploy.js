"use strict";

const http = require("http");
const net = require("net");
const { spawn } = require("child_process");
const path = require("path");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on("error", reject);
  });
}

function requestJson(urlStr, timeoutMs = 2500) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const req = http.request({
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: "GET",
        timeout: timeoutMs
      }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = JSON.parse(text || "{}"); } catch {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json });
        });
      });
      req.on("error", (e) => resolve({ ok: false, status: 0, error: e.message }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, status: 0, error: "timeout" }); });
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e.message });
    }
  });
}

async function probeSlotHealth(slotUrl, opts = {}) {
  const attempts = Math.max(1, Number(opts.attempts) || 25);
  const retryMs = Math.max(25, Number(opts.retryMs) || 120);
  const base = String(slotUrl).replace(/\/+$/, "");
  let lastError = "unknown";
  for (let i = 0; i < attempts; i++) {
    if (typeof opts.isAlive === "function" && !opts.isAlive()) {
      return { ok: false, error: "process_exited", attempts: i + 1 };
    }
    const h = await requestJson(`${base}/health`, opts.timeoutMs || 1500);
    if (h.ok && h.json && h.json.ok) {
      const c = await requestJson(`${base}/api/config`, opts.timeoutMs || 2000);
      if (c.ok && c.json && c.json.ok && Array.isArray(c.json.cards) && c.json.cards.length > 0) {
        return { ok: true, attempts: i + 1, cardsCount: c.json.cards.length };
      }
      lastError = `config=${c.status || c.error || "invalid"}`;
    } else {
      lastError = `health=${h.status || h.error || "invalid"}`;
    }
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, retryMs));
  }
  return { ok: false, error: lastError, attempts };
}

function stopChildProcess(child, graceMs = 2000) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.killed) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      finish();
    }, graceMs);
    child.once("exit", () => {
      clearTimeout(timer);
      finish();
    });
    try { child.kill("SIGTERM"); } catch { finish(); }
  });
}

/**
 * Coordinates zero-downtime Blue-Green traffic routing with pre-cutover readiness probes
 * and instant warm-standby rollback.
 */
function createBlueGreenManager(opts = {}) {
  const slots = { blue: null, green: null };
  let activeSlotName = null;
  let previousSlotName = null;
  let inFlightRequests = 0;
  let proxyServer = null;
  let proxyPort = 0;

  function startProxy(listenPort = 0) {
    return new Promise((resolve, reject) => {
      if (proxyServer) return resolve({ port: proxyPort, url: `http://127.0.0.1:${proxyPort}` });
      proxyServer = http.createServer((clientReq, clientRes) => {
        const target = activeSlotName ? slots[activeSlotName] : null;
        if (!target || !target.url) {
          clientRes.writeHead(503, { "Content-Type": "application/json" });
          clientRes.end(JSON.stringify({ ok: false, error: "No active deployment slot" }));
          return;
        }
        inFlightRequests++;
        let finished = false;
        const markDone = () => {
          if (finished) return;
          finished = true;
          inFlightRequests = Math.max(0, inFlightRequests - 1);
        };
        clientRes.on("close", markDone);
        clientRes.on("finish", markDone);

        const targetUrl = new URL(target.url);
        const hdrs = { ...clientReq.headers, "x-blue-green-slot": activeSlotName };
        const proxyReq = http.request({
          hostname: targetUrl.hostname,
          port: targetUrl.port,
          path: clientReq.url,
          method: clientReq.method,
          headers: hdrs
        }, (proxyRes) => {
          const outHdrs = { ...proxyRes.headers, "x-served-slot": activeSlotName };
          clientRes.writeHead(proxyRes.statusCode || 502, outHdrs);
          proxyRes.pipe(clientRes);
        });
        proxyReq.on("error", () => {
          markDone();
          if (!clientRes.headersSent) {
            clientRes.writeHead(502, { "Content-Type": "application/json" });
          }
          if (!clientRes.writableEnded) {
            clientRes.end(JSON.stringify({ ok: false, error: "Upstream slot error" }));
          }
        });
        clientReq.pipe(proxyReq);
      });
      proxyServer.on("error", reject);
      proxyServer.listen(listenPort, "127.0.0.1", () => {
        const addr = proxyServer.address();
        proxyPort = addr && typeof addr === "object" ? addr.port : listenPort;
        resolve({ port: proxyPort, url: `http://127.0.0.1:${proxyPort}` });
      });
    });
  }

  async function spawnCandidateSlot(slotName, spec = {}) {
    const port = spec.port || await getFreePort();
    const url = `http://127.0.0.1:${port}`;
    if (typeof spec.startFn === "function") {
      const handle = await spec.startFn(port);
      return {
        slotName,
        version: spec.version || "custom",
        port,
        url,
        stop: () => Promise.resolve(handle?.stop?.()),
        isAlive: () => (handle?.isAlive ? handle.isAlive() : true)
      };
    }
    const scriptPath = spec.scriptPath || path.join(__dirname, "..", "server.js");
    const env = {
      ...process.env,
      PORT: String(port),
      NODE_ENV: spec.nodeEnv || "test",
      ...(spec.env || {})
    };
    const child = spawn(process.execPath, [scriptPath], { env, stdio: ["ignore", "pipe", "pipe"] });
    return {
      slotName,
      version: spec.version || scriptPath,
      port,
      url,
      child,
      stop: () => stopChildProcess(child),
      isAlive: () => child.exitCode === null
    };
  }

  async function deployCandidate(spec = {}) {
    const targetName = activeSlotName === "blue" ? "green" : "blue";
    // Stop stale previous standby occupying targetName before booting new candidate
    if (slots[targetName]) {
      await slots[targetName].stop().catch(() => {});
      slots[targetName] = null;
    }

    const candidate = await spawnCandidateSlot(targetName, spec);
    const probe = await probeSlotHealth(candidate.url, {
      attempts: spec.probeAttempts || opts.probeAttempts || 25,
      retryMs: spec.probeRetryMs || opts.probeRetryMs || 120,
      isAlive: candidate.isAlive
    });

    if (!probe.ok) {
      await candidate.stop().catch(() => {});
      return {
        ok: false,
        abortedCutover: true,
        candidateSlot: targetName,
        activeSlot: activeSlotName,
        reason: probe.error
      };
    }

    // Health passed: switch traffic atomically and retain old slot warm for instant rollback
    previousSlotName = activeSlotName;
    slots[targetName] = candidate;
    activeSlotName = targetName;
    return {
      ok: true,
      abortedCutover: false,
      activeSlot: activeSlotName,
      standbySlot: previousSlotName,
      version: candidate.version,
      url: candidate.url,
      probe
    };
  }

  function rollback() {
    if (!previousSlotName || !slots[previousSlotName] || !slots[previousSlotName].isAlive()) {
      return { ok: false, error: "No warm standby slot available for rollback" };
    }
    const failedSlot = activeSlotName;
    activeSlotName = previousSlotName;
    previousSlotName = failedSlot;
    return {
      ok: true,
      activeSlot: activeSlotName,
      standbySlot: previousSlotName,
      rolledBackFrom: failedSlot
    };
  }

  async function retireStandby() {
    if (!previousSlotName || previousSlotName === activeSlotName || !slots[previousSlotName]) {
      return { ok: false, error: "No standby slot to retire" };
    }
    const name = previousSlotName;
    await slots[name].stop().catch(() => {});
    slots[name] = null;
    previousSlotName = null;
    return { ok: true, retiredSlot: name };
  }

  async function shutdown() {
    if (proxyServer) {
      await new Promise((r) => proxyServer.close(() => r()));
      proxyServer = null;
    }
    for (const k of ["blue", "green"]) {
      if (slots[k]) {
        await slots[k].stop().catch(() => {});
        slots[k] = null;
      }
    }
    activeSlotName = null;
    previousSlotName = null;
  }

  function getStatus() {
    return {
      proxyPort,
      activeSlot: activeSlotName,
      standbySlot: previousSlotName,
      inFlightRequests,
      slots: {
        blue: slots.blue ? { port: slots.blue.port, version: slots.blue.version, alive: slots.blue.isAlive() } : null,
        green: slots.green ? { port: slots.green.port, version: slots.green.version, alive: slots.green.isAlive() } : null
      }
    };
  }

  return { startProxy, deployCandidate, rollback, retireStandby, shutdown, getStatus };
}

async function runCliVerification() {
  const mgr = createBlueGreenManager();
  try {
    const proxy = await mgr.startProxy(Number(process.env.PROXY_PORT) || 0);
    const blue = await mgr.deployCandidate({ version: "blue-current" });
    if (!blue.ok) throw new Error(`Blue deploy failed: ${blue.reason}`);
    const green = await mgr.deployCandidate({ version: "green-next" });
    if (!green.ok) throw new Error(`Green deploy failed: ${green.reason}`);
    console.log(JSON.stringify({ ok: true, proxyUrl: proxy.url, blue, green, status: mgr.getStatus() }, null, 2));
  } finally {
    await mgr.shutdown();
  }
}

if (require.main === module) {
  runCliVerification().catch((err) => {
    console.error(JSON.stringify({ ok: false, error: err?.message || "blue-green error" }));
    process.exit(1);
  });
}

module.exports = {
  getFreePort,
  requestJson,
  probeSlotHealth,
  createBlueGreenManager
};
