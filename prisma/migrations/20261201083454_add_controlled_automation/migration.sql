-- CreateEnum
CREATE TYPE "AutomationRunStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "automation_runbooks" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "actionKey" VARCHAR(100) NOT NULL,
    "riskLevel" VARCHAR(20) NOT NULL DEFAULT 'LOW',
    "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "automation_runbooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_runs" (
    "id" UUID NOT NULL,
    "runbookId" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "requestedById" UUID,
    "approvedById" UUID,
    "status" "AutomationRunStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "reason" TEXT,
    "rejectionReason" TEXT,
    "output" TEXT,
    "errorMessage" TEXT,
    "durationMs" INTEGER,
    "approvedAt" TIMESTAMPTZ,
    "startedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "automation_runbooks_key_key" ON "automation_runbooks"("key");

-- CreateIndex
CREATE INDEX "automation_runbooks_isEnabled_idx" ON "automation_runbooks"("isEnabled");

-- CreateIndex
CREATE INDEX "automation_runs_status_createdAt_idx" ON "automation_runs"("status", "createdAt");

-- CreateIndex
CREATE INDEX "automation_runs_serverId_idx" ON "automation_runs"("serverId");

-- CreateIndex
CREATE INDEX "automation_runs_runbookId_idx" ON "automation_runs"("runbookId");

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_runbookId_fkey" FOREIGN KEY ("runbookId") REFERENCES "automation_runbooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
