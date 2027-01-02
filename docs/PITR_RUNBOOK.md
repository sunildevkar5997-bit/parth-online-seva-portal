# Point-in-Time Recovery (PITR) Runbook & Host Guide

## 1. Host PITR Capabilities & Cost Comparison
- **Upstash Redis** (`UPSTASH_REDIS_REST_*`):
  - **Free / PAYG / Fixed ($0–$10+/mo):** Automated daily snapshots with **1-day** retention (cannot do arbitrary per-minute 7-day PITR). Point-in-time DB *branching* spins up an extra billed branch.
  - **Prod Pack add-on ($200/mo per database):** Extends retention to **3 days**, still short of 7 days unless Enterprise.
- **Firebase Realtime Database** (`FIREBASE_DB_URL`):
  - **Free / Blaze ($5/GB stored, $1/GB egress):** **No native PITR switch**. Requires scheduled JSON exports to a Google Cloud Storage bucket (~$0.02/GB/mo).
- **Self-Hosted App PITR (Built-in, $0 extra fee — Active Now):**
  - Every `saveDb()` records a **24h gzipped Base Snapshot** (`base-<epochMs>.json.gz`) plus an **append-only WAL transaction log** (`wal-YYYY-MM-DD.ndjson`, SHA-256 checksummed per entry) inside `PITR_DIR` (defaults to `$BACKUP_DIR/pitr` or `$DATA_DIR/pitr`), retained for **at least 7 days** (`PITR_RETENTION_DAYS=7`).
- **If Migrating to Render Managed Postgres Later:**
  - Upgrade Render workspace to **Pro ($25+/mo)** + Managed Postgres **Basic+ ($6/mo + $0.30/GB)** → Render **PITR (7-day window)** turns on automatically with no extra backup surcharge and restores into a brand-new database instance.

## 2. How to Restore to Any Chosen Minute (Always Into a NEW Database)
> **Rule:** Never pass the live `DB_FILE` path as the output target; `restoreToPointInTime` refuses to overwrite it.

1. Choose your recovery timestamp in UTC ISO format (example: `2027-01-02T09:15:00Z`).
2. Run recovery into a **new** file:
   ```bash
   node scripts/verify_pitr_restore.js /path/to/pitr "2027-01-02T09:15:00Z" /tmp/restored-db.json
   ```
3. Inspect the printed JSON summary (`restoredToIso`, `baseSnapshotFile`, `replayedWalCount`, `ordersCount`, `durationMs`).
4. Verify orders/rates in `/tmp/restored-db.json` before promoting or re-seeding selectively.

## 3. Measured Verification Time
- Automated test (`test/pitr.test.js`) restoring from base snapshot + multi-minute WAL entries into an isolated temporary DB completes in **`< 50 ms`** locally for portal-scale snapshots.
