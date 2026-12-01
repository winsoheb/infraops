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

describe("Phase 5 Notification Channels & Routing API + RBAC", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const createdChannelIds: string[] = [];
  const password = "NotifTestPassword!123";

  async function createAndLoginUser(roleName: string) {
    const email = `notif-${roleName.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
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
    if (createdChannelIds.length > 0) {
      await prisma.notificationChannel.deleteMany({
        where: { id: { in: createdChannelIds } },
      });
    }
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

  it("enforces RBAC, masks secrets, and manages channels and routing rules", async () => {
    const [viewer, admin] = await Promise.all([
      createAndLoginUser(ROLES.VIEWER),
      createAndLoginUser(ROLES.INFRA_ADMIN),
    ]);

    const viewerRead = await fetch(`${baseUrl}/api/notifications/channels`, {
      headers: { Cookie: viewer.cookieHeader },
    });
    assert.equal(viewerRead.status, 200);

    const viewerCreate = await fetch(`${baseUrl}/api/notifications/channels`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: viewer.cookieHeader,
        "X-CSRF-Token": viewer.csrfToken,
      },
      body: JSON.stringify({
        name: "Blocked Channel",
        type: "SLACK",
        webhook: { webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX" },
      }),
    });
    assert.equal(viewerCreate.status, 403);

    const secretUrl = "https://hooks.slack.com/services/T123/B456/SECRETTOKEN";
    const createRes = await fetch(`${baseUrl}/api/notifications/channels`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({
        name: "Ops Slack",
        type: "SLACK",
        webhook: { webhookUrl: secretUrl },
      }),
    });
    assert.equal(createRes.status, 201);
    const createdText = await createRes.text();
    assert.equal(createdText.includes("SECRETTOKEN"), false);
    const createdJson = JSON.parse(createdText) as {
      data: { id: string; hasSecret: boolean };
    };
    assert.equal(createdJson.data.hasSecret, true);
    createdChannelIds.push(createdJson.data.id);

    const ruleRes = await fetch(`${baseUrl}/api/notifications/routing-rules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({
        name: "Critical Escalation",
        channelId: createdJson.data.id,
        minSeverity: "CRITICAL",
        escalationDelaySec: 300,
      }),
    });
    assert.equal(ruleRes.status, 201);
    const ruleJson = (await ruleRes.json()) as { data: { id: string } };

    const delRule = await fetch(
      `${baseUrl}/api/notifications/routing-rules/${ruleJson.data.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: admin.cookieHeader,
          "X-CSRF-Token": admin.csrfToken,
        },
      }
    );
    assert.equal(delRule.status, 200);

    const delChannel = await fetch(
      `${baseUrl}/api/notifications/channels/${createdJson.data.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: admin.cookieHeader,
          "X-CSRF-Token": admin.csrfToken,
        },
      }
    );
    assert.equal(delChannel.status, 200);
  });
});
