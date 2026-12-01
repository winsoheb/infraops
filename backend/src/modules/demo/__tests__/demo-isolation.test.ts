import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import { after, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import { createApp } from "../../../app.js";
import { closeRedisConnection } from "../../../config/redis.js";
import { prisma } from "../../../lib/prisma.js";
import { ensureRbacSeeded, ROLES } from "../../auth/rbac.constants.js";
import { closeDiscoveryQueue } from "../../discovery/discovery.queue.js";

function parseCookies(setCookieHeaders: string[]): {
  cookieHeader: string;
  csrfToken: string;
} {
  const cookies: string[] = [];
  let csrfToken = "";
  for (const raw of setCookieHeaders) {
    const [pair] = raw.split(";");
    if (!pair) continue;
    cookies.push(pair);
    const [name, value] = pair.split("=");
    if (name === "infraops_csrf_token" && value) {
      csrfToken = decodeURIComponent(value);
    }
  }
  return { cookieHeader: cookies.join("; "), csrfToken };
}

describe("Demo Mode Security, Isolation & Persistence Tests", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];

  before(async () => {
    await ensureRbacSeeded();
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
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
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await closeDiscoveryQueue();
    await closeRedisConnection();
    await prisma.$disconnect();
  });

  it("isolates demo dataset from PostgreSQL, blocks SSH/credentials, persists demo actions, and cleans up on exit", async () => {
    const prodAlertCountBefore = await prisma.alert.count();
    const prodAuditCountBefore = await prisma.auditLog.count();

    // 1. Enter Demo Mode
    const demoLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(demoLogin.status, 200);
    const loginJson = (await demoLogin.json()) as {
      data: { user: { role: string; isDemo: boolean } };
    };
    assert.equal(loginJson.data.user.isDemo, true);
    assert.notEqual(loginJson.data.user.role, "SUPER_ADMIN");

    const { cookieHeader, csrfToken } = parseCookies(
      demoLogin.headers.getSetCookie()
    );

    // 2. Demo data is populated (12 servers, active alerts)
    const srvRes = await fetch(`${baseUrl}/api/servers`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(srvRes.status, 200);
    const srvJson = (await srvRes.json()) as { data: Array<{ id: string }> };
    assert.equal(srvJson.data.length, 12);

    // 3. Hard security blocks: credentials, discovery, server mutation, automation execution
    const credRes = await fetch(`${baseUrl}/api/credentials`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(credRes.status, 403);

    const discRes = await fetch(`${baseUrl}/api/discovery/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ assetId: "test", discoveryType: "FULL_INVENTORY" }),
    });
    assert.equal(discRes.status, 403);

    const srvCreateRes = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ hostname: "evil.internal" }),
    });
    assert.equal(srvCreateRes.status, 403);

    // 4. Demo alert lifecycle persists inside demo store without touching PostgreSQL
    const ackRes = await fetch(`${baseUrl}/api/alerts/demo-alert-1/acknowledge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ note: "Demo ack test" }),
    });
    assert.equal(ackRes.status, 200);

    const detailRes = await fetch(`${baseUrl}/api/alerts/demo-alert-1`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as { data: { status: string } };
    assert.equal(detailJson.data.status, "ACKNOWLEDGED");

    assert.equal(await prisma.alert.count(), prodAlertCountBefore);
    assert.equal(await prisma.auditLog.count(), prodAuditCountBefore);

    // 5. Production user cannot see demo servers or demo alerts
    const email = `prod-check-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
    const role = await prisma.role.findUniqueOrThrow({ where: { name: ROLES.VIEWER } });
    const password = "ProdCheckPassword!123";
    const prodUser = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        firstName: "Prod",
        lastName: "Viewer",
        roleId: role.id,
        isActive: true,
      },
    });
    createdUserIds.push(prodUser.id);

    const prodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const prodCookies = parseCookies(prodLogin.headers.getSetCookie());
    const prodAlertsRes = await fetch(`${baseUrl}/api/alerts`, {
      headers: { Cookie: prodCookies.cookieHeader },
    });
    assert.equal(prodAlertsRes.status, 200);
    const prodAlertsJson = (await prodAlertsRes.json()) as {
      data: { items: Array<{ id: string }> };
    };
    assert.equal(
      prodAlertsJson.data.items.some((a) => a.id.startsWith("demo-")),
      false
    );

    // 6. Exit Demo Mode invalidates session
    const exitRes = await fetch(`${baseUrl}/api/auth/demo-exit`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "X-CSRF-Token": csrfToken,
      },
    });
    assert.equal(exitRes.status, 200);

    const meAfterExit = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(meAfterExit.status, 401);
  });
});
