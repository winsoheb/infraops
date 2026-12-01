-- AlterTable
ALTER TABLE "server_metric_snapshots" ADD COLUMN     "checkDurationMs" INTEGER,
ADD COLUMN     "cpuCoreCount" INTEGER,
ADD COLUMN     "cpuUsagePercent" DOUBLE PRECISION,
ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "isOnline" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "loadAvg1" DOUBLE PRECISION,
ADD COLUMN     "loadAvg15" DOUBLE PRECISION,
ADD COLUMN     "loadAvg5" DOUBLE PRECISION,
ADD COLUMN     "memoryUsagePercent" DOUBLE PRECISION,
ADD COLUMN     "ramCachedBytes" BIGINT,
ADD COLUMN     "sshReachable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "swapTotalBytes" BIGINT;

-- AlterTable
ALTER TABLE "servers" ADD COLUMN     "availabilityState" VARCHAR(30) NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "lastCheckDurationMs" INTEGER,
ADD COLUMN     "lastCheckedAt" TIMESTAMPTZ,
ADD COLUMN     "lastFailureReason" TEXT,
ADD COLUMN     "lastSshSuccessAt" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "disk_metric_snapshots" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "mountPoint" VARCHAR(255) NOT NULL,
    "filesystem" VARCHAR(255) NOT NULL,
    "totalBytes" BIGINT NOT NULL,
    "usedBytes" BIGINT NOT NULL,
    "availableBytes" BIGINT NOT NULL,
    "usagePercent" DOUBLE PRECISION NOT NULL,
    "inodeUsagePercent" DOUBLE PRECISION,
    "thresholdLevel" VARCHAR(20) NOT NULL DEFAULT 'OK',
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disk_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_metric_snapshots" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "interfaceName" VARCHAR(100) NOT NULL,
    "rxBytes" BIGINT NOT NULL,
    "txBytes" BIGINT NOT NULL,
    "rxPackets" BIGINT,
    "txPackets" BIGINT,
    "rxErrors" BIGINT,
    "txErrors" BIGINT,
    "rxBytesPerSec" DOUBLE PRECISION,
    "txBytesPerSec" DOUBLE PRECISION,
    "counterReset" BOOLEAN NOT NULL DEFAULT false,
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "network_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docker_metric_snapshots" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "daemonAvailable" BOOLEAN NOT NULL,
    "runningCount" INTEGER NOT NULL DEFAULT 0,
    "stoppedCount" INTEGER NOT NULL DEFAULT 0,
    "unhealthyCount" INTEGER NOT NULL DEFAULT 0,
    "totalRestartCount" INTEGER NOT NULL DEFAULT 0,
    "containersMeta" TEXT,
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "docker_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_metric_snapshots" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "serviceName" VARCHAR(255) NOT NULL,
    "activeState" VARCHAR(50) NOT NULL,
    "isFailed" BOOLEAN NOT NULL DEFAULT false,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_metric_snapshots" (
    "id" UUID NOT NULL,
    "websiteId" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "statusCode" INTEGER,
    "responseTimeMs" INTEGER,
    "isAvailable" BOOLEAN NOT NULL DEFAULT false,
    "isRedirect" BOOLEAN NOT NULL DEFAULT false,
    "redirectUrl" VARCHAR(500),
    "errorCategory" VARCHAR(50),
    "errorMessage" TEXT,
    "sslIssuer" VARCHAR(255),
    "sslSubject" VARCHAR(255),
    "sslExpiresAt" TIMESTAMPTZ,
    "sslDaysRemaining" INTEGER,
    "sslValid" BOOLEAN,
    "sslWarningLevel" VARCHAR(30),
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "disk_metric_snapshots_serverId_capturedAt_idx" ON "disk_metric_snapshots"("serverId", "capturedAt");

-- CreateIndex
CREATE INDEX "disk_metric_snapshots_serverId_mountPoint_capturedAt_idx" ON "disk_metric_snapshots"("serverId", "mountPoint", "capturedAt");

-- CreateIndex
CREATE INDEX "disk_metric_snapshots_capturedAt_idx" ON "disk_metric_snapshots"("capturedAt");

-- CreateIndex
CREATE INDEX "network_metric_snapshots_serverId_interfaceName_capturedAt_idx" ON "network_metric_snapshots"("serverId", "interfaceName", "capturedAt");

-- CreateIndex
CREATE INDEX "network_metric_snapshots_capturedAt_idx" ON "network_metric_snapshots"("capturedAt");

-- CreateIndex
CREATE INDEX "docker_metric_snapshots_serverId_capturedAt_idx" ON "docker_metric_snapshots"("serverId", "capturedAt");

-- CreateIndex
CREATE INDEX "docker_metric_snapshots_capturedAt_idx" ON "docker_metric_snapshots"("capturedAt");

-- CreateIndex
CREATE INDEX "service_metric_snapshots_serverId_capturedAt_idx" ON "service_metric_snapshots"("serverId", "capturedAt");

-- CreateIndex
CREATE INDEX "service_metric_snapshots_serverId_serviceName_capturedAt_idx" ON "service_metric_snapshots"("serverId", "serviceName", "capturedAt");

-- CreateIndex
CREATE INDEX "service_metric_snapshots_capturedAt_idx" ON "service_metric_snapshots"("capturedAt");

-- CreateIndex
CREATE INDEX "website_metric_snapshots_websiteId_capturedAt_idx" ON "website_metric_snapshots"("websiteId", "capturedAt");

-- CreateIndex
CREATE INDEX "website_metric_snapshots_serverId_capturedAt_idx" ON "website_metric_snapshots"("serverId", "capturedAt");

-- CreateIndex
CREATE INDEX "website_metric_snapshots_capturedAt_idx" ON "website_metric_snapshots"("capturedAt");

-- CreateIndex
CREATE INDEX "server_metric_snapshots_capturedAt_idx" ON "server_metric_snapshots"("capturedAt");

-- AddForeignKey
ALTER TABLE "disk_metric_snapshots" ADD CONSTRAINT "disk_metric_snapshots_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_metric_snapshots" ADD CONSTRAINT "network_metric_snapshots_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "docker_metric_snapshots" ADD CONSTRAINT "docker_metric_snapshots_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_metric_snapshots" ADD CONSTRAINT "service_metric_snapshots_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_metric_snapshots" ADD CONSTRAINT "website_metric_snapshots_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
