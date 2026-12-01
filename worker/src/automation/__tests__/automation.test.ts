import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";
import { closeRedisConnection } from "../../lib/redis.js";
import {
  executeAutomationRun,
  resolveAllowlistedCommand,
} from "../automation.processor.js";
import { closeAutomationResources } from "../automation.queue.js";

describe("Phase 7 Controlled Automation & Runbooks Tests", () => {
  const createdAssetIds: string[] = [];
  const createdRunbookIds: string[] = [];

  after(async () => {
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    if (createdRunbookIds.length > 0) {
      await prisma.automationRunbook.deleteMany({
        where: { id: { in: createdRunbookIds } },
      });
    }
    await closeAutomationResources();
    await closeRedisConnection();
    await closePrismaConnection();
  });

  it("allows only fixed allowlisted runbook actions and blocks arbitrary commands", () => {
    assert.equal(resolveAllowlistedCommand("SYSTEM_HEALTH_CHECK"), "RUNBOOK_SYSTEM_HEALTH_CHECK");
    assert.equal(resolveAllowlistedCommand("rm -rf /"), null);
    assert.equal(resolveAllowlistedCommand("ARBITRARY_SHELL"), null);
  });

  it("blocks unapproved runs and executes queued allowlisted runs cleanly", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const runbook = await prisma.automationRunbook.create({
      data: {
        key: `test-rb-${suffix}`,
        name: "Test Health Runbook",
        actionKey: "SYSTEM_HEALTH_CHECK",
        riskLevel: "LOW",
        requiresApproval: true,
        isEnabled: true,
      },
    });
    createdRunbookIds.push(runbook.id);

    const asset = await prisma.asset.create({
      data: {
        name: `Auto Host ${suffix}`,
        type: "SERVER",
        status: "ONLINE",
        ipAddress: "10.70.80.90",
        server: {
          create: {
            hostname: `auto-${suffix}`,
            osType: "Ubuntu",
          },
        },
      },
      include: { server: true },
    });
    createdAssetIds.push(asset.id);

    const pendingRun = await prisma.automationRun.create({
      data: {
        runbookId: runbook.id,
        serverId: asset.server!.id,
        status: "PENDING_APPROVAL",
      },
    });

    await assert.rejects(
      () => executeAutomationRun(pendingRun.id),
      /PENDING_APPROVAL/
    );

    await prisma.automationRun.update({
      where: { id: pendingRun.id },
      data: { status: "QUEUED" },
    });

    const res = await executeAutomationRun(pendingRun.id, {
      run: async (commandId) => {
        assert.equal(commandId, "RUNBOOK_SYSTEM_HEALTH_CHECK");
        return {
          commandId,
          stdout: "load average: 0.12, 0.08, 0.05",
          stderr: "",
          exitCode: 0,
          truncated: false,
          durationMs: 12,
        };
      },
    });

    assert.equal(res.status, "COMPLETED");
    const updated = await prisma.automationRun.findUnique({
      where: { id: pendingRun.id },
    });
    assert.equal(updated?.status, "COMPLETED");
    assert.ok(updated?.output?.includes("load average"));
  });
});
