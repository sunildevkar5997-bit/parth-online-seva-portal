"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("bot defense enforces quiet honeypot & timing checks silently first, then escalates to solvable puzzle only when triggered", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-bot-shield-"));
  const origEnv = { ...process.env };
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  process.env.RATE_LIMIT_WRITE_MAX = "20";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. Normal human lead/callback submission succeeds with ZERO puzzle friction!
  const normalIp = "203.0.113.50";
  const okRes = await fetch(`${baseUrl}/api/leads/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": normalIp },
    body: JSON.stringify({
      name: "Mahesh Kale",
      mobile: "9876543210",
      service: "Domicile",
      _hp: "",
      _formLoadedAt: Date.now() - 3500
    })
  });
  assert.equal(okRes.status, 200);
  assert.equal((await okRes.json()).ok, true);

  // 2. Bot fills hidden honeypot -> rejected quietly with 403 BOT_DETECTED
  const botIp = "203.0.113.51";
  const hpRes = await fetch(`${baseUrl}/api/leads/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": botIp },
    body: JSON.stringify({
      name: "Spam Bot",
      mobile: "9876543210",
      _hp: "https://spam.example"
    })
  });
  assert.equal(hpRes.status, 403);
  assert.equal((await hpRes.json()).code, "BOT_DETECTED");

  // 3. Subsequent attempts from flagged IP trigger Layer-3 puzzle challenge (BOT_CHALLENGE_REQUIRED)
  const chalRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": botIp },
    body: JSON.stringify({ pin: "4321" })
  });
  assert.equal(chalRes.status, 403);
  const chalBody = await chalRes.json();
  assert.equal(chalBody.code, "BOT_CHALLENGE_REQUIRED");
  assert.ok(chalBody.challenge?.token && chalBody.challenge?.prompt);

  // Parse math puzzle prompt ("...: A + B = ?")
  const m = chalBody.challenge.prompt.match(/(\d+)\s*\+\s*(\d+)/);
  assert.ok(m, `unexpected puzzle prompt: ${chalBody.challenge.prompt}`);
  const solvedAnswer = String(Number(m[1]) + Number(m[2]));

  // Wrong puzzle answer stays blocked
  const wrongRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": botIp },
    body: JSON.stringify({
      pin: "4321",
      botChallengeToken: chalBody.challenge.token,
      botChallengeAnswer: "99999"
    })
  });
  assert.equal(wrongRes.status, 403);
  assert.equal((await wrongRes.json()).code, "BOT_CHALLENGE_REQUIRED");

  // Solving puzzle clears suspicion and unlocks login cleanly!
  const solvedRes = await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": botIp },
    body: JSON.stringify({
      pin: "4321",
      botChallengeToken: chalBody.challenge.token,
      botChallengeAnswer: solvedAnswer
    })
  });
  assert.equal(solvedRes.status, 200);
  const solvedBody = await solvedRes.json();
  assert.equal(solvedBody.ok, true);
  assert.ok(solvedBody.accessToken);
});
