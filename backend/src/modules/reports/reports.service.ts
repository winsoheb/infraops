import { prisma } from "../../lib/prisma.js";
import { recordAuditLog } from "../audit/audit.service.js";

export type ReportRange = "24h" | "7d" | "30d";
export type ReportExportType = "servers" | "websites" | "alerts" | "audit";
export type ReportExportFormat = "csv" | "json";

export function resolveRangeStart(range: ReportRange, now = new Date()): Date {
  const hours = range === "24h" ? 24 : range === "7d" ? 24 * 7 : 24 * 30;
  return new Date(now.getTime() - hours * 60 * 60 * 1000);
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

export async function getReportsSummary(range: ReportRange) {
  const now = new Date();
  const since = resolveRangeStart(range, now);

  const [servers, websites, alerts, auditTotal, auditFailures] = await Promise.all([
    prisma.server.findMany({
      include: {
        asset: { select: { id: true, name: true, ipAddress: true, location: true } },
        metricSnapshots: {
          where: { capturedAt: { gte: since } },
          orderBy: { capturedAt: "desc" },
        },
        diskSnapshots: {
          where: { capturedAt: { gte: since } },
          orderBy: { capturedAt: "desc" },
          take: 25,
        },
      },
      orderBy: { hostname: "asc" },
    }),
    prisma.website.findMany({
      include: {
        server: { select: { hostname: true } },
        metricSnapshots: {
          where: { capturedAt: { gte: since } },
          orderBy: { capturedAt: "desc" },
        },
      },
      orderBy: { domain: "asc" },
    }),
    prisma.alert.findMany({
      where: { firstDetectedAt: { gte: since } },
      select: {
        id: true,
        severity: true,
        status: true,
        category: true,
        firstDetectedAt: true,
        resolvedAt: true,
      },
    }),
    prisma.auditLog.count({ where: { createdAt: { gte: since } } }),
    prisma.auditLog.count({ where: { createdAt: { gte: since }, success: false } }),
  ]);

  const serverRows = servers.map((srv) => {
    const snaps = srv.metricSnapshots;
    const totalSnaps = snaps.length;
    const onlineSnaps = snaps.filter((s) => s.isOnline).length;
    const uptimePercent =
      totalSnaps > 0 ? Number(((onlineSnaps / totalSnaps) * 100).toFixed(2)) : null;

    const cpuVals = snaps
      .map((s) => s.cpuUsagePercent)
      .filter((v): v is number => v !== null);
    const ramVals = snaps
      .map((s) => s.memoryUsagePercent)
      .filter((v): v is number => v !== null);

    const avgCpu =
      cpuVals.length > 0
        ? Number((cpuVals.reduce((a, b) => a + b, 0) / cpuVals.length).toFixed(1))
        : null;
    const maxCpu = cpuVals.length > 0 ? Number(Math.max(...cpuVals).toFixed(1)) : null;
    const avgRam =
      ramVals.length > 0
        ? Number((ramVals.reduce((a, b) => a + b, 0) / ramVals.length).toFixed(1))
        : null;
    const maxRam = ramVals.length > 0 ? Number(Math.max(...ramVals).toFixed(1)) : null;

    const latestMountMap = new Map<string, number>();
    for (const d of srv.diskSnapshots) {
      if (!latestMountMap.has(d.mountPoint)) {
        latestMountMap.set(d.mountPoint, d.usagePercent);
      }
    }
    const peakDiskPercent =
      latestMountMap.size > 0
        ? Number(Math.max(...latestMountMap.values()).toFixed(1))
        : null;

    return {
      serverId: srv.id,
      name: srv.asset.name,
      hostname: srv.hostname,
      ipAddress: srv.asset.ipAddress,
      availabilityState: srv.availabilityState,
      sampleCount: totalSnaps,
      uptimePercent,
      avgCpuPercent: avgCpu,
      maxCpuPercent: maxCpu,
      avgRamPercent: avgRam,
      maxRamPercent: maxRam,
      peakDiskPercent,
    };
  });

  const websiteRows = websites.map((site) => {
    const httpSnaps = site.metricSnapshots.filter((s) => s.sslWarningLevel === null);
    const sslSnap = site.metricSnapshots.find((s) => s.sslWarningLevel !== null) ?? null;

    const upCount = httpSnaps.filter((s) => s.isAvailable).length;
    const uptimePercent =
      httpSnaps.length > 0
        ? Number(((upCount / httpSnaps.length) * 100).toFixed(2))
        : null;

    const latencies = httpSnaps
      .map((s) => s.responseTimeMs)
      .filter((v): v is number => v !== null);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;

    return {
      websiteId: site.id,
      domain: site.domain,
      port: site.port,
      hostname: site.server.hostname,
      sslEnabled: site.sslEnabled,
      sampleCount: httpSnaps.length,
      uptimePercent,
      avgLatencyMs,
      sslDaysRemaining: sslSnap?.sslDaysRemaining ?? null,
      sslWarningLevel: sslSnap?.sslWarningLevel ?? null,
    };
  });

  const resolvedAlerts = alerts.filter((a) => a.status === "RESOLVED" && a.resolvedAt);
  const mttrMinutes =
    resolvedAlerts.length > 0
      ? Math.round(
          resolvedAlerts.reduce(
            (sum, a) =>
              sum + (a.resolvedAt!.getTime() - a.firstDetectedAt.getTime()) / 60000,
            0
          ) / resolvedAlerts.length
        )
      : null;

  return {
    range,
    generatedAt: now.toISOString(),
    servers: serverRows,
    websites: websiteRows,
    alertsSummary: {
      total: alerts.length,
      active: alerts.filter((a) => a.status !== "RESOLVED").length,
      resolved: resolvedAlerts.length,
      critical: alerts.filter((a) => a.severity === "CRITICAL").length,
      warning: alerts.filter((a) => a.severity === "WARNING").length,
      info: alerts.filter((a) => a.severity === "INFO").length,
      mttrMinutes,
    },
    auditSummary: {
      totalEvents: auditTotal,
      failedEvents: auditFailures,
    },
  };
}

export async function exportReportData(
  type: ReportExportType,
  range: ReportRange,
  format: ReportExportFormat,
  actor: { userId: string; ipAddress: string | null; userAgent: string | null }
): Promise<{ contentType: string; filename: string; body: string }> {
  const since = resolveRangeStart(range);
  let filename = `infraops-${type}-${range}.${format}`;
  let body = "";

  if (type === "servers" || type === "websites") {
    const summary = await getReportsSummary(range);
    if (type === "servers") {
      if (format === "json") {
        body = JSON.stringify(summary.servers, null, 2);
      } else {
        body = toCsv(
          [
            "Server Name",
            "Hostname",
            "IP Address",
            "Availability",
            "Samples",
            "Uptime %",
            "Avg CPU %",
            "Max CPU %",
            "Avg RAM %",
            "Max RAM %",
            "Peak Disk %",
          ],
          summary.servers.map((s) => [
            s.name,
            s.hostname,
            s.ipAddress,
            s.availabilityState,
            s.sampleCount,
            s.uptimePercent,
            s.avgCpuPercent,
            s.maxCpuPercent,
            s.avgRamPercent,
            s.maxRamPercent,
            s.peakDiskPercent,
          ])
        );
      }
    } else {
      if (format === "json") {
        body = JSON.stringify(summary.websites, null, 2);
      } else {
        body = toCsv(
          [
            "Domain",
            "Port",
            "Host",
            "SSL Enabled",
            "Samples",
            "Uptime %",
            "Avg Latency (ms)",
            "SSL Days Remaining",
            "SSL Warning Level",
          ],
          summary.websites.map((w) => [
            w.domain,
            w.port,
            w.hostname,
            w.sslEnabled,
            w.sampleCount,
            w.uptimePercent,
            w.avgLatencyMs,
            w.sslDaysRemaining,
            w.sslWarningLevel,
          ])
        );
      }
    }
  } else if (type === "alerts") {
    const alerts = await prisma.alert.findMany({
      where: { firstDetectedAt: { gte: since } },
      orderBy: { firstDetectedAt: "desc" },
      take: 1000,
      include: { asset: { select: { name: true } } },
    });
    if (format === "json") {
      body = JSON.stringify(alerts, null, 2);
    } else {
      body = toCsv(
        [
          "ID",
          "Severity",
          "Status",
          "Category",
          "Title",
          "Asset",
          "Observed",
          "Threshold",
          "First Detected",
          "Resolved At",
        ],
        alerts.map((a) => [
          a.id,
          a.severity,
          a.status,
          a.category,
          a.title,
          a.asset?.name ?? a.resourceKey ?? "",
          a.observedValue,
          a.thresholdValue,
          a.firstDetectedAt.toISOString(),
          a.resolvedAt?.toISOString() ?? "",
        ])
      );
    }
  } else {
    const logs = await prisma.auditLog.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: { user: { select: { email: true } } },
    });
    if (format === "json") {
      body = JSON.stringify(logs, null, 2);
    } else {
      body = toCsv(
        ["ID", "Timestamp", "Actor Email", "Action", "Resource Type", "Resource ID", "Success"],
        logs.map((l) => [
          l.id,
          l.createdAt.toISOString(),
          l.user?.email ?? "system",
          l.action,
          l.resourceType,
          l.resourceId ?? "",
          l.success,
        ])
      );
    }
  }

  await recordAuditLog({
    userId: actor.userId,
    action: "REPORT_EXPORTED",
    resourceType: "Report",
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
    details: { type, range, format },
  });

  return {
    contentType: format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
    filename,
    body,
  };
}
