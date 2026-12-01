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

describe("Monitoring API Authorization & Historical Queries", () => {
  const pw = "MonitorTest@2026!";
  const viewerEmail = `mon-viewer-${crypto.randomUUID()}@infraops.local`;
  const noAccessEmail = `mon-noaccess-${crypto.randomUUID()}@infraops.local`;

  before(async () => {
    await ensureRbacSeeded();
    const viewerRole = await prisma.role.findUnique({ where: { name: ROLES.VIEWER } });
    assert.ok(viewerRole);

    const noAccessRole = await prisma.role.create({
      data: { name: `NO_MON_${crypto.randomUUID().slice(0, 6).toUpperCase()}` },
    });
    createdRoleIds.push(noAccessRole.id);

    const passwordHash = await hashPassword(pw);
    const u1 = await prisma.user.create({
      data: {
        email: viewerEmail,
        passwordHash,
        firstName: "Mon",
        lastName: "Viewer",
        isActive: true,
        roleId: viewerRole.id,
      },
    });
    const u2 = await prisma.user.create({
      data: {
        email: noAccessEmail,
        passwordHash,
        firstName: "No",
        lastName: "Access",
        isActive: true,
        roleId: noAccessRole.id,
      },
    });
    createdUserIds.push(u1.id, u2.id);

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

  it("enforces RBAC on /api/monitoring/* and serves historical range queries", async () => {
    assert.equal((await fetch(`${baseUrl}/api/monitoring/overview`)).status, 401);

    const loginNoAccess = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: noAccessEmail, password: pw }),
    });
    const noAccessCookies = parseCookies(loginNoAccess.headers.getSetCookie());
    const noAccessCookieHdr = Object.entries(noAccessCookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    assert.equal(
      (
        await fetch(`${baseUrl}/api/monitoring/overview`, {
          headers: { Cookie: noAccessCookieHdr },
        })
      ).status,
      403
    );

    const loginViewer = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: viewerEmail, password: pw }),
    });
    const viewerCookies = parseCookies(loginViewer.headers.getSetCookie());
    const viewerCookieHdr = Object.entries(viewerCookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    for (const path of [
      "/api/monitoring/overview",
      "/api/monitoring/servers?range=1h",
      "/api/monitoring/storage?range=6h",
      "/api/monitoring/network?range=24h",
      "/api/monitoring/docker?range=7d",
      "/api/monitoring/websites?range=30d",
    ]) {
      const res = await fetch(`${baseUrl}${path}`, {
        headers: { Cookie: viewerCookieHdr },
      });
      assert.equal(res.status, 200, `Expected 200 for ${path}`);
    }
  });
});
