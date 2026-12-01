import { prisma } from "../../lib/prisma.js";

export type MonitoringTimeRange = "1h" | "6h" | "24h" | "7d" | "30d";

const RANGE_MS: Record<MonitoringTimeRange, number> = {
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export function resolveTimeRange(rawRange?: string): {
  range: MonitoringTimeRange;
  since: Date;
} {
  const key = (rawRange ?? "24h") as MonitoringTimeRange;
  const range: MonitoringTimeRange = key in RANGE_MS ? key : "24h";
  return {
    range,
    since: new Date(Date.now() - RANGE_MS[range]),
  };
}

function toNum(v: bigint | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  return Number(v);
}

export async function getMonitoringOverview() {
  const [servers, recentServerFailures, recentWebsiteFailures, recentDocker, recentWebsites] =
    await Promise.all([
      prisma.server.findMany({
        select: {
          id: true,
          hostname: true,
          availabilityState: true,
          lastCheckedAt: true,
          lastSshSuccessAt: true,
          lastCheckDurationMs: true,
          lastFailureReason: true,
          asset: { select: { id: true, name: true, status: true } },
        },
      }),
      prisma.serverMetricSnapshot.findMany({
        where: { OR: [{ isOnline: false }, { sshReachable: false }] },
        orderBy: { capturedAt: "desc" },
        take: 10,
        include: { server: { select: { hostname: true } } },
      }),
      prisma.websiteMetricSnapshot.findMany({
        where: { isAvailable: false },
        orderBy: { capturedAt: "desc" },
        take: 10,
        include: { website: { select: { domain: true, port: true } } },
      }),
      prisma.dockerMetricSnapshot.findMany({
        orderBy: { capturedAt: "desc" },
        take: 20,
      }),
      prisma.websiteMetricSnapshot.findMany({
        where: { statusCode: { not: null } },
        orderBy: { capturedAt: "desc" },
        take: 50,
      }),
    ]);

  const onlineServers = servers.filter((s) => s.availabilityState === "ONLINE").length;
  const offlineServers = servers.filter((s) => s.availabilityState === "OFFLINE").length;
  const sshUnreachableServers = servers.filter(
    (s) => s.availabilityState === "SSH_UNREACHABLE"
  ).length;

  const latestDockerByServer = new Map<string, (typeof recentDocker)[number]>();
  for (const d of recentDocker) {
    if (!latestDockerByServer.has(d.serverId)) latestDockerByServer.set(d.serverId, d);
  }
  const dockerRunning = Array.from(latestDockerByServer.values()).reduce(
    (s, d) => s + d.runningCount,
    0
  );
  const dockerUnhealthy = Array.from(latestDockerByServer.values()).reduce(
    (s, d) => s + d.unhealthyCount,
    0
  );

  const latestWebBySite = new Map<string, (typeof recentWebsites)[number]>();
  for (const w of recentWebsites) {
    if (!latestWebBySite.has(w.websiteId)) latestWebBySite.set(w.websiteId, w);
  }
  const websitesUp = Array.from(latestWebBySite.values()).filter((w) => w.isAvailable).length;
  const websitesTotal = latestWebBySite.size;

  return {
    summary: {
      totalServers: servers.length,
      onlineServers,
      offlineServers,
      sshUnreachableServers,
      dockerRunningContainers: dockerRunning,
      dockerUnhealthyContainers: dockerUnhealthy,
      websitesUp,
      websitesTotal,
    },
    servers,
    recentFailures: [
      ...recentServerFailures.map((f) => ({
        id: f.id,
        type: "SERVER" as const,
        target: f.server.hostname,
        reason: f.failureReason ?? "Server unreachable",
        capturedAt: f.capturedAt,
      })),
      ...recentWebsiteFailures.map((f) => ({
        id: f.id,
        type: "WEBSITE" as const,
        target: `${f.website.domain}:${f.website.port}`,
        reason: f.errorMessage ?? f.errorCategory ?? "HTTP check failed",
        capturedAt: f.capturedAt,
      })),
    ]
      .sort((a, b) => b.capturedAt.getTime() - a.capturedAt.getTime())
      .slice(0, 15),
  };
}

export async function getServerMetricsHistory(params: {
  range?: string;
  serverId?: string;
}) {
  const { range, since } = resolveTimeRange(params.range);

  const [servers, snapshots] = await Promise.all([
    prisma.server.findMany({
      select: {
        id: true,
        hostname: true,
        availabilityState: true,
        lastCheckedAt: true,
        lastSshSuccessAt: true,
        lastCheckDurationMs: true,
        lastFailureReason: true,
        asset: { select: { name: true, ipAddress: true } },
      },
      orderBy: { hostname: "asc" },
    }),
    prisma.serverMetricSnapshot.findMany({
      where: {
        capturedAt: { gte: since },
        ...(params.serverId ? { serverId: params.serverId } : {}),
      },
      orderBy: { capturedAt: "asc" },
      take: 1000,
      include: {
        server: { select: { hostname: true } },
      },
    }),
  ]);

  return {
    range,
    servers,
    snapshots: snapshots.map((s) => ({
      id: s.id,
      serverId: s.serverId,
      hostname: s.server.hostname,
      isOnline: s.isOnline,
      sshReachable: s.sshReachable,
      checkDurationMs: s.checkDurationMs,
      cpuUsagePercent: s.cpuUsagePercent,
      loadAvg1: s.loadAvg1,
      loadAvg5: s.loadAvg5,
      loadAvg15: s.loadAvg15,
      cpuCoreCount: s.cpuCoreCount,
      ramTotalBytes: toNum(s.ramTotalBytes),
      ramAvailableBytes: toNum(s.ramAvailableBytes),
      ramUsedBytes: toNum(s.ramUsedBytes),
      ramCachedBytes: toNum(s.ramCachedBytes),
      swapTotalBytes: toNum(s.swapTotalBytes),
      swapUsedBytes: toNum(s.swapUsedBytes),
      memoryUsagePercent: s.memoryUsagePercent,
      failureReason: s.failureReason,
      capturedAt: s.capturedAt,
    })),
  };
}

export async function getStorageMetricsHistory(params: {
  range?: string;
  serverId?: string;
}) {
  const { range, since } = resolveTimeRange(params.range);

  const snapshots = await prisma.diskMetricSnapshot.findMany({
    where: {
      capturedAt: { gte: since },
      ...(params.serverId ? { serverId: params.serverId } : {}),
    },
    orderBy: { capturedAt: "asc" },
    take: 1000,
    include: {
      server: { select: { hostname: true } },
    },
  });

  return {
    range,
    snapshots: snapshots.map((d) => ({
      id: d.id,
      serverId: d.serverId,
      hostname: d.server.hostname,
      mountPoint: d.mountPoint,
      filesystem: d.filesystem,
      totalBytes: toNum(d.totalBytes),
      usedBytes: toNum(d.usedBytes),
      availableBytes: toNum(d.availableBytes),
      usagePercent: d.usagePercent,
      inodeUsagePercent: d.inodeUsagePercent,
      thresholdLevel: d.thresholdLevel,
      capturedAt: d.capturedAt,
    })),
  };
}

export async function getNetworkMetricsHistory(params: {
  range?: string;
  serverId?: string;
}) {
  const { range, since } = resolveTimeRange(params.range);

  const snapshots = await prisma.networkMetricSnapshot.findMany({
    where: {
      capturedAt: { gte: since },
      ...(params.serverId ? { serverId: params.serverId } : {}),
    },
    orderBy: { capturedAt: "asc" },
    take: 1000,
    include: {
      server: { select: { hostname: true } },
    },
  });

  return {
    range,
    snapshots: snapshots.map((n) => ({
      id: n.id,
      serverId: n.serverId,
      hostname: n.server.hostname,
      interfaceName: n.interfaceName,
      rxBytes: toNum(n.rxBytes),
      txBytes: toNum(n.txBytes),
      rxPackets: toNum(n.rxPackets),
      txPackets: toNum(n.txPackets),
      rxErrors: toNum(n.rxErrors),
      txErrors: toNum(n.txErrors),
      rxBytesPerSec: n.rxBytesPerSec,
      txBytesPerSec: n.txBytesPerSec,
      counterReset: n.counterReset,
      capturedAt: n.capturedAt,
    })),
  };
}

export async function getDockerMetricsHistory(params: {
  range?: string;
  serverId?: string;
}) {
  const { range, since } = resolveTimeRange(params.range);

  const snapshots = await prisma.dockerMetricSnapshot.findMany({
    where: {
      capturedAt: { gte: since },
      ...(params.serverId ? { serverId: params.serverId } : {}),
    },
    orderBy: { capturedAt: "asc" },
    take: 500,
    include: {
      server: { select: { hostname: true } },
    },
  });

  return {
    range,
    snapshots: snapshots.map((d) => ({
      id: d.id,
      serverId: d.serverId,
      hostname: d.server.hostname,
      daemonAvailable: d.daemonAvailable,
      runningCount: d.runningCount,
      stoppedCount: d.stoppedCount,
      unhealthyCount: d.unhealthyCount,
      totalRestartCount: d.totalRestartCount,
      containersMeta: d.containersMeta ? JSON.parse(d.containersMeta) : [],
      capturedAt: d.capturedAt,
    })),
  };
}

export async function getWebsiteMetricsHistory(params: {
  range?: string;
  websiteId?: string;
}) {
  const { range, since } = resolveTimeRange(params.range);

  const [websites, snapshots] = await Promise.all([
    prisma.website.findMany({
      include: {
        server: { select: { hostname: true } },
      },
      orderBy: [{ domain: "asc" }, { port: "asc" }],
    }),
    prisma.websiteMetricSnapshot.findMany({
      where: {
        capturedAt: { gte: since },
        ...(params.websiteId ? { websiteId: params.websiteId } : {}),
      },
      orderBy: { capturedAt: "asc" },
      take: 1000,
      include: {
        website: { select: { domain: true, port: true, webServer: true } },
      },
    }),
  ]);

  return {
    range,
    websites,
    snapshots,
  };
}
