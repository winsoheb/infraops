# InfraOps – Production Deployment Guide

## 1. Required Production Environment Variables
Before starting production containers, configure `.env` with strong secrets:
- `POSTGRES_PASSWORD`: strong unique database password
- `JWT_SECRET`: minimum 32-byte random secret (`openssl rand -hex 32`)
- `SSH_CREDENTIALS_ENCRYPTION_KEY`: 64-char hex AES-256-GCM master key (`openssl rand -hex 32`)
- `CORS_ORIGIN`: exact production origin (e.g. `https://infraops.company.com`)
- `NEXT_PUBLIC_API_URL`: `/api` (when served behind `nginx` reverse proxy)

## 2. Production Stack Startup
```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## 3. Apply Database Migrations
```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec backend npx prisma migrate deploy --schema=../prisma/schema.prisma
```

## 4. CI Verification
Every push and pull request to `main` triggers `.github/workflows/ci.yml`, running PostgreSQL + Redis service containers, Prisma migrations, backend & worker TypeScript/build/tests, and Next.js production build checks.
