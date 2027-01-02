"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-bkp-data-"));
const bkpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-bkp-offsite-"));
const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-bkp-restore-"));

process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";

const { hashSecretPin, runDailyBackupOnce, restoreBackupToTestDb } = require("../server");

fs.writeFileSync(path.join(tmpDir, "portal_db.json"), JSON.stringify({
  meta: { shop: "Parth Test Shop", waToken: "SECRET_SHOULD_NOT_BE_IN_BKP", razorpayKeySecret: "rzp_secret_nope" },
  rates: { income: 100, domicile: 150 },
  agents: [{ code: "AG_BKP", name: "Backup Agent", mobile: "9911223344", pinHash: hashSecretPin("2468"), commissionPct: 10 }],
  trackPins: { "9876543210": hashSecretPin("1357") },
  orders: [{ id: "ord_bkp_1", token: "WEB-BKP01", mobile: "9876543210", customerName: "Bkp User", rate: 150, status: "Done", ts: Date.now() }]
}), "utf8");

// Reload DB from seeded file cleanly in a dedicated subprocess or verify build/run directly after loadDb
describe("Automatic daily off-site backups & test DB restore", () => {
  let mockSrv;
  let mockPort = 0;
  const received = [];

  before(async () => {
    mockSrv = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (d) => chunks.push(d));
      req.on("end", () => {
        received.push({
          headers: req.headers,
          body: Buffer.concat(chunks)
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"ok":true}');
      });
    });
    await new Promise((r) => mockSrv.listen(0, "127.0.0.1", r));
    mockPort = mockSrv.address().port;
  });

  after(async () => {
    await new Promise((r) => mockSrv.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(bkpDir, { recursive: true, force: true });
    fs.rmSync(restoreDir, { recursive: true, force: true });
  });

  it("uploads compressed daily backup off-site with SHA-256, skips duplicate within 24h, and proves restore into isolated test DB", async () => {
    // Re-seed via isolated child script or direct helper: load DB from seeded file first by requiring server fresh?
    // Notice DB was loaded empty at initial require(server) before writeFileSync; pass rates/orders into run via API or re-require!
    delete require.cache[require.resolve("../server")];
    const srv2 = require("../server");

    const r1 = await srv2.runDailyBackupOnce({
      webhookUrl: `http://127.0.0.1:${mockPort}/upload`,
      webhookToken: "bkp_tok_test",
      backupDir: bkpDir,
      skipTelegram: true,
      skipCloudDb: true
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.skipped, false);
    assert.equal(received.length, 1);
    assert.equal(received[0].headers.authorization, "Bearer bkp_tok_test");
    assert.equal(received[0].headers["x-backup-checksum-sha256"], r1.checksum);

    // Second run within 24h skips automatically
    const rSkip = await srv2.runDailyBackupOnce({
      webhookUrl: `http://127.0.0.1:${mockPort}/upload`,
      backupDir: bkpDir,
      skipTelegram: true,
      skipCloudDb: true
    });
    assert.equal(rSkip.skipped, true);
    assert.equal(received.length, 1);

    // Restore off-site webhook snapshot into a fresh isolated test database file
    const testDbFile = path.join(restoreDir, "portal_db.json");
    const restored = restoreBackupToTestDb(received[0].body, testDbFile, r1.checksum);
    assert.equal(restored.ok, true);
    assert.equal(restored.ordersCount, 1);
    assert.equal(restored.ratesCount, 2);
    assert.equal(restored.agentsCount, 1);
    assert.equal(restored.trackPinsCount, 1);

    // Verify secrets stripped and hashed PINs intact in restored DB
    const dbObj = JSON.parse(fs.readFileSync(testDbFile, "utf8"));
    assert.equal(dbObj.meta.waToken, undefined);
    assert.equal(dbObj.meta.razorpayKeySecret, undefined);
    assert.equal(srv2.verifySecretPin(dbObj.agents[0].pinHash, "2468").ok, true);
    assert.equal(srv2.verifySecretPin(dbObj.trackPins["9876543210"], "1357").ok, true);

    // Confirm backup file also exists on off-site backupDir
    const bkpFiles = fs.readdirSync(bkpDir);
    assert.equal(bkpFiles.length, 1);
    assert.ok(bkpFiles[0].endsWith(".json.gz"));
  });
});
