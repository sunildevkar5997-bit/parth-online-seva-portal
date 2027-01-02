"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("PITR maintains 7+ day base snapshots + WAL logs and restores to chosen minute in a NEW DB without touching live DB", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "setu-pitr-"));
  const dataDir = path.join(tmpRoot, "live_data");
  const pitrDir = path.join(tmpRoot, "offsite_pitr");
  const restoredDb = path.join(tmpRoot, "new_restored_db", "db.json");
  process.env.DATA_DIR = dataDir;
  process.env.PITR_DIR = pitrDir;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  const { ORDERS, recordPitrChange, restoreToPointInTime } = require("../server");
  fs.mkdirSync(dataDir, { recursive: true });
  const liveDbPath = path.join(dataDir, "portal_db.json");

  const t0 = Date.now() - 10 * 60 * 1000;
  const t1 = t0 + 60 * 1000;
  const t2 = t0 + 3 * 60 * 1000;

  // Minute 0: Base snapshot with 1 order
  ORDERS.length = 0;
  ORDERS.push({ id: "ord_t0", token: "WEB-PITR1", customerName: "Asha", mobile: "9876500001", cardType: "domicile", cardLabel: "Domicile", rate: 99, status: "Pending", ts: t0 });
  recordPitrChange({ pitrDir, ts: t0, forceBaseSnapshot: true });

  // Minute 1: WAL entry #2 adds second order
  ORDERS.unshift({ id: "ord_t1", token: "WEB-PITR2", customerName: "Ravi", mobile: "9876500002", cardType: "income", cardLabel: "Income", rate: 99, status: "Pending", ts: t1 });
  recordPitrChange({ pitrDir, ts: t1 });

  // Minute 3: WAL entry #3 adds third order + live DB retains all 3
  ORDERS.unshift({ id: "ord_t2", token: "WEB-PITR3", customerName: "Sita", mobile: "9876500003", cardType: "caste", cardLabel: "Caste", rate: 99, status: "Done", ts: t2 });
  recordPitrChange({ pitrDir, ts: t2 });
  fs.writeFileSync(liveDbPath, JSON.stringify({ orders: ORDERS }), "utf8");

  // Also seed an 8-day-old file and a 6-day-old file to verify >=7-day retention pruning
  const day6 = new Date(t2 - 6 * 86400000).toISOString().slice(0, 10);
  const day8 = new Date(t2 - 8 * 86400000).toISOString().slice(0, 10);
  fs.writeFileSync(path.join(pitrDir, `wal-${day6}.ndjson`), "{}\n");
  fs.writeFileSync(path.join(pitrDir, `wal-${day8}.ndjson`), "{}\n");
  recordPitrChange({ pitrDir, ts: t2 + 1000 });
  assert.equal(fs.existsSync(path.join(pitrDir, `wal-${day6}.ndjson`)), true, "6-day-old WAL must be retained (>=7 days)");
  assert.equal(fs.existsSync(path.join(pitrDir, `wal-${day8}.ndjson`)), false, "8-day-old WAL pruned cleanly");

  // Refuse overwriting live DB_FILE
  assert.throws(() => restoreToPointInTime(pitrDir, t1 + 30000, liveDbPath), /live DB_FILE/i);

  // Restore to Minute 1 + 30s into a brand-new database file
  const result = restoreToPointInTime(pitrDir, t1 + 30 * 1000, restoredDb);
  assert.equal(result.ok, true);
  assert.ok(result.durationMs >= 0);
  assert.ok(result.baseSnapshotFile && result.baseSnapshotFile.startsWith("base-"));
  assert.equal(result.replayedWalCount, 2);
  assert.equal(result.ordersCount, 2);

  const restoredParsed = JSON.parse(fs.readFileSync(restoredDb, "utf8"));
  assert.deepEqual(restoredParsed.orders.map((o) => o.token), ["WEB-PITR2", "WEB-PITR1"]);

  // Confirm live DB remains untouched with 3 orders
  const liveParsed = JSON.parse(fs.readFileSync(liveDbPath, "utf8"));
  assert.equal(liveParsed.orders.length, 3);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
