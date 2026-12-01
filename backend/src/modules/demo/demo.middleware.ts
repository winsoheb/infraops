import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { isSessionActive, verifyAccessToken } from "../auth/auth.service.js";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE,
} from "../auth/auth.types.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import { toCsv } from "../reports/reports.service.js";
import {
  getDemoDataset,
  initDemoDataset,
  saveDemoDataset,
} from "./demo.store.js";

export const DEMO_PERMISSIONS = [
  PERMISSIONS.ASSETS_READ,
  PERMISSIONS.ASSETS_WRITE,
  PERMISSIONS.SERVERS_READ,
  PERMISSIONS.DISCOVERY_READ,
  PERMISSIONS.MONITORING_READ,
  PERMISSIONS.ALERTS_READ,
  PERMISSIONS.ALERTS_ACKNOWLEDGE,
  PERMISSIONS.ALERTS_ASSIGN,
  PERMISSIONS.ALERTS_RESOLVE,
  PERMISSIONS.ALERTS_RULES_MANAGE,
  PERMISSIONS.ALERTS_MANAGE,
  PERMISSIONS.NOTIFICATIONS_READ,
  PERMISSIONS.DOCKER_READ,
  PERMISSIONS.WEBSITES_READ,
  PERMISSIONS.REPORTS_READ,
  PERMISSIONS.AUTOMATION_READ,
  PERMISSIONS.USERS_READ,
  PERMISSIONS.AUDIT_READ,
];

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[ACCESS_TOKEN_COOKIE];
  if (typeof cookieToken === "string" && cookieToken.length > 0) return cookieToken;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return null;
}

/**
 * Strictly isolates Demo Mode sessions from PostgreSQL production data,
 * SSH connectors, credentials, and BullMQ workers.
 */
export async function demoIsolationMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    next();
    return;
  }

  let payload: ReturnType<typeof verifyAccessToken>;
  try {
    payload = verifyAccessToken(token);
  } catch {
    next();
    return;
  }

  if (!payload.isDemo) {
    next();
    return;
  }

  const active = await isSessionActive(payload.sid);
  if (!active) {
    res.status(401).json({ status: "error", message: "Demo session expired" });
    return;
  }

  if (STATE_CHANGING.has(req.method)) {
    const csrfCookie = req.cookies?.[CSRF_TOKEN_COOKIE];
    const csrfHeader = req.headers[CSRF_HEADER_NAME];
    if (
      typeof csrfCookie !== "string" ||
      typeof csrfHeader !== "string" ||
      csrfCookie !== csrfHeader
    ) {
      res.status(403).json({ status: "error", message: "CSRF token validation failed" });
      return;
    }
  }

  let ds = await getDemoDataset(payload.sid);
  if (!ds) {
    ds = await initDemoDataset(payload.sid);
  }

  const demoActor = {
    id: "demo-user-admin",
    email: "demo.admin@infraops.demo",
    firstName: "Alex",
    lastName: "Mercer (Demo)",
  };

  const path = req.path;

  // Hard security blocks for real SSH, real credentials, and Super Admin privileges
  if (
    path.startsWith("/credentials") ||
    path.startsWith("/discovery") ||
    (path.startsWith("/servers") && req.method !== "GET") ||
    (path.startsWith("/automation/runs") && req.method !== "GET")
  ) {
    res.status(403).json({
      status: "error",
      message:
        "Operation disabled in Demo Mode: real SSH connections, credential access, and server execution are blocked.",
    });
    return;
  }

  // /api/assets & /api/assets/groups
  if (path === "/assets/groups" && req.method === "GET") {
    res.status(200).json({ success: true, data: ds.assetGroups });
    return;
  }
  if (path === "/assets" && req.method === "GET") {
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const serverAssets = ds.servers.map((s) => ({
      id: s.assetId,
      name: s.name,
      type: "SERVER",
      status: s.availabilityState === "ONLINE" ? "ONLINE" : "OFFLINE",
      ipAddress: s.ipAddress,
      location: s.environment,
      tags: [s.environment.toLowerCase()],
      groupMembers: [],
      createdAt: s.lastCheckedAt,
    }));
    let all = [...serverAssets, ...ds.otherAssets];
    if (type) all = all.filter((a) => a.type === type);
    if (search) {
      all = all.filter(
        (a) =>
          a.name.toLowerCase().includes(search) ||
          (a.ipAddress ?? "").toLowerCase().includes(search) ||
          (a.location ?? "").toLowerCase().includes(search)
      );
    }
    res.status(200).json({ success: true, data: all });
    return;
  }
  if (path === "/assets" && req.method === "POST") {
    const body = req.body as { name?: string; type?: "CLOUD_INSTANCE" | "PROXMOX_VM" | "DESKTOP"; ipAddress?: string; location?: string };
    const created = {
      id: `demo-asset-${crypto.randomUUID().slice(0, 8)}`,
      name: body.name ?? "demo-asset",
      type: body.type ?? "CLOUD_INSTANCE",
      status: "ONLINE",
      ipAddress: body.ipAddress ?? null,
      location: body.location ?? "Demo Region",
      tags: ["demo"],
      groupMembers: [],
      createdAt: new Date().toISOString(),
    };
    ds.otherAssets.unshift(created);
    ds.auditLogs.unshift({
      id: crypto.randomUUID(),
      action: "DEMO_ASSET_CREATED",
      resourceType: "Asset",
      resourceId: created.id,
      details: `Created simulated demo asset ${created.name}`,
      success: true,
      ipAddress: "127.0.0.1",
      createdAt: new Date().toISOString(),
      user: demoActor,
    });
    await saveDemoDataset(ds);
    res.status(201).json({ success: true, data: created });
    return;
  }
  if (path.startsWith("/assets/") && req.method === "DELETE") {
    const id = path.split("/")[2];
    ds.otherAssets = ds.otherAssets.filter((a) => a.id !== id);
    await saveDemoDataset(ds);
    res.status(200).json({ success: true, data: { deleted: true, id } });
    return;
  }

  // /api/servers & /api/servers/:id
  if (path === "/servers" && req.method === "GET") {
    const items = ds.servers.map((s) => ({
      id: s.id,
      assetId: s.assetId,
      hostname: s.hostname,
      osType: s.osType,
      osDistribution: s.osDistribution,
      osVersion: s.osVersion,
      kernelVersion: s.kernelVersion,
      architecture: s.architecture,
      sshPort: s.sshPort,
      availabilityState: s.availabilityState,
      lastCheckedAt: s.lastCheckedAt,
      asset: { id: s.assetId, name: s.name, ipAddress: s.ipAddress, status: s.availabilityState === "ONLINE" ? "ONLINE" : "OFFLINE", location: s.environment },
      hardware: { cpuModel: s.cpuModel, totalCores: s.totalCores, totalThreads: s.totalThreads, totalRamBytes: s.totalRamBytes },
      _count: { disks: s.disks.length, networkInterfaces: s.networkInterfaces.length, software: s.software.length, services: s.services.length },
    }));
    res.status(200).json({ success: true, data: items });
    return;
  }
  if (path.startsWith("/servers/") && req.method === "GET") {
    const id = path.split("/")[2];
    const srv = ds.servers.find((s) => s.id === id || s.assetId === id);
    if (!srv) {
      res.status(404).json({ status: "error", message: "Demo server not found" });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...srv,
        asset: { id: srv.assetId, name: srv.name, ipAddress: srv.ipAddress, status: srv.availabilityState === "ONLINE" ? "ONLINE" : "OFFLINE", location: srv.environment },
        hardware: { cpuModel: srv.cpuModel, totalCores: srv.totalCores, totalThreads: srv.totalThreads, totalRamBytes: srv.totalRamBytes },
      },
    });
    return;
  }

  // /api/infrastructure/software & /api/infrastructure/services
  if (path === "/infrastructure/software" && req.method === "GET") {
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const rows = ds.servers.flatMap((s) =>
      s.software.map((sw) => ({
        ...sw,
        server: { id: s.id, hostname: s.hostname, asset: { id: s.assetId, name: s.name } },
      }))
    );
    const filtered = search
      ? rows.filter((r) => r.name.toLowerCase().includes(search) || r.server.hostname.toLowerCase().includes(search))
      : rows;
    res.status(200).json({ success: true, data: filtered });
    return;
  }
  if (path === "/infrastructure/services" && req.method === "GET") {
    const failedOnly = req.query.failedOnly === "true";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    let rows = ds.servers.flatMap((s) =>
      s.services.map((svc) => ({
        ...svc,
        server: { id: s.id, hostname: s.hostname, asset: { id: s.assetId, name: s.name } },
      }))
    );
    if (failedOnly) rows = rows.filter((r) => r.isFailed);
    if (search) rows = rows.filter((r) => r.name.toLowerCase().includes(search));
    res.status(200).json({ success: true, data: rows });
    return;
  }

  // /api/docker & /api/websites
  if (path === "/docker" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: { hosts: ds.dockerHosts, containers: ds.dockerContainers },
    });
    return;
  }
  if (path === "/websites" && req.method === "GET") {
    res.status(200).json({ success: true, data: ds.websites });
    return;
  }

  // /api/monitoring/*
  if (path === "/monitoring/overview" && req.method === "GET") {
    const online = ds.servers.filter((s) => s.availabilityState === "ONLINE").length;
    const offline = ds.servers.filter((s) => s.availabilityState === "OFFLINE").length;
    const unreachable = ds.servers.filter((s) => s.availabilityState === "SSH_UNREACHABLE").length;
    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalServers: ds.servers.length,
          onlineServers: online,
          offlineServers: offline,
          sshUnreachableServers: unreachable,
          dockerRunningContainers: ds.dockerContainers.filter((c) => c.state === "running").length,
          dockerUnhealthyContainers: ds.dockerContainers.filter((c) => c.healthStatus === "unhealthy").length,
          websitesUp: ds.websites.filter((w) => w.isAvailable).length,
          websitesTotal: ds.websites.length,
        },
        recentFailures: ds.servers
          .filter((s) => s.availabilityState !== "ONLINE")
          .map((s) => ({
            id: s.id,
            type: "SERVER",
            target: s.hostname,
            reason: s.lastFailureReason ?? s.availabilityState,
            capturedAt: s.lastCheckedAt,
          })),
      },
    });
    return;
  }
  if (path === "/monitoring/servers" && req.method === "GET") {
    const snapshots = Array.from({ length: 12 }).map((_, i) => ({
      id: `demo-snap-${i}`,
      serverId: ds.servers[0]!.id,
      isOnline: true,
      cpuUsagePercent: Number((35 + Math.sin(i / 2) * 18).toFixed(1)),
      memoryUsagePercent: Number((62 + Math.cos(i / 3) * 10).toFixed(1)),
      loadAvg1: 1.8,
      capturedAt: new Date(Date.now() - (11 - i) * 3600_000).toISOString(),
      server: { id: ds.servers[0]!.id, hostname: ds.servers[0]!.hostname },
    }));
    res.status(200).json({
      success: true,
      data: {
        servers: ds.servers.map((s) => ({
          id: s.id,
          hostname: s.hostname,
          availabilityState: s.availabilityState,
          lastCheckedAt: s.lastCheckedAt,
          lastCheckDurationMs: s.lastCheckDurationMs,
          lastFailureReason: s.lastFailureReason,
          asset: { id: s.assetId, name: s.name, ipAddress: s.ipAddress },
        })),
        snapshots,
      },
    });
    return;
  }
  if (path === "/monitoring/storage" && req.method === "GET") {
    const snapshots = ds.servers.flatMap((s) =>
      s.disks.map((d) => ({
        ...d,
        serverId: s.id,
        capturedAt: s.lastCheckedAt,
        server: { id: s.id, hostname: s.hostname, asset: { name: s.name } },
      }))
    );
    res.status(200).json({ success: true, data: { snapshots } });
    return;
  }
  if (path === "/monitoring/network" && req.method === "GET") {
    const snapshots = ds.servers.flatMap((s) =>
      s.networkInterfaces.map((n) => ({
        ...n,
        serverId: s.id,
        capturedAt: s.lastCheckedAt,
        server: { id: s.id, hostname: s.hostname },
      }))
    );
    res.status(200).json({ success: true, data: { snapshots } });
    return;
  }
  if (path === "/monitoring/docker" && req.method === "GET") {
    const snapshots = ds.dockerHosts.map((dh, idx) => ({
      id: `demo-dsnap-${idx}`,
      serverId: dh.server.id,
      daemonAvailable: true,
      runningCount: ds.dockerContainers.filter((c) => c.server.id === dh.server.id && c.state === "running").length,
      stoppedCount: ds.dockerContainers.filter((c) => c.server.id === dh.server.id && c.state !== "running").length,
      unhealthyCount: ds.dockerContainers.filter((c) => c.server.id === dh.server.id && c.healthStatus === "unhealthy").length,
      totalRestartCount: idx === 1 ? 4 : 0,
      capturedAt: dh.lastDiscoveredAt,
      server: dh.server,
    }));
    res.status(200).json({ success: true, data: { snapshots } });
    return;
  }
  if (path === "/monitoring/websites" && req.method === "GET") {
    const snapshots = ds.websites.map((w) => ({
      id: `demo-wsnap-${w.id}`,
      websiteId: w.id,
      isAvailable: w.isAvailable,
      statusCode: w.statusCode,
      responseTimeMs: w.responseTimeMs,
      sslDaysRemaining: w.sslDaysRemaining,
      sslWarningLevel: w.sslWarningLevel,
      capturedAt: w.lastDiscoveredAt,
      website: { id: w.id, domain: w.domain, port: w.port, sslEnabled: w.sslEnabled },
    }));
    res.status(200).json({ success: true, data: { snapshots } });
    return;
  }

  // /api/alerts & /api/alert-rules
  if (path === "/alerts/overview" && req.method === "GET") {
    const open = ds.alerts.filter((a) => a.status === "OPEN").length;
    const acknowledged = ds.alerts.filter((a) => a.status === "ACKNOWLEDGED").length;
    const suppressed = ds.alerts.filter((a) => a.status === "SUPPRESSED").length;
    const resolved24h = ds.alerts.filter((a) => a.status === "RESOLVED").length;
    const active = ds.alerts.filter((a) => a.status !== "RESOLVED");
    res.status(200).json({
      success: true,
      data: {
        counts: { open, acknowledged, suppressed, activeTotal: open + acknowledged + suppressed, resolved24h },
        severity: {
          CRITICAL: active.filter((a) => a.severity === "CRITICAL").length,
          WARNING: active.filter((a) => a.severity === "WARNING").length,
          INFO: active.filter((a) => a.severity === "INFO").length,
        },
        rules: { enabled: ds.alertRules.filter((r) => r.isEnabled).length, total: ds.alertRules.length },
      },
    });
    return;
  }
  if (path === "/alerts" && req.method === "GET") {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const severity = typeof req.query.severity === "string" ? req.query.severity : undefined;
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    let items = [...ds.alerts];
    if (status === "ACTIVE") items = items.filter((a) => a.status !== "RESOLVED");
    else if (status) items = items.filter((a) => a.status === status);
    if (severity) items = items.filter((a) => a.severity === severity);
    if (search) {
      items = items.filter(
        (a) =>
          a.title.toLowerCase().includes(search) ||
          a.category.toLowerCase().includes(search) ||
          a.resourceKey.toLowerCase().includes(search)
      );
    }
    res.status(200).json({ success: true, data: { items, total: items.length, limit: 50, offset: 0 } });
    return;
  }
  if (path.startsWith("/alerts/") && req.method === "GET") {
    const id = path.split("/")[2];
    const alert = ds.alerts.find((a) => a.id === id);
    if (!alert) {
      res.status(404).json({ status: "error", message: "Demo alert not found" });
      return;
    }
    res.status(200).json({ success: true, data: alert });
    return;
  }
  if (path.match(/^\/alerts\/[^/]+\/(acknowledge|assign|resolve|comments)$/) && req.method === "POST") {
    const [, , id, action] = path.split("/");
    const alert = ds.alerts.find((a) => a.id === id);
    if (!alert) {
      res.status(404).json({ status: "error", message: "Demo alert not found" });
      return;
    }
    const nowIso = new Date().toISOString();
    if (action === "acknowledge") {
      if (alert.status === "RESOLVED") {
        res.status(400).json({ status: "error", message: "Resolved alerts cannot be acknowledged" });
        return;
      }
      const prev = alert.status;
      alert.status = "ACKNOWLEDGED";
      alert.acknowledgedBy = demoActor;
      alert.acknowledgedAt = nowIso;
      alert.events.unshift({
        id: crypto.randomUUID(),
        eventType: "ACKNOWLEDGED",
        previousStatus: prev,
        newStatus: "ACKNOWLEDGED",
        message: (req.body as { note?: string })?.note || "Acknowledged in Demo Mode (still active until resolved).",
        createdAt: nowIso,
        actor: demoActor,
      });
    } else if (action === "assign") {
      const targetId = (req.body as { assignedToId?: string })?.assignedToId;
      const target = ds.users.find((u) => u.id === targetId) ?? demoActor;
      alert.assignedTo = { id: target.id, firstName: target.firstName, lastName: target.lastName, email: target.email };
      alert.assignedAt = nowIso;
      alert.events.unshift({
        id: crypto.randomUUID(),
        eventType: "ASSIGNED",
        previousStatus: alert.status,
        newStatus: alert.status,
        message: `Assigned to ${target.firstName} ${target.lastName}.`,
        createdAt: nowIso,
        actor: demoActor,
      });
    } else if (action === "resolve") {
      const prev = alert.status;
      alert.status = "RESOLVED";
      alert.resolvedBy = demoActor;
      alert.resolvedAt = nowIso;
      alert.events.unshift({
        id: crypto.randomUUID(),
        eventType: "RESOLVED",
        previousStatus: prev,
        newStatus: "RESOLVED",
        message: (req.body as { note?: string })?.note || "Manually resolved in Demo Mode.",
        createdAt: nowIso,
        actor: demoActor,
      });
    } else if (action === "comments") {
      const bodyText = String((req.body as { body?: string })?.body ?? "").trim();
      if (!bodyText) {
        res.status(400).json({ status: "error", message: "Comment cannot be empty" });
        return;
      }
      const comment = { id: crypto.randomUUID(), body: bodyText, createdAt: nowIso, author: demoActor };
      alert.comments.push(comment);
      alert.events.unshift({
        id: crypto.randomUUID(),
        eventType: "COMMENTED",
        previousStatus: alert.status,
        newStatus: alert.status,
        message: bodyText,
        createdAt: nowIso,
        actor: demoActor,
      });
      await saveDemoDataset(ds);
      res.status(201).json({ success: true, data: comment });
      return;
    }
    ds.auditLogs.unshift({
      id: crypto.randomUUID(),
      action: `DEMO_ALERT_${action?.toUpperCase()}`,
      resourceType: "Alert",
      resourceId: alert.id,
      details: `Demo alert lifecycle action: ${action}`,
      success: true,
      ipAddress: "127.0.0.1",
      createdAt: nowIso,
      user: demoActor,
    });
    await saveDemoDataset(ds);
    res.status(200).json({ success: true, data: alert });
    return;
  }

  if (path === "/alert-rules" && req.method === "GET") {
    res.status(200).json({ success: true, data: ds.alertRules });
    return;
  }
  if (path.startsWith("/alert-rules/") && req.method === "PATCH") {
    const id = path.split("/")[2];
    const rule = ds.alertRules.find((r) => r.id === id);
    if (!rule) {
      res.status(404).json({ status: "error", message: "Demo alert rule not found" });
      return;
    }
    Object.assign(rule, req.body ?? {});
    await saveDemoDataset(ds);
    res.status(200).json({ success: true, data: rule });
    return;
  }

  // /api/notifications/*
  if (path === "/notifications/channels" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: [
        { id: "demo-ch-1", name: "Demo Ops Slack", type: "SLACK", isEnabled: true, configJson: { maskedTarget: "https://hooks.slack.com/***" }, hasSecret: true },
        { id: "demo-ch-2", name: "On-Call Email (Demo)", type: "EMAIL_SMTP", isEnabled: true, configJson: { host: "smtp.demo.internal", port: 587 }, hasSecret: true },
      ],
    });
    return;
  }
  if (path === "/notifications/routing-rules" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: [
        { id: "demo-rr-1", name: "Critical Immediate Slack", channelId: "demo-ch-1", isEnabled: true, minSeverity: "CRITICAL", escalationDelaySec: 0, channel: { id: "demo-ch-1", name: "Demo Ops Slack", type: "SLACK", isEnabled: true } },
      ],
    });
    return;
  }
  if (path === "/notifications/deliveries" && req.method === "GET") {
    res.status(200).json({ success: true, data: [] });
    return;
  }

  // /api/reports/*
  if (path === "/reports/summary" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: {
        range: req.query.range ?? "7d",
        generatedAt: new Date().toISOString(),
        servers: ds.servers.map((s) => ({
          serverId: s.id,
          name: s.name,
          hostname: s.hostname,
          ipAddress: s.ipAddress,
          availabilityState: s.availabilityState,
          sampleCount: 168,
          uptimePercent: s.availabilityState === "ONLINE" ? 99.94 : 91.2,
          avgCpuPercent: s.cpuUsagePercent,
          maxCpuPercent: Math.min(100, Number((s.cpuUsagePercent + 5.2).toFixed(1))),
          avgRamPercent: s.ramUsagePercent,
          maxRamPercent: Math.min(100, Number((s.ramUsagePercent + 4.1).toFixed(1))),
          peakDiskPercent: Math.max(...s.disks.map((d) => d.usagePercent)),
        })),
        websites: ds.websites.map((w) => ({
          websiteId: w.id,
          domain: w.domain,
          port: w.port,
          hostname: w.server.hostname,
          sslEnabled: w.sslEnabled,
          sampleCount: 336,
          uptimePercent: 99.98,
          avgLatencyMs: w.responseTimeMs,
          sslDaysRemaining: w.sslDaysRemaining,
          sslWarningLevel: w.sslWarningLevel,
        })),
        alertsSummary: {
          total: ds.alerts.length,
          active: ds.alerts.filter((a) => a.status !== "RESOLVED").length,
          resolved: ds.alerts.filter((a) => a.status === "RESOLVED").length,
          critical: ds.alerts.filter((a) => a.severity === "CRITICAL").length,
          warning: ds.alerts.filter((a) => a.severity === "WARNING").length,
          info: 0,
          mttrMinutes: 42,
        },
        auditSummary: { totalEvents: ds.auditLogs.length, failedEvents: 0 },
      },
    });
    return;
  }
  if (path === "/reports/export" && req.method === "GET") {
    const format = req.query.format === "json" ? "json" : "csv";
    const body =
      format === "json"
        ? JSON.stringify(ds.servers, null, 2)
        : toCsv(
            ["Server Name", "Hostname", "Environment", "State", "CPU %", "RAM %"],
            ds.servers.map((s) => [s.name, s.hostname, s.environment, s.availabilityState, s.cpuUsagePercent, s.ramUsagePercent])
          );
    res.setHeader("Content-Type", format === "csv" ? "text/csv; charset=utf-8" : "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="infraops-demo-report.${format}"`);
    res.status(200).send(body);
    return;
  }

  // /api/automation/*
  if (path === "/automation/runbooks" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: [
        { id: "demo-rb-1", key: "system-health-check", name: "System Load & Memory Diagnostic", description: "Simulated read-only health check", actionKey: "SYSTEM_HEALTH_CHECK", riskLevel: "LOW", requiresApproval: true },
        { id: "demo-rb-2", key: "disk-usage-inspect", name: "Filesystem Capacity Inspection", description: "Simulated df -hP inspection", actionKey: "DISK_USAGE_INSPECT", riskLevel: "LOW", requiresApproval: true },
      ],
    });
    return;
  }
  if (path === "/automation/runs" && req.method === "GET") {
    res.status(200).json({ success: true, data: [] });
    return;
  }

  // /api/users, /api/roles, /api/permissions, /api/audit-logs
  if (path === "/users" && req.method === "GET") {
    res.status(200).json({ success: true, data: ds.users });
    return;
  }
  if (path === "/roles" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: [
        { id: "demo-role-admin", name: "DEMO_ADMIN", description: "Isolated Demo Mode evaluator (no production or SSH access)", _count: { users: 1 } },
        { id: "demo-role-op", name: "OPERATOR", description: "Infrastructure operator (demo)", _count: { users: 1 } },
        { id: "demo-role-view", name: "VIEWER", description: "Read-only viewer (demo)", _count: { users: 1 } },
      ],
    });
    return;
  }
  if (path === "/permissions" && req.method === "GET") {
    res.status(200).json({
      success: true,
      data: DEMO_PERMISSIONS.map((name, idx) => ({ id: `demo-perm-${idx}`, name, description: name })),
    });
    return;
  }
  if (path === "/audit-logs" && req.method === "GET") {
    res.status(200).json({ success: true, data: ds.auditLogs });
    return;
  }

  // Any unhandled state-changing admin action in Demo Mode is safely blocked
  if (STATE_CHANGING.has(req.method)) {
    res.status(403).json({
      status: "error",
      message: "This administrative mutation is disabled in Demo Mode.",
    });
    return;
  }

  res.status(404).json({ status: "error", message: `Demo route ${path} not found` });
}
