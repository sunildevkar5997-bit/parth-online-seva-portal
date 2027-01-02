# Blue-Green Deployment Runbook — Parth Online Seva Portal

## What happens without it
Deploying a new version directly over the running process causes dropped requests and downtime whenever startup fails, dependencies stall, or a regression passes syntax checks.

## Two Deployment Topologies

### 1. Local / VPS / Multi-Slot Zero-Downtime Switch (`scripts/blue_green_deploy.js`)
Use `npm run deploy:blue-green` or `createBlueGreenManager()` when running on a Node host or VPS:
1. **Blue slot** serves 100% of live traffic through the local reverse proxy.
2. **Green candidate** boots on an isolated standby port with the new release.
3. Readiness probes verify both `GET /health` (`200 ok:true`) and `GET /api/config` (`cards.length > 0`).
4. If Green fails probes or exits early, **cutover aborts** and Blue continues serving without a single dropped request.
5. If Green passes probes, the proxy atomically switches new traffic to Green while keeping Blue warm on standby.
6. If post-cutover anomalies appear, calling `rollback()` flips traffic back to warm Blue instantaneously; otherwise `retireStandby()` sends `SIGTERM` for graceful draining via `installGracefulShutdown()`.

### 2. Render Hosting (`render.yaml` + `.github/workflows/post_deploy_verify.yml`)
On Render (`plan: free`, `runtime: node`), Render runs a single live container per push, performs pre-routing readiness checks against `healthCheckPath: /health`, and `.github/workflows/post_deploy_verify.yml` runs `scripts/deploy_verify_and_rollback.js` to roll back via Render API if `/health` or `/api/config` fails after deploy.
- To upgrade Render itself to built-in zero-downtime + multi-instance blue/green preview environments, upgrade the service plan in the Render dashboard from `free` to `starter` or higher (paid Render plan — not changed automatically here).
