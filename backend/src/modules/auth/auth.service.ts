import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { redisConnection } from "../../config/redis.js";
import { prisma } from "../../lib/prisma.js";
import type { AppError } from "../../middleware/errorHandler.js";
import { recordAuditLog } from "../audit/audit.service.js";
import type {
  AuthenticatedUser,
  JwtAccessPayload,
  LoginInput,
} from "./auth.types.js";

const SESSION_KEY_PREFIX = "auth:session:";
const USER_SESSIONS_PREFIX = "auth:user_sessions:";
const BCRYPT_ROUNDS = 12;

// Precomputed dummy hash to equalize timing when email does not exist
const DUMMY_PASSWORD_HASH =
  "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

function createAuthError(message: string, statusCode = 401): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function getAccessTokenTtlSeconds(): number {
  const raw = env.JWT_ACCESS_EXPIRES_IN.trim();
  const match = /^(\d+)([smhd])$/i.exec(raw);
  if (!match?.[1] || !match[2]) return 900;
  const amount = Number.parseInt(match[1], 10);
  switch (match[2].toLowerCase()) {
    case "s":
      return amount;
    case "m":
      return amount * 60;
    case "h":
      return amount * 3600;
    case "d":
      return amount * 86400;
    default:
      return 900;
  }
}

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plaintext: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}

export function signAccessToken(payload: {
  userId: string;
  sid: string;
  role: string;
  isDemo?: boolean;
}): string {
  const ttlSeconds = getAccessTokenTtlSeconds();
  return jwt.sign(
    {
      sub: payload.userId,
      sid: payload.sid,
      role: payload.role,
      ...(payload.isDemo ? { isDemo: true } : {}),
    } satisfies JwtAccessPayload,
    env.JWT_SECRET,
    { expiresIn: ttlSeconds }
  );
}

export function verifyAccessToken(token: string): JwtAccessPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    typeof decoded.sid !== "string" ||
    typeof decoded.role !== "string"
  ) {
    throw createAuthError("Invalid access token payload", 401);
  }
  return decoded as JwtAccessPayload;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function createSession(userId: string): Promise<string> {
  const sid = crypto.randomUUID();
  const ttl = getAccessTokenTtlSeconds();
  await redisConnection.set(`${SESSION_KEY_PREFIX}${sid}`, userId, "EX", ttl);
  await redisConnection.sadd(`${USER_SESSIONS_PREFIX}${userId}`, sid);
  await redisConnection.expire(`${USER_SESSIONS_PREFIX}${userId}`, ttl);
  return sid;
}

export async function isSessionActive(sid: string): Promise<boolean> {
  const val = await redisConnection.get(`${SESSION_KEY_PREFIX}${sid}`);
  return val !== null;
}

export async function invalidateSession(
  sid: string,
  userId?: string
): Promise<void> {
  await redisConnection.del(`${SESSION_KEY_PREFIX}${sid}`);
  if (userId) {
    await redisConnection.srem(`${USER_SESSIONS_PREFIX}${userId}`, sid);
  }
}

export async function invalidateAllUserSessions(userId: string): Promise<void> {
  const setKey = `${USER_SESSIONS_PREFIX}${userId}`;
  const sids = await redisConnection.smembers(setKey);
  if (sids.length > 0) {
    const keys = sids.map((s) => `${SESSION_KEY_PREFIX}${s}`);
    await redisConnection.del(...keys);
  }
  await redisConnection.del(setKey);
}

export async function loadAuthenticatedUser(
  userId: string,
  sid: string
): Promise<AuthenticatedUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      role: {
        select: {
          name: true,
          permissions: {
            select: {
              permission: {
                select: { name: true },
              },
            },
          },
        },
      },
    },
  });

  if (!user) return null;

  return {
    id: user.id,
    sid,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    role: user.role.name,
    permissions: user.role.permissions.map((rp) => rp.permission.name),
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export async function loginWithEmailPassword(
  input: LoginInput,
  ctx: { ipAddress: string | null; userAgent: string | null }
): Promise<{
  user: AuthenticatedUser;
  accessToken: string;
  csrfToken: string;
}> {
  const userRecord = await prisma.user.findUnique({
    where: { email: input.email },
    include: {
      role: {
        include: {
          permissions: {
            include: { permission: true },
          },
        },
      },
    },
  });

  if (!userRecord) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    await recordAuditLog({
      action: "AUTH_LOGIN_FAILED",
      resourceType: "Auth",
      success: false,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { reason: "unknown_email", email: input.email },
    });
    throw createAuthError("Invalid email or password", 401);
  }

  const passwordValid = await verifyPassword(
    input.password,
    userRecord.passwordHash
  );

  if (!passwordValid) {
    await recordAuditLog({
      userId: userRecord.id,
      action: "AUTH_LOGIN_FAILED",
      resourceType: "Auth",
      resourceId: userRecord.id,
      success: false,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { reason: "invalid_password" },
    });
    throw createAuthError("Invalid email or password", 401);
  }

  if (!userRecord.isActive) {
    await recordAuditLog({
      userId: userRecord.id,
      action: "AUTH_LOGIN_FAILED",
      resourceType: "Auth",
      resourceId: userRecord.id,
      success: false,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { reason: "inactive_user" },
    });
    throw createAuthError("Invalid email or password", 401);
  }

  const now = new Date();
  await prisma.user.update({
    where: { id: userRecord.id },
    data: { lastLoginAt: now },
  });

  const sid = await createSession(userRecord.id);
  const accessToken = signAccessToken({
    userId: userRecord.id,
    sid,
    role: userRecord.role.name,
  });
  const csrfToken = generateCsrfToken();

  const authenticatedUser: AuthenticatedUser = {
    id: userRecord.id,
    sid,
    email: userRecord.email,
    firstName: userRecord.firstName,
    lastName: userRecord.lastName,
    isActive: userRecord.isActive,
    role: userRecord.role.name,
    permissions: userRecord.role.permissions.map((rp) => rp.permission.name),
    lastLoginAt: now,
    createdAt: userRecord.createdAt,
  };

  await recordAuditLog({
    userId: userRecord.id,
    action: "AUTH_LOGIN_SUCCESS",
    resourceType: "Auth",
    resourceId: userRecord.id,
    success: true,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { role: userRecord.role.name },
  });

  return { user: authenticatedUser, accessToken, csrfToken };
}
