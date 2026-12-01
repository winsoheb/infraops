import crypto from "node:crypto";

export interface DemoServerRecord {
  id: string;
  assetId: string;
  name: string;
  hostname: string;
  ipAddress: string;
  environment: "Production" | "Staging" | "Development";
  osType: string;
  osDistribution: string;
  osVersion: string;
  kernelVersion: string;
  architecture: string;
  sshPort: number;
  availabilityState: "ONLINE" | "OFFLINE" | "SSH_UNREACHABLE";
  lastCheckedAt: string;
  lastSshSuccessAt: string | null;
  lastCheckDurationMs: number;
  lastFailureReason: string | null;
  cpuModel: string;
  totalCores: number;
  totalThreads: number;
  totalRamBytes: number;
  cpuUsagePercent: number;
  ramUsagePercent: number;
  loadAvg1: number;
  disks: Array<{
    id: string;
    mountPoint: string;
    filesystem: string;
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    usagePercent: number;
    thresholdLevel: "OK" | "WARNING" | "CRITICAL";
  }>;
  networkInterfaces: Array<{
    id: string;
    interfaceName: string;
    ipv4Address: string;
    macAddress: string;
    state: string;
    rxBytesPerSec: number;
    txBytesPerSec: number;
  }>;
  software: Array<{
    id: string;
    name: string;
    version: string;
    packageManager: string;
    category: string;
  }>;
  services: Array<{
    id: string;
    name: string;
    activeState: string;
    enabledState: string;
    isFailed: boolean;
    description: string;
  }>;
}

export interface DemoAlertRecord {
  id: string;
  fingerprint: string;
  ruleId: string;
  assetId: string;
  serverId: string | null;
  websiteId: string | null;
  category: string;
  resourceKey: string;
  title: string;
  description: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "SUPPRESSED";
  firstDetectedAt: string;
  lastDetectedAt: string;
  acknowledgedBy: { id: string; firstName: string; lastName: string; email: string } | null;
  acknowledgedAt: string | null;
  assignedTo: { id: string; firstName: string; lastName: string; email: string } | null;
  assignedAt: string | null;
  resolvedBy: { id: string; firstName: string; lastName: string; email: string } | null;
  resolvedAt: string | null;
  observedValue: string;
  thresholdValue: string;
  occurrenceCount: number;
  events: Array<{
    id: string;
    eventType: string;
    previousStatus: string | null;
    newStatus: string | null;
    message: string;
    createdAt: string;
    actor: { id: string; firstName: string; lastName: string; email: string } | null;
  }>;
  comments: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { id: string; firstName: string; lastName: string; email: string } | null;
  }>;
}

export interface DemoDataset {
  sessionId: string;
  createdAt: string;
  servers: DemoServerRecord[];
  otherAssets: Array<{
    id: string;
    name: string;
    type: "CLOUD_INSTANCE" | "PROXMOX_VM" | "DESKTOP";
    status: string;
    ipAddress: string | null;
    location: string | null;
    tags: string[];
    groupMembers: Array<{ group: { id: string; name: string; color: string | null } }>;
    createdAt: string;
  }>;
  assetGroups: Array<{
    id: string;
    name: string;
    description: string;
    color: string;
    _count: { members: number };
  }>;
  dockerHosts: Array<{
    id: string;
    installed: boolean;
    daemonRunning: boolean;
    dockerVersion: string;
    composeVersion: string;
    networks: string[];
    volumes: string[];
    lastDiscoveredAt: string;
    server: { id: string; hostname: string; asset: { id: string; name: string; ipAddress: string } };
  }>;
  dockerContainers: Array<{
    id: string;
    containerId: string;
    name: string;
    image: string;
    state: string;
    status: string;
    healthStatus: string | null;
    restartPolicy: string;
    ports: string;
    lastDiscoveredAt: string;
    server: { id: string; hostname: string; asset: { id: string; name: string; ipAddress: string } };
  }>;
  websites: Array<{
    id: string;
    name: string;
    domain: string;
    webServer: string;
    serviceStatus: string;
    port: number;
    documentRoot: string;
    upstreams: string[];
    sslEnabled: boolean;
    sslDetails: string | null;
    isAvailable: boolean;
    statusCode: number | null;
    responseTimeMs: number | null;
    sslDaysRemaining: number | null;
    sslWarningLevel: string | null;
    lastDiscoveredAt: string;
    server: { id: string; hostname: string; asset: { id: string; name: string; ipAddress: string } };
  }>;
  alertRules: Array<{
    id: string;
    key: string;
    name: string;
    description: string;
    category: string;
    metricKey: string;
    operator: string;
    threshold: number;
    severity: "INFO" | "WARNING" | "CRITICAL";
    evaluationWindowSec: number;
    consecutiveFailures: number;
    staleAfterSec: number;
    isEnabled: boolean;
    isBuiltIn: boolean;
    suppressUntil: string | null;
  }>;
  alerts: DemoAlertRecord[];
  users: Array<{
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    isActive: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    details: string | null;
    success: boolean;
    ipAddress: string;
    createdAt: string;
    user: { id: string; email: string; firstName: string; lastName: string } | null;
  }>;
}

export function buildDemoDataset(sessionId: string): DemoDataset {
  const now = Date.now();
  const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString();

  const serverSpecs: Array<{
    name: string;
    hostname: string;
    ip: string;
    env: "Production" | "Staging" | "Development";
    os: string;
    ver: string;
    kernel: string;
    state: "ONLINE" | "OFFLINE" | "SSH_UNREACHABLE";
    cpu: number;
    ram: number;
    rootDisk: number;
    dataDisk?: { mount: string; pct: number };
    failedSvc?: string;
    failureReason?: string;
  }> = [
    { name: "prod-api-01", hostname: "prod-api-01.demo.internal", ip: "10.20.1.11", env: "Production", os: "Ubuntu", ver: "24.04 LTS", kernel: "6.8.0-45-generic", state: "ONLINE", cpu: 38.4, ram: 62.1, rootDisk: 48.2 },
    { name: "prod-api-02", hostname: "prod-api-02.demo.internal", ip: "10.20.1.12", env: "Production", os: "Ubuntu", ver: "24.04 LTS", kernel: "6.8.0-45-generic", state: "ONLINE", cpu: 94.2, ram: 71.5, rootDisk: 52.0 },
    { name: "prod-db-01", hostname: "prod-db-01.demo.internal", ip: "10.20.2.10", env: "Production", os: "Red Hat Enterprise Linux", ver: "9.4", kernel: "5.14.0-427.el9", state: "ONLINE", cpu: 54.0, ram: 78.9, rootDisk: 41.0, dataDisk: { mount: "/var/lib/postgresql", pct: 92.4 } },
    { name: "prod-db-02", hostname: "prod-db-02.demo.internal", ip: "10.20.2.11", env: "Production", os: "Red Hat Enterprise Linux", ver: "9.4", kernel: "5.14.0-427.el9", state: "ONLINE", cpu: 31.2, ram: 68.0, rootDisk: 39.5, dataDisk: { mount: "/var/lib/postgresql", pct: 64.0 } },
    { name: "prod-cache-01", hostname: "prod-cache-01.demo.internal", ip: "10.20.3.20", env: "Production", os: "Debian", ver: "12 Bookworm", kernel: "6.1.0-25-amd64", state: "ONLINE", cpu: 26.8, ram: 91.8, rootDisk: 33.4 },
    { name: "prod-edge-01", hostname: "prod-edge-01.demo.internal", ip: "10.20.0.5", env: "Production", os: "Ubuntu", ver: "22.04 LTS", kernel: "5.15.0-118-generic", state: "OFFLINE", cpu: 0, ram: 0, rootDisk: 44.1, failureReason: "TCP connection timed out on port 22" },
    { name: "stg-app-01", hostname: "stg-app-01.demo.internal", ip: "10.30.1.10", env: "Staging", os: "Rocky Linux", ver: "9.3", kernel: "5.14.0-362.el9", state: "ONLINE", cpu: 41.5, ram: 58.3, rootDisk: 61.2 },
    { name: "stg-web-01", hostname: "stg-web-01.demo.internal", ip: "10.30.1.15", env: "Staging", os: "Ubuntu", ver: "24.04 LTS", kernel: "6.8.0-45-generic", state: "ONLINE", cpu: 22.1, ram: 45.0, rootDisk: 37.8 },
    { name: "stg-db-01", hostname: "stg-db-01.demo.internal", ip: "10.30.2.10", env: "Staging", os: "AlmaLinux", ver: "9.4", kernel: "5.14.0-427.el9", state: "ONLINE", cpu: 19.7, ram: 52.4, rootDisk: 55.6 },
    { name: "dev-build-01", hostname: "dev-build-01.demo.internal", ip: "10.40.1.20", env: "Development", os: "Ubuntu", ver: "24.04 LTS", kernel: "6.8.0-45-generic", state: "ONLINE", cpu: 63.0, ram: 67.2, rootDisk: 82.6, failedSvc: "gitlab-runner.service" },
    { name: "dev-docker-01", hostname: "dev-docker-01.demo.internal", ip: "10.40.1.25", env: "Development", os: "Debian", ver: "12 Bookworm", kernel: "6.1.0-25-amd64", state: "ONLINE", cpu: 29.5, ram: 48.9, rootDisk: 49.0 },
    { name: "dev-sandbox-01", hostname: "dev-sandbox-01.demo.internal", ip: "10.40.1.30", env: "Development", os: "Rocky Linux", ver: "9.3", kernel: "5.14.0-362.el9", state: "ONLINE", cpu: 14.2, ram: 34.1, rootDisk: 28.4 },
  ];

  const servers: DemoServerRecord[] = serverSpecs.map((s, idx) => {
    const serverId = `demo-srv-${idx + 1}`;
    const assetId = `demo-asset-${idx + 1}`;
    const totalDisk = 200 * 1024 * 1024 * 1024;
    const usedRoot = Math.round((totalDisk * s.rootDisk) / 100);
    const disks: DemoServerRecord["disks"] = [
      {
        id: `${serverId}-disk-root`,
        mountPoint: "/",
        filesystem: "/dev/nvme0n1p1",
        totalBytes: totalDisk,
        usedBytes: usedRoot,
        availableBytes: totalDisk - usedRoot,
        usagePercent: s.rootDisk,
        thresholdLevel: s.rootDisk >= 90 ? "CRITICAL" : s.rootDisk >= 80 ? "WARNING" : "OK",
      },
    ];
    if (s.dataDisk) {
      const dataTotal = 500 * 1024 * 1024 * 1024;
      const dataUsed = Math.round((dataTotal * s.dataDisk.pct) / 100);
      disks.push({
        id: `${serverId}-disk-data`,
        mountPoint: s.dataDisk.mount,
        filesystem: "/dev/nvme1n1",
        totalBytes: dataTotal,
        usedBytes: dataUsed,
        availableBytes: dataTotal - dataUsed,
        usagePercent: s.dataDisk.pct,
        thresholdLevel:
          s.dataDisk.pct >= 90 ? "CRITICAL" : s.dataDisk.pct >= 80 ? "WARNING" : "OK",
      });
    }

    return {
      id: serverId,
      assetId,
      name: s.name,
      hostname: s.hostname,
      ipAddress: s.ip,
      environment: s.env,
      osType: "Linux",
      osDistribution: s.os,
      osVersion: s.ver,
      kernelVersion: s.kernel,
      architecture: "x86_64",
      sshPort: 22,
      availabilityState: s.state,
      lastCheckedAt: iso(-60_000),
      lastSshSuccessAt: s.state === "ONLINE" ? iso(-60_000) : iso(-900_000),
      lastCheckDurationMs: s.state === "ONLINE" ? 145 + idx * 12 : 15000,
      lastFailureReason: s.failureReason ?? null,
      cpuModel: "AMD EPYC 7543P 32-Core Processor",
      totalCores: 8,
      totalThreads: 16,
      totalRamBytes: 32 * 1024 * 1024 * 1024,
      cpuUsagePercent: s.cpu,
      ramUsagePercent: s.ram,
      loadAvg1: Number(((s.cpu / 100) * 6).toFixed(2)),
      disks,
      networkInterfaces: [
        {
          id: `${serverId}-eth0`,
          interfaceName: "eth0",
          ipv4Address: s.ip,
          macAddress: `52:54:00:1a:${(10 + idx).toString(16)}:01`,
          state: s.state === "ONLINE" ? "UP" : "DOWN",
          rxBytesPerSec: s.state === "ONLINE" ? 1_240_000 + idx * 80_000 : 0,
          txBytesPerSec: s.state === "ONLINE" ? 840_000 + idx * 55_000 : 0,
        },
      ],
      software: [
        { id: `${serverId}-sw-1`, name: "openssl", version: "3.0.13", packageManager: s.os === "Ubuntu" || s.os === "Debian" ? "apt" : "dnf", category: "Security" },
        { id: `${serverId}-sw-2`, name: "nginx", version: "1.24.0", packageManager: s.os === "Ubuntu" || s.os === "Debian" ? "apt" : "dnf", category: "Web Server" },
        { id: `${serverId}-sw-3`, name: "docker-ce", version: "27.1.1", packageManager: s.os === "Ubuntu" || s.os === "Debian" ? "apt" : "dnf", category: "Container Runtime" },
        { id: `${serverId}-sw-4`, name: "fail2ban", version: "1.0.2", packageManager: s.os === "Ubuntu" || s.os === "Debian" ? "apt" : "dnf", category: "Security Agent" },
      ],
      services: [
        { id: `${serverId}-svc-1`, name: "ssh.service", activeState: "active", enabledState: "enabled", isFailed: false, description: "OpenBSD Secure Shell server" },
        { id: `${serverId}-svc-2`, name: "docker.service", activeState: "active", enabledState: "enabled", isFailed: false, description: "Docker Application Container Engine" },
        { id: `${serverId}-svc-3`, name: "nginx.service", activeState: "active", enabledState: "enabled", isFailed: false, description: "A high performance web server" },
        ...(s.failedSvc
          ? [{ id: `${serverId}-svc-4`, name: s.failedSvc, activeState: "failed", enabledState: "enabled", isFailed: true, description: "GitLab CI Runner Service" }]
          : []),
      ],
    };
  });

  const demoUsers = [
    { id: "demo-user-admin", email: "demo.admin@infraops.demo", firstName: "Alex", lastName: "Mercer (Demo)", role: "DEMO_ADMIN", isActive: true, lastLoginAt: iso(-300_000), createdAt: iso(-86400_000 * 30) },
    { id: "demo-user-op", email: "sre.oncall@infraops.demo", firstName: "Priya", lastName: "Nair (Demo)", role: "OPERATOR", isActive: true, lastLoginAt: iso(-3600_000), createdAt: iso(-86400_000 * 20) },
    { id: "demo-user-view", email: "auditor@infraops.demo", firstName: "Sam", lastName: "Vance (Demo)", role: "VIEWER", isActive: true, lastLoginAt: iso(-7200_000), createdAt: iso(-86400_000 * 10) },
  ];

  const assetGroups = [
    { id: "demo-grp-1", name: "Production Core", description: "Mission-critical production APIs and edge nodes", color: "#ef4444", _count: { members: 4 } },
    { id: "demo-grp-2", name: "Database Tier", description: "PostgreSQL primary and read replicas", color: "#f59e0b", _count: { members: 3 } },
    { id: "demo-grp-3", name: "Staging & QA", description: "Pre-production verification cluster", color: "#3b82f6", _count: { members: 3 } },
  ];

  const dockerHosts = [servers[0]!, servers[6]!, servers[10]!].map((srv, i) => ({
    id: `demo-dh-${i + 1}`,
    installed: true,
    daemonRunning: true,
    dockerVersion: "27.1.1",
    composeVersion: "2.29.1",
    networks: ["bridge", "infraops-net"],
    volumes: ["pgdata", "redis_cache"],
    lastDiscoveredAt: iso(-120_000),
    server: { id: srv.id, hostname: srv.hostname, asset: { id: srv.assetId, name: srv.name, ipAddress: srv.ipAddress } },
  }));

  const dockerContainers = [
    { id: "demo-dc-1", containerId: "9f3a12bc8101", name: "prod-gateway", image: "nginx:1.27-alpine", state: "running", status: "Up 18 days (healthy)", healthStatus: "healthy", restartPolicy: "unless-stopped", ports: "0.0.0.0:443->443/tcp", lastDiscoveredAt: iso(-120_000), server: dockerHosts[0]!.server },
    { id: "demo-dc-2", containerId: "4b8e21fa9920", name: "prod-auth-api", image: "ghcr.io/infraops/auth:v2.4", state: "running", status: "Up 18 days (healthy)", healthStatus: "healthy", restartPolicy: "unless-stopped", ports: "4000/tcp", lastDiscoveredAt: iso(-120_000), server: dockerHosts[0]!.server },
    { id: "demo-dc-3", containerId: "7c1d90ef3312", name: "stg-worker-queue", image: "ghcr.io/infraops/worker:v2.5-rc1", state: "running", status: "Up 4 hours (unhealthy)", healthStatus: "unhealthy", restartPolicy: "always", ports: "6379/tcp", lastDiscoveredAt: iso(-120_000), server: dockerHosts[1]!.server },
    { id: "demo-dc-4", containerId: "2a9f44de1105", name: "dev-redis-test", image: "redis:7-alpine", state: "exited", status: "Exited (0) 2 days ago", healthStatus: null, restartPolicy: "no", ports: "", lastDiscoveredAt: iso(-120_000), server: dockerHosts[2]!.server },
  ];

  const websites = [
    { id: "demo-web-1", name: "InfraOps Portal", domain: "portal.infraops.demo", webServer: "nginx", serviceStatus: "active", port: 443, documentRoot: "/var/www/portal", upstreams: ["127.0.0.1:3000"], sslEnabled: true, sslDetails: "Let's Encrypt R3", isAvailable: true, statusCode: 200, responseTimeMs: 42, sslDaysRemaining: 14, sslWarningLevel: "WARNING_15D", lastDiscoveredAt: iso(-120_000), server: dockerHosts[0]!.server },
    { id: "demo-web-2", name: "Public API Gateway", domain: "api.infraops.demo", webServer: "nginx", serviceStatus: "active", port: 443, documentRoot: "/var/www/api", upstreams: ["127.0.0.1:4000"], sslEnabled: true, sslDetails: "Let's Encrypt R3", isAvailable: true, statusCode: 200, responseTimeMs: 28, sslDaysRemaining: 62, sslWarningLevel: "OK", lastDiscoveredAt: iso(-120_000), server: dockerHosts[0]!.server },
    { id: "demo-web-3", name: "Staging API", domain: "staging-api.infraops.demo", webServer: "nginx", serviceStatus: "active", port: 443, documentRoot: "/var/www/stg", upstreams: ["127.0.0.1:4001"], sslEnabled: true, sslDetails: "ZeroSSL", isAvailable: true, statusCode: 200, responseTimeMs: 118, sslDaysRemaining: 6, sslWarningLevel: "CRITICAL_7D", lastDiscoveredAt: iso(-120_000), server: dockerHosts[1]!.server },
  ];

  const alertRules: DemoDataset["alertRules"] = [
    { id: "demo-rule-1", key: "server-offline", name: "Server Offline or SSH Unreachable", description: "Triggers when a monitored server is offline or SSH unreachable.", category: "AVAILABILITY", metricKey: "server.availability", operator: "NEQ", threshold: 1, severity: "CRITICAL", evaluationWindowSec: 300, consecutiveFailures: 2, staleAfterSec: 600, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-2", key: "cpu-high", name: "High CPU Utilization", description: "Triggers when CPU exceeds 90%.", category: "CPU", metricKey: "cpu.usage_percent", operator: "GT", threshold: 90, severity: "CRITICAL", evaluationWindowSec: 300, consecutiveFailures: 2, staleAfterSec: 600, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-3", key: "ram-high", name: "High Memory Utilization", description: "Triggers when RAM exceeds 90%.", category: "RAM", metricKey: "ram.usage_percent", operator: "GT", threshold: 90, severity: "CRITICAL", evaluationWindowSec: 300, consecutiveFailures: 2, staleAfterSec: 600, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-4", key: "disk-warning", name: "Disk Usage Warning", description: "Triggers when disk exceeds 80%.", category: "DISK", metricKey: "disk.usage_percent", operator: "GT", threshold: 80, severity: "WARNING", evaluationWindowSec: 600, consecutiveFailures: 1, staleAfterSec: 900, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-5", key: "disk-critical", name: "Disk Usage Critical", description: "Triggers when disk exceeds 90%.", category: "DISK", metricKey: "disk.usage_percent", operator: "GT", threshold: 90, severity: "CRITICAL", evaluationWindowSec: 600, consecutiveFailures: 1, staleAfterSec: 900, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-6", key: "docker-container-unhealthy", name: "Docker Container Unhealthy", description: "Triggers when a container reports unhealthy.", category: "DOCKER", metricKey: "docker.unhealthy_count", operator: "GT", threshold: 0, severity: "WARNING", evaluationWindowSec: 300, consecutiveFailures: 2, staleAfterSec: 600, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-7", key: "service-failed", name: "Critical Systemd Service Failed", description: "Triggers on failed systemd units.", category: "SERVICE", metricKey: "service.failed", operator: "EQ", threshold: 1, severity: "CRITICAL", evaluationWindowSec: 300, consecutiveFailures: 1, staleAfterSec: 600, isEnabled: true, isBuiltIn: true, suppressUntil: null },
    { id: "demo-rule-8", key: "ssl-expiry-7d", name: "SSL Certificate Expiring (7 Days)", description: "Critical alert when SSL expires within 7 days.", category: "SSL", metricKey: "website.ssl_days_remaining", operator: "LTE", threshold: 7, severity: "CRITICAL", evaluationWindowSec: 86400, consecutiveFailures: 1, staleAfterSec: 172800, isEnabled: true, isBuiltIn: true, suppressUntil: null },
  ];

  const alerts: DemoAlertRecord[] = [
    {
      id: "demo-alert-1",
      fingerprint: "server-offline:server:demo-srv-6",
      ruleId: "demo-rule-1",
      assetId: "demo-asset-6",
      serverId: "demo-srv-6",
      websiteId: null,
      category: "AVAILABILITY",
      resourceKey: "prod-edge-01.demo.internal",
      title: "prod-edge-01 (prod-edge-01.demo.internal) is OFFLINE",
      description: "TCP connection timed out on port 22 during availability check.",
      severity: "CRITICAL",
      status: "OPEN",
      firstDetectedAt: iso(-900_000),
      lastDetectedAt: iso(-60_000),
      acknowledgedBy: null,
      acknowledgedAt: null,
      assignedTo: null,
      assignedAt: null,
      resolvedBy: null,
      resolvedAt: null,
      observedValue: "OFFLINE",
      thresholdValue: "NEQ 1",
      occurrenceCount: 15,
      events: [
        { id: crypto.randomUUID(), eventType: "CREATED", previousStatus: null, newStatus: "OPEN", message: "Alert triggered by rule 'Server Offline or SSH Unreachable'.", createdAt: iso(-900_000), actor: null },
      ],
      comments: [],
    },
    {
      id: "demo-alert-2",
      fingerprint: "cpu-high:server:demo-srv-2",
      ruleId: "demo-rule-2",
      assetId: "demo-asset-2",
      serverId: "demo-srv-2",
      websiteId: null,
      category: "CPU",
      resourceKey: "prod-api-02.demo.internal",
      title: "High CPU on prod-api-02 (prod-api-02.demo.internal)",
      description: "CPU utilization on prod-api-02.demo.internal is 94.2% (threshold 90%).",
      severity: "CRITICAL",
      status: "ACKNOWLEDGED",
      firstDetectedAt: iso(-1_800_000),
      lastDetectedAt: iso(-60_000),
      acknowledgedBy: demoUsers[1]!,
      acknowledgedAt: iso(-1_200_000),
      assignedTo: demoUsers[1]!,
      assignedAt: iso(-1_200_000),
      resolvedBy: null,
      resolvedAt: null,
      observedValue: "94.2%",
      thresholdValue: "GT 90",
      occurrenceCount: 6,
      events: [
        { id: crypto.randomUUID(), eventType: "ACKNOWLEDGED", previousStatus: "OPEN", newStatus: "ACKNOWLEDGED", message: "Investigating elevated worker queue traffic.", createdAt: iso(-1_200_000), actor: demoUsers[1]! },
        { id: crypto.randomUUID(), eventType: "CREATED", previousStatus: null, newStatus: "OPEN", message: "Alert triggered by rule 'High CPU Utilization'.", createdAt: iso(-1_800_000), actor: null },
      ],
      comments: [
        { id: crypto.randomUUID(), body: "Correlated with batch report export job; monitoring CPU load.", createdAt: iso(-1_100_000), author: demoUsers[1]! },
      ],
    },
    {
      id: "demo-alert-3",
      fingerprint: "disk-critical:server:demo-srv-3:mount:/var/lib/postgresql",
      ruleId: "demo-rule-5",
      assetId: "demo-asset-3",
      serverId: "demo-srv-3",
      websiteId: null,
      category: "DISK",
      resourceKey: "prod-db-01.demo.internal:/var/lib/postgresql",
      title: "Disk /var/lib/postgresql usage on prod-db-01 (prod-db-01.demo.internal)",
      description: "Filesystem /var/lib/postgresql on prod-db-01 is at 92.4% capacity.",
      severity: "CRITICAL",
      status: "OPEN",
      firstDetectedAt: iso(-3_600_000),
      lastDetectedAt: iso(-120_000),
      acknowledgedBy: null,
      acknowledgedAt: null,
      assignedTo: null,
      assignedAt: null,
      resolvedBy: null,
      resolvedAt: null,
      observedValue: "92.4%",
      thresholdValue: "GT 90",
      occurrenceCount: 6,
      events: [
        { id: crypto.randomUUID(), eventType: "CREATED", previousStatus: null, newStatus: "OPEN", message: "Alert triggered by rule 'Disk Usage Critical'.", createdAt: iso(-3_600_000), actor: null },
      ],
      comments: [],
    },
    {
      id: "demo-alert-4",
      fingerprint: "docker-container-unhealthy:server:demo-srv-7",
      ruleId: "demo-rule-6",
      assetId: "demo-asset-7",
      serverId: "demo-srv-7",
      websiteId: null,
      category: "DOCKER",
      resourceKey: "stg-app-01.demo.internal",
      title: "Unhealthy Docker containers on stg-app-01",
      description: "1 unhealthy Docker container (stg-worker-queue) detected on stg-app-01.demo.internal.",
      severity: "WARNING",
      status: "OPEN",
      firstDetectedAt: iso(-2_400_000),
      lastDetectedAt: iso(-120_000),
      acknowledgedBy: null,
      acknowledgedAt: null,
      assignedTo: null,
      assignedAt: null,
      resolvedBy: null,
      resolvedAt: null,
      observedValue: "1 unhealthy",
      thresholdValue: "GT 0",
      occurrenceCount: 8,
      events: [
        { id: crypto.randomUUID(), eventType: "CREATED", previousStatus: null, newStatus: "OPEN", message: "Alert triggered by rule 'Docker Container Unhealthy'.", createdAt: iso(-2_400_000), actor: null },
      ],
      comments: [],
    },
    {
      id: "demo-alert-5",
      fingerprint: "ssl-expiry-7d:website:demo-web-3",
      ruleId: "demo-rule-8",
      assetId: "demo-asset-7",
      serverId: "demo-srv-7",
      websiteId: "demo-web-3",
      category: "SSL",
      resourceKey: "staging-api.infraops.demo",
      title: "SSL certificate expiring for staging-api.infraops.demo",
      description: "SSL certificate for staging-api.infraops.demo expires in 6 day(s).",
      severity: "CRITICAL",
      status: "OPEN",
      firstDetectedAt: iso(-7_200_000),
      lastDetectedAt: iso(-300_000),
      acknowledgedBy: null,
      acknowledgedAt: null,
      assignedTo: null,
      assignedAt: null,
      resolvedBy: null,
      resolvedAt: null,
      observedValue: "6 days",
      thresholdValue: "LTE 7",
      occurrenceCount: 2,
      events: [
        { id: crypto.randomUUID(), eventType: "CREATED", previousStatus: null, newStatus: "OPEN", message: "Alert triggered by rule 'SSL Certificate Expiring (7 Days)'.", createdAt: iso(-7_200_000), actor: null },
      ],
      comments: [],
    },
    {
      id: "demo-alert-6",
      fingerprint: "ram-high:server:demo-srv-1",
      ruleId: "demo-rule-3",
      assetId: "demo-asset-1",
      serverId: "demo-srv-1",
      websiteId: null,
      category: "RAM",
      resourceKey: "prod-api-01.demo.internal",
      title: "High Memory on prod-api-01 (prod-api-01.demo.internal)",
      description: "Memory utilization spiked to 93.1% and subsequently recovered.",
      severity: "CRITICAL",
      status: "RESOLVED",
      firstDetectedAt: iso(-21_600_000),
      lastDetectedAt: iso(-18_000_000),
      acknowledgedBy: demoUsers[0]!,
      acknowledgedAt: iso(-20_000_000),
      assignedTo: demoUsers[0]!,
      assignedAt: iso(-20_000_000),
      resolvedBy: demoUsers[0]!,
      resolvedAt: iso(-18_000_000),
      observedValue: "62.1%",
      thresholdValue: "GT 90",
      occurrenceCount: 4,
      events: [
        { id: crypto.randomUUID(), eventType: "RESOLVED", previousStatus: "ACKNOWLEDGED", newStatus: "RESOLVED", message: "Condition recovered automatically (observed: 62.1%).", createdAt: iso(-18_000_000), actor: null },
      ],
      comments: [],
    },
  ];

  const otherAssets: DemoDataset["otherAssets"] = [
    { id: "demo-cloud-1", name: "aws-eu-west-1-ingress", type: "CLOUD_INSTANCE", status: "ONLINE", ipAddress: "54.72.18.104", location: "eu-west-1", tags: ["aws", "alb"], groupMembers: [{ group: { id: assetGroups[0]!.id, name: assetGroups[0]!.name, color: assetGroups[0]!.color } }], createdAt: iso(-86400_000 * 14) },
    { id: "demo-cloud-2", name: "gcp-us-central1-analytics", type: "CLOUD_INSTANCE", status: "ONLINE", ipAddress: "34.122.45.90", location: "us-central1", tags: ["gcp", "bigquery"], groupMembers: [], createdAt: iso(-86400_000 * 10) },
    { id: "demo-pve-1", name: "pve-node01-vm104-bastion", type: "PROXMOX_VM", status: "ONLINE", ipAddress: "10.20.99.4", location: "pve-cluster-01", tags: ["proxmox", "bastion"], groupMembers: [{ group: { id: assetGroups[0]!.id, name: assetGroups[0]!.name, color: assetGroups[0]!.color } }], createdAt: iso(-86400_000 * 21) },
    { id: "demo-desk-1", name: "eng-workstation-07", type: "DESKTOP", status: "ONLINE", ipAddress: "192.168.10.47", location: "HQ Floor 3", tags: ["ubuntu", "engineering"], groupMembers: [], createdAt: iso(-86400_000 * 7) },
  ];

  const auditLogs: DemoDataset["auditLogs"] = [
    { id: crypto.randomUUID(), action: "DEMO_SESSION_STARTED", resourceType: "Session", resourceId: sessionId, details: "Entered isolated Demo Mode", success: true, ipAddress: "127.0.0.1", createdAt: iso(-60_000), user: demoUsers[0]! },
    { id: crypto.randomUUID(), action: "ALERT_ACKNOWLEDGED", resourceType: "Alert", resourceId: "demo-alert-2", details: "Acknowledged High CPU on prod-api-02", success: true, ipAddress: "10.20.1.50", createdAt: iso(-1_200_000), user: demoUsers[1]! },
    { id: crypto.randomUUID(), action: "ALERT_RULE_UPDATED", resourceType: "AlertRule", resourceId: "demo-rule-5", details: "Verified disk critical threshold 90%", success: true, ipAddress: "10.20.1.50", createdAt: iso(-7_200_000), user: demoUsers[0]! },
  ];

  return {
    sessionId,
    createdAt: iso(0),
    servers,
    otherAssets,
    assetGroups,
    dockerHosts,
    dockerContainers,
    websites,
    alertRules,
    alerts,
    users: demoUsers,
    auditLogs,
  };
}
