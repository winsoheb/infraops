# InfraOps – Modern Infrastructure Management Platform

InfraOps is a production-ready, modular monolith infrastructure management platform designed for enterprise IT operations. It provides automated server discovery, hardware/OS inventory tracking, health monitoring, background job automation, and remote SSH configuration across hybrid cloud and bare-metal servers.

---

## 🚀 Technology Stack

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend** | Next.js (App Router) | `15.1.7` / React `19.0.0` | Enterprise dashboard UI |
| **UI Components** | Tailwind CSS + Shadcn | `3.4.17` | Responsive dark/light interface |
| **Charts** | Recharts | `2.15.1` | Infrastructure analytics |
| **Backend API** | Node.js + Express.js | `4.21.2` | Core RESTful API |
| **Language** | TypeScript (Strict Mode) | `5.7.3` | Type safety across entire codebase |
| **Database** | PostgreSQL | `16-alpine` | Relational storage & audit log |
| **ORM** | Prisma ORM | `6.4.1` | Schema migrations & type-safe queries |
| **Queue & Cache**| Redis + BullMQ | Redis `7-alpine` / BullMQ `5.41.6` | Distributed job processing |
| **Deployment** | Docker Compose | Spec v5.x | Containerized development & deployment |

---

## 📁 Repository Structure

```text
infraops/
├── frontend/                     # Next.js 15 App Router Frontend
│   ├── src/app/                  # Pages: Dashboard, Login, Layout
│   └── src/components/           # Enterprise Sidebar, Header, Widgets
├── backend/                      # Express.js REST API
│   ├── src/config/               # Zod Environment validation
│   ├── src/lib/                  # Prisma client, Winston logger
│   └── src/routes/               # Route controllers (/api/health)
├── worker/                       # Asynchronous Background Worker
│   ├── src/processors/           # BullMQ job processors (Discovery)
│   └── src/queues/               # Worker event listeners
├── prisma/                       # Prisma ORM Schema & Migrations
│   └── schema.prisma             # PostgreSQL schema definition
├── infrastructure/               # DevOps & Container Assets
│   ├── docker/                   # Dockerfiles (backend, frontend, worker)
│   └── nginx/                    # Reverse proxy configurations
├── docs/                         # Engineering Documentation
│   ├── architecture.md           # Architecture specifications
│   ├── database.md               # Data dictionary & ER diagram
│   └── development-setup.md      # Local setup and workflow
├── docker-compose.yml            # Multi-container orchestration
├── .env.example                  # Environment configuration template
└── README.md                     # Platform overview
```

---

## ⚡ Quick Start

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows with WSL2 backend or Ubuntu Linux)
- [Node.js](https://nodejs.org/) v20+ / v22+
- Docker Compose v2+ / v5+

### 1. Clone & Configure Environment
```bash
cp .env.example .env
```

### 2. Launch the Application Stack
```bash
docker-compose up --build -d
```

### 3. Check Service Status
```bash
docker-compose ps
```

### 4. Access Platform Interfaces
- **Web Dashboard**: [http://localhost:3000](http://localhost:3000)
- **Login Portal**: [http://localhost:3000/login](http://localhost:3000/login)
- **Backend API Health**: [http://localhost:4000/api/health](http://localhost:4000/api/health)

---

## 🛡️ Production & Documentation

The application is built with multi-stage production Dockerfiles, non-root containers, Nginx reverse proxy support, and GitHub Actions CI.

- [Production Deployment & Operations Guide](docs/PRODUCTION_DEPLOYMENT.md)
- [Architecture Specification](docs/architecture.md)
- [Database Schema & ER Reference](docs/database.md)
- [Development Setup](docs/development-setup.md)
- [Demo Mode Isolation Architecture](docs/DEMO_MODE.md)
- [Usability Audit](docs/USABILITY_AUDIT.md) | [UI Test Report](docs/UI_TEST_REPORT.md) | [Known Limitations](docs/KNOWN_LIMITATIONS.md)
