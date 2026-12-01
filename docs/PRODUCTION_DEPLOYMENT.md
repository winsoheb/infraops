# InfraOps – Production Deployment & Operations Guide

This guide covers deploying, securing, operating, backing up, and troubleshooting **InfraOps** in a production environment using Docker Compose (`docker-compose.yml` + `docker-compose.prod.yml`) and Nginx.

---

## 1. Production Architecture

```text
Internet / Corporate VPN
        │
        ▼ (HTTPS :443 / HTTP :80)
  [ Nginx Reverse Proxy ]  (infrastructure/nginx/infraops.conf)
     ├── /api/*  ──▶  [ Backend API :4000 ]  (Express + TypeScript + Prisma)
     └── /*      ──▶  [ Frontend UI :3000 ]  (Next.js 15 App Router)
                           │
        ┌──────────────────┼──────────────────┐
        ▼                  ▼                  ▼
  [ PostgreSQL 16 ]   [ Redis 7 ]      [ Worker Process ]
  (internal only)    (internal only)   ├── infraops-discovery
                                       ├── infraops-monitoring
                                       ├── infraops-alerts
                                       ├── infraops-notifications
                                       └── infraops-automation
```

- **PostgreSQL** and **Redis** are bound strictly to the internal `infraops-internal` Docker network with no host port exposure.
- **Nginx** is the sole public ingress, enforcing security headers, request size limits, and login rate-limiting (`15 req/min` burst `10` on `/api/auth/login`).

---

## 2. Prerequisites

- Linux host (Ubuntu 22.04/24.04 LTS or RHEL 9+) with Docker Engine `24+` and Docker Compose v2.
- Minimum recommended resources: **2 vCPU, 4 GB RAM, 30 GB SSD** (scale RAM/disk based on monitored server count and `MONITOR_RETENTION_DAYS`).
- TLS certificate (`fullchain.pem` and `privkey.pem`) for HTTPS termination at Nginx or an upstream load balancer.

---

## 3. Production Environment & Secrets Configuration

Copy `.env.example` to `.env` and generate strong, unique secrets:

```sh
cp .env.example .env
openssl rand -hex 32   # Use for JWT_SECRET
openssl rand -hex 32   # Use for SSH_CREDENTIALS_ENCRYPTION_KEY
openssl rand -hex 24   # Use for POSTGRES_PASSWORD
```

Required production variables in `.env`:

| Variable | Description | Example / Requirement |
| :--- | :--- | :--- |
| `NODE_ENV` | Runtime environment | `production` |
| `POSTGRES_USER` | PostgreSQL user | `infraops_prod` |
| `POSTGRES_PASSWORD` | Strong DB password | Random 24+ bytes |
| `POSTGRES_DB` | Database name | `infraops_db` |
| `JWT_SECRET` | JWT signing key | Minimum 32-char random hex |
| `JWT_ACCESS_EXPIRES_IN` | Session token lifetime | `15m` or `1h` |
| `SSH_CREDENTIALS_ENCRYPTION_KEY` | AES-256-GCM master key for SSH secrets & notification webhooks | **64-char hex** (stored outside PostgreSQL) |
| `CORS_ORIGIN` | Allowed frontend origin(s) | `https://infraops.company.com` |
| `NEXT_PUBLIC_API_URL` | API base URL used by browser | `/api` (when behind Nginx) |
| `MONITOR_RETENTION_DAYS` | Snapshot retention window | `30` (1–365) |
| `ALERT_EVAL_INTERVAL_MS` | Alert rule evaluation interval | `60000` |
| `NOTIFICATION_DISPATCH_INTERVAL_MS` | Notification dispatch interval | `30000` |

> **Warning:** Never lose `SSH_CREDENTIALS_ENCRYPTION_KEY`. All managed SSH private keys and notification channel secrets in PostgreSQL are encrypted with this key via AES-256-GCM. Back it up in a secure secrets manager (e.g., HashiCorp Vault, AWS Secrets Manager, or encrypted offline backup).

---

## 4. Build, Migrate & Start Production Stack

1. **Validate merged Compose configuration:**
   ```sh
   docker compose -f docker-compose.yml -f docker-compose.prod.yml config -q
   ```

2. **Build and start all containers:**
   ```sh
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```

3. **Apply Prisma database migrations (non-destructive):**
   ```sh
   docker compose -f docker-compose.yml -f docker-compose.prod.yml exec backend \
     npx prisma migrate deploy --schema=../prisma/schema.prisma
   ```

4. **Verify service health:**
   ```sh
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
   curl -fsS http://127.0.0.1/api/health
   ```

---

## 5. TLS / HTTPS Termination

In production, terminate TLS before exposing InfraOps to users:
- **Option A (Upstream Load Balancer / Cloudflare / AWS ALB):** Forward HTTPS `:443` traffic to Nginx `:80` and set `X-Forwarded-Proto: https` (so `Secure` HttpOnly cookies work properly).
- **Option B (Direct Nginx TLS):** Mount your certificates into the `nginx` service in `docker-compose.prod.yml` (`/etc/nginx/certs`) and add a `listen 443 ssl http2;` server block with HTTP-to-HTTPS redirect in `infrastructure/nginx/infraops.conf`.

---

## 6. Security & Access Control Checklist

- [ ] **Change default/dev secrets** (`JWT_SECRET`, `SSH_CREDENTIALS_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`).
- [ ] **Restrict `CORS_ORIGIN`** to your exact HTTPS domain.
- [ ] **SSH Host Key Verification:** Register managed Linux servers with their verified Ed25519/RSA host key fingerprint (`sshHostFingerprint`) so MITM connections are rejected.
- [ ] **Least-Privilege RBAC:**
  - `VIEWER`: Read-only access to dashboards, monitoring, alerts, and reports.
  - `OPERATOR`: Acknowledge/assign/resolve alerts, run approved discovery, request runbooks.
  - `INFRA_ADMIN`: Manage servers, credentials, alert rules, and notification channels.
  - `SUPER_ADMIN`: User/role administration and `automation:approve` runbook sign-off.
- [ ] **Audit Logging:** Review `/settings/audit-logs` or export `audit` reports from `/reports` for compliance.
- [ ] **Demo Mode:** Demo sessions (`isDemo: true`) are strictly isolated in Redis and blocked from real SSH, credentials, and production PostgreSQL tables.

---

## 7. Backup & Restore

### PostgreSQL Backup
```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "infraops_$(date +%F_%H%M).dump"
```

### PostgreSQL Restore
```sh
cat infraops_YYYY-MM-DD_HHMM.dump | docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists
```

### Redis Persistence
Redis runs with `--appendonly yes` backed by the `infraops_redis_data` Docker volume.

---

## 8. Operations & Troubleshooting

- **Inspect worker logs (monitoring, alerts, notifications, discovery, automation):**
  ```sh
  docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f --tail=100 worker
  ```
- **Inspect backend API logs:**
  ```sh
  docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f --tail=100 backend
  ```
- **Common Issues:**
  - *403 CSRF token validation failed:* Ensure `CORS_ORIGIN` matches the browser origin and `X-Forwarded-Proto` is `https` when `NODE_ENV=production` (`Secure` cookies require HTTPS).
  - *SSH credential decryption error:* Verify `SSH_CREDENTIALS_ENCRYPTION_KEY` matches the key used when credentials were created.
  - *Stale monitoring alerts:* Check `worker` logs for SSH connectivity or increase `staleAfterSec` on the corresponding `AlertRule`.
