"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { assertStagingSafeTarget, runStagingChaosSuite } = require("../scripts/chaos_staging_test.js");

test("chaos test refuses production environment and production Render URLs", () => {
  assert.throws(() => assertStagingSafeTarget({ nodeEnv: "production", targetUrl: "http://127.0.0.1:3000" }), /NODE_ENV=production/);
  assert.throws(() => assertStagingSafeTarget({ nodeEnv: "staging", targetUrl: "https://parth-online-seva-portal.onrender.com" }), /production URL/);
  assert.throws(() => assertStagingSafeTarget({ nodeEnv: "staging", targetUrl: "https://parth-online-seva-portal-k6r7.onrender.com" }), /production URL/);
  assert.doesNotThrow(() => assertStagingSafeTarget({ nodeEnv: "staging", targetUrl: "http://127.0.0.1:3000" }));
});

test("staging chaos test verifies cache fallback, Razorpay 503/timeout handling, and counter fallback without crashing", async () => {
  const report = await runStagingChaosSuite({ nodeEnv: "staging", targetUrl: "http://127.0.0.1" });
  assert.equal(report.ok, true);
  assert.equal(report.serverSurvivedAllFaults, true);
  assert.equal(report.scenarios.cacheOutageFallback.ok, true);
  assert.equal(report.scenarios.paymentGateway503.ok, true);
  assert.equal(report.scenarios.paymentGatewayTimeout.ok, true);
  assert.equal(report.scenarios.manualFallbackCheckout.ok, true);
});
