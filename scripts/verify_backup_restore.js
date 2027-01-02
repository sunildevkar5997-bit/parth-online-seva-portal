"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { restoreBackupToTestDb } = require("../server");

const inFile = process.argv[2];
const expectedSha = process.argv[3] || "";
if (!inFile || !fs.existsSync(inFile)) {
  console.error("Usage: node scripts/verify_backup_restore.js <backup-file.json.gz> [expectedSha256]");
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-restore-verify-"));
const targetDb = path.join(tmpDir, "portal_db.json");
try {
  const raw = fs.readFileSync(inFile);
  const res = restoreBackupToTestDb(raw, targetDb, expectedSha);
  console.log("RESTORE_OK:", JSON.stringify(res));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
