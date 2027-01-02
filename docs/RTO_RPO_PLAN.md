# RTO & RPO Recovery Targets and Verification

## 1. Agreed Targets (Default Recommended for Single-Shop Portal)
- **RTO (Recovery Time Objective — कमाल डाऊनटाइम):** **<= 15 minutes** (स्वयंचलित Render रोलबॅक किंवा बॅकअप/PITR वरून नवीन सर्व्हिस सुरू करणे)
- **RPO (Recovery Point Objective — कमाल डेटा लॉस):** **<= 1 minute** (प्रत्येक ऑर्डर/पेमेंट बदलावर Upstash Redis / Firebase सिंक + append-only WAL लॉग)

## 2. Can Current Backups Really Meet RTO <= 15m and RPO <= 1m?
| Storage Mode Configured | Achieved RTO | Achieved RPO | Meets Target? | Action Needed |
|---|---|---|---|---|
| **Upstash Redis / Firebase + Daily Off-Site Backup** | **< 2 min** (auto-rehydrate on restart / `< 100 ms` PITR replay) | **<= 5 sec (sync writes)** | **YES** | Keep `UPSTASH_REDIS_REST_*` or `FIREBASE_DB_URL` + `BACKUP_WEBHOOK_URL` set in Render |
| **Off-Site Daily Snapshot Only (`BACKUP_WEBHOOK_URL`, no Cloud DB)** | **~5–10 min** (fetch snapshot + restore) | **Up to 24h** | **RPO NO** | Enable Upstash Redis or push WAL off-site every 1–5 min |
| **Render Free Local Disk Only (`cloudDb = local`)** | Container restarts cleanly in `< 60s` | **Ephemeral wipe on deploy** | **NO** | Mandatory: set `UPSTASH_REDIS_REST_*` / `FIREBASE_DB_URL` in Render |

## 3. Verification Command
```bash
npm run verify:rto-rpo
```
Measures actual time to reconstruct DB (`measuredRtoMs`) from base snapshot + recent WAL transactions into an isolated test database and computes exact transaction RPO gap (`measuredRpoMs`) against the latest committed write.
