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

describe("Phase 4 Alert Management API, RBAC & Lifecycle E2E", () => {
  let server: Server;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const createdAlertIds: string[] = [];
  const createdRuleIds: string[] = [];
  const password = "AlertTestPassword!123";

  async function createAndLoginUser(roleName: string) {
    const email = `alert-${roleName.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@infraops.local`;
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
    const setCookies = loginRes.headers.getSetCookie();
    const { cookieHeader, csrfToken } = await parseCookieHeader(setCookies);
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
    if (createdAlertIds.length > 0) {
      await prisma.alert.deleteMany({ where: { id: { in: createdAlertIds } } });
    }
    if (createdRuleIds.length > 0) {
      await prisma.alertRule.deleteMany({ where: { id: { in: createdRuleIds } } });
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

  it("enforces RBAC across VIEWER, OPERATOR, and INFRA_ADMIN and persists full alert lifecycle", async () => {
    const [viewer, operator, admin] = await Promise.all([
      createAndLoginUser(ROLES.VIEWER),
      createAndLoginUser(ROLES.OPERATOR),
      createAndLoginUser(ROLES.INFRA_ADMIN),
    ]);

    const fp = `api-test:${crypto.randomUUID()}`;
    const alert = await prisma.alert.create({
      data: {
        fingerprint: fp,
        activeFingerprint: fp,
        category: "CPU",
        resourceKey: "api-test-host",
        title: "API Test High CPU",
        description: "CPU exceeded 90%",
        severity: "CRITICAL",
        status: "OPEN",
        observedValue: "96.4%",
        thresholdValue: "GT 90",
      },
    });
    createdAlertIds.push(alert.id);

    // VIEWER can read alerts & overview, but cannot mutate alerts or rules
    const viewerList = await fetch(`${baseUrl}/api/alerts`, {
      headers: { Cookie: viewer.cookieHeader },
    });
    assert.equal(viewerList.status, 200);

    const viewerOverview = await fetch(`${baseUrl}/api/alerts/overview`, {
      headers: { Cookie: viewer.cookieHeader },
    });
    assert.equal(viewerOverview.status, 200);

    const viewerAck = await fetch(`${baseUrl}/api/alerts/${alert.id}/acknowledge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: viewer.cookieHeader,
        "X-CSRF-Token": viewer.csrfToken,
      },
      body: JSON.stringify({}),
    });
    assert.equal(viewerAck.status, 403);

    const viewerRuleCreate = await fetch(`${baseUrl}/api/alert-rules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: viewer.cookieHeader,
        "X-CSRF-Token": viewer.csrfToken,
      },
      body: JSON.stringify({
        key: `viewer-rule-${crypto.randomUUID().slice(0, 6)}`,
        name: "Viewer Forbidden",
        category: "CPU",
        metricKey: "cpu.usage_percent",
        operator: "GT",
        threshold: 80,
      }),
    });
    assert.equal(viewerRuleCreate.status, 403);

    // OPERATOR can acknowledge, assign, comment, and resolve, but cannot manage rules
    const opAck = await fetch(`${baseUrl}/api/alerts/${alert.id}/acknowledge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({ note: "Investigating spike" }),
    });
    assert.equal(opAck.status, 200);
    const opAckJson = (await opAck.json()) as { data: { status: string; resolvedAt: string | null } };
    assert.equal(opAckJson.data.status, "ACKNOWLEDGED");
    assert.equal(opAckJson.data.resolvedAt, null);

    const opAssign = await fetch(`${baseUrl}/api/alerts/${alert.id}/assign`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({ assignedToId: operator.user.id }),
    });
    assert.equal(opAssign.status, 200);

    const opComment = await fetch(`${baseUrl}/api/alerts/${alert.id}/comments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({ body: "Root cause: runaway worker process" }),
    });
    assert.equal(opComment.status, 201);

    const opRuleCreate = await fetch(`${baseUrl}/api/alert-rules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({
        key: `op-rule-${crypto.randomUUID().slice(0, 6)}`,
        name: "Operator Forbidden",
        category: "CPU",
        metricKey: "cpu.usage_percent",
        operator: "GT",
        threshold: 80,
      }),
    });
    assert.equal(opRuleCreate.status, 403);

    const opResolve = await fetch(`${baseUrl}/api/alerts/${alert.id}/resolve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: operator.cookieHeader,
        "X-CSRF-Token": operator.csrfToken,
      },
      body: JSON.stringify({ note: "Process stopped and CPU normalized" }),
    });
    assert.equal(opResolve.status, 200);

    const detailRes = await fetch(`${baseUrl}/api/alerts/${alert.id}`, {
      headers: { Cookie: viewer.cookieHeader },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as {
      data: {
        status: string;
        activeFingerprint: string | null;
        comments: unknown[];
        events: unknown[];
      };
    };
    assert.equal(detailJson.data.status, "RESOLVED");
    assert.equal(detailJson.data.activeFingerprint, null);
    assert.equal(detailJson.data.comments.length, 1);
    assert.ok(detailJson.data.events.length >= 4);

    // INFRA_ADMIN can create, update, and delete custom rules
    const ruleKey = `custom-rule-${crypto.randomUUID().slice(0, 8)}`;
    const createRuleRes = await fetch(`${baseUrl}/api/alert-rules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({
        key: ruleKey,
        name: "Custom CPU Warn",
        category: "CPU",
        metricKey: "cpu.usage_percent",
        operator: "GT",
        threshold: 85,
        severity: "WARNING",
      }),
    });
    assert.equal(createRuleRes.status, 201);
    const createdRule = (await createRuleRes.json()) as { data: { id: string } };
    createdRuleIds.push(createdRule.data.id);

    const patchRuleRes = await fetch(`${baseUrl}/api/alert-rules/${createdRule.data.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
      body: JSON.stringify({ threshold: 88, isEnabled: false }),
    });
    assert.equal(patchRuleRes.status, 200);

    const delRuleRes = await fetch(`${baseUrl}/api/alert-rules/${createdRule.data.id}`, {
      method: "DELETE",
      headers: {
        Cookie: admin.cookieHeader,
        "X-CSRF-Token": admin.csrfToken,
      },
    });
    assert.equal(delRuleRes.status, 200);
  });
});
