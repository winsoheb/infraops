import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../../../app.js";
import { env } from "../../../config/env.js";
import { closeRedisConnection } from "../../../config/redis.js";
import { prisma } from "../../../lib/prisma.js";
import { closeDiscoveryQueue } from "../../discovery/discovery.queue.js";
import { hashPassword } from "../auth.service.js";
import { ensureRbacSeeded, ROLES } from "../rbac.constants.js";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];

function parseCookies(setCookieHeaders: string[]): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const header of setCookieHeaders) {
    const firstPart = header.split(";")[0];
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx === -1) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    cookies[name] = val;
  }
  return cookies;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function loginAs(email: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const setCookie = res.headers.getSetCookie();
  const cookies = parseCookies(setCookie);
  const body = (await res.json()) as {
    success?: boolean;
    message?: string;
    data?: { user?: Record<string, unknown> };
  };
  return { status: res.status, cookies, setCookie, body };
}

describe("Authentication, RBAC, CSRF & Audit Logging", () => {
  const testPassword = "TestUser@2026!";
  const adminEmail = `test-super-${crypto.randomUUID()}@infraops.local`;
  const operatorEmail = `test-op-${crypto.randomUUID()}@infraops.local`;
  const viewerEmail = `test-view-${crypto.randomUUID()}@infraops.local`;
  const inactiveEmail = `test-inactive-${crypto.randomUUID()}@infraops.local`;

  before(async () => {
    await ensureRbacSeeded();

    const roles = await prisma.role.findMany();
    const roleByName = new Map(roles.map((r) => [r.name, r.id]));
    const passwordHash = await hashPassword(testPassword);

    const createTestUser = async (email: string, roleName: string, isActive: boolean) => {
      const roleId = roleByName.get(roleName);
      assert.ok(roleId, `Role ${roleName} must exist`);
      const u = await prisma.user.create({
        data: {
          email,
          passwordHash,
          firstName: "Test",
          lastName: roleName,
          isActive,
          roleId,
        },
      });
      createdUserIds.push(u.id);
      return u;
    };

    await createTestUser(adminEmail, ROLES.SUPER_ADMIN, true);
    await createTestUser(operatorEmail, ROLES.OPERATOR, true);
    await createTestUser(viewerEmail, ROLES.VIEWER, true);
    await createTestUser(inactiveEmail, ROLES.VIEWER, false);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDiscoveryQueue();
    await closeRedisConnection();
    await prisma.$disconnect();
  });

  it("1. Valid login sets HttpOnly access cookie, CSRF cookie, updates lastLoginAt, and hides passwordHash", async () => {
    const res = await loginAs(adminEmail, testPassword);
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.cookies.infraops_access_token);
    assert.ok(res.cookies.infraops_csrf_token);
    assert.equal(res.body.data?.user?.email, adminEmail);
    assert.equal("passwordHash" in (res.body.data?.user ?? {}), false);

    const accessCookieHeader = res.setCookie.find((c) =>
      c.startsWith("infraops_access_token=")
    );
    assert.ok(accessCookieHeader?.toLowerCase().includes("httponly"));
    assert.ok(accessCookieHeader?.toLowerCase().includes("samesite=lax"));

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: buildCookieHeader(res.cookies) },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as {
      data?: { user?: { lastLoginAt?: string | null } };
    };
    assert.ok(meJson.data?.user?.lastLoginAt);
  });

  it("2. Invalid password returns generic 401 and records AUTH_LOGIN_FAILED audit log without secrets", async () => {
    const res = await loginAs(adminEmail, "WrongPassword!999");
    assert.equal(res.status, 401);
    assert.equal(res.body.message, "Invalid email or password");

    const audit = await prisma.auditLog.findFirst({
      where: { action: "AUTH_LOGIN_FAILED", details: { contains: "invalid_password" } },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit);
    assert.equal(audit.success, false);
    assert.equal(audit.details?.includes("WrongPassword"), false);
  });

  it("3. Unknown email returns identical 401 message to prevent user enumeration", async () => {
    const res = await loginAs("nonexistent@infraops.local", testPassword);
    assert.equal(res.status, 401);
    assert.equal(res.body.message, "Invalid email or password");
  });

  it("4. Inactive user cannot login and returns identical 401 message", async () => {
    const res = await loginAs(inactiveEmail, testPassword);
    assert.equal(res.status, 401);
    assert.equal(res.body.message, "Invalid email or password");
  });

  it("5. Expired JWT token is rejected with 401", async () => {
    const expiredToken = jwt.sign(
      { sub: createdUserIds[0], sid: crypto.randomUUID(), role: ROLES.SUPER_ADMIN },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Cookie: `infraops_access_token=${expiredToken}`,
      },
    });
    assert.equal(res.status, 401);
  });

  it("6 & 7. Logout invalidates the Redis session and prevents token reuse", async () => {
    const login = await loginAs(adminEmail, testPassword);
    assert.equal(login.status, 200);

    // Logout with valid CSRF token
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: buildCookieHeader(login.cookies),
        "X-CSRF-Token": login.cookies.infraops_csrf_token ?? "",
      },
    });
    assert.equal(logoutRes.status, 200);

    // Reusing the old access token cookie must now fail with 401
    const reuseRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Cookie: buildCookieHeader(login.cookies),
      },
    });
    assert.equal(reuseRes.status, 401);
  });

  it("8. CSRF protection rejects state-changing cookie requests without matching X-CSRF-Token", async () => {
    const login = await loginAs(adminEmail, testPassword);
    assert.equal(login.status, 200);

    // Missing X-CSRF-Token
    const noCsrfRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: buildCookieHeader(login.cookies),
      },
    });
    assert.equal(noCsrfRes.status, 403);

    // Mismatched X-CSRF-Token
    const badCsrfRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: buildCookieHeader(login.cookies),
        "X-CSRF-Token": "0000000000000000",
      },
    });
    assert.equal(badCsrfRes.status, 403);
  });

  it("9 & 10. RBAC enforces role permissions and logs PERMISSION_DENIED to AuditLog", async () => {
    const viewerLogin = await loginAs(viewerEmail, testPassword);
    const operatorLogin = await loginAs(operatorEmail, testPassword);
    const adminLogin = await loginAs(adminEmail, testPassword);

    // VIEWER can read servers & monitoring
    const viewerServers = await fetch(`${baseUrl}/api/servers`, {
      headers: { Cookie: buildCookieHeader(viewerLogin.cookies) },
    });
    assert.equal(viewerServers.status, 200);

    const viewerMonitoring = await fetch(`${baseUrl}/api/monitoring`, {
      headers: { Cookie: buildCookieHeader(viewerLogin.cookies) },
    });
    assert.equal(viewerMonitoring.status, 200);

    // VIEWER cannot access /api/users or POST /api/servers
    const viewerUsers = await fetch(`${baseUrl}/api/users`, {
      headers: { Cookie: buildCookieHeader(viewerLogin.cookies) },
    });
    assert.equal(viewerUsers.status, 403);

    const viewerCreateServer = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: buildCookieHeader(viewerLogin.cookies),
        "X-CSRF-Token": viewerLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({ name: "x", hostname: "x", ipAddress: "1.2.3.4" }),
    });
    assert.equal(viewerCreateServer.status, 403);

    // OPERATOR cannot create users
    const opCreateUser = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: buildCookieHeader(operatorLogin.cookies),
        "X-CSRF-Token": operatorLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        email: "new@infraops.local",
        password: testPassword,
        firstName: "A",
        lastName: "B",
        role: ROLES.VIEWER,
      }),
    });
    assert.equal(opCreateUser.status, 403);

    // SUPER_ADMIN can create a user, change role, deactivate, and inspect audit logs
    const newEmail = `managed-${crypto.randomUUID()}@infraops.local`;
    const adminCreateUser = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: buildCookieHeader(adminLogin.cookies),
        "X-CSRF-Token": adminLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        email: newEmail,
        password: testPassword,
        firstName: "Managed",
        lastName: "User",
        role: ROLES.OPERATOR,
      }),
    });
    assert.equal(adminCreateUser.status, 201);
    const createdJson = (await adminCreateUser.json()) as {
      data?: { id?: string; passwordHash?: unknown };
    };
    assert.ok(createdJson.data?.id);
    assert.equal("passwordHash" in (createdJson.data ?? {}), false);
    createdUserIds.push(createdJson.data.id);

    const roleUpdate = await fetch(
      `${baseUrl}/api/users/${createdJson.data.id}/role`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: buildCookieHeader(adminLogin.cookies),
          "X-CSRF-Token": adminLogin.cookies.infraops_csrf_token ?? "",
        },
        body: JSON.stringify({ role: ROLES.INFRA_ADMIN }),
      }
    );
    assert.equal(roleUpdate.status, 200);

    const statusUpdate = await fetch(
      `${baseUrl}/api/users/${createdJson.data.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: buildCookieHeader(adminLogin.cookies),
          "X-CSRF-Token": adminLogin.cookies.infraops_csrf_token ?? "",
        },
        body: JSON.stringify({ isActive: false }),
      }
    );
    assert.equal(statusUpdate.status, 200);

    const auditRes = await fetch(`${baseUrl}/api/audit-logs?limit=20`, {
      headers: { Cookie: buildCookieHeader(adminLogin.cookies) },
    });
    assert.equal(auditRes.status, 200);

    const deniedLog = await prisma.auditLog.findFirst({
      where: { action: "PERMISSION_DENIED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(deniedLog);
    assert.equal(deniedLog.success, false);
  });
});
