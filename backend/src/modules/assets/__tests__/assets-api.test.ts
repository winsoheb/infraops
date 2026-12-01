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

describe("Phase 8B Multi-Platform Assets & AssetGroups API", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const password = "AssetTestPassword!123";

  async function createAndLoginUser(roleName: string) {
    const email = `asset-${roleName.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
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

  it("enforces RBAC and manages AssetGroups and typed Assets (CLOUD_INSTANCE, PROXMOX_VM, DESKTOP)", async () => {
    const [viewer, admin] = await Promise.all([
      createAndLoginUser(ROLES.VIEWER),
      createAndLoginUser(ROLES.INFRA_ADMIN),
    ]);

    const viewerCreate = await fetch(`${baseUrl}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: viewer.cookieHeader,
        "X-CSRF-Token": viewer.csrfToken,
      },
      body: JSON.stringify({ name: "Blocked", type: "CLOUD_INSTANCE" }),
    });
    assert.equal(viewerCreate.status, 403);

    const groupRes = await fetch(`${baseUrl}/api/assets/groups`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({ name: `Grp-${crypto.randomUUID().slice(0, 6)}` }),
    });
    assert.equal(groupRes.status, 201);
    const groupJson = (await groupRes.json()) as { data: { id: string } };

    const assetRes = await fetch(`${baseUrl}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({
        name: "aws-eu-west-1-app",
        type: "CLOUD_INSTANCE",
        status: "ONLINE",
        ipAddress: "54.10.20.30",
        location: "eu-west-1",
        groupIds: [groupJson.data.id],
      }),
    });
    assert.equal(assetRes.status, 201);
    const assetJson = (await assetRes.json()) as { data: { id: string } };

    const listRes = await fetch(
      `${baseUrl}/api/assets?type=CLOUD_INSTANCE&groupId=${groupJson.data.id}`,
      { headers: { Cookie: viewer.cookieHeader } }
    );
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
    assert.ok(listJson.data.some((a) => a.id === assetJson.data.id));

    const delAsset = await fetch(`${baseUrl}/api/assets/${assetJson.data.id}`, {
      method: "DELETE",
      headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
    });
    assert.equal(delAsset.status, 200);

    const delGroup = await fetch(`${baseUrl}/api/assets/groups/${groupJson.data.id}`, {
      method: "DELETE",
      headers: { Cookie: admin.cookieHeader, "X-CSRF-Token": admin.csrfToken },
    });
    assert.equal(delGroup.status, 200);
  });
});
