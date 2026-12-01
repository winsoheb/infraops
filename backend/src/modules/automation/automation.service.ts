import type { AutomationRunStatus } from "@prisma/client";
import { Queue } from "bullmq";
import { redisConnection } from "../../config/redis.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditLog } from "../audit/audit.service.js";

const AUTOMATION_QUEUE_NAME = "infraops-automation";

const automationQueue = new Queue<{ runId: string }>(AUTOMATION_QUEUE_NAME, {
  connection: redisConnection,
});

export async function closeAutomationQueue(): Promise<void> {
  await automationQueue.close();
}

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

const BUILTIN_RUNBOOKS = [
  {
    key: "system-health-check",
    name: "System Load & Memory Diagnostic",
    description: "Captures current uptime, load averages, and memory summary (uptime && free -m).",
    actionKey: "SYSTEM_HEALTH_CHECK",
    riskLevel: "LOW",
    requiresApproval: true,
    isEnabled: true,
  },
  {
    key: "disk-usage-inspect",
    name: "Filesystem Capacity Inspection",
    description: "Inspects mounted filesystem usage across the target server (df -hP).",
    actionKey: "DISK_USAGE_INSPECT",
    riskLevel: "LOW",
    requiresApproval: true,
    isEnabled: true,
  },
  {
    key: "failed-services-inspect",
    name: "Failed Systemd Units Check",
    description: "Lists failed systemd units for incident triage (systemctl --failed --no-pager).",
    actionKey: "FAILED_SERVICES_INSPECT",
    riskLevel: "LOW",
    requiresApproval: true,
    isEnabled: true,
  },
  {
    key: "docker-ps-inspect",
    name: "Docker Container Status Snapshot",
    description: "Lists Docker containers, status, and images (docker ps -a).",
    actionKey: "DOCKER_PS_INSPECT",
    riskLevel: "LOW",
    requiresApproval: true,
    isEnabled: true,
  },
  {
    key: "nginx-config-test",
    name: "Nginx Configuration Syntax Test",
    description: "Validates Nginx configuration without reloading or restarting (nginx -t).",
    actionKey: "NGINX_CONFIG_TEST",
    riskLevel: "MEDIUM",
    requiresApproval: true,
    isEnabled: true,
  },
  {
    key: "journalctl-recent-errors",
    name: "Recent Kernel & System Error Logs",
    description: "Reads last 50 error-level journal entries (journalctl -p err -n 50 --no-pager).",
    actionKey: "JOURNALCTL_RECENT_ERRORS",
    riskLevel: "LOW",
    requiresApproval: true,
    isEnabled: true,
  },
];

export async function ensureBuiltInRunbooks(): Promise<void> {
  for (const rb of BUILTIN_RUNBOOKS) {
    await prisma.automationRunbook.upsert({
      where: { key: rb.key },
      update: {},
      create: rb,
    });
  }
}

export async function listRunbooks() {
  await ensureBuiltInRunbooks();
  return prisma.automationRunbook.findMany({
    orderBy: [{ riskLevel: "asc" }, { name: "asc" }],
  });
}

export async function listAutomationRuns(status?: AutomationRunStatus) {
  return prisma.automationRun.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      runbook: { select: { id: true, key: true, name: true, actionKey: true, riskLevel: true } },
      server: { select: { id: true, hostname: true, asset: { select: { id: true, name: true } } } },
      requestedBy: { select: SAFE_USER_SELECT },
      approvedBy: { select: SAFE_USER_SELECT },
    },
  });
}

export interface ActorCtx {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export async function requestAutomationRun(
  input: { runbookId: string; serverId: string; reason?: string },
  ctx: ActorCtx
) {
  const [runbook, server] = await Promise.all([
    prisma.automationRunbook.findUnique({ where: { id: input.runbookId } }),
    prisma.server.findUnique({ where: { id: input.serverId } }),
  ]);

  if (!runbook || !runbook.isEnabled) {
    throw createHttpError(404, "Runbook not found or disabled");
  }
  if (!server) {
    throw createHttpError(404, "Target server not found");
  }

  const run = await prisma.automationRun.create({
    data: {
      runbookId: runbook.id,
      serverId: server.id,
      requestedById: ctx.userId,
      status: "PENDING_APPROVAL",
      reason: input.reason?.trim() || null,
    },
    include: {
      runbook: true,
      server: { select: { id: true, hostname: true, assetId: true } },
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "AUTOMATION_RUN_REQUESTED",
    resourceType: "AutomationRun",
    resourceId: run.id,
    assetId: server.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { runbookKey: runbook.key, serverId: server.id, reason: run.reason },
  });

  return run;
}

export async function approveAutomationRun(id: string, ctx: ActorCtx) {
  const existing = await prisma.automationRun.findUnique({
    where: { id },
    include: { runbook: true, server: { select: { assetId: true } } },
  });
  if (!existing) throw createHttpError(404, "Automation run not found");
  if (existing.status !== "PENDING_APPROVAL") {
    throw createHttpError(400, `Cannot approve run in status '${existing.status}'`);
  }

  const updated = await prisma.automationRun.update({
    where: { id },
    data: {
      status: "QUEUED",
      approvedById: ctx.userId,
      approvedAt: new Date(),
    },
  });

  await automationQueue.add("runbook:EXECUTE", { runId: id }, { jobId: `run:${id}` });

  await recordAuditLog({
    userId: ctx.userId,
    action: "AUTOMATION_RUN_APPROVED",
    resourceType: "AutomationRun",
    resourceId: id,
    assetId: existing.server.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { runbookKey: existing.runbook.key },
  });

  return updated;
}

export async function rejectAutomationRun(
  id: string,
  rejectionReason: string,
  ctx: ActorCtx
) {
  const existing = await prisma.automationRun.findUnique({
    where: { id },
    include: { runbook: true, server: { select: { assetId: true } } },
  });
  if (!existing) throw createHttpError(404, "Automation run not found");
  if (existing.status !== "PENDING_APPROVAL") {
    throw createHttpError(400, `Cannot reject run in status '${existing.status}'`);
  }

  const updated = await prisma.automationRun.update({
    where: { id },
    data: {
      status: "REJECTED",
      approvedById: ctx.userId,
      approvedAt: new Date(),
      rejectionReason: rejectionReason.trim(),
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "AUTOMATION_RUN_REJECTED",
    resourceType: "AutomationRun",
    resourceId: id,
    assetId: existing.server.assetId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { runbookKey: existing.runbook.key, rejectionReason: updated.rejectionReason },
  });

  return updated;
}
