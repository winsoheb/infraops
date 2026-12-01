import type { NextFunction, Request, Response } from "express";
import { env } from "../../config/env.js";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import {
  createSession,
  generateCsrfToken,
  getAccessTokenTtlSeconds,
  invalidateSession,
  loginWithEmailPassword,
  signAccessToken,
} from "./auth.service.js";
import { DEMO_PERMISSIONS } from "../demo/demo.middleware.js";
import { deleteDemoDataset, initDemoDataset } from "../demo/demo.store.js";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  loginSchema,
} from "./auth.types.js";

function setAuthCookies(
  res: Response,
  accessToken: string,
  csrfToken: string
): void {
  const isProd = env.NODE_ENV === "production";
  const maxAgeMs = getAccessTokenTtlSeconds() * 1000;

  res.cookie(ACCESS_TOKEN_COOKIE, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs,
  });

  res.cookie(CSRF_TOKEN_COOKIE, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs,
  });
}

function clearAuthCookies(res: Response): void {
  const isProd = env.NODE_ENV === "production";
  res.clearCookie(ACCESS_TOKEN_COOKIE, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
  res.clearCookie(CSRF_TOKEN_COOKIE, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
}

export async function loginHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid login request");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const ctx = extractRequestContext(req);
    const { user, accessToken, csrfToken } = await loginWithEmailPassword(
      parsed.data,
      ctx
    );

    setAuthCookies(res, accessToken, csrfToken);

    res.status(200).json({
      success: true,
      message: "Authenticated successfully",
      data: {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          permissions: user.permissions,
          isActive: user.isActive,
          lastLoginAt: user.lastLoginAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user;
    if (user) {
      if (user.isDemo) {
        await deleteDemoDataset(user.sid);
        await invalidateSession(user.sid);
      } else {
        await invalidateSession(user.sid, user.id);
        const ctx = extractRequestContext(req);
        await recordAuditLog({
          userId: user.id,
          action: "AUTH_LOGOUT",
          resourceType: "Auth",
          resourceId: user.id,
          success: true,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      }
    }

    clearAuthCookies(res);
    res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (err) {
    next(err);
  }
}

export async function demoLoginHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const demoUserId = "demo-user-admin";
    const sid = await createSession(demoUserId);
    await initDemoDataset(sid);

    const accessToken = signAccessToken({
      userId: demoUserId,
      sid,
      role: "DEMO_ADMIN",
      isDemo: true,
    });
    const csrfToken = generateCsrfToken();

    setAuthCookies(res, accessToken, csrfToken);

    res.status(200).json({
      success: true,
      message: "Entered isolated Demo Mode",
      data: {
        user: {
          id: demoUserId,
          email: "demo.admin@infraops.demo",
          firstName: "Alex",
          lastName: "Mercer (Demo)",
          role: "DEMO_ADMIN",
          isDemo: true,
          permissions: DEMO_PERMISSIONS,
          isActive: true,
          lastLoginAt: new Date().toISOString(),
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function meHandler(
  req: Request,
  res: Response
): Promise<void> {
  const user = req.user!;

  // Ensure CSRF cookie is present for SPA clients
  if (!req.cookies?.[CSRF_TOKEN_COOKIE]) {
    res.cookie(CSRF_TOKEN_COOKIE, generateCsrfToken(), {
      httpOnly: false,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: getAccessTokenTtlSeconds() * 1000,
    });
  }

  res.status(200).json({
    success: true,
    data: {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        isDemo: Boolean(user.isDemo),
        permissions: user.permissions,
        isActive: user.isActive,
        lastLoginAt: user.lastLoginAt,
      },
    },
  });
}
