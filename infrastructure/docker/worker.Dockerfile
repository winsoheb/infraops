# ==============================================================================
# InfraOps Background Worker Dockerfile (Node.js + BullMQ + Redis + TypeScript)
# Compatible with Windows Dev and Ubuntu Server 24.04 Production
# ==============================================================================

# Base image
FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl

# Development stage
FROM base AS development
ENV NODE_ENV=development

# Install dependencies
COPY worker/package.json ./worker/
COPY prisma ./prisma/
WORKDIR /app/worker
RUN npm install

# Copy source
COPY worker ./
RUN npx prisma generate --schema=../prisma/schema.prisma

CMD ["npm", "run", "dev"]

# Build stage
FROM base AS builder
WORKDIR /app
COPY worker/package.json ./worker/
COPY prisma ./prisma/
WORKDIR /app/worker
RUN npm install
COPY worker ./
RUN npx prisma generate --schema=../prisma/schema.prisma
RUN npm run build

# Production runner stage
FROM base AS production
ENV NODE_ENV=production
WORKDIR /app/worker

COPY worker/package.json ./
RUN npm install --only=production
COPY --from=builder /app/worker/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/worker/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/worker/node_modules/@prisma ./node_modules/@prisma

USER node
CMD ["node", "dist/index.js"]
