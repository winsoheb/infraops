import { Prisma, type AlertRule } from "@prisma/client";
import type { Job } from "bullmq";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import {
  ensureBuiltInAlertRules,
  evaluateThresholdOperator,
} from "./alerts.rules.js";
import type {
  AlertEvaluationJobPayload,
  AlertEvaluationJobResult,
  EvaluationCandidate,
  RuleStateDecision,
} from "./alerts.types.js";

function isRuleSuppressed(rule: AlertRule, now: Date): boolean {
  return Boolean(rule.suppressUntil && rule.suppressUntil.getTime() > now.getTime());
}

export function decideRuleState(
  rule: AlertRule,
  candidate: EvaluationCandidate,
  previousConsecutiveFailures: number,
  now: Date
): RuleStateDecision {
  if (candidate.isStaleOrIncomplete || candidate.observedNumeric === null) {
    return {
      status: "STALE",
      nextConsecutiveFailures: previousConsecutiveFailures,
      shouldOpenOrUpdate: false,
      shouldResolve: false,
      targetAlertStatus: "OPEN",
    };
  }

  const threshold = rule.threshold ?? 0;
  const breached = evaluateThresholdOperator(
    candidate.observedNumeric,
    rule.operator,
    threshold
  );

  if (!breached) {
    return {
      status: "OK",
      nextConsecutiveFailures: 0,
      shouldOpenOrUpdate: false,
      shouldResolve: true,
      targetAlertStatus: "RESOLVED",
    };
  }

  const nextConsecutiveFailures = previousConsecutiveFailures + 1;
  const required = Math.max(1, rule.consecutiveFailures);
  const suppressed = isRuleSuppressed(rule, now);

  return {
    status: "BREACHED",
    nextConsecutiveFailures,
    shouldOpenOrUpdate: nextConsecutiveFailures >= required,
    shouldResolve: false,
    targetAlertStatus: suppressed ? "SUPPRESSED" : "OPEN",
  };
}

function isSnapshotStale(capturedAt: Date | null | undefined, staleAfterSec: number, now: Date): boolean {
  if (!capturedAt) return true;
  return now.getTime() - capturedAt.getTime() > staleAfterSec * 1000;
}

export async function buildEvaluationCandidatesForRule(
  rule: AlertRule,
  now: Date,
  assetFilterId?: string
): Promise<EvaluationCandidate[]> {
  const effectiveAssetId = assetFilterId ?? rule.targetAssetId ?? undefined;
  const serverWhere = effectiveAssetId ? { assetId: effectiveAssetId } : undefined;
  const websiteWhere = effectiveAssetId ? { server: { assetId: effectiveAssetId } } : undefined;

  switch (rule.metricKey) {
    case "server.availability": {
      const servers = await prisma.server.findMany({
        where: {
          ...serverWhere,
          OR: [{ availabilityState: { not: "UNKNOWN" } }, { lastCheckedAt: { not: null } }],
        },
        include: { asset: { select: { id: true, name: true } } },
      });

      return servers.map((srv) => ({
        fingerprint: `${rule.key}:server:${srv.id}`,
        assetId: srv.assetId,
        serverId: srv.id,
        websiteId: null,
        resourceKey: srv.hostname,
        title: `${srv.asset.name} (${srv.hostname}) is ${srv.availabilityState}`,
        description:
          srv.lastFailureReason ??
          `Server ${srv.hostname} availability state is ${srv.availabilityState}.`,
        observedNumeric: srv.availabilityState === "ONLINE" ? 1 : 0,
        observedLabel: srv.availabilityState,
        capturedAt: srv.lastCheckedAt,
        isStaleOrIncomplete: srv.lastCheckedAt === null,
        staleReason: srv.lastCheckedAt === null ? "No check recorded yet" : undefined,
        metadata: {
          hostname: srv.hostname,
          availabilityState: srv.availabilityState,
        },
      }));
    }

    case "cpu.usage_percent":
    case "ram.usage_percent": {
      const servers = await prisma.server.findMany({
        where: serverWhere,
        include: {
          asset: { select: { id: true, name: true } },
          metricSnapshots: {
            orderBy: { capturedAt: "desc" },
            take: 1,
          },
        },
      });

      return servers
        .filter((srv) => srv.metricSnapshots.length > 0)
        .map((srv) => {
          const snap = srv.metricSnapshots[0]!;
          const isCpu = rule.metricKey === "cpu.usage_percent";
          const value = isCpu ? snap.cpuUsagePercent : snap.memoryUsagePercent;
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);

          return {
            fingerprint: `${rule.key}:server:${srv.id}`,
            assetId: srv.assetId,
            serverId: srv.id,
            websiteId: null,
            resourceKey: srv.hostname,
            title: isCpu
              ? `High CPU on ${srv.asset.name} (${srv.hostname})`
              : `High RAM on ${srv.asset.name} (${srv.hostname})`,
            description: isCpu
              ? `CPU utilization on ${srv.hostname} is ${value?.toFixed(1) ?? "N/A"}% (threshold ${rule.threshold ?? 90}%).`
              : `Memory utilization on ${srv.hostname} is ${value?.toFixed(1) ?? "N/A"}% (threshold ${rule.threshold ?? 90}%).`,
            observedNumeric: value ?? null,
            observedLabel: value !== null && value !== undefined ? `${value.toFixed(1)}%` : "N/A",
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete: stale || value === null || value === undefined,
            staleReason: stale ? "Server metric snapshot is stale" : "Metric value missing",
          };
        });
    }

    case "disk.usage_percent": {
      const servers = await prisma.server.findMany({
        where: serverWhere,
        include: {
          asset: { select: { id: true, name: true } },
          diskSnapshots: {
            orderBy: { capturedAt: "desc" },
            take: 50,
          },
        },
      });

      const candidates: EvaluationCandidate[] = [];
      for (const srv of servers) {
        const latestByMount = new Map<string, (typeof srv.diskSnapshots)[number]>();
        for (const snap of srv.diskSnapshots) {
          if (!latestByMount.has(snap.mountPoint)) {
            latestByMount.set(snap.mountPoint, snap);
          }
        }
        for (const [mount, snap] of latestByMount.entries()) {
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);
          candidates.push({
            fingerprint: `${rule.key}:server:${srv.id}:mount:${mount}`,
            assetId: srv.assetId,
            serverId: srv.id,
            websiteId: null,
            resourceKey: `${srv.hostname}:${mount}`,
            title: `Disk ${mount} usage on ${srv.asset.name} (${srv.hostname})`,
            description: `Filesystem ${mount} (${snap.filesystem}) on ${srv.hostname} is at ${snap.usagePercent.toFixed(1)}% capacity.`,
            observedNumeric: snap.usagePercent,
            observedLabel: `${snap.usagePercent.toFixed(1)}%`,
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete: stale,
            staleReason: stale ? "Disk snapshot is stale" : undefined,
            metadata: { mountPoint: mount, filesystem: snap.filesystem },
          });
        }
      }
      return candidates;
    }

    case "service.failed": {
      const servers = await prisma.server.findMany({
        where: serverWhere,
        include: {
          asset: { select: { id: true, name: true } },
          serviceSnapshots: {
            orderBy: { capturedAt: "desc" },
            take: 100,
          },
        },
      });

      const candidates: EvaluationCandidate[] = [];
      for (const srv of servers) {
        const latestBySvc = new Map<string, (typeof srv.serviceSnapshots)[number]>();
        for (const snap of srv.serviceSnapshots) {
          if (!latestBySvc.has(snap.serviceName)) {
            latestBySvc.set(snap.serviceName, snap);
          }
        }
        for (const [serviceName, snap] of latestBySvc.entries()) {
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);
          candidates.push({
            fingerprint: `${rule.key}:server:${srv.id}:service:${serviceName}`,
            assetId: srv.assetId,
            serverId: srv.id,
            websiteId: null,
            resourceKey: serviceName,
            title: `Service ${serviceName} failed on ${srv.asset.name}`,
            description: `Systemd service ${serviceName} on ${srv.hostname} is in state ${snap.activeState}.`,
            observedNumeric: snap.isFailed ? 1 : 0,
            observedLabel: snap.isFailed ? "FAILED" : "ACTIVE",
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete: stale,
            staleReason: stale ? "Service snapshot is stale" : undefined,
            metadata: { serviceName, activeState: snap.activeState },
          });
        }
      }
      return candidates;
    }

    case "docker.daemon_available":
    case "docker.unhealthy_count": {
      const servers = await prisma.server.findMany({
        where: serverWhere,
        include: {
          asset: { select: { id: true, name: true } },
          dockerHost: { select: { id: true } },
          dockerSnapshots: {
            orderBy: { capturedAt: "desc" },
            take: 1,
          },
        },
      });

      return servers
        .filter((srv) => srv.dockerSnapshots.length > 0)
        .map((srv) => {
          const snap = srv.dockerSnapshots[0]!;
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);
          const isDaemonRule = rule.metricKey === "docker.daemon_available";

          if (isDaemonRule) {
            return {
              fingerprint: `${rule.key}:server:${srv.id}`,
              assetId: srv.assetId,
              serverId: srv.id,
              websiteId: null,
              resourceKey: srv.hostname,
              title: `Docker daemon unavailable on ${srv.asset.name}`,
              description: `Docker daemon on ${srv.hostname} is not responding.`,
              observedNumeric: snap.daemonAvailable ? 1 : 0,
              observedLabel: snap.daemonAvailable ? "AVAILABLE" : "UNAVAILABLE",
              capturedAt: snap.capturedAt,
              isStaleOrIncomplete: stale,
              staleReason: stale ? "Docker snapshot is stale" : undefined,
            };
          }

          return {
            fingerprint: `${rule.key}:server:${srv.id}`,
            assetId: srv.assetId,
            serverId: srv.id,
            websiteId: null,
            resourceKey: srv.hostname,
            title: `Unhealthy Docker containers on ${srv.asset.name}`,
            description: `${snap.unhealthyCount} unhealthy Docker container(s) detected on ${srv.hostname}.`,
            observedNumeric: snap.daemonAvailable ? snap.unhealthyCount : null,
            observedLabel: `${snap.unhealthyCount} unhealthy`,
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete: stale || !snap.daemonAvailable,
            staleReason: stale ? "Docker snapshot is stale" : "Docker daemon unavailable",
          };
        });
    }

    case "website.available":
    case "website.response_time_ms": {
      const websites = await prisma.website.findMany({
        where: websiteWhere,
        include: {
          server: { select: { id: true, assetId: true, hostname: true } },
          metricSnapshots: {
            where: { sslWarningLevel: null },
            orderBy: { capturedAt: "desc" },
            take: 1,
          },
        },
      });

      return websites
        .filter((site) => site.metricSnapshots.length > 0)
        .map((site) => {
          const snap = site.metricSnapshots[0]!;
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);
          const isAvailRule = rule.metricKey === "website.available";

          if (isAvailRule) {
            return {
              fingerprint: `${rule.key}:website:${site.id}`,
              assetId: site.server.assetId,
              serverId: site.serverId,
              websiteId: site.id,
              resourceKey: site.domain,
              title: `Website ${site.domain} is unavailable`,
              description:
                snap.errorMessage ??
                `HTTP check failed for ${site.domain} (status: ${snap.statusCode ?? "N/A"}, category: ${snap.errorCategory ?? "UNKNOWN"}).`,
              observedNumeric: snap.isAvailable ? 1 : 0,
              observedLabel: snap.isAvailable
                ? `UP (${snap.statusCode ?? 200})`
                : `DOWN (${snap.errorCategory ?? snap.statusCode ?? "ERROR"})`,
              capturedAt: snap.capturedAt,
              isStaleOrIncomplete: stale,
              staleReason: stale ? "Website snapshot is stale" : undefined,
            };
          }

          return {
            fingerprint: `${rule.key}:website:${site.id}`,
            assetId: site.server.assetId,
            serverId: site.serverId,
            websiteId: site.id,
            resourceKey: site.domain,
            title: `Slow response time on ${site.domain}`,
            description: `Website ${site.domain} responded in ${snap.responseTimeMs ?? "N/A"} ms (threshold ${rule.threshold ?? 3000} ms).`,
            observedNumeric: snap.isAvailable ? snap.responseTimeMs : null,
            observedLabel:
              snap.responseTimeMs !== null ? `${snap.responseTimeMs} ms` : "N/A",
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete:
              stale || !snap.isAvailable || snap.responseTimeMs === null,
            staleReason: stale
              ? "Website snapshot is stale"
              : "Website unavailable or missing latency",
          };
        });
    }

    case "website.ssl_days_remaining": {
      const websites = await prisma.website.findMany({
        where: { ...websiteWhere, sslEnabled: true },
        include: {
          server: { select: { id: true, assetId: true, hostname: true } },
          metricSnapshots: {
            where: { sslWarningLevel: { not: null } },
            orderBy: { capturedAt: "desc" },
            take: 1,
          },
        },
      });

      return websites
        .filter((site) => site.metricSnapshots.length > 0)
        .map((site) => {
          const snap = site.metricSnapshots[0]!;
          const stale = isSnapshotStale(snap.capturedAt, rule.staleAfterSec, now);
          const days = snap.sslDaysRemaining;

          return {
            fingerprint: `${rule.key}:website:${site.id}`,
            assetId: site.server.assetId,
            serverId: site.serverId,
            websiteId: site.id,
            resourceKey: site.domain,
            title: `SSL certificate expiring for ${site.domain}`,
            description:
              days !== null && days <= 0
                ? `SSL certificate for ${site.domain} has expired (${days} days remaining).`
                : `SSL certificate for ${site.domain} expires in ${days ?? "N/A"} day(s).`,
            observedNumeric: days,
            observedLabel: days !== null ? `${days} days` : "N/A",
            capturedAt: snap.capturedAt,
            isStaleOrIncomplete: stale || days === null,
            staleReason: stale ? "SSL snapshot is stale" : "Missing SSL expiry days",
          };
        });
    }

    case "monitoring.staleness_seconds": {
      const servers = await prisma.server.findMany({
        where: {
          ...serverWhere,
          lastCheckedAt: { not: null },
        },
        include: { asset: { select: { id: true, name: true } } },
      });

      return servers.map((srv) => {
        const stalenessSec = srv.lastCheckedAt
          ? Math.max(0, Math.floor((now.getTime() - srv.lastCheckedAt.getTime()) / 1000))
          : 0;
        return {
          fingerprint: `${rule.key}:server:${srv.id}`,
          assetId: srv.assetId,
          serverId: srv.id,
          websiteId: null,
          resourceKey: srv.hostname,
          title: `Monitoring data stale for ${srv.asset.name} (${srv.hostname})`,
          description: `No monitoring check recorded for ${srv.hostname} in ${stalenessSec}s (threshold ${rule.threshold ?? 600}s).`,
          observedNumeric: stalenessSec,
          observedLabel: `${stalenessSec}s ago`,
          capturedAt: srv.lastCheckedAt,
          isStaleOrIncomplete: false,
        };
      });
    }

    default:
      return [];
  }
}

export async function applyCandidateDecision(
  rule: AlertRule,
  candidate: EvaluationCandidate,
  decision: RuleStateDecision,
  now: Date
): Promise<"opened" | "updated" | "resolved" | "suppressed" | "stale" | "noop"> {
  await prisma.alertEvaluationState.upsert({
    where: {
      ruleId_fingerprint: {
        ruleId: rule.id,
        fingerprint: candidate.fingerprint,
      },
    },
    update: {
      consecutiveFailures: decision.nextConsecutiveFailures,
      lastStatus: decision.status,
      lastObservedValue: candidate.observedLabel,
      lastEvaluatedAt: now,
    },
    create: {
      ruleId: rule.id,
      fingerprint: candidate.fingerprint,
      consecutiveFailures: decision.nextConsecutiveFailures,
      lastStatus: decision.status,
      lastObservedValue: candidate.observedLabel,
      lastEvaluatedAt: now,
    },
  });

  if (decision.status === "STALE") {
    return "stale";
  }

  const existingActive = await prisma.alert.findUnique({
    where: { activeFingerprint: candidate.fingerprint },
  });

  if (decision.shouldResolve) {
    if (!existingActive) return "noop";

    await prisma.$transaction([
      prisma.alert.update({
        where: { id: existingActive.id },
        data: {
          status: "RESOLVED",
          activeFingerprint: null,
          resolvedAt: now,
          observedValue: candidate.observedLabel,
          lastDetectedAt: now,
        },
      }),
      prisma.alertEvent.create({
        data: {
          alertId: existingActive.id,
          eventType: "RESOLVED",
          previousStatus: existingActive.status,
          newStatus: "RESOLVED",
          message: `Condition recovered automatically (observed: ${candidate.observedLabel}).`,
        },
      }),
    ]);

    return "resolved";
  }

  if (!decision.shouldOpenOrUpdate) {
    return "noop";
  }

  const thresholdLabel =
    rule.threshold !== null && rule.threshold !== undefined
      ? `${rule.operator} ${rule.threshold}`
      : rule.operator;

  if (existingActive) {
    const isManualSuppress =
      existingActive.status === "SUPPRESSED" &&
      existingActive.suppressedUntil !== null &&
      existingActive.suppressedUntil.getTime() > now.getTime();

    const nextStatus =
      existingActive.status === "ACKNOWLEDGED"
        ? "ACKNOWLEDGED"
        : decision.targetAlertStatus === "SUPPRESSED" || isManualSuppress
          ? "SUPPRESSED"
          : "OPEN";

    await prisma.alert.update({
      where: { id: existingActive.id },
      data: {
        title: candidate.title,
        description: candidate.description,
        severity: rule.severity,
        status: nextStatus,
        lastDetectedAt: now,
        observedValue: candidate.observedLabel,
        thresholdValue: thresholdLabel,
        consecutiveCount: decision.nextConsecutiveFailures,
        occurrenceCount: { increment: 1 },
        suppressedUntil:
          nextStatus === "SUPPRESSED"
            ? rule.suppressUntil ?? existingActive.suppressedUntil
            : null,
        metadata: (candidate.metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      },
    });

    return nextStatus === "SUPPRESSED" ? "suppressed" : "updated";
  }

  try {
    const created = await prisma.alert.create({
      data: {
        fingerprint: candidate.fingerprint,
        activeFingerprint: candidate.fingerprint,
        ruleId: rule.id,
        assetId: candidate.assetId,
        serverId: candidate.serverId,
        websiteId: candidate.websiteId,
        category: rule.category,
        resourceKey: candidate.resourceKey,
        title: candidate.title,
        description: candidate.description,
        severity: rule.severity,
        status: decision.targetAlertStatus,
        firstDetectedAt: now,
        lastDetectedAt: now,
        suppressedUntil:
          decision.targetAlertStatus === "SUPPRESSED" ? rule.suppressUntil : null,
        observedValue: candidate.observedLabel,
        thresholdValue: thresholdLabel,
        consecutiveCount: decision.nextConsecutiveFailures,
        occurrenceCount: 1,
        metadata: (candidate.metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      },
    });

    await prisma.alertEvent.create({
      data: {
        alertId: created.id,
        eventType:
          decision.targetAlertStatus === "SUPPRESSED" ? "SUPPRESSED" : "CREATED",
        newStatus: decision.targetAlertStatus,
        message:
          decision.targetAlertStatus === "SUPPRESSED"
            ? `Alert triggered during maintenance suppression window (observed: ${candidate.observedLabel}).`
            : `Alert triggered by rule '${rule.name}' (observed: ${candidate.observedLabel}, threshold: ${thresholdLabel}).`,
      },
    });

    return decision.targetAlertStatus === "SUPPRESSED" ? "suppressed" : "opened";
  } catch (err) {
    // Concurrent evaluation race: another worker inserted activeFingerprint first
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const concurrent = await prisma.alert.findUnique({
        where: { activeFingerprint: candidate.fingerprint },
      });
      if (concurrent) {
        await prisma.alert.update({
          where: { id: concurrent.id },
          data: {
            lastDetectedAt: now,
            observedValue: candidate.observedLabel,
            occurrenceCount: { increment: 1 },
          },
        });
        return "updated";
      }
    }
    throw err;
  }
}

export async function evaluateAllAlertRules(options?: {
  ruleKey?: string;
  assetId?: string;
  now?: Date;
}): Promise<Omit<AlertEvaluationJobResult, "durationMs" | "completedAt">> {
  const now = options?.now ?? new Date();
  await ensureBuiltInAlertRules();

  const rules = await prisma.alertRule.findMany({
    where: {
      isEnabled: true,
      ...(options?.ruleKey ? { key: options.ruleKey } : {}),
    },
    orderBy: { createdAt: "asc" },
  });

  let openedCount = 0;
  let updatedCount = 0;
  let resolvedCount = 0;
  let suppressedCount = 0;
  let skippedStaleCount = 0;

  for (const rule of rules) {
    const candidates = await buildEvaluationCandidatesForRule(
      rule,
      now,
      options?.assetId
    );
    if (candidates.length === 0) continue;

    const existingStates = await prisma.alertEvaluationState.findMany({
      where: {
        ruleId: rule.id,
        fingerprint: { in: candidates.map((c) => c.fingerprint) },
      },
    });
    const stateMap = new Map(existingStates.map((s) => [s.fingerprint, s]));

    for (const candidate of candidates) {
      const prev = stateMap.get(candidate.fingerprint);
      const decision = decideRuleState(
        rule,
        candidate,
        prev?.consecutiveFailures ?? 0,
        now
      );
      const outcome = await applyCandidateDecision(rule, candidate, decision, now);

      if (outcome === "opened") openedCount++;
      else if (outcome === "updated") updatedCount++;
      else if (outcome === "resolved") resolvedCount++;
      else if (outcome === "suppressed") suppressedCount++;
      else if (outcome === "stale") skippedStaleCount++;
    }
  }

  return {
    evaluatedRules: rules.length,
    openedCount,
    updatedCount,
    resolvedCount,
    suppressedCount,
    skippedStaleCount,
  };
}

export async function processAlertEvaluationJob(
  job: Job<AlertEvaluationJobPayload, AlertEvaluationJobResult>
): Promise<AlertEvaluationJobResult> {
  const startedMs = Date.now();

  logger.info("Alert evaluation job started", {
    jobId: job.id,
    trigger: job.data?.trigger ?? "SCHEDULED",
  });

  const stats = await evaluateAllAlertRules({
    ruleKey: job.data?.ruleKey,
    assetId: job.data?.assetId,
  });

  const result: AlertEvaluationJobResult = {
    ...stats,
    durationMs: Date.now() - startedMs,
    completedAt: new Date().toISOString(),
  };

  logger.info("Alert evaluation job completed", {
    jobId: job.id,
    ...result,
  });

  return result;
}
