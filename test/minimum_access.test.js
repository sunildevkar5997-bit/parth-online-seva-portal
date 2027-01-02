"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

test("minimum access enforces production guardrails, separate webhook secret, and role matrix without leaking admin scopes", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-min-access-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.NODE_ENV = "production";
  process.env.SHOP_PIN = "4321"; // intentionally weak default -> must be blocked in production!
  delete process.env.SHOP_PIN_HASH;
  delete process.env.ALLOW_DEFAULT_SHOP_PIN;
  process.env.RAZORPAY_KEY_ID = "rzp_test_scope";
  process.env.RAZORPAY_KEY_SECRET = "test_api_secret_only_123";
  delete process.env.RAZORPAY_WEBHOOK_SECRET;

  delete require.cache[require.resolve("../server")];
  const { server, SERVICE_ACCESS_MATRIX, getMinimumAccessReport } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Report flags insecure default PIN and shared/missing webhook secret in production
  const rep = getMinimumAccessReport();
  assert.equal(rep.ok, false);
  assert.equal(rep.defaultPinBlocked, true);
  assert.ok(rep.warnings.includes("default_or_missing_shop_pin"));
  assert.ok(rep.warnings.includes("razorpay_webhook_secret_not_separated"));
  assert.ok(SERVICE_ACCESS_MATRIX.razorpay_webhook.forbidden.includes("create_orders"));

  // 2. Production admin session refuses login with default PIN 4321
  const loginRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  });
  assert.equal(loginRes.status, 503);
  const loginBody = await loginRes.json();
  assert.equal(loginBody.code, "INSECURE_DEFAULT_CONFIG");

  // 3. Production webhook refuses fallback to RAZORPAY_KEY_SECRET when RAZORPAY_WEBHOOK_SECRET is unset
  const payload = JSON.stringify({ event: "payment.captured" });
  const badSig = crypto.createHmac("sha256", "test_api_secret_only_123").update(payload).digest("hex");
  const whRes = await fetch(`${baseUrl}/api/razorpay-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": badSig },
    body: payload
  });
  assert.equal(whRes.status, 503);

  // 4. Verify render.yaml no longer hardcodes default SHOP_PIN "4321"
  const renderYaml = fs.readFileSync(path.resolve(__dirname, "../render.yaml"), "utf8");
  assert.doesNotMatch(renderYaml, /value:\s*"4321"/);
  assert.match(renderYaml, /RAZORPAY_WEBHOOK_SECRET/);
});
