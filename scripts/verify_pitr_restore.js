"use strict";

const os = require("os");
const path = require("path");
const { restoreToPointInTime } = require("../server");

const pitrDir = process.argv[2];
const targetIsoOrMs = process.argv[3];
const outFileArg = process.argv[4];

if (!pitrDir || !targetIsoOrMs) {
  console.error("Usage: node scripts/verify_pitr_restore.js <pitrDir> <ISO-timestamp-or-ms> [newTargetDbJsonFile]");
  process.exit(1);
}

const tsArg = /^\d+$/.test(targetIsoOrMs) ? Number(targetIsoOrMs) : targetIsoOrMs;
const newDbPath = outFileArg || path.join(os.tmpdir(), `parth-pitr-restored-${Date.now()}.json`);
const res = restoreToPointInTime(pitrDir, tsArg, newDbPath);
console.log("PITR_RESTORE_OK:", JSON.stringify(res, null, 2));
