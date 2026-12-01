# ==============================================================================
# InfraOps Frontend Dockerfile (Next.js 15 App Router + React 19 + Tailwind CSS)
# Compatible with Windows Dev and Ubuntu Server 24.04 Production
# ==============================================================================

# Base image
FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache libc6-compat wget

# Development stage
FROM base AS development
ENV NODE_ENV=development
WORKDIR /app/frontend

COPY frontend/package.json ./
RUN npm install

COPY frontend ./

EXPOSE 3000
CMD ["npm", "run", "dev"]

# Builder stage
FROM base AS builder
WORKDIR /app/frontend
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY frontend/package.json ./
RUN npm install

COPY frontend ./
RUN npm run build

# Production runner stage
FROM base AS production
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/frontend

COPY frontend/package.json ./
RUN npm install --only=production
COPY --from=builder /app/frontend/.next ./.next
COPY --from=builder /app/frontend/public ./public
COPY --from=builder /app/frontend/next.config.js ./next.config.js

USER node
EXPOSE 3000
CMD ["npm", "run", "start"]
