# InfraOps Development Setup Guide

## 1. System Requirements

### Host Environment
- **Operating System**: Windows 10/11 with WSL2 enabled.
- **Docker**: Docker Desktop for Windows (with Docker Compose v2+ / v5+).
- **Node.js**: v20+ or v24+ (installed on host).
- **IDE**: Visual Studio Code with Docker & Prisma extensions.

---

## 2. Initial Setup

### Step 1: Environment Variables
Create your local `.env` configuration file from the template:
```powershell
Copy-Item .env.example .env
```

Review `.env` to verify ports:
- `FRONTEND_PORT=3000`
- `BACKEND_PORT=4000`
- `POSTGRES_USER=infraops_user`
- `POSTGRES_PASSWORD=infraops_dev_secret_change_me`
- `POSTGRES_DB=infraops_db`

*(Note: Postgres and Redis do not open host ports to avoid port collision with any existing host services).*

---

## 3. Starting the Development Stack

### Build and Launch All Containers
```powershell
docker-compose up --build -d
```

### Inspect Container Health & Status
```powershell
docker-compose ps
```

Expected output:
```text
NAME                 IMAGE               COMMAND                  SERVICE             STATUS              PORTS
infraops-postgres-1  postgres:16-alpine  "docker-entrypoint.s…"   postgres            Up (healthy)        5432/tcp
infraops-redis-1     redis:7-alpine      "docker-entrypoint.s…"   redis               Up (healthy)        6379/tcp
infraops-backend-1   infraops-backend    "npm run dev"            backend             Up (healthy)        0.0.0.0:4000->4000/tcp
infraops-worker-1    infraops-worker     "npm run dev"            worker              Up                  
infraops-frontend-1  infraops-frontend   "npm run dev"            frontend            Up                  0.0.0.0:3000->3000/tcp
```

---

## 4. Validating the Stack

### Test Backend Health Endpoint
```powershell
Invoke-RestMethod -Uri http://localhost:4000/api/health
```
Response:
```json
{
  "status": "ok",
  "application": "InfraOps API"
}
```

### Test Frontend Access
Open your browser to:
- Dashboard: [http://localhost:3000](http://localhost:3000)
- Sign-In Portal: [http://localhost:3000/login](http://localhost:3000/login)

### Follow Live Service Logs
```powershell
# Follow all container logs
docker-compose logs -f

# Follow specific service
docker-compose logs -f backend
docker-compose logs -f worker
```

---

## 5. Working with Prisma & Database

### Run Database Migrations
```powershell
docker-compose exec backend npx prisma migrate dev --schema=../prisma/schema.prisma
```

### Open Prisma Studio Database Viewer
```powershell
docker-compose exec backend npx prisma studio --schema=../prisma/schema.prisma
```

---

## 6. Stopping & Resetting

### Stop containers (preserving volumes)
```powershell
docker-compose down
```

### Complete clean rebuild (without touching external host containers)
```powershell
docker-compose down
docker-compose up --build -d
```
