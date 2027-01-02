# Minimum Access (Least-Privilege) Inventory

| Component / Key | Allowed Scope (What It May Do) | Removed / Forbidden Scope | Action Required in Dashboards |
|---|---|---|---|
| **Customer** | Public catalog read, own order submit, PIN-gated order tracking | Cannot view others' orders, rates override, or admin routes | Already enforced in code (`ROLE_FIELD_PERMISSIONS`) |
| **Sub-Agent (`agent`)** | Create/view/resubmit own `agentCode` orders | Cannot touch other agents' orders, global config, or deletes | Enforced via `requireAgent` + ownership checks |
| **Shop Admin (`SHOP_PIN_HASH`)** | Order management, config/rate sync, metrics & audit | Default `"4321"` blocked in `NODE_ENV=production` | Replace `4321` with strong PIN / `SHOP_PIN_HASH` in Render Env |
| **Razorpay API (`RAZORPAY_KEY_ID/SECRET`)** | Create checkout order & read status on reconcile timeout | Should not share key with webhook verification | Keep separate from `RAZORPAY_WEBHOOK_SECRET` |
| **Razorpay Webhook (`RAZORPAY_WEBHOOK_SECRET`)** | Verify webhook HMAC signatures only | Production refuses falling back to `RAZORPAY_KEY_SECRET` | Generate dedicated Webhook Secret in Razorpay Dashboard |
| **Upstash Redis (`UPSTASH_REDIS_REST_TOKEN`)** | Key-Value `GET`/`SETEX`/`DEL` for portal state & cache | No Lua admin/ACL privilege needed | Use non-admin DB-scoped token; avoid Account Admin API keys |
| **Firebase RTDB (`FIREBASE_DB_SECRET`)** | Restrict RTDB Rules to `.read`/`.write` on portal paths only | No Firebase project-wide IAM admin key in runtime | Prefer narrow RTDB Security Rules or scoped service token |
| **Backup Offsite (`BACKUP_WEBHOOK_TOKEN`)** | Write/append encrypted snapshot backups | Cannot modify live app, read DB directly, or deploy | Create append-only upload token on backup endpoint |
| **CI Rollback (`RENDER_API_KEY`)** | Read deploys & trigger rollback for `RENDER_SERVICE_ID` only | Never used by runtime portal server; CI-only secret | Keep only in GitHub Actions Secrets, never in Render runtime Env |
