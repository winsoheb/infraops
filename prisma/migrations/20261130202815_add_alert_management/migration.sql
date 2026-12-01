-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "AlertEventType" AS ENUM ('CREATED', 'UPDATED', 'ACKNOWLEDGED', 'ASSIGNED', 'COMMENTED', 'SUPPRESSED', 'RESOLVED', 'REOPENED');

-- CreateTable
CREATE TABLE "alert_rules" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(50) NOT NULL,
    "metricKey" VARCHAR(100) NOT NULL,
    "operator" VARCHAR(16) NOT NULL,
    "threshold" DOUBLE PRECISION,
    "severity" "AlertSeverity" NOT NULL DEFAULT 'WARNING',
    "evaluationWindowSec" INTEGER NOT NULL DEFAULT 300,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 1,
    "staleAfterSec" INTEGER NOT NULL DEFAULT 600,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "suppressUntil" TIMESTAMPTZ,
    "maintenanceWindow" VARCHAR(255),
    "targetAssetId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "alert_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "fingerprint" VARCHAR(255) NOT NULL,
    "activeFingerprint" VARCHAR(255),
    "ruleId" UUID,
    "assetId" UUID,
    "serverId" UUID,
    "websiteId" UUID,
    "category" VARCHAR(50) NOT NULL,
    "resourceKey" VARCHAR(255),
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "firstDetectedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDetectedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedById" UUID,
    "acknowledgedAt" TIMESTAMPTZ,
    "assignedToId" UUID,
    "assignedAt" TIMESTAMPTZ,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMPTZ,
    "suppressedUntil" TIMESTAMPTZ,
    "observedValue" VARCHAR(255),
    "thresholdValue" VARCHAR(255),
    "consecutiveCount" INTEGER NOT NULL DEFAULT 1,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_evaluation_states" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "fingerprint" VARCHAR(255) NOT NULL,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastStatus" VARCHAR(30) NOT NULL,
    "lastObservedValue" VARCHAR(255),
    "lastEvaluatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_evaluation_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_events" (
    "id" UUID NOT NULL,
    "alertId" UUID NOT NULL,
    "eventType" "AlertEventType" NOT NULL,
    "actorId" UUID,
    "previousStatus" "AlertStatus",
    "newStatus" "AlertStatus",
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_comments" (
    "id" UUID NOT NULL,
    "alertId" UUID NOT NULL,
    "authorId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "alert_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "alert_rules_key_key" ON "alert_rules"("key");

-- CreateIndex
CREATE INDEX "alert_rules_category_idx" ON "alert_rules"("category");

-- CreateIndex
CREATE INDEX "alert_rules_isEnabled_idx" ON "alert_rules"("isEnabled");

-- CreateIndex
CREATE INDEX "alert_rules_targetAssetId_idx" ON "alert_rules"("targetAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_activeFingerprint_key" ON "alerts"("activeFingerprint");

-- CreateIndex
CREATE INDEX "alerts_fingerprint_idx" ON "alerts"("fingerprint");

-- CreateIndex
CREATE INDEX "alerts_status_severity_idx" ON "alerts"("status", "severity");

-- CreateIndex
CREATE INDEX "alerts_category_idx" ON "alerts"("category");

-- CreateIndex
CREATE INDEX "alerts_assetId_idx" ON "alerts"("assetId");

-- CreateIndex
CREATE INDEX "alerts_serverId_idx" ON "alerts"("serverId");

-- CreateIndex
CREATE INDEX "alerts_websiteId_idx" ON "alerts"("websiteId");

-- CreateIndex
CREATE INDEX "alerts_ruleId_idx" ON "alerts"("ruleId");

-- CreateIndex
CREATE INDEX "alerts_lastDetectedAt_idx" ON "alerts"("lastDetectedAt");

-- CreateIndex
CREATE INDEX "alerts_resolvedAt_idx" ON "alerts"("resolvedAt");

-- CreateIndex
CREATE INDEX "alert_evaluation_states_fingerprint_idx" ON "alert_evaluation_states"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "alert_evaluation_states_ruleId_fingerprint_key" ON "alert_evaluation_states"("ruleId", "fingerprint");

-- CreateIndex
CREATE INDEX "alert_events_alertId_createdAt_idx" ON "alert_events"("alertId", "createdAt");

-- CreateIndex
CREATE INDEX "alert_comments_alertId_createdAt_idx" ON "alert_comments"("alertId", "createdAt");

-- AddForeignKey
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_targetAssetId_fkey" FOREIGN KEY ("targetAssetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "alert_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_evaluation_states" ADD CONSTRAINT "alert_evaluation_states_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "alert_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_comments" ADD CONSTRAINT "alert_comments_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_comments" ADD CONSTRAINT "alert_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
