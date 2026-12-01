import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";
import { closeRedisConnection } from "../../lib/redis.js";
import {
  applyCandidateDecision,
  decideRuleState,
  evaluateAllAlertRules,
} from "../alerts.processor.js";
import { alertsQueue, closeAlertsResources } from "../alerts.queue.js";
import { ensureBuiltInAlertRules, evaluateThresholdOperator } from "../alerts.rules.js";
import { ALERTS_SCHEDULER_ID, registerAlertSchedules } from "../alerts.scheduler.js";
import type { EvaluationCandidate } from "../alerts.types.js";

describe("Phase 4 Alert Engine Unit & Persistence Tests", () => {
  const createdAssetIds: string[] = [];
  const createdRuleIds: string[] = [];

  after(async () => {
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    if (createdRuleIds.length > 0) {
      await prisma.alertRule.deleteMany({ where: { id: { in: createdRuleIds } } });
    }
    await closeAlertsResources();
    await closeRedisConnection();
    await closePrismaConnection();
  });

  it("evaluates threshold boundaries accurately", () => {
    assert.equal(evaluateThresholdOperator(90, "GT", 90), false);
    assert.equal(evaluateThresholdOperator(90.01, "GT", 90), true);
    assert.equal(evaluateThresholdOperator(90, "GTE", 90), true);
    assert.equal(evaluateThresholdOperator(7, "LTE", 7), true);
    assert.equal(evaluateThresholdOperator(8, "LTE", 7), false);
    assert.equal(evaluateThresholdOperator(0, "EQ", 0), true);
    assert.equal(evaluateThresholdOperator(1, "NEQ", 1), false);
  });

  it("enforces consecutive failures, deduplication, suppression, and recovery", async () => {
    const now = new Date();
    const rule = await prisma.alertRule.create({
      data: {
        key: `test-cpu-${crypto.randomUUID().slice(0, 8)}`,
        name: "Test CPU Rule",
        category: "CPU",
        metricKey: "cpu.usage_percent",
        operator: "GT",
        threshold: 90,
        severity: "CRITICAL",
        evaluationWindowSec: 300,
        consecutiveFailures: 2,
        staleAfterSec: 600,
        isEnabled: true,
        isBuiltIn: false,
      },
    });
    createdRuleIds.push(rule.id);

    const fp = `${rule.key}:server:${crypto.randomUUID()}`;
    const breachCandidate: EvaluationCandidate = {
      fingerprint: fp,
      assetId: null,
      serverId: null,
      websiteId: null,
      resourceKey: "test-host",
      title: "High CPU on test-host",
      description: "CPU at 95%",
      observedNumeric: 95,
      observedLabel: "95.0%",
      capturedAt: now,
      isStaleOrIncomplete: false,
    };

    // 1st failure: should NOT open yet (consecutiveFailures = 2)
    const d1 = decideRuleState(rule, breachCandidate, 0, now);
    assert.equal(d1.nextConsecutiveFailures, 1);
    assert.equal(d1.shouldOpenOrUpdate, false);
    assert.equal(await applyCandidateDecision(rule, breachCandidate, d1, now), "noop");
    assert.equal(await prisma.alert.count({ where: { fingerprint: fp } }), 0);

    // 2nd failure: opens alert
    const d2 = decideRuleState(rule, breachCandidate, 1, now);
    assert.equal(d2.nextConsecutiveFailures, 2);
    assert.equal(d2.shouldOpenOrUpdate, true);
    assert.equal(await applyCandidateDecision(rule, breachCandidate, d2, now), "opened");

    // 3rd failure: deduplicates & increments occurrenceCount
    const d3 = decideRuleState(rule, breachCandidate, 2, now);
    assert.equal(await applyCandidateDecision(rule, breachCandidate, d3, now), "updated");
    const activeAlerts = await prisma.alert.findMany({ where: { fingerprint: fp } });
    assert.equal(activeAlerts.length, 1);
    assert.equal(activeAlerts[0]!.occurrenceCount, 2);
    assert.equal(activeAlerts[0]!.status, "OPEN");

    // Recovery: resolves active alert & clears activeFingerprint
    const okCandidate: EvaluationCandidate = {
      ...breachCandidate,
      observedNumeric: 42,
      observedLabel: "42.0%",
    };
    const dOk = decideRuleState(rule, okCandidate, 3, now);
    assert.equal(dOk.shouldResolve, true);
    assert.equal(await applyCandidateDecision(rule, okCandidate, dOk, now), "resolved");

    const resolved = await prisma.alert.findUnique({ where: { id: activeAlerts[0]!.id } });
    assert.equal(resolved?.status, "RESOLVED");
    assert.equal(resolved?.activeFingerprint, null);
    assert.ok(resolved?.resolvedAt);

    // Suppression window test
    const suppressedRule = await prisma.alertRule.update({
      where: { id: rule.id },
      data: { consecutiveFailures: 1, suppressUntil: new Date(Date.now() + 3600_000) },
    });
    const dSup = decideRuleState(suppressedRule, breachCandidate, 0, now);
    assert.equal(dSup.targetAlertStatus, "SUPPRESSED");
    assert.equal(await applyCandidateDecision(suppressedRule, breachCandidate, dSup, now), "suppressed");

    const suppressedAlerts = await prisma.alert.findMany({
      where: { fingerprint: fp, status: "SUPPRESSED" },
    });
    assert.equal(suppressedAlerts.length, 1);
  });

  it("skips stale/incomplete monitoring data and handles concurrent evaluation idempotently", async () => {
    const now = new Date();
    const rule = await prisma.alertRule.create({
      data: {
        key: `test-concurrent-${crypto.randomUUID().slice(0, 8)}`,
        name: "Test Concurrent Rule",
        category: "RAM",
        metricKey: "ram.usage_percent",
        operator: "GT",
        threshold: 90,
        severity: "CRITICAL",
        evaluationWindowSec: 300,
        consecutiveFailures: 1,
        staleAfterSec: 600,
        isEnabled: true,
        isBuiltIn: false,
      },
    });
    createdRuleIds.push(rule.id);

    const fp = `${rule.key}:server:${crypto.randomUUID()}`;
    const staleCandidate: EvaluationCandidate = {
      fingerprint: fp,
      assetId: null,
      serverId: null,
      websiteId: null,
      resourceKey: "stale-host",
      title: "High RAM on stale-host",
      description: "Stale sample",
      observedNumeric: 99,
      observedLabel: "99.0%",
      capturedAt: new Date(now.getTime() - 3600_000),
      isStaleOrIncomplete: true,
      staleReason: "Snapshot expired",
    };

    const staleDecision = decideRuleState(rule, staleCandidate, 0, now);
    assert.equal(staleDecision.status, "STALE");
    assert.equal(staleDecision.shouldOpenOrUpdate, false);
    assert.equal(await applyCandidateDecision(rule, staleCandidate, staleDecision, now), "stale");
    assert.equal(await prisma.alert.count({ where: { fingerprint: fp } }), 0);

    // Concurrent evaluation race on the same activeFingerprint
    const freshCandidate: EvaluationCandidate = {
      ...staleCandidate,
      capturedAt: now,
      isStaleOrIncomplete: false,
    };
    const breachDecision = decideRuleState(rule, freshCandidate, 0, now);
    await Promise.all([
      applyCandidateDecision(rule, freshCandidate, breachDecision, now),
      applyCandidateDecision(rule, freshCandidate, breachDecision, now),
      applyCandidateDecision(rule, freshCandidate, breachDecision, now),
    ]);

    const activeCount = await prisma.alert.count({
      where: { activeFingerprint: fp },
    });
    assert.equal(activeCount, 1);
  });

  it("evaluates persisted PostgreSQL snapshots end-to-end and deduplicates BullMQ scheduler", async () => {
    await ensureBuiltInAlertRules();
    await registerAlertSchedules();
    await registerAlertSchedules();

    const schedulers = await alertsQueue.getJobSchedulers();
    const alertSchedulers = schedulers.filter(
      (s) => ((s as { key?: string; id?: string }).key ?? s.id) === ALERTS_SCHEDULER_ID
    );
    assert.equal(alertSchedulers.length, 1);

    const suffix = crypto.randomUUID().slice(0, 8);
    const asset = await prisma.asset.create({
      data: {
        name: `Alert E2E Host ${suffix}`,
        type: "SERVER",
        status: "ONLINE",
        ipAddress: "10.60.70.80",
        server: {
          create: {
            hostname: `alert-e2e-${suffix}`,
            osType: "Ubuntu",
            availabilityState: "ONLINE",
            lastCheckedAt: new Date(),
            lastSshSuccessAt: new Date(),
            diskSnapshots: {
              create: {
                filesystem: "/dev/sda1",
                mountPoint: "/",
                totalBytes: BigInt(100_000_000_000),
                usedBytes: BigInt(95_000_000_000),
                availableBytes: BigInt(5_000_000_000),
                usagePercent: 95.0,
                capturedAt: new Date(),
              },
            },
          },
        },
      },
      include: { server: true },
    });
    createdAssetIds.push(asset.id);

    const result = await evaluateAllAlertRules({ assetId: asset.id });
    assert.ok(result.evaluatedRules >= 14);
    assert.ok(result.openedCount >= 2); // disk-warning + disk-critical

    const alerts = await prisma.alert.findMany({
      where: { assetId: asset.id, status: "OPEN" },
    });
    assert.ok(alerts.some((a) => a.category === "DISK" && a.severity === "CRITICAL"));
  });
});
