# InfraOps Architecture Documentation

## 1. System Overview

InfraOps employs a **Modular Monolith** architecture. This pattern provides the maintainability and operational simplicity of a unified codebase while maintaining strict architectural boundaries between the presentation, core business logic, persistence, and background asynchronous processing layers.

```
                              ┌──────────────────────────────────┐
                              │           Client Tier            │
                              │ Next.js 15 App Router (SSR/CSR)  │
                              │           Port 3000              │
                              └──────────────────────────────────┘
                                               │
                                       HTTP / REST API
                                               │
                                               ▼
                              ┌──────────────────────────────────┐
                              │           Backend API            │
                              │     Express.js + TypeScript      │
                              │           Port 4000              │
                              └──────────────────────────────────┘
                                     │                    │
                              Prisma Queries         Enqueue Jobs
                                     │                    │
                                     ▼                    ▼
                    ┌───────────────────────────┐  ┌───────────────────────────┐
                    │      PostgreSQL 16        │  │          Redis 7          │
                    │   Isolated Internal Net   │  │   Isolated Internal Net   │
                    └───────────────────────────┘  └───────────────────────────┘
                                     ▲                    ▲
                                     │                    │
                              Prisma Updates       Consume Jobs
                                     │                    │
                              ┌──────────────────────────────────┐
                              │        Background Worker         │
                              │         BullMQ + Node.js         │
                              │      (SSH & Discovery Scans)     │
                              └──────────────────────────────────┘
```

---

## 2. Core Modules

### 2.1 Frontend (`frontend/`)
- **Framework**: Next.js 15 App Router with React 19.
- **Styling**: Tailwind CSS with customized HSL theme variables supporting seamless Dark/Light switching.
- **Components**: Shadcn UI conventions, Lucide React icons, and Recharts visualization.
- **State & Data Fetching**: Server Components where appropriate, client hooks for live telemetry.

### 2.2 Backend (`backend/`)
- **Runtime**: Node.js 22 with Express.js.
- **Validation**: Strict schema validation at the HTTP boundary via `zod`.
- **Telemetry**: Winston structured logging (JSON formatted in production, colorized in development).
- **Error Handling**: Centralized error middleware handling operational vs programmer errors with unified JSON responses.
- **Security**: `helmet` headers, configurable `cors` origin controls, and non-root execution.

### 2.3 Persistence (`prisma/` & PostgreSQL)
- **Database Engine**: PostgreSQL 16 Alpine.
- **Network Isolation**: PostgreSQL is strictly attached to the internal Docker bridge network (`infraops-internal`). No host port is published, eliminating conflicts with existing database instances on the host machine.
- **Persistence**: Managed through Docker named volume `infraops_postgres_data`.
- **Type Safety**: Prisma ORM auto-generates client types aligned with the schema.

### 2.4 Queue & Asynchronous Processing (`worker/` & Redis)
- **Queue Engine**: Redis 7 Alpine with BullMQ 5.
- **Worker Concurrency**: Configurable concurrent job processing per worker instance (default: 5).
- **Graceful Lifecycle**: Workers catch `SIGTERM` / `SIGINT` signals, pausing job intake and awaiting active job completion before disconnecting.

---

## 3. Network & Security Topology

| Service | Internal Hostname | Internal Port | Exposed Host Port | Access Rules |
| :--- | :--- | :--- | :--- | :--- |
| `frontend` | `frontend` | `3000` | `3000` | Publicly accessible via browser |
| `backend` | `backend` | `4000` | `4000` | Publicly accessible for API consumers |
| `worker` | `worker` | N/A | None | No inbound ports; pulls from Redis |
| `postgres` | `postgres` | `5432` | **None** | Internal network only; accessible to Backend & Worker |
| `redis` | `redis` | `6379` | **None** | Internal network only; accessible to Backend & Worker |

---

## 4. Ubuntu Server 24.04 Deployment Strategy

The application is structured to allow direct promotion from Windows development to production Ubuntu Server 24.04:

1. **Multi-Stage Builds**:
   All Dockerfiles define a `production` target that builds optimized output, prunes dev-dependencies, and drops root privileges (`USER node`).
2. **Reverse Proxy Ready**:
   In production, an Nginx reverse proxy or Traefik container can terminate TLS on ports 80/443, proxying traffic directly to `frontend:3000` and `backend:4000/api`.
3. **Environment Parity**:
   All environment-specific variables are supplied via standard `.env` files or container orchestration secrets (Kubernetes / Docker Swarm / Compose).
