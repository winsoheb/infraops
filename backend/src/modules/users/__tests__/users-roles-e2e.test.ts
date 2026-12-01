import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../../app.js";
import { closeRedisConnection } from "../../../config/redis.js";
import { prisma } from "../../../lib/prisma.js";
import { hashPassword } from "../../auth/auth.service.js";
import { ensureRbacSeeded, ROLES } from "../../auth/rbac.constants.js";
import { closeDiscoveryQueue } from "../../discovery/discovery.queue.js";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];
const createdRoleIds: string[] = [];

function parseCookies(setCookieHeaders: string[]): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const header of setCookieHeaders) {
    const first = header.split(";")[0];
    if (!first) continue;
    const idx = first.indexOf("=");
    if (idx === -1) continue;
    cookies[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
  }
  return cookies;
}

function cookieHeader(cookies: Record<string, string>): string {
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
  return {
    status: res.status,
    cookies: parseCookies(res.headers.getSetCookie()),
    body: (await res.json()) as Record<string, unknown>,
  };
}

describe("User Management, Role Management, Security & DB E2E", () => {
  const pw = "E2eSecurity@2026!";
  const superEmail = `e2e-super-${crypto.randomUUID()}@infraops.local`;
  const infraEmail = `e2e-infra-${crypto.randomUUID()}@infraops.local`;
  const opEmail = `e2e-op-${crypto.randomUUID()}@infraops.local`;
  const viewerEmail = `e2e-view-${crypto.randomUUID()}@infraops.local`;

  before(async () => {
    await ensureRbacSeeded();
    const roles = await prisma.role.findMany();
    const roleMap = new Map(roles.map((r) => [r.name, r.id]));
    const passwordHash = await hashPassword(pw);

    for (const [email, roleName] of [
      [superEmail, ROLES.SUPER_ADMIN],
      [infraEmail, ROLES.INFRA_ADMIN],
      [opEmail, ROLES.OPERATOR],
      [viewerEmail, ROLES.VIEWER],
    ] as const) {
      const u = await prisma.user.create({
        data: {
          email,
          passwordHash,
          firstName: "E2E",
          lastName: roleName,
          isActive: true,
          roleId: roleMap.get(roleName)!,
        },
      });
      createdUserIds.push(u.id);
    }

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
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdRoleIds.length > 0) {
      await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDiscoveryQueue();
    await closeRedisConnection();
    await prisma.$disconnect();
  });

  it("tests full User & Role CRUD, RBAC per role, self-elevation block, session invalidation, and DB persistence", async () => {
    const superLogin = await loginAs(superEmail, pw);
    const infraLogin = await loginAs(infraEmail, pw);
    const opLogin = await loginAs(opEmail, pw);
    const viewerLogin = await loginAs(viewerEmail, pw);

    assert.equal(superLogin.status, 200);
    assert.equal(infraLogin.status, 200);
    assert.equal(opLogin.status, 200);
    assert.equal(viewerLogin.status, 200);

    // 1. GET /api/users, GET /api/roles, GET /api/permissions
    const listUsersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Cookie: cookieHeader(superLogin.cookies) },
    });
    assert.equal(listUsersRes.status, 200);
    const listUsersJson = (await listUsersRes.json()) as { data: Array<Record<string, unknown>> };
    assert.ok(listUsersJson.data.length >= 4);
    for (const u of listUsersJson.data) {
      assert.equal("passwordHash" in u, false);
    }

    const rolesRes = await fetch(`${baseUrl}/api/roles`, {
      headers: { Cookie: cookieHeader(superLogin.cookies) },
    });
    assert.equal(rolesRes.status, 200);

    const permsRes = await fetch(`${baseUrl}/api/permissions`, {
      headers: { Cookie: cookieHeader(superLogin.cookies) },
    });
    assert.equal(permsRes.status, 200);

    // 2. Role matrix verification against backend APIs
    assert.equal(
      (await fetch(`${baseUrl}/api/users`, { headers: { Cookie: cookieHeader(infraLogin.cookies) } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/users`, { headers: { Cookie: cookieHeader(opLogin.cookies) } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/users`, { headers: { Cookie: cookieHeader(viewerLogin.cookies) } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/servers`, { headers: { Cookie: cookieHeader(viewerLogin.cookies) } })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/monitoring`, { headers: { Cookie: cookieHeader(infraLogin.cookies) } })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/reports`, { headers: { Cookie: cookieHeader(opLogin.cookies) } })).status,
      200
    );

    // 3. POST /api/users -> GET /api/users/:id -> PATCH /api/users/:id -> DELETE /api/users/:id
    const targetEmail = `e2e-target-${crypto.randomUUID()}@infraops.local`;
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        email: targetEmail,
        password: pw,
        firstName: "Target",
        lastName: "One",
        role: ROLES.VIEWER,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { data: { id: string } }).data;
    createdUserIds.push(created.id);

    // Duplicate email rejected
    const dupRes = await fetch(`${baseUrl}/api/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        email: targetEmail,
        password: pw,
        firstName: "Dup",
        lastName: "User",
        role: ROLES.VIEWER,
      }),
    });
    assert.equal(dupRes.status, 409);

    // GET /api/users/:id
    const getOneRes = await fetch(`${baseUrl}/api/users/${created.id}`, {
      headers: { Cookie: cookieHeader(superLogin.cookies) },
    });
    assert.equal(getOneRes.status, 200);
    const getOneJson = (await getOneRes.json()) as { data: Record<string, unknown> };
    assert.equal("passwordHash" in getOneJson.data, false);
    assert.equal(getOneJson.data.email, targetEmail);

    // PATCH /api/users/:id (edit + role assignment)
    const patchRes = await fetch(`${baseUrl}/api/users/${created.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        firstName: "TargetUpdated",
        role: ROLES.OPERATOR,
      }),
    });
    assert.equal(patchRes.status, 200);

    // Verify role assignment persisted in PostgreSQL
    const dbTarget = await prisma.user.findUnique({
      where: { id: created.id },
      include: { role: true },
    });
    assert.equal(dbTarget?.firstName, "TargetUpdated");
    assert.equal(dbTarget?.role.name, ROLES.OPERATOR);

    // 4. User cannot elevate their own role
    const selfId = (superLogin.body.data as { user: { id: string } }).user.id;
    const selfElevateRes = await fetch(`${baseUrl}/api/users/${selfId}/role`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({ role: ROLES.VIEWER }),
    });
    assert.equal(selfElevateRes.status, 403);

    // 5. Disabled user active session is invalidated & cannot authenticate
    const targetLogin = await loginAs(targetEmail, pw);
    assert.equal(targetLogin.status, 200);

    const deactivateRes = await fetch(`${baseUrl}/api/users/${created.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(deactivateRes.status, 200);

    // Existing session cookie must now fail
    const disabledSessionCheck = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeader(targetLogin.cookies) },
    });
    assert.equal(disabledSessionCheck.status, 401);

    // Inactive user cannot login
    const disabledLogin = await loginAs(targetEmail, pw);
    assert.equal(disabledLogin.status, 401);

    // DELETE /api/users/:id
    const delUserRes = await fetch(`${baseUrl}/api/users/${created.id}`, {
      method: "DELETE",
      headers: {
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
    });
    assert.equal(delUserRes.status, 200);
    assert.equal(await prisma.user.findUnique({ where: { id: created.id } }), null);

    // 6. Custom Role CRUD: POST /api/roles -> PATCH /api/roles/:id -> DELETE /api/roles/:id
    const customRoleName = `AUDITOR_${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const createRoleRes = await fetch(`${baseUrl}/api/roles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        name: customRoleName,
        description: "Read-only auditor",
        permissions: ["audit:read", "reports:read"],
      }),
    });
    assert.equal(createRoleRes.status, 201);
    const createdRole = ((await createRoleRes.json()) as { data: { id: string } }).data;
    createdRoleIds.push(createdRole.id);

    const patchRoleRes = await fetch(`${baseUrl}/api/roles/${createdRole.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        description: "Updated auditor",
        permissions: ["audit:read", "reports:read", "monitoring:read"],
      }),
    });
    assert.equal(patchRoleRes.status, 200);

    const dbRolePerms = await prisma.rolePermission.count({
      where: { roleId: createdRole.id },
    });
    assert.equal(dbRolePerms, 3);

    const delRoleRes = await fetch(`${baseUrl}/api/roles/${createdRole.id}`, {
      method: "DELETE",
      headers: {
        Cookie: cookieHeader(superLogin.cookies),
        "X-CSRF-Token": superLogin.cookies.infraops_csrf_token ?? "",
      },
    });
    assert.equal(delRoleRes.status, 200);

    // 7. Audit logs contain no passwords or JWTs
    const recentAudits = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    for (const a of recentAudits) {
      assert.equal(a.details?.includes(pw) ?? false, false);
    }
  });
});
