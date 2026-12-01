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
import { closeAutomationQueue } from "../automation.service.js";

async function parseCookieHeader(setCookieHeaders: string[]): Promise<{
  cookieHeader: string;
  csrfToken: string;
}> {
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

describe("Phase 7 Controlled Automation API & Approval RBAC", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const createdAssetIds: string[] = [];
  const password = "AutoTestPassword!123";

  async function createAndLoginUser(roleName: string) {
    const email = `auto-${roleName.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: roleName,
        lastName: "Tester",
        roleId: role.id,
        isActive: true,
      },
    });
    createdUserIds.push(user.id);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginRes.status, 200);
    const { cookieHeader, csrfToken } = await parseCookieHeader(
      loginRes.headers.getSetCookie()
    );
    return { user, cookieHeader, csrfToken };
  }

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
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await closeAutomationQueue();
    await closeDiscoveryQueue();
    await closeRedisConnection();
    await prisma.$disconnect();
  });

  it("enforces request/approval RBAC across VIEWER, OPERATOR, and SUPER_ADMIN", async () => {
    const [viewer, operator, superAdmin] = await Promise.all([
      createAndLoginUser(ROLES.VIEWER),
      createAndLoginUser(ROLES.OPERATOR),
      createAndLoginUser(ROLES.SUPER_ADMIN),
    ]);

    const suffix = crypto.randomUUID().slice(0, 8);
    const asset = await prisma.asset.create({
      data: {
        name: `Auto API Host ${suffix}`,
        type: "SERVER",
        status: "ONLINE",
        ipAddress: "10.80.90.100",
        server: {
          create: {
            hostname: `auto-api-${suffix}`,
            osType: "Ubuntu",
          },
        },
      },
      include: { server: true },
    });
    createdAssetIds.push(asset.id);

    const rbRes = await fetch(`${baseUrl}/api/automation/runbooks`, {
      headers: { Cookie: operator.cookieHeader },
    });
    assert.equal(rbRes.status, 200);
    const rbJson = (await rbRes.json()) as { data: Array<{ id: string }> };
    assert.ok(rbJson.data.length >= 6);
    const runbookId = rbJson.data[0]!.id;

    // VIEWER cannot read or request automation
    const viewerReq = await fetch(`${baseUrl}/api/automation/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: viewer.cookieHeader,
        "X-CSRF-Token": viewer.csrfToken,
      },
      body: JSON.stringify({ runbookId, serverId: asset.server!.id }),
    });
    assert.equal(viewerReq.status, 403);

    // OPERATOR can request, but cannot approve
    const opReq = await fetch(`${baseUrl}/api/automation/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({
        runbookId,
        serverId: asset.server!.id,
        reason: "Check CPU load",
      }),
    });
    assert.equal(opReq.status, 201);
    const opRun = (await opReq.json()) as { data: { id: string; status: string } };
    assert.equal(opRun.data.status, "PENDING_APPROVAL");

    const opApprove = await fetch(
      `${baseUrl}/api/automation/runs/${opRun.data.id}/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: operator.cookieHeader,
          "X-CSRF-Token": operator.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(opApprove.status, 403);

    // SUPER_ADMIN can approve -> QUEUED
    const adminApprove = await fetch(
      `${baseUrl}/api/automation/runs/${opRun.data.id}/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdmin.cookieHeader,
          "X-CSRF-Token": superAdmin.csrfToken,
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(adminApprove.status, 200);
    const approvedJson = (await adminApprove.json()) as { data: { status: string } };
    assert.equal(approvedJson.data.status, "QUEUED");
  });
});
