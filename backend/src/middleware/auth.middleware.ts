import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  isSessionActive,
  loadAuthenticatedUser,
  verifyAccessToken,
} from "../modules/auth/auth.service.js";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE,
  type AuthenticatedUser,
} from "../modules/auth/auth.types.js";
import { ROLES, type PermissionName } from "../modules/auth/rbac.constants.js";
import { DEMO_PERMISSIONS } from "../modules/demo/demo.middleware.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../modules/audit/audit.service.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function extractTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.[ACCESS_TOKEN_COOKIE];
  if (typeof cookieToken === "string" && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0) return bearer;
  }

  return null;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      res.status(401).json({
        status: "error",
        message: "Authentication required",
      });
      return;
    }

    const payload = verifyAccessToken(token);
    const active = await isSessionActive(payload.sid);
    if (!active) {
      res.status(401).json({
        status: "error",
        message: "Session has expired or been invalidated",
      });
      return;
    }

    if (payload.isDemo) {
      req.user = {
        id: payload.sub,
        sid: payload.sid,
        email: "demo.admin@infraops.demo",
        firstName: "Alex",
        lastName: "Mercer (Demo)",
        isActive: true,
        isDemo: true,
        role: "DEMO_ADMIN",
        permissions: DEMO_PERMISSIONS,
        lastLoginAt: new Date(),
        createdAt: new Date(),
      };
      next();
      return;
    }

    const user = await loadAuthenticatedUser(payload.sub, payload.sid);
    if (!user || !user.isActive) {
      res.status(401).json({
        status: "error",
        message: "Account is inactive or unavailable",
      });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({
      status: "error",
      message: "Invalid or expired authentication token",
    });
  }
}

export function requireCsrf(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  // Only enforce CSRF when cookie-based auth is used (Bearer-only API clients without cookies don't use browser cookie ambient authority)
  const hasSessionCookie =
    typeof req.cookies?.[ACCESS_TOKEN_COOKIE] === "string" &&
    req.cookies[ACCESS_TOKEN_COOKIE].length > 0;

  if (!hasSessionCookie) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[CSRF_TOKEN_COOKIE];
  const headerToken = req.headers[CSRF_HEADER_NAME];

  if (
    typeof cookieToken !== "string" ||
    typeof headerToken !== "string" ||
    cookieToken.length === 0 ||
    cookieToken.length !== headerToken.length
  ) {
    res.status(403).json({
      status: "error",
      message: "CSRF token missing or invalid",
    });
    return;
  }

  const valid = crypto.timingSafeEqual(
    Buffer.from(cookieToken, "utf8"),
    Buffer.from(headerToken, "utf8")
  );

  if (!valid) {
    res.status(403).json({
      status: "error",
      message: "CSRF token mismatch",
    });
    return;
  }

  next();
}

export function requirePermission(permission: PermissionName) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const user = req.user;
    if (!user) {
      res.status(401).json({
        status: "error",
        message: "Authentication required",
      });
      return;
    }

    if (
      user.role === ROLES.SUPER_ADMIN ||
      user.permissions.includes(permission)
    ) {
      next();
      return;
    }

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: user.id,
      action: "PERMISSION_DENIED",
      resourceType: "Endpoint",
      resourceId: `${req.method} ${req.originalUrl}`,
      success: false,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        requiredPermission: permission,
        userRole: user.role,
      },
    });

    res.status(403).json({
      status: "error",
      message: `Insufficient permissions: requires '${permission}'`,
    });
  };
}
