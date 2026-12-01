-- CreateTable
CREATE TABLE "server_software" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "version" VARCHAR(255) NOT NULL,
    "architecture" VARCHAR(50),
    "packageManager" VARCHAR(30) NOT NULL,
    "isRuntime" BOOLEAN NOT NULL DEFAULT false,
    "isSecurityAgent" BOOLEAN NOT NULL DEFAULT false,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_software_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_services" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "loadState" VARCHAR(50) NOT NULL,
    "activeState" VARCHAR(50) NOT NULL,
    "subState" VARCHAR(50) NOT NULL,
    "enabledState" VARCHAR(50) NOT NULL DEFAULT 'unknown',
    "description" VARCHAR(500) NOT NULL,
    "isFailed" BOOLEAN NOT NULL DEFAULT false,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "server_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docker_hosts" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "installed" BOOLEAN NOT NULL DEFAULT false,
    "daemonRunning" BOOLEAN NOT NULL DEFAULT false,
    "dockerVersion" VARCHAR(100),
    "composeVersion" VARCHAR(100),
    "networks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "volumes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "docker_hosts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docker_containers" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "containerId" VARCHAR(128) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "image" VARCHAR(255) NOT NULL,
    "state" VARCHAR(50) NOT NULL,
    "status" VARCHAR(255) NOT NULL,
    "healthStatus" VARCHAR(50),
    "restartPolicy" VARCHAR(50),
    "ports" TEXT NOT NULL,
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "docker_containers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "websites" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "domain" VARCHAR(255) NOT NULL,
    "webServer" VARCHAR(50) NOT NULL,
    "serviceStatus" VARCHAR(50) NOT NULL DEFAULT 'unknown',
    "port" INTEGER NOT NULL DEFAULT 80,
    "documentRoot" VARCHAR(500),
    "upstreams" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sslEnabled" BOOLEAN NOT NULL DEFAULT false,
    "sslDetails" VARCHAR(255),
    "lastDiscoveredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "websites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "server_software_serverId_idx" ON "server_software"("serverId");

-- CreateIndex
CREATE INDEX "server_software_isRuntime_idx" ON "server_software"("isRuntime");

-- CreateIndex
CREATE INDEX "server_software_isSecurityAgent_idx" ON "server_software"("isSecurityAgent");

-- CreateIndex
CREATE UNIQUE INDEX "server_software_serverId_name_key" ON "server_software"("serverId", "name");

-- CreateIndex
CREATE INDEX "server_services_serverId_idx" ON "server_services"("serverId");

-- CreateIndex
CREATE INDEX "server_services_activeState_idx" ON "server_services"("activeState");

-- CreateIndex
CREATE INDEX "server_services_isFailed_idx" ON "server_services"("isFailed");

-- CreateIndex
CREATE UNIQUE INDEX "server_services_serverId_name_key" ON "server_services"("serverId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "docker_hosts_serverId_key" ON "docker_hosts"("serverId");

-- CreateIndex
CREATE INDEX "docker_containers_serverId_idx" ON "docker_containers"("serverId");

-- CreateIndex
CREATE INDEX "docker_containers_state_idx" ON "docker_containers"("state");

-- CreateIndex
CREATE UNIQUE INDEX "docker_containers_serverId_containerId_key" ON "docker_containers"("serverId", "containerId");

-- CreateIndex
CREATE INDEX "websites_serverId_idx" ON "websites"("serverId");

-- CreateIndex
CREATE INDEX "websites_domain_idx" ON "websites"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "websites_serverId_domain_port_key" ON "websites"("serverId", "domain", "port");

-- AddForeignKey
ALTER TABLE "server_software" ADD CONSTRAINT "server_software_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_services" ADD CONSTRAINT "server_services_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "docker_hosts" ADD CONSTRAINT "docker_hosts_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "docker_containers" ADD CONSTRAINT "docker_containers_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "websites" ADD CONSTRAINT "websites_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
