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
const createdCredIds: string[] = [];
const createdAssetIds: string[] = [];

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
  };
}

describe("SSH Key Management & Credential Security", () => {
  const password = "CredTest@2026!";
  const adminEmail = `cred-admin-${crypto.randomUUID()}@infraops.local`;
  const viewerEmail = `cred-viewer-${crypto.randomUUID()}@infraops.local`;

  before(async () => {
    await ensureRbacSeeded();
    const roles = await prisma.role.findMany();
    const roleMap = new Map(roles.map((r) => [r.name, r.id]));
    const passwordHash = await hashPassword(password);

    for (const [email, roleName] of [
      [adminEmail, ROLES.SUPER_ADMIN],
      [viewerEmail, ROLES.VIEWER],
    ] as const) {
      const u = await prisma.user.create({
        data: {
          email,
          passwordHash,
          firstName: "Cred",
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
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    if (createdCredIds.length > 0) {
      await prisma.serverCredential.deleteMany({ where: { id: { in: createdCredIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDiscoveryQueue();
    await closeRedisConnection();
    await prisma.$disconnect();
  });

  it("generates encrypted Ed25519 key, hides private key, rotates, revokes, and blocks unauthorized access", async () => {
    const admin = await loginAs(adminEmail, password);
    const viewer = await loginAs(viewerEmail, password);

    // 1. Unauthorized (unauthenticated) access blocked with 401
    const unauthRes = await fetch(`${baseUrl}/api/credentials/ssh-keys`);
    assert.equal(unauthRes.status, 401);

    // 2. VIEWER cannot generate SSH keys (403)
    const viewerGenRes = await fetch(`${baseUrl}/api/credentials/ssh-keys/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(viewer.cookies),
        "X-CSRF-Token": viewer.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({ name: "forbidden-key" }),
    });
    assert.equal(viewerGenRes.status, 403);

    // 3. SUPER_ADMIN generates managed Ed25519 key
    const genRes = await fetch(`${baseUrl}/api/credentials/ssh-keys/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(admin.cookies),
        "X-CSRF-Token": admin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({ name: "prod-ed25519", username: "infraops" }),
    });
    assert.equal(genRes.status, 201);
    const genJson = (await genRes.json()) as {
      data: {
        credential: Record<string, unknown>;
        setupInstructions: string[];
      };
    };

    const cred = genJson.data.credential;
    const credId = cred.id as string;
    createdCredIds.push(credId);

    assert.equal(cred.isManaged, true);
    assert.equal(cred.keyAlgorithm, "ed25519");
    assert.equal(cred.status, "ACTIVE");
    assert.ok(String(cred.publicKey).startsWith("ssh-ed25519 "));
    assert.ok(String(cred.fingerprint).startsWith("SHA256:"));
    assert.equal("encryptedSecret" in cred, false);
    assert.equal("privateKey" in cred, false);
    assert.ok(genJson.data.setupInstructions.length >= 4);

    // Verify encryptedSecret in PostgreSQL is AES-256-GCM envelope, not plaintext
    const dbCred = await prisma.serverCredential.findUnique({
      where: { id: credId },
    });
    assert.ok(dbCred);
    assert.ok(dbCred.encryptedSecret.startsWith("enc:v1:"));
    assert.equal(dbCred.encryptedSecret.includes("BEGIN PRIVATE KEY"), false);

    // 4. Register server using this managed key
    const srvRes = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(admin.cookies),
        "X-CSRF-Token": admin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        name: "Managed Key Server",
        hostname: "managed-01.internal",
        ipAddress: "10.0.50.10",
        sshPort: 22,
        sshUsername: "infraops",
        environment: "production",
        authMode: "MANAGED_KEY",
        credentialId: credId,
      }),
    });
    assert.equal(srvRes.status, 201);
    const srvJson = (await srvRes.json()) as { data: { id: string } };
    createdAssetIds.push(srvJson.data.id);

    // 5. Rotate key -> old key becomes ROTATED, new key ACTIVE, server updated
    const rotRes = await fetch(`${baseUrl}/api/credentials/ssh-keys/${credId}/rotate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(admin.cookies),
        "X-CSRF-Token": admin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({}),
    });
    assert.equal(rotRes.status, 200);
    const rotJson = (await rotRes.json()) as {
      data: { credential: { id: string; rotatedFromId: string; status: string } };
    };
    const newCredId = rotJson.data.credential.id;
    createdCredIds.push(newCredId);
    assert.equal(rotJson.data.credential.rotatedFromId, credId);
    assert.equal(rotJson.data.credential.status, "ACTIVE");

    const oldDbCred = await prisma.serverCredential.findUnique({ where: { id: credId } });
    assert.equal(oldDbCred?.status, "ROTATED");

    // 6. Revoke new key -> status becomes REVOKED and cannot be assigned to a server
    const revRes = await fetch(`${baseUrl}/api/credentials/ssh-keys/${newCredId}/revoke`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader(admin.cookies),
        "X-CSRF-Token": admin.cookies.infraops_csrf_token ?? "",
      },
    });
    assert.equal(revRes.status, 200);

    const assignRevokedRes = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(admin.cookies),
        "X-CSRF-Token": admin.cookies.infraops_csrf_token ?? "",
      },
      body: JSON.stringify({
        name: "Should Fail",
        hostname: "fail.internal",
        ipAddress: "10.0.50.11",
        authMode: "MANAGED_KEY",
        credentialId: newCredId,
      }),
    });
    assert.equal(assignRevokedRes.status, 400);
  });
});
