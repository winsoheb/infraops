import type { AlertSeverity, NotificationChannelType, Prisma } from "@prisma/client";
import { encryptCredentialSecret } from "../../lib/crypto.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditLog } from "../audit/audit.service.js";

function createHttpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export interface AuditActorContext {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

function maskUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}/***`;
  } catch {
    return "***";
  }
}

function sanitizeChannelResponse(ch: {
  id: string;
  name: string;
  type: NotificationChannelType;
  isEnabled: boolean;
  configJson: Prisma.JsonValue;
  encryptedSecret: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: { routingRules: number; deliveries: number };
}) {
  return {
    id: ch.id,
    name: ch.name,
    type: ch.type,
    isEnabled: ch.isEnabled,
    configJson: ch.configJson,
    hasSecret: Boolean(ch.encryptedSecret),
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt,
    _count: ch._count,
  };
}

export async function listChannels() {
  const channels = await prisma.notificationChannel.findMany({
    orderBy: [{ isEnabled: "desc" }, { createdAt: "desc" }],
    include: {
      _count: { select: { routingRules: true, deliveries: true } },
    },
  });
  return channels.map(sanitizeChannelResponse);
}

export interface CreateChannelInput {
  name: string;
  type: NotificationChannelType;
  isEnabled: boolean;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    username?: string;
    password?: string;
    from: string;
    to: string[];
  };
  webhook?: {
    webhookUrl: string;
    signingSecret?: string;
    headers?: Record<string, string>;
  };
}

export async function createChannel(
  input: CreateChannelInput,
  ctx: AuditActorContext
) {
  let configJson: Prisma.InputJsonValue;
  let encryptedSecret: string | null = null;

  if (input.type === "EMAIL_SMTP") {
    if (!input.smtp) {
      throw createHttpError(400, "SMTP configuration is required for EMAIL_SMTP channel");
    }
    configJson = {
      host: input.smtp.host,
      port: input.smtp.port,
      secure: input.smtp.secure,
      username: input.smtp.username ?? null,
      from: input.smtp.from,
      to: input.smtp.to,
    };
    if (input.smtp.password) {
      encryptedSecret = encryptCredentialSecret(
        JSON.stringify({ password: input.smtp.password })
      );
    }
  } else {
    if (!input.webhook?.webhookUrl) {
      throw createHttpError(400, `Webhook URL is required for ${input.type} channel`);
    }
    configJson = {
      maskedTarget: maskUrl(input.webhook.webhookUrl),
      headers: input.webhook.headers ?? {},
    };
    encryptedSecret = encryptCredentialSecret(
      JSON.stringify({
        webhookUrl: input.webhook.webhookUrl,
        signingSecret: input.webhook.signingSecret,
      })
    );
  }

  const created = await prisma.notificationChannel.create({
    data: {
      name: input.name,
      type: input.type,
      isEnabled: input.isEnabled,
      configJson,
      encryptedSecret,
      createdById: ctx.userId,
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_CHANNEL_CREATED",
    resourceType: "NotificationChannel",
    resourceId: created.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: created.name, type: created.type },
  });

  return sanitizeChannelResponse(created);
}

export interface UpdateChannelInput {
  name?: string;
  isEnabled?: boolean;
  smtp?: Partial<NonNullable<CreateChannelInput["smtp"]>>;
  webhook?: Partial<NonNullable<CreateChannelInput["webhook"]>>;
}

export async function updateChannel(
  id: string,
  input: UpdateChannelInput,
  ctx: AuditActorContext
) {
  const existing = await prisma.notificationChannel.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Notification channel not found");

  let nextConfig = existing.configJson as Record<string, unknown>;
  let nextEncryptedSecret = existing.encryptedSecret;

  if (existing.type === "EMAIL_SMTP" && input.smtp) {
    nextConfig = {
      ...nextConfig,
      ...(input.smtp.host !== undefined ? { host: input.smtp.host } : {}),
      ...(input.smtp.port !== undefined ? { port: input.smtp.port } : {}),
      ...(input.smtp.secure !== undefined ? { secure: input.smtp.secure } : {}),
      ...(input.smtp.username !== undefined ? { username: input.smtp.username } : {}),
      ...(input.smtp.from !== undefined ? { from: input.smtp.from } : {}),
      ...(input.smtp.to !== undefined ? { to: input.smtp.to } : {}),
    };
    if (input.smtp.password) {
      nextEncryptedSecret = encryptCredentialSecret(
        JSON.stringify({ password: input.smtp.password })
      );
    }
  } else if (existing.type !== "EMAIL_SMTP" && input.webhook) {
    if (input.webhook.webhookUrl) {
      nextConfig = {
        ...nextConfig,
        maskedTarget: maskUrl(input.webhook.webhookUrl),
      };
      nextEncryptedSecret = encryptCredentialSecret(
        JSON.stringify({
          webhookUrl: input.webhook.webhookUrl,
          signingSecret: input.webhook.signingSecret,
        })
      );
    }
  }

  const updated = await prisma.notificationChannel.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
      configJson: nextConfig as Prisma.InputJsonValue,
      encryptedSecret: nextEncryptedSecret,
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_CHANNEL_UPDATED",
    resourceType: "NotificationChannel",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: updated.name, isEnabled: updated.isEnabled },
  });

  return sanitizeChannelResponse(updated);
}

export async function deleteChannel(id: string, ctx: AuditActorContext) {
  const existing = await prisma.notificationChannel.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Notification channel not found");

  await prisma.notificationChannel.delete({ where: { id } });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_CHANNEL_DELETED",
    resourceType: "NotificationChannel",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: existing.name, type: existing.type },
  });

  return { deleted: true, id };
}

export async function listRoutingRules() {
  return prisma.notificationRoutingRule.findMany({
    orderBy: [{ escalationDelaySec: "asc" }, { createdAt: "desc" }],
    include: {
      channel: { select: { id: true, name: true, type: true, isEnabled: true } },
    },
  });
}

export interface CreateRoutingRuleInput {
  name: string;
  channelId: string;
  isEnabled: boolean;
  minSeverity: AlertSeverity;
  categories: string[];
  notifyOnOpen: boolean;
  notifyOnResolved: boolean;
  escalationDelaySec: number;
  cooldownSec: number;
}

export async function createRoutingRule(
  input: CreateRoutingRuleInput,
  ctx: AuditActorContext
) {
  const channel = await prisma.notificationChannel.findUnique({
    where: { id: input.channelId },
  });
  if (!channel) throw createHttpError(404, "Target notification channel not found");

  const rule = await prisma.notificationRoutingRule.create({
    data: {
      ...input,
      categories: input.categories.map((c) => c.toUpperCase()),
    },
    include: {
      channel: { select: { id: true, name: true, type: true, isEnabled: true } },
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_ROUTING_CREATED",
    resourceType: "NotificationRoutingRule",
    resourceId: rule.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: rule.name, channelId: rule.channelId, minSeverity: rule.minSeverity },
  });

  return rule;
}

export async function updateRoutingRule(
  id: string,
  input: Partial<CreateRoutingRuleInput>,
  ctx: AuditActorContext
) {
  const existing = await prisma.notificationRoutingRule.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Routing rule not found");

  const updated = await prisma.notificationRoutingRule.update({
    where: { id },
    data: {
      ...input,
      ...(input.categories
        ? { categories: input.categories.map((c) => c.toUpperCase()) }
        : {}),
    },
    include: {
      channel: { select: { id: true, name: true, type: true, isEnabled: true } },
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_ROUTING_UPDATED",
    resourceType: "NotificationRoutingRule",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: updated.name, isEnabled: updated.isEnabled },
  });

  return updated;
}

export async function deleteRoutingRule(id: string, ctx: AuditActorContext) {
  const existing = await prisma.notificationRoutingRule.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Routing rule not found");

  await prisma.notificationRoutingRule.delete({ where: { id } });

  await recordAuditLog({
    userId: ctx.userId,
    action: "NOTIFICATION_ROUTING_DELETED",
    resourceType: "NotificationRoutingRule",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: existing.name },
  });

  return { deleted: true, id };
}

export async function listDeliveries(limit = 50) {
  return prisma.notificationDelivery.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 200),
    include: {
      channel: { select: { id: true, name: true, type: true } },
      alert: { select: { id: true, title: true, severity: true } },
      routingRule: { select: { id: true, name: true } },
    },
  });
}
