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
import { escapeCsvCell, toCsv } from "../reports.service.js";

async function parseCookieHeader(setCookieHeaders: string[]): Promise<string> {
  const cookies: string[] = [];
  for (const raw of setCookieHeaders) {
    const [pair] = raw.split(";");
    if (pair) cookies.push(pair);
  }
  return cookies.join("; ");
}

describe("Phase 6 Reports & Capacity Export API", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const password = "ReportTestPassword!123";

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

  it("escapes CSV cells per RFC 4180", () => {
    assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');
    const csv = toCsv(["Col A", "Col B"], [["one", 2]]);
    assert.equal(csv, "Col A,Col B\r\none,2\r\n");
  });

  it("serves /api/reports/summary and CSV/JSON exports with audit logging", async () => {
    const email = `reports-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
    const role = await prisma.role.findUniqueOrThrow({ where: { name: ROLES.VIEWER } });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: "Report",
        lastName: "Viewer",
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
    const cookieHeader = await parseCookieHeader(loginRes.headers.getSetCookie());

    const summaryRes = await fetch(`${baseUrl}/api/reports/summary?range=7d`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(summaryRes.status, 200);
    const summaryJson = (await summaryRes.json()) as {
      data: { range: string; servers: unknown[]; websites: unknown[] };
    };
    assert.equal(summaryJson.data.range, "7d");
    assert.ok(Array.isArray(summaryJson.data.servers));

    const csvRes = await fetch(
      `${baseUrl}/api/reports/export?type=servers&range=7d&format=csv`,
      { headers: { Cookie: cookieHeader } }
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
    const csvText = await csvRes.text();
    assert.ok(csvText.startsWith("Server Name,Hostname,IP Address"));

    const jsonRes = await fetch(
      `${baseUrl}/api/reports/export?type=alerts&range=24h&format=json`,
      { headers: { Cookie: cookieHeader } }
    );
    assert.equal(jsonRes.status, 200);
    assert.ok(jsonRes.headers.get("content-type")?.includes("application/json"));
  });
});
