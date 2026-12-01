import type { Request } from "express";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "secret",
  "encryptedsecret",
  "privatekey",
  "keypassphrase",
  "passphrase",
  "token",
  "accesstoken",
  "jwt",
  "authorization",
  "cookie",
]);

function sanitizeMetadata(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitizeMetadata);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeMetadata(v);
      }
    }
    return out;
  }
  return value;
}

export interface AuditLogInput {
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  assetId?: string | null;
  success?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | string | null;
}

export function extractRequestContext(req: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = req.headers["x-forwarded-for"];
  const rawIp =
    typeof forwarded === "string"
      ? forwarded.split(",")[0]?.trim()
      : req.ip || req.socket.remoteAddress || null;
  const userAgent =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"].slice(0, 255)
      : null;

  return {
    ipAddress: rawIp ? rawIp.slice(0, 45) : null,
    userAgent,
  };
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    const serializedDetails =
      input.details === undefined || input.details === null
        ? null
        : typeof input.details === "string"
        ? input.details
        : JSON.stringify(sanitizeMetadata(input.details));

    await prisma.auditLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        assetId: input.assetId ?? null,
        success: input.success ?? true,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        details: serializedDetails,
      },
    });
  } catch (err) {
    logger.error("Failed to write AuditLog entry", {
      action: input.action,
      resourceType: input.resourceType,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function listAuditLogs(limit = 100) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  return prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: safeLimit,
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });
}
