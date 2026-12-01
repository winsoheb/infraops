# ==============================================================================
# InfraOps Backend Dockerfile (Node.js + Express + TypeScript + Prisma)
# Compatible with Windows Dev and Ubuntu Server 24.04 Production
# ==============================================================================

# Base image
FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl wget

# Development stage
FROM base AS development
ENV NODE_ENV=development

# Install dependencies
COPY backend/package.json ./backend/
COPY prisma ./prisma/
WORKDIR /app/backend
RUN npm install

# Copy source
COPY backend ./
RUN npx prisma generate --schema=../prisma/schema.prisma

EXPOSE 4000
CMD ["npm", "run", "dev"]

# Build stage
FROM base AS builder
WORKDIR /app
COPY backend/package.json ./backend/
COPY prisma ./prisma/
WORKDIR /app/backend
RUN npm install
COPY backend ./
RUN npx prisma generate --schema=../prisma/schema.prisma
RUN npm run build

# Production runner stage
FROM base AS production
ENV NODE_ENV=production
WORKDIR /app/backend

COPY backend/package.json ./
RUN npm install --only=production
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/backend/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/backend/node_modules/@prisma ./node_modules/@prisma

USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
