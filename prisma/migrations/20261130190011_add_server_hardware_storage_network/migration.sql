-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('SERVER', 'CLOUD_INSTANCE', 'PROXMOX_VM', 'DESKTOP', 'DOCKER_CONTAINER', 'WEBSITE');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ONLINE', 'OFFLINE', 'DEGRADED', 'MAINTENANCE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AuthType" AS ENUM ('PASSWORD', 'SSH_KEY', 'CERTIFICATE');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "roleId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "description" VARCHAR(255),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "permissionId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "type" "AssetType" NOT NULL,
    "status" "AssetStatus" NOT NULL DEFAULT 'UNKNOWN',
    "ipAddress" VARCHAR(45),
    "macAddress" VARCHAR(17),
    "location" VARCHAR(100),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servers" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "hostname" VARCHAR(255) NOT NULL,
    "osType" VARCHAR(50) NOT NULL,
    "osVersion" VARCHAR(100),
    "kernelVersion" VARCHAR(100),
    "cpuCores" INTEGER,
    "ramTotalMb" BIGINT,
    "diskTotalGb" DOUBLE PRECISION,
    "sshPort" INTEGER NOT NULL DEFAULT 22,
    "credentialId" UUID,
    "lastDiscoveredAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_hardware" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "cpuModel" VARCHAR(255),
    "cpuVendor" VARCHAR(100),
    "architecture" VARCHAR(50),
    "physicalCpuCount" INTEGER,
    "totalCores" INTEGER,
    "totalThreads" INTEGER,
    "cpuFrequencyMhz" DOUBLE PRECISION,
    "ramTotalBytes" BIGINT,
    "ramAvailableBytes" BIGINT,
    "ramUsedBytes" BIGINT,
    "ramFreeBytes" BIGINT,
    "swapTotalBytes" BIGINT,
    "swapUsedBytes" BIGINT,
    "swapFreeBytes" BIGINT,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_hardware_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_disks" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "deviceName" VARCHAR(255) NOT NULL,
    "diskModel" VARCHAR(255),
    "diskSizeBytes" BIGINT,
    "partitionName" VARCHAR(255),
    "filesystemType" VARCHAR(50),
    "mountPoint" VARCHAR(255) NOT NULL,
    "isRoot" BOOLEAN NOT NULL DEFAULT false,
    "totalBytes" BIGINT NOT NULL DEFAULT 0,
    "usedBytes" BIGINT NOT NULL DEFAULT 0,
    "availableBytes" BIGINT NOT NULL DEFAULT 0,
    "usagePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "inodeTotal" BIGINT,
    "inodeUsed" BIGINT,
    "inodeAvailable" BIGINT,
    "inodeUsagePercent" DOUBLE PRECISION,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_disks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_network_interfaces" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "interfaceName" VARCHAR(100) NOT NULL,
    "macAddress" VARCHAR(17),
    "ipv4Address" VARCHAR(45),
    "ipv6Address" VARCHAR(64),
    "ipv4Addresses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ipv6Addresses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "state" VARCHAR(30) NOT NULL,
    "rxBytes" BIGINT,
    "txBytes" BIGINT,
    "rxPackets" BIGINT,
    "txPackets" BIGINT,
    "rxErrors" BIGINT,
    "txErrors" BIGINT,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_network_interfaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_metric_snapshots" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "ramTotalBytes" BIGINT,
    "ramAvailableBytes" BIGINT,
    "ramUsedBytes" BIGINT,
    "swapUsedBytes" BIGINT,
    "rootDiskTotalBytes" BIGINT,
    "rootDiskUsedBytes" BIGINT,
    "rxBytesTotal" BIGINT,
    "txBytesTotal" BIGINT,
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_credentials" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "authType" "AuthType" NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "keyPassphrase" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_groups" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "color" VARCHAR(7),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "asset_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_group_members" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discovery_jobs" (
    "id" UUID NOT NULL,
    "targetRange" VARCHAR(255) NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "triggeredBy" VARCHAR(100),
    "assetId" UUID,
    "resultSummary" TEXT,
    "errorDetails" TEXT,
    "startedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "discovery_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" VARCHAR(100) NOT NULL,
    "resourceType" VARCHAR(100) NOT NULL,
    "resourceId" VARCHAR(100),
    "assetId" UUID,
    "details" TEXT,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(255),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_roleId_idx" ON "users"("roleId");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE INDEX "roles_name_idx" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_name_key" ON "permissions"("name");

-- CreateIndex
CREATE INDEX "permissions_name_idx" ON "permissions"("name");

-- CreateIndex
CREATE INDEX "role_permissions_roleId_idx" ON "role_permissions"("roleId");

-- CreateIndex
CREATE INDEX "role_permissions_permissionId_idx" ON "role_permissions"("permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_roleId_permissionId_key" ON "role_permissions"("roleId", "permissionId");

-- CreateIndex
CREATE INDEX "assets_type_idx" ON "assets"("type");

-- CreateIndex
CREATE INDEX "assets_status_idx" ON "assets"("status");

-- CreateIndex
CREATE INDEX "assets_ipAddress_idx" ON "assets"("ipAddress");

-- CreateIndex
CREATE UNIQUE INDEX "servers_assetId_key" ON "servers"("assetId");

-- CreateIndex
CREATE INDEX "servers_hostname_idx" ON "servers"("hostname");

-- CreateIndex
CREATE INDEX "servers_osType_idx" ON "servers"("osType");

-- CreateIndex
CREATE INDEX "servers_credentialId_idx" ON "servers"("credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "server_hardware_serverId_key" ON "server_hardware"("serverId");

-- CreateIndex
CREATE INDEX "server_disks_serverId_idx" ON "server_disks"("serverId");

-- CreateIndex
CREATE INDEX "server_disks_mountPoint_idx" ON "server_disks"("mountPoint");

-- CreateIndex
CREATE UNIQUE INDEX "server_disks_serverId_deviceName_mountPoint_key" ON "server_disks"("serverId", "deviceName", "mountPoint");

-- CreateIndex
CREATE INDEX "server_network_interfaces_serverId_idx" ON "server_network_interfaces"("serverId");

-- CreateIndex
CREATE UNIQUE INDEX "server_network_interfaces_serverId_interfaceName_key" ON "server_network_interfaces"("serverId", "interfaceName");

-- CreateIndex
CREATE INDEX "server_metric_snapshots_serverId_capturedAt_idx" ON "server_metric_snapshots"("serverId", "capturedAt");

-- CreateIndex
CREATE INDEX "server_credentials_name_idx" ON "server_credentials"("name");

-- CreateIndex
CREATE UNIQUE INDEX "asset_groups_name_key" ON "asset_groups"("name");

-- CreateIndex
CREATE INDEX "asset_groups_name_idx" ON "asset_groups"("name");

-- CreateIndex
CREATE INDEX "asset_group_members_assetId_idx" ON "asset_group_members"("assetId");

-- CreateIndex
CREATE INDEX "asset_group_members_groupId_idx" ON "asset_group_members"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "asset_group_members_assetId_groupId_key" ON "asset_group_members"("assetId", "groupId");

-- CreateIndex
CREATE INDEX "discovery_jobs_status_idx" ON "discovery_jobs"("status");

-- CreateIndex
CREATE INDEX "discovery_jobs_targetRange_idx" ON "discovery_jobs"("targetRange");

-- CreateIndex
CREATE INDEX "discovery_jobs_startedAt_idx" ON "discovery_jobs"("startedAt");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_resourceType_idx" ON "audit_logs"("resourceType");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_assetId_idx" ON "audit_logs"("assetId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servers" ADD CONSTRAINT "servers_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servers" ADD CONSTRAINT "servers_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "server_credentials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_hardware" ADD CONSTRAINT "server_hardware_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_disks" ADD CONSTRAINT "server_disks_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_network_interfaces" ADD CONSTRAINT "server_network_interfaces_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_metric_snapshots" ADD CONSTRAINT "server_metric_snapshots_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_group_members" ADD CONSTRAINT "asset_group_members_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_group_members" ADD CONSTRAINT "asset_group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "asset_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_jobs" ADD CONSTRAINT "discovery_jobs_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
