"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { restoreToPointInTime } = require("../server");

function verifyRtoRpo(opts = {}) {
  const targetRtoMs = Math.max(1000, Number(opts.targetRtoMs || process.env.TARGET_RTO_MS || 15 * 60 * 1000));
  const targetRpoMs = Math.max(1000, Number(opts.targetRpoMs || process.env.TARGET_RPO_MS || 60 * 1000));
  const pitrDir = opts.pitrDir || path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "pitr");
  const lastWriteTs = Number(opts.lastWriteTs || Date.now());
  const outDb = opts.outDb || path.join(os.tmpdir(), `parth-rto-verify-${Date.now()}.json`);

  const t0 = Date.now();
  const res = restoreToPointInTime(pitrDir, lastWriteTs, outDb);
  const measuredRtoMs = Date.now() - t0;

  let restoredOrderCount = 0;
  let maxRestoredTs = 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(outDb, "utf8"));
    const orders = Array.isArray(parsed.orders) ? parsed.orders : [];
    restoredOrderCount = orders.length;
    maxRestoredTs = orders.reduce((m, o) => Math.max(m, Number(o?.ts || 0)), 0);
  } finally {
    if (!opts.keepOutDb) {
      try { fs.rmSync(outDb, { force: true }); } catch {}
    }
  }

  const measuredRpoMs = maxRestoredTs > 0 ? Math.max(0, lastWriteTs - maxRestoredTs) : 0;
  const rtoMet = measuredRtoMs <= targetRtoMs;
  const rpoMet = measuredRpoMs <= targetRpoMs;

  return {
    ok: !!(res.ok && rtoMet && rpoMet),
    targetRtoMs,
    targetRpoMs,
    measuredRtoMs,
    measuredRpoMs,
    rtoMet,
    rpoMet,
    restoredOrderCount,
    replayedWalCount: res.replayedWalCount,
    baseSnapshotFile: res.baseSnapshotFile
  };
}

if (require.main === module) {
  const pitrDir = process.argv[2];
  const r = verifyRtoRpo({ pitrDir });
  console.log("RTO_RPO_VERIFY:", JSON.stringify(r, null, 2));
  if (!r.ok) process.exit(1);
}

module.exports = { verifyRtoRpo };
