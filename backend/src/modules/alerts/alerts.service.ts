import type { AlertSeverity, AlertStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { recordAuditLog } from "../audit/audit.service.js";

function createHttpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

const SAFE_USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
} as const;

export interface ListAlertsFilter {
  status?: AlertStatus | "ACTIVE";
  severity?: AlertSeverity;
  category?: string;
  assetId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface AuditActorContext {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export async function listAlerts(filter: ListAlertsFilter) {
  const where: Prisma.AlertWhereInput = {};

  if (filter.status === "ACTIVE") {
    where.status = { in: ["OPEN", "ACKNOWLEDGED", "SUPPRESSED"] };
  } else if (filter.status) {
    where.status = filter.status;
  }

  if (filter.severity) {
    where.severity = filter.severity;
  }

  if (filter.category) {
    where.category = filter.category.toUpperCase();
  }

  if (filter.assetId) {
    where.assetId = filter.assetId;
  }

  if (filter.search) {
    const q = filter.search.trim();
    if (q.length > 0) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
        { resourceKey: { contains: q, mode: "insensitive" } },
        { asset: { name: { contains: q, mode: "insensitive" } } },
        { server: { hostname: { contains: q, mode: "insensitive" } } },
        { website: { domain: { contains: q, mode: "insensitive" } } },
      ];
    }
  }

  const take = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const skip = Math.max(filter.offset ?? 0, 0);

  const [items, total] = await Promise.all([
    prisma.alert.findMany({
      where,
      orderBy: [
        { status: "asc" },
        { severity: "desc" },
        { lastDetectedAt: "desc" },
      ],
      take,
      skip,
      include: {
        rule: { select: { id: true, key: true, name: true } },
        asset: { select: { id: true, name: true, ipAddress: true, type: true } },
        server: { select: { id: true, hostname: true } },
        website: { select: { id: true, domain: true, port: true } },
        acknowledgedBy: { select: SAFE_USER_SELECT },
        assignedTo: { select: SAFE_USER_SELECT },
        resolvedBy: { select: SAFE_USER_SELECT },
      },
    }),
    prisma.alert.count({ where }),
  ]);

  return { items, total, limit: take, offset: skip };
}

export async function getAlertsOverview() {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    openCount,
    acknowledgedCount,
    suppressedCount,
    resolved24hCount,
    activeBySeverity,
    activeByCategory,
    enabledRulesCount,
    totalRulesCount,
  ] = await Promise.all([
    prisma.alert.count({ where: { status: "OPEN" } }),
    prisma.alert.count({ where: { status: "ACKNOWLEDGED" } }),
    prisma.alert.count({ where: { status: "SUPPRESSED" } }),
    prisma.alert.count({ where: { status: "RESOLVED", resolvedAt: { gte: since24h } } }),
    prisma.alert.groupBy({
      by: ["severity"],
      where: { status: { in: ["OPEN", "ACKNOWLEDGED", "SUPPRESSED"] } },
      _count: { _all: true },
    }),
    prisma.alert.groupBy({
      by: ["category"],
      where: { status: { in: ["OPEN", "ACKNOWLEDGED", "SUPPRESSED"] } },
      _count: { _all: true },
    }),
    prisma.alertRule.count({ where: { isEnabled: true } }),
    prisma.alertRule.count(),
  ]);

  const severityMap: Record<AlertSeverity, number> = {
    CRITICAL: 0,
    WARNING: 0,
    INFO: 0,
  };
  for (const row of activeBySeverity) {
    severityMap[row.severity] = row._count._all;
  }

  return {
    counts: {
      open: openCount,
      acknowledged: acknowledgedCount,
      suppressed: suppressedCount,
      activeTotal: openCount + acknowledgedCount + suppressedCount,
      resolved24h: resolved24hCount,
    },
    severity: severityMap,
    byCategory: activeByCategory.map((c) => ({
      category: c.category,
      count: c._count._all,
    })),
    rules: {
      enabled: enabledRulesCount,
      total: totalRulesCount,
    },
  };
}

export async function getAlertById(id: string) {
  const alert = await prisma.alert.findUnique({
    where: { id },
    include: {
      rule: true,
      asset: { select: { id: true, name: true, ipAddress: true, type: true, status: true } },
      server: { select: { id: true, hostname: true, availabilityState: true } },
      website: { select: { id: true, domain: true, port: true, sslEnabled: true } },
      acknowledgedBy: { select: SAFE_USER_SELECT },
      assignedTo: { select: SAFE_USER_SELECT },
      resolvedBy: { select: SAFE_USER_SELECT },
      events: {
        orderBy: { createdAt: "desc" },
        include: { actor: { select: SAFE_USER_SELECT } },
      },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { author: { select: SAFE_USER_SELECT } },
      },
    },
  });

  if (!alert) {
    throw createHttpError(404, "Alert not found");
  }

  return alert;
}

export async function acknowledgeAlert(
  id: string,
  ctx: AuditActorContext,
  note?: string
) {
  const existing = await prisma.alert.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Alert not found");
  if (existing.status === "RESOLVED") {
    throw createHttpError(400, "Resolved alerts cannot be acknowledged");
  }

  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.alert.update({
      where: { id },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedById: ctx.userId,
        acknowledgedAt: now,
      },
      include: {
        acknowledgedBy: { select: SAFE_USER_SELECT },
        assignedTo: { select: SAFE_USER_SELECT },
        resolvedBy: { select: SAFE_USER_SELECT },
      },
    }),
    prisma.alertEvent.create({
      data: {
        alertId: id,
        eventType: "ACKNOWLEDGED",
        actorId: ctx.userId,
        previousStatus: existing.status,
        newStatus: "ACKNOWLEDGED",
        message: note?.trim()
          ? `Alert acknowledged: ${note.trim()}`
          : "Alert acknowledged (incident remains active until resolved).",
      },
    }),
  ]);

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_ACKNOWLEDGED",
    resourceType: "Alert",
    resourceId: id,
    assetId: existing.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { previousStatus: existing.status, note: note?.trim() ?? null },
  });

  return updated;
}

export async function assignAlert(
  id: string,
  assigneeId: string,
  ctx: AuditActorContext
) {
  const [existing, assignee] = await Promise.all([
    prisma.alert.findUnique({ where: { id } }),
    prisma.user.findUnique({
      where: { id: assigneeId },
      select: { id: true, firstName: true, lastName: true, email: true, isActive: true },
    }),
  ]);

  if (!existing) throw createHttpError(404, "Alert not found");
  if (!assignee || !assignee.isActive) {
    throw createHttpError(400, "Target assignee user not found or inactive");
  }

  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.alert.update({
      where: { id },
      data: {
        assignedToId: assignee.id,
        assignedAt: now,
      },
      include: {
        acknowledgedBy: { select: SAFE_USER_SELECT },
        assignedTo: { select: SAFE_USER_SELECT },
        resolvedBy: { select: SAFE_USER_SELECT },
      },
    }),
    prisma.alertEvent.create({
      data: {
        alertId: id,
        eventType: "ASSIGNED",
        actorId: ctx.userId,
        previousStatus: existing.status,
        newStatus: existing.status,
        message: `Assigned to ${assignee.firstName} ${assignee.lastName} (${assignee.email}).`,
        metadata: { assignedToId: assignee.id },
      },
    }),
  ]);

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_ASSIGNED",
    resourceType: "Alert",
    resourceId: id,
    assetId: existing.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { assignedToId: assignee.id, assigneeEmail: assignee.email },
  });

  return updated;
}

export async function resolveAlert(
  id: string,
  ctx: AuditActorContext,
  note?: string
) {
  const existing = await prisma.alert.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Alert not found");
  if (existing.status === "RESOLVED") {
    throw createHttpError(400, "Alert is already resolved");
  }

  const now = new Date();
  const [updated] = await prisma.$transaction([
    prisma.alert.update({
      where: { id },
      data: {
        status: "RESOLVED",
        activeFingerprint: null,
        resolvedById: ctx.userId,
        resolvedAt: now,
      },
      include: {
        acknowledgedBy: { select: SAFE_USER_SELECT },
        assignedTo: { select: SAFE_USER_SELECT },
        resolvedBy: { select: SAFE_USER_SELECT },
      },
    }),
    prisma.alertEvent.create({
      data: {
        alertId: id,
        eventType: "RESOLVED",
        actorId: ctx.userId,
        previousStatus: existing.status,
        newStatus: "RESOLVED",
        message: note?.trim()
          ? `Manually resolved: ${note.trim()}`
          : "Manually resolved by operator.",
      },
    }),
  ]);

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_RESOLVED",
    resourceType: "Alert",
    resourceId: id,
    assetId: existing.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { previousStatus: existing.status, note: note?.trim() ?? null },
  });

  return updated;
}

export async function addAlertComment(
  id: string,
  body: string,
  ctx: AuditActorContext
) {
  const existing = await prisma.alert.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Alert not found");

  const trimmed = body.trim();
  const [comment] = await prisma.$transaction([
    prisma.alertComment.create({
      data: {
        alertId: id,
        authorId: ctx.userId,
        body: trimmed,
      },
      include: { author: { select: SAFE_USER_SELECT } },
    }),
    prisma.alertEvent.create({
      data: {
        alertId: id,
        eventType: "COMMENTED",
        actorId: ctx.userId,
        previousStatus: existing.status,
        newStatus: existing.status,
        message: trimmed,
      },
    }),
  ]);

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_COMMENTED",
    resourceType: "Alert",
    resourceId: id,
    assetId: existing.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { commentId: comment.id },
  });

  return comment;
}

export async function listAlertRules() {
  const rules = await prisma.alertRule.findMany({
    orderBy: [{ isBuiltIn: "desc" }, { category: "asc" }, { name: "asc" }],
    include: {
      targetAsset: { select: { id: true, name: true } },
      _count: {
        select: {
          alerts: {
            where: { status: { in: ["OPEN", "ACKNOWLEDGED", "SUPPRESSED"] } },
          },
        },
      },
    },
  });

  return rules;
}

export interface CreateAlertRuleInput {
  key: string;
  name: string;
  description?: string;
  category: string;
  metricKey: string;
  operator: string;
  threshold?: number | null;
  severity: AlertSeverity;
  evaluationWindowSec: number;
  consecutiveFailures: number;
  staleAfterSec: number;
  isEnabled: boolean;
  suppressUntil?: Date | null;
  maintenanceWindow?: string | null;
  targetAssetId?: string | null;
}

export async function createAlertRule(
  input: CreateAlertRuleInput,
  ctx: AuditActorContext
) {
  const duplicate = await prisma.alertRule.findUnique({ where: { key: input.key } });
  if (duplicate) {
    throw createHttpError(409, `Alert rule with key '${input.key}' already exists`);
  }

  const rule = await prisma.alertRule.create({
    data: {
      ...input,
      isBuiltIn: false,
      createdById: ctx.userId,
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_RULE_CREATED",
    resourceType: "AlertRule",
    resourceId: rule.id,
    assetId: rule.targetAssetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { key: rule.key, name: rule.name, severity: rule.severity },
  });

  return rule;
}

export interface UpdateAlertRuleInput {
  name?: string;
  description?: string | null;
  operator?: string;
  threshold?: number | null;
  severity?: AlertSeverity;
  evaluationWindowSec?: number;
  consecutiveFailures?: number;
  staleAfterSec?: number;
  isEnabled?: boolean;
  suppressUntil?: Date | null;
  maintenanceWindow?: string | null;
  targetAssetId?: string | null;
}

export async function updateAlertRule(
  id: string,
  input: UpdateAlertRuleInput,
  ctx: AuditActorContext
) {
  const existing = await prisma.alertRule.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Alert rule not found");

  const updated = await prisma.alertRule.update({
    where: { id },
    data: input,
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_RULE_UPDATED",
    resourceType: "AlertRule",
    resourceId: id,
    assetId: updated.targetAssetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: {
      key: updated.key,
      changes: input,
    },
  });

  return updated;
}

export async function deleteAlertRule(id: string, ctx: AuditActorContext) {
  const existing = await prisma.alertRule.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Alert rule not found");

  if (existing.isBuiltIn) {
    throw createHttpError(
      400,
      "Built-in alert rules cannot be deleted; disable the rule instead"
    );
  }

  await prisma.alertRule.delete({ where: { id } });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ALERT_RULE_DELETED",
    resourceType: "AlertRule",
    resourceId: id,
    assetId: existing.targetAssetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { key: existing.key, name: existing.name },
  });

  return { deleted: true, id };
}
