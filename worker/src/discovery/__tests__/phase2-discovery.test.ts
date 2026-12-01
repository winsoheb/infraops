import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import type { DiscoveryCommandId, SshCommandResult, SshExecutor } from "../discovery.types.js";
import { discoverLinuxApache } from "../linux/apache.discovery.js";
import { discoverLinuxDocker } from "../linux/docker.discovery.js";
import { discoverLinuxNginx } from "../linux/nginx.discovery.js";
import { discoverLinuxServices } from "../linux/services.discovery.js";
import { discoverLinuxSoftware } from "../linux/software.discovery.js";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";
import { persistDiscoveryReport } from "../../processors/discovery.processor.js";

function mockSsh(responses: Partial<Record<DiscoveryCommandId, string>>): SshExecutor {
  return {
    async run(commandId: DiscoveryCommandId): Promise<SshCommandResult> {
      return {
        commandId,
        stdout: responses[commandId] ?? "",
        stderr: "",
        exitCode: 0,
        truncated: false,
        durationMs: 1,
      };
    },
  };
}

describe("Phase 2 Discovery Modules: Software, Services, Docker, Nginx & Apache", () => {
  it("discovers Debian/Ubuntu packages, runtimes, and security agents", async () => {
    const ssh = mockSsh({
      DPKG_LIST: "nginx\t1.24.0-2ubuntu7\tamd64\nfail2ban\t1.0.2-3\tall\n",
      RUNTIMES_CHECK: "node=v22.14.0\npython3=Python 3.12.3\n",
      SECURITY_AGENTS_CHECK: "fail2ban-client=/usr/bin/fail2ban-client\nufw=/usr/sbin/ufw\n",
    });

    const sw = await discoverLinuxSoftware(ssh);
    assert.equal(sw.packageManager, "dpkg");
    assert.equal(sw.packageCount, 2);
    assert.equal(sw.installedRuntimes.node, "v22.14.0");
    assert.ok(sw.securityAgents.includes("fail2ban"));
    assert.ok(sw.securityAgents.includes("ufw"));
  });

  it("discovers systemd services including enabled state and failed services", async () => {
    const ssh = mockSsh({
      SYSTEMCTL_SERVICES_JSON: JSON.stringify([
        { unit: "nginx.service", load: "loaded", active: "active", sub: "running", description: "A high performance web server" },
        { unit: "broken.service", load: "loaded", active: "failed", sub: "failed", description: "Failed test unit" },
      ]),
      SYSTEMCTL_UNIT_FILES: "nginx.service enabled\nbroken.service disabled\n",
    });

    const svc = await discoverLinuxServices(ssh);
    assert.equal(svc.initSystem, "systemd");
    assert.equal(svc.totalCount, 2);
    assert.equal(svc.activeCount, 1);
    assert.equal(svc.failedCount, 1);
    assert.equal(svc.failedServices[0]?.name, "broken.service");
    assert.equal(svc.services[0]?.enabledState, "enabled");
  });

  it("discovers Docker daemon, compose version, containers, networks, and volumes", async () => {
    const ssh = mockSsh({
      DOCKER_VERSION: "Docker version 27.5.1, build 9f9e405",
      DOCKER_COMPOSE_VERSION: "Docker Compose version v2.32.4",
      DOCKER_INFO_JSON: JSON.stringify({ ServerVersion: "27.5.1" }),
      DOCKER_PS_JSON: JSON.stringify({
        ID: "abc123456789",
        Names: "infraops-web",
        Image: "nginx:1.27-alpine",
        State: "running",
        Status: "Up 2 hours (healthy)",
        Ports: "0.0.0.0:80->80/tcp",
      }),
      DOCKER_INSPECT_META: "abc123456789\tunless-stopped\thealthy\n",
      DOCKER_NETWORKS_JSON: '{"Name":"bridge"}\n{"Name":"infraops-net"}\n',
      DOCKER_VOLUMES_JSON: '{"Name":"pg_data"}\n',
    });

    const docker = await discoverLinuxDocker(ssh);
    assert.equal(docker.installed, true);
    assert.equal(docker.daemonReachable, true);
    assert.equal(docker.serverVersion, "27.5.1");
    assert.equal(docker.composeVersion, "2.32.4");
    assert.deepEqual(docker.networks, ["bridge", "infraops-net"]);
    assert.deepEqual(docker.volumes, ["pg_data"]);
    assert.equal(docker.containersTotal, 1);
    assert.equal(docker.containers[0]?.healthStatus, "healthy");
    assert.equal(docker.containers[0]?.restartPolicy, "unless-stopped");
  });

  it("discovers Nginx server blocks, domains, ports, upstreams, and SSL", async () => {
    const ssh = mockSsh({
      NGINX_VERSION: "nginx version: nginx/1.24.0 (Ubuntu)",
      NGINX_SERVICE_STATUS: "active\n",
      NGINX_CONF_DUMP: `
        server {
          listen 443 ssl;
          server_name app.example.com;
          ssl_certificate /etc/letsencrypt/live/app.example.com/fullchain.pem;
          location / {
            proxy_pass http://127.0.0.1:3000;
          }
        }
      `,
    });

    const nginx = await discoverLinuxNginx(ssh);
    assert.equal(nginx.installed, true);
    assert.equal(nginx.version, "1.24.0");
    assert.equal(nginx.serviceStatus, "active");
    assert.equal(nginx.sites.length, 1);
    assert.equal(nginx.sites[0]?.domain, "app.example.com");
    assert.equal(nginx.sites[0]?.port, 443);
    assert.equal(nginx.sites[0]?.sslEnabled, true);
    assert.deepEqual(nginx.sites[0]?.upstreams, ["http://127.0.0.1:3000"]);
  });

  it("discovers Apache virtual hosts, ServerName, DocumentRoot, and SSL", async () => {
    const ssh = mockSsh({
      APACHE_VERSION: "Server version: Apache/2.4.58 (Ubuntu)",
      APACHE_SERVICE_STATUS: "active\n",
      APACHE_CONF_DUMP: `
        <VirtualHost *:80>
          ServerName portal.example.com
          ServerAlias www.portal.example.com
          DocumentRoot /var/www/portal
        </VirtualHost>
      `,
    });

    const apache = await discoverLinuxApache(ssh);
    assert.equal(apache.installed, true);
    assert.equal(apache.version, "2.4.58");
    assert.equal(apache.sites.length, 2);
    assert.equal(apache.sites[0]?.documentRoot, "/var/www/portal");
    assert.equal(apache.sites[0]?.sslEnabled, false);
  });
});

describe("Phase 2 PostgreSQL Persistence Integration", () => {
  const createdAssetIds: string[] = [];

  after(async () => {
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    await closePrismaConnection();
  });

  it("persists Software, Services, Docker, and Websites without duplicates on repeated discovery", async () => {
    const asset = await prisma.asset.create({
      data: {
        name: "Phase2 App Host",
        type: "SERVER",
        status: "UNKNOWN",
        ipAddress: "10.30.40.50",
        server: {
          create: {
            hostname: "app-host-01",
            osType: "Ubuntu",
          },
        },
      },
      include: { server: true },
    });
    createdAssetIds.push(asset.id);
    const serverId = asset.server!.id;

    const report = {
      discoveredAt: new Date().toISOString(),
      software: {
        packageManager: "dpkg" as const,
        packageCount: 1,
        packages: [
          {
            name: "nginx",
            version: "1.24.0",
            architecture: "amd64",
            packageManager: "dpkg" as const,
            isRuntime: true,
            isSecurityAgent: false,
          },
        ],
        installedRuntimes: { node: "v22.14.0" },
        securityAgents: ["ufw"],
      },
      services: {
        initSystem: "systemd" as const,
        totalCount: 1,
        activeCount: 1,
        failedCount: 0,
        failedServices: [],
        services: [
          {
            name: "nginx.service",
            loadState: "loaded",
            activeState: "active",
            subState: "running",
            enabledState: "enabled",
            description: "Nginx web server",
            isFailed: false,
          },
        ],
      },
      docker: {
        installed: true,
        daemonReachable: true,
        serverVersion: "27.5.1",
        composeVersion: "2.32.4",
        networks: ["bridge"],
        volumes: ["app_vol"],
        containersTotal: 1,
        containersRunning: 1,
        containers: [
          {
            id: "c1234567890",
            name: "api-container",
            image: "node:22-alpine",
            state: "running",
            status: "Up 1 hour",
            healthStatus: "healthy",
            restartPolicy: "unless-stopped",
            ports: "4000/tcp",
          },
        ],
      },
      nginx: {
        installed: true,
        version: "1.24.0",
        serviceStatus: "active",
        sites: [
          {
            name: "api.example.com",
            domain: "api.example.com",
            webServer: "nginx" as const,
            serviceStatus: "active",
            port: 443,
            documentRoot: null,
            upstreams: ["http://127.0.0.1:4000"],
            sslEnabled: true,
            sslDetails: "ssl_certificate configured",
          },
        ],
      },
      moduleErrors: {},
    };

    const params = {
      assetId: asset.id,
      serverId,
      existingHostname: "app-host-01",
      existingOsType: "Ubuntu",
      existingOsVersion: null,
      existingKernelVersion: null,
      existingCpuCores: null,
      existingRamTotalMb: null,
      existingDiskTotalGb: null,
      targetHost: "10.30.40.50",
      requestedBy: `test-${crypto.randomUUID()}`,
      startedAt: new Date(),
      completedAt: new Date(),
      report,
    };

    await persistDiscoveryReport(params);
    await persistDiscoveryReport(params);

    const [swCount, svcCount, dockerCount, siteCount] = await Promise.all([
      prisma.serverSoftware.count({ where: { serverId } }),
      prisma.serverService.count({ where: { serverId } }),
      prisma.dockerContainer.count({ where: { serverId } }),
      prisma.website.count({ where: { serverId } }),
    ]);

    assert.equal(swCount, 3); // nginx + node runtime + ufw security agent
    assert.equal(svcCount, 1);
    assert.equal(dockerCount, 1);
    assert.equal(siteCount, 1);
  });
});
