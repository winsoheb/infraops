import crypto from "node:crypto";
import type { AlertSeverity, NotificationRoutingRule } from "@prisma/client";
import type { Job } from "bullmq";
import { decryptCredentialSecret } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import type {
  ChannelRecordForDispatch,
  ChannelSecretPayload,
  DispatchResult,
  NotificationEventKind,
  NotificationJobPayload,
  NotificationJobResult,
  NotificationMessage,
  SmtpChannelConfig,
  WebhookChannelConfig,
} from "./notifications.types.js";
import { sendSmtpMail } from "./smtp.client.js";

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  INFO: 1,
  WARNING: 2,
  CRITICAL: 3,
};

export function isSeverityAtLeast(
  actual: AlertSeverity,
  minimum: AlertSeverity
): boolean {
  return SEVERITY_RANK[actual] >= SEVERITY_RANK[minimum];
}

export function matchesRoutingRule(
  alert: {
    severity: AlertSeverity;
    category: string;
    status: string;
    firstDetectedAt: Date;
  },
  rule: NotificationRoutingRule,
  eventType: NotificationEventKind,
  now: Date
): boolean {
  if (!rule.isEnabled) return false;
  if (!isSeverityAtLeast(alert.severity, rule.minSeverity)) return false;

  if (
    rule.categories.length > 0 &&
    !rule.categories.some((c) => c.toUpperCase() === alert.category.toUpperCase())
  ) {
    return false;
  }

  if (eventType === "OPEN") {
    return rule.notifyOnOpen && rule.escalationDelaySec === 0 && alert.status === "OPEN";
  }

  if (eventType === "ESCALATION") {
    if (!rule.notifyOnOpen || rule.escalationDelaySec <= 0 || alert.status !== "OPEN") {
      return false;
    }
    const elapsedMs = now.getTime() - alert.firstDetectedAt.getTime();
    return elapsedMs >= rule.escalationDelaySec * 1000;
  }

  if (eventType === "RESOLVED") {
    return rule.notifyOnResolved && alert.status === "RESOLVED";
  }

  return false;
}

function decodeSecret(encryptedSecret: string | null): ChannelSecretPayload {
  if (!encryptedSecret) return {};
  const raw = decryptCredentialSecret(encryptedSecret);
  return JSON.parse(raw) as ChannelSecretPayload;
}

function formatAlertText(msg: NotificationMessage): string {
  return [
    `[${msg.eventType}] [${msg.severity}] ${msg.title}`,
    `Category: ${msg.category} | Target: ${msg.target}`,
    `Status: ${msg.status}`,
    `Observed: ${msg.observedValue ?? "N/A"} | Threshold: ${msg.thresholdValue ?? "-"}`,
    `Details: ${msg.description}`,
    `Timestamp: ${msg.timestamp}`,
  ].join("\n");
}

export async function dispatchToChannel(
  channel: ChannelRecordForDispatch,
  message: NotificationMessage
): Promise<DispatchResult> {
  const secret = decodeSecret(channel.encryptedSecret);

  if (channel.type === "EMAIL_SMTP") {
    const cfg = channel.configJson as unknown as SmtpChannelConfig;
    if (!cfg.host || !cfg.from || !Array.isArray(cfg.to) || cfg.to.length === 0) {
      return { ok: false, responseCode: null, errorMessage: "Invalid SMTP channel configuration" };
    }

    const res = await sendSmtpMail({
      host: cfg.host,
      port: cfg.port || 587,
      secure: Boolean(cfg.secure),
      username: cfg.username,
      password: secret.password,
      from: cfg.from,
      to: cfg.to,
      subject: `[InfraOps ${message.severity}] [${message.eventType}] ${message.title}`,
      body: formatAlertText(message),
    });

    return {
      ok: res.ok,
      responseCode: res.code,
      errorMessage: res.ok ? undefined : res.message,
    };
  }

  if (!secret.webhookUrl) {
    return { ok: false, responseCode: null, errorMessage: "Missing webhook URL secret" };
  }

  const cfg = (channel.configJson ?? {}) as WebhookChannelConfig;
  let bodyPayload: string;

  if (channel.type === "SLACK") {
    bodyPayload = JSON.stringify({
      text: `*[${message.severity}] [${message.eventType}]* ${message.title}\nTarget: \`${msgTarget(message)}\` | Observed: \`${message.observedValue ?? "N/A"}\`\n${message.description}`,
    });
  } else if (channel.type === "DISCORD") {
    const color =
      message.eventType === "RESOLVED"
        ? 3066993
        : message.severity === "CRITICAL"
          ? 15158332
          : message.severity === "WARNING"
            ? 15105570
            : 3447003;
    bodyPayload = JSON.stringify({
      embeds: [
        {
          title: `[${message.eventType}] ${message.title}`,
          description: message.description,
          color,
          fields: [
            { name: "Severity", value: message.severity, inline: true },
            { name: "Category", value: message.category, inline: true },
            { name: "Target", value: msgTarget(message), inline: true },
            { name: "Observed", value: message.observedValue ?? "N/A", inline: true },
          ],
          timestamp: message.timestamp,
        },
      ],
    });
  } else {
    bodyPayload = JSON.stringify(message);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(cfg.headers ?? {}),
  };

  if (secret.signingSecret) {
    const sig = crypto
      .createHmac("sha256", secret.signingSecret)
      .update(bodyPayload)
      .digest("hex");
    headers["X-InfraOps-Signature"] = `sha256=${sig}`;
  }

  try {
    const response = await fetch(secret.webhookUrl, {
      method: "POST",
      headers,
      body: bodyPayload,
      signal: AbortSignal.timeout(10000),
    });

    return {
      ok: response.ok,
      responseCode: response.status,
      errorMessage: response.ok ? undefined : `HTTP ${response.status} ${response.statusText}`,
    };
  } catch (err) {
    return {
      ok: false,
      responseCode: null,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

function msgTarget(msg: NotificationMessage): string {
  return msg.target || "Infrastructure";
}

export async function evaluateAndDispatchNotifications(options?: {
  alertId?: string;
  now?: Date;
}): Promise<Omit<NotificationJobResult, "durationMs" | "completedAt">> {
  const now = options?.now ?? new Date();
  const recentResolvedCutoff = new Date(now.getTime() - 15 * 60 * 1000);

  const [rules, candidateAlerts] = await Promise.all([
    prisma.notificationRoutingRule.findMany({
      where: {
        isEnabled: true,
        channel: { isEnabled: true },
      },
      include: { channel: true },
    }),
    prisma.alert.findMany({
      where: {
        ...(options?.alertId ? { id: options.alertId } : {}),
        OR: [
          { status: "OPEN" },
          { status: "RESOLVED", resolvedAt: { gte: recentResolvedCutoff } },
        ],
      },
      include: {
        asset: { select: { name: true } },
        server: { select: { hostname: true } },
        website: { select: { domain: true } },
      },
    }),
  ]);

  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (const alert of candidateAlerts) {
    const eventKinds: NotificationEventKind[] =
      alert.status === "RESOLVED" ? ["RESOLVED"] : ["OPEN", "ESCALATION"];

    for (const rule of rules) {
      for (const eventType of eventKinds) {
        if (!matchesRoutingRule(alert, rule, eventType, now)) {
          continue;
        }

        const idempotencyKey = `${alert.id}:${rule.id}:${eventType}:${alert.firstDetectedAt.getTime()}`;
        const existing = await prisma.notificationDelivery.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          skippedCount++;
          continue;
        }

        const target =
          alert.asset?.name ??
          alert.server?.hostname ??
          alert.website?.domain ??
          alert.resourceKey ??
          "Infrastructure";

        const result = await dispatchToChannel(rule.channel, {
          eventType,
          title: alert.title,
          severity: alert.severity,
          status: alert.status,
          category: alert.category,
          target,
          observedValue: alert.observedValue,
          thresholdValue: alert.thresholdValue,
          description: alert.description,
          alertId: alert.id,
          timestamp: now.toISOString(),
        });

        await prisma.notificationDelivery.create({
          data: {
            alertId: alert.id,
            channelId: rule.channelId,
            routingRuleId: rule.id,
            eventType,
            idempotencyKey,
            status: result.ok ? "SENT" : "FAILED",
            responseCode: result.responseCode,
            errorMessage: result.errorMessage,
            sentAt: result.ok ? now : null,
          },
        });

        if (result.ok) sentCount++;
        else failedCount++;
      }
    }
  }

  return {
    evaluatedAlerts: candidateAlerts.length,
    sentCount,
    failedCount,
    skippedCount,
  };
}

export async function processNotificationJob(
  job: Job<NotificationJobPayload, NotificationJobResult>
): Promise<NotificationJobResult> {
  const startedMs = Date.now();
  const stats = await evaluateAndDispatchNotifications({
    alertId: job.data?.alertId,
  });

  const result: NotificationJobResult = {
    ...stats,
    durationMs: Date.now() - startedMs,
    completedAt: new Date().toISOString(),
  };

  logger.info("Notification dispatch job completed", {
    jobId: job.id,
    ...result,
  });

  return result;
}
