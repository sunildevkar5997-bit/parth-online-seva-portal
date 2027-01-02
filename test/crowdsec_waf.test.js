"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

test("CrowdSec LAPI bouncer, AppSec WAF, customizable challenge page, and admin IP ban controls", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-crowdsec-waf-"));
  const origEnv = { ...process.env };

  // Mock CrowdSec LAPI server
  const mockDecisions = new Map();
  const lapiServer = http.createServer((req, res) => {
    if (req.headers["x-api-key"] !== "cs-test-bouncer-key") {
      res.writeHead(403, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ message: "forbidden" }));
    }
    const u = new URL(req.url, "http://127.0.0.1");
    const ip = u.searchParams.get("ip") || "";
    const decs = mockDecisions.get(ip) || [];
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(decs));
  });
  await new Promise((r) => lapiServer.listen(0, "127.0.0.1", r));
  const lapiPort = lapiServer.address().port;

  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "4321";
  process.env.CROWDSEC_LAPI_URL = `http://127.0.0.1:${lapiPort}`;
  process.env.CROWDSEC_LAPI_KEY = "cs-test-bouncer-key";
  process.env.CROWDSEC_CACHE_TTL_MS = "5000";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  delete require.cache[require.resolve("../server")];
  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((r) => server.close(r));
    await new Promise((r) => lapiServer.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env = origEnv;
    delete require.cache[require.resolve("../server")];
  });

  // 1. WAF blocks sensitive path probes and scanner UAs, then auto-bans offending IP
  const probeIp = "198.51.100.10";
  const envProbe = await fetch(`${baseUrl}/.env`, {
    headers: { "X-Forwarded-For": probeIp, "Accept": "application/json" }
  });
  assert.equal(envProbe.status, 403);
  assert.equal((await envProbe.json()).code, "WAF_BLOCKED");

  // Even normal /api/config is now auto-banned for probeIp
  const afterProbe = await fetch(`${baseUrl}/api/config`, {
    headers: { "X-Forwarded-For": probeIp }
  });
  assert.equal(afterProbe.status, 403);
  assert.equal((await afterProbe.json()).code, "WAF_BLOCKED");

  const uaIp = "198.51.100.11";
  const uaRes = await fetch(`${baseUrl}/api/config`, {
    headers: { "X-Forwarded-For": uaIp, "User-Agent": "sqlmap/1.8.3" }
  });
  assert.equal(uaRes.status, 403);
  assert.equal((await uaRes.json()).code, "WAF_BLOCKED");

  // 2. WAF blocks SQLi/XSS in JSON body, but allows normal Marathi text & base64 dataUrl
  const sqliIp = "198.51.100.12";
  const sqliRes = await fetch(`${baseUrl}/api/leads/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": sqliIp },
    body: JSON.stringify({ name: "x' UNION SELECT password FROM users --", mobile: "9876543210" })
  });
  assert.equal(sqliRes.status, 403);
  assert.equal((await sqliRes.json()).code, "WAF_BLOCKED");

  const okIp = "198.51.100.13";
  const okLead = await fetch(`${baseUrl}/api/leads/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": okIp },
    body: JSON.stringify({
      name: "सुनील देवकर",
      mobile: "9876543210",
      service: "राजपत्र (Gazetted Certificate)",
      _hp: "",
      _formLoadedAt: Date.now() - 2500
    })
  });
  assert.equal(okLead.status, 200);

  // 3. CrowdSec LAPI 'ban' decision blocks both API & HTML requests
  const csBanIp = "198.51.100.20";
  mockDecisions.set(csBanIp, [{ type: "ban", scenario: "crowdsecurity/http-probing", origin: "crowdsec" }]);
  const csBanApi = await fetch(`${baseUrl}/api/config`, { headers: { "X-Forwarded-For": csBanIp } });
  assert.equal(csBanApi.status, 403);
  assert.equal((await csBanApi.json()).code, "CROWDSEC_IP_BANNED");

  const csBanHtml = await fetch(`${baseUrl}/`, {
    headers: { "X-Forwarded-For": csBanIp, "Accept": "text/html" }
  });
  assert.equal(csBanHtml.status, 403);
  assert.match(await csBanHtml.text(), /प्रवेश तात्पुरता प्रतिबंधित/);

  // 4. Admin customizes Challenge Page and unbans/bans IPs
  const admSess = await (await fetch(`${baseUrl}/api/admin/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "4321" })
  })).json();
  assert.equal(admSess.ok, true);
  const admHdr = { "Content-Type": "application/json", "Authorization": `Bearer ${admSess.accessToken}` };

  const cfgRes = await (await fetch(`${baseUrl}/api/admin/security/config`, {
    method: "POST",
    headers: admHdr,
    body: JSON.stringify({
      wafMode: "enforce",
      challengeTitle: "पार्थ ऑनलाईन सेतू सुरक्षा तपासणी",
      challengeSubtitle: "कृपया पुढे जाण्यासाठी हे सोपे गणित सोडवा."
    })
  })).json();
  assert.equal(cfgRes.ok, true);

  // 5. CrowdSec LAPI 'captcha' decision serves customizable HTML challenge page & unlocks via cookie
  const csCapIp = "198.51.100.21";
  mockDecisions.set(csCapIp, [{ type: "captcha", scenario: "crowdsecurity/http-crawl-non_statics", origin: "crowdsec" }]);
  const chalHtmlRes = await fetch(`${baseUrl}/`, {
    headers: { "X-Forwarded-For": csCapIp, "Accept": "text/html" }
  });
  assert.equal(chalHtmlRes.status, 403);
  const chalHtml = await chalHtmlRes.text();
  assert.match(chalHtml, /पार्थ ऑनलाईन सेतू सुरक्षा तपासणी/);
  const tokM = chalHtml.match(/id="tok"\s+value="([^"]+)"/);
  const puzM = chalHtml.match(/(\d+)\s*\+\s*(\d+)/);
  assert.ok(tokM && puzM, "Expected challenge token & math puzzle in custom HTML");
  const ans = String(Number(puzM[1]) + Number(puzM[2]));

  const verRes = await fetch(`${baseUrl}/api/bot-challenge/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": csCapIp },
    body: JSON.stringify({ botChallengeToken: tokM[1], botChallengeAnswer: ans })
  });
  assert.equal(verRes.status, 200);
  const setCookie = verRes.headers.get("set-cookie") || "";
  const cookiePair = setCookie.split(";")[0];
  assert.match(cookiePair, /^__ps_bot_ok=/);

  const unlockedRes = await fetch(`${baseUrl}/`, {
    headers: { "X-Forwarded-For": csCapIp, "Accept": "text/html", "Cookie": cookiePair }
  });
  assert.equal(unlockedRes.status, 200);

  // 6. Admin security status & manual unban
  const secRes = await (await fetch(`${baseUrl}/api/admin/security`, { headers: admHdr })).json();
  assert.equal(secRes.ok, true);
  assert.equal(secRes.crowdsec.enabled, true);
  assert.ok(secRes.activeBans.some((b) => b.ip === probeIp));

  const unbanRes = await (await fetch(`${baseUrl}/api/admin/security/ban`, {
    method: "POST",
    headers: admHdr,
    body: JSON.stringify({ action: "unban", ip: probeIp })
  })).json();
  assert.equal(unbanRes.ok, true);

  const afterUnban = await fetch(`${baseUrl}/api/config`, { headers: { "X-Forwarded-For": probeIp } });
  assert.equal(afterUnban.status, 200);
});
