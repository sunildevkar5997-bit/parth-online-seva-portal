"use strict";

const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { verifyDeployAndRollback } = require("../scripts/deploy_verify_and_rollback");

describe("Post-deploy health verification and automatic rollback", () => {
  const servers = [];

  after(async () => {
    for (const s of servers) await new Promise((r) => s.close(r));
  });

  it("passes cleanly without rollback when /health and /api/config succeed", async () => {
    const okSrv = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/health") return res.end(JSON.stringify({ ok: true }));
      if (req.url === "/api/config") return res.end(JSON.stringify({ ok: true, cards: [{ id: "income", rate: 100 }] }));
      res.end("{}");
    });
    await new Promise((r) => okSrv.listen(0, "127.0.0.1", r));
    servers.push(okSrv);

    const out = await verifyDeployAndRollback({
      baseUrl: `http://127.0.0.1:${okSrv.address().port}`,
      attempts: 2,
      delayMs: 20
    });
    assert.equal(out.ok, true);
    assert.equal(out.rolledBack, false);
    assert.equal(out.cardsCount, 1);
  });

  it("triggers Render API rollback to previous healthy deploy when /health fails", async () => {
    const badSrv = http.createServer((req, res) => {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false }));
    });
    await new Promise((r) => badSrv.listen(0, "127.0.0.1", r));
    servers.push(badSrv);

    const rollbackCalls = [];
    const mockRender = http.createServer((req, res) => {
      if (req.method === "GET" && req.url.startsWith("/v1/services/srv_demo/deploys")) {
        assert.equal(req.headers.authorization, "Bearer rnd_key_test");
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify([
          { deploy: { id: "dep_broken_cur", status: "live" } },
          { deploy: { id: "dep_good_prev", status: "deactivated" } }
        ]));
      }
      if (req.method === "POST" && req.url === "/v1/services/srv_demo/deploys/dep_good_prev/rollback") {
        rollbackCalls.push(req.url);
        res.writeHead(201, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ id: "dep_rollback_new", status: "build_in_progress" }));
      }
      res.writeHead(404);
      res.end("{}");
    });
    await new Promise((r) => mockRender.listen(0, "127.0.0.1", r));
    servers.push(mockRender);

    const out = await verifyDeployAndRollback({
      baseUrl: `http://127.0.0.1:${badSrv.address().port}`,
      attempts: 2,
      delayMs: 20,
      renderApiBase: `http://127.0.0.1:${mockRender.address().port}`,
      renderApiKey: "rnd_key_test",
      renderServiceId: "srv_demo"
    });
    assert.equal(out.ok, false);
    assert.equal(out.rolledBack, true);
    assert.equal(out.rollback.via, "render_api");
    assert.equal(out.rollback.targetDeployId, "dep_good_prev");
    assert.equal(rollbackCalls.length, 1);
  });
});
