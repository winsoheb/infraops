# InfraOps – Isolated Demo Mode Architecture

## Overview
Demo Mode enables stakeholders, managers, and evaluators to explore InfraOps interactively without configuring SSH keys, connecting to production Linux servers, or modifying production PostgreSQL data.

## Entry & Exit
- **Enter Demo Mode:** `POST /api/auth/demo-login` (accessible from the **Enter Interactive Demo Mode** button on `/login`).
- **Exit Demo Mode:** `POST /api/auth/demo-exit` (or clicking **Exit Demo Mode** in the persistent amber Demo Mode banner in `Header.tsx`).

## Security & Data Isolation Architecture
1. **Separate JWT & Redis Session Boundary:**
   - Demo login issues an `HttpOnly` JWT cookie with `isDemo: true`, `role: "DEMO_ADMIN"` (never `SUPER_ADMIN`), and a per-session Redis dataset key `demo:dataset:<sessionId>` (24-hour TTL).
2. **Airtight API Interception (`demoIsolationMiddleware`):**
   - Mounted on `/api` before all protected module routers in `backend/src/app.ts`.
   - When `isDemo === true`, requests are served exclusively from `demo:dataset:<sessionId>` and **never** reach PostgreSQL repositories, `ssh.connector.ts`, `ServerCredential`, or BullMQ queues (`infraops-discovery`, `infraops-monitoring`, `infraops-alerts`, `infraops-notifications`, `infraops-automation`).
3. **Hard-Blocked Operations in Demo Mode (`403 Forbidden`):**
   - `/api/credentials/*` (real SSH private keys & passwords)
   - `/api/discovery/*` (real BullMQ SSH discovery jobs)
   - `POST/PATCH/DELETE /api/servers/*` (real server mutations)
   - `POST /api/automation/runs/*` (real SSH runbook execution)
4. **Demo Dataset Contents (`demo.seed.ts`):**
   - 12 Linux servers across Production, Staging, and Development (`Ubuntu`, `Debian`, `RHEL`, `Rocky`, `AlmaLinux`)
   - Multiple disk mounts, network interfaces, installed software, systemd services, Docker hosts/containers (including unhealthy `stg-worker-queue`), and Websites/SSL certificates
   - Active (`OPEN`, `ACKNOWLEDGED`) and `RESOLVED` alerts with events, comments, alert rules, sample users, and audit logs
   - Demo alert lifecycle actions (acknowledge, assign, comment, resolve) persist across page reloads within the isolated demo session and are purged on Exit Demo Mode.
