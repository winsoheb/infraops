import type { Job } from "bullmq";
import { env } from "../config/env.js";
import { withSshConnection } from "../connectors/ssh.connector.js";
import type { SshExecutor } from "../discovery/discovery.types.js";
import { decryptCredentialSecret } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { collectDockerMetrics } from "./collectors/docker-metrics.collector.js";
import {
  calculateNetworkTrafficRates,
  collectNetworkMetrics,
} from "./collectors/network-metrics.collector.js";
import { collectServiceMetrics } from "./collectors/service-metrics.collector.js";
import { collectDiskMetrics } from "./collectors/storage-metrics.collector.js";
import {
  classifySshFailure,
  collectCpuAndMemoryMetrics,
} from "./collectors/system-metrics.collector.js";
import {
  checkSslCertificate,
  checkWebsiteHttp,
} from "./collectors/website-metrics.collector.js";
import type {
  MonitoringCheckType,
  MonitoringJobPayload,
  MonitoringJobResult,
} from "./monitoring.types.js";

function toBigIntOrNull(val: number | null | undefined): bigint | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  return BigInt(Math.trunc(val));
}

export async function pruneExpiredMonitoringSnapshots(
  retentionDays = env.MONITOR_RETENTION_DAYS
): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  const [srv, disk, net, dock, svc, web] = await prisma.$transaction([
    prisma.serverMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
    prisma.diskMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
    prisma.networkMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
    prisma.dockerMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
    prisma.serviceMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
    prisma.websiteMetricSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff } } }),
  ]);

  const totalDeleted =
    srv.count + disk.count + net.count + dock.count + svc.count + web.count;

  if (totalDeleted > 0) {
    logger.info("Pruned expired monitoring snapshots", {
      retentionDays,
      deletedCount: totalDeleted,
    });
  }

  return totalDeleted;
}

async function runWithServerSsh<T>(
  server: {
    id: string;
    hostname: string;
    sshPort: number;
    sshHostFingerprint: string | null;
    asset: { id: string; ipAddress: string | null };
    credential: {
      id: string;
      status: string;
      authType: "PASSWORD" | "SSH_KEY" | "CERTIFICATE";
      username: string;
      encryptedSecret: string;
      keyPassphrase: string | null;
    } | null;
  },
  fn: (ssh: SshExecutor) => Promise<T>
): Promise<T> {
  if (!server.credential || server.credential.status !== "ACTIVE") {
    throw new Error(`No active SSH credential assigned to server '${server.hostname}'`);
  }

  const host = server.asset.ipAddress?.trim() || server.hostname.trim();
  let secret: string | undefined = decryptCredentialSecret(server.credential.encryptedSecret);
  let passphrase: string | undefined = server.credential.keyPassphrase
    ? decryptCredentialSecret(server.credential.keyPassphrase)
    : undefined;

  try {
    return await withSshConnection(
      {
        host,
        port: server.sshPort,
        username: server.credential.username,
        authType: server.credential.authType,
        privateKey:
          server.credential.authType === "SSH_KEY" ||
          server.credential.authType === "CERTIFICATE"
            ? secret
            : undefined,
        password: server.credential.authType === "PASSWORD" ? secret : undefined,
        passphrase,
        expectedHostFingerprint: server.sshHostFingerprint ?? undefined,
      },
      fn
    );
  } finally {
    secret = undefined;
    passphrase = undefined;
  }
}

async function processServerChecks(
  checkType: Exclude<MonitoringCheckType, "WEBSITES" | "SSL">,
  targetServerId?: string
): Promise<{ checkedCount: number; failedCount: number }> {
  const servers = await prisma.server.findMany({
    where: {
      ...(targetServerId ? { id: targetServerId } : {}),
      credentialId: { not: null },
    },
    include: {
      asset: { select: { id: true, ipAddress: true } },
      credential: true,
    },
  });

  let checkedCount = 0;
  let failedCount = 0;

  for (const server of servers) {
    checkedCount++;
    const checkStarted = Date.now();
    const now = new Date();

    try {
      await runWithServerSsh(server, async (ssh) => {
        const durationMs = Date.now() - checkStarted;

        if (checkType === "SERVER_HEALTH") {
          await prisma.$transaction([
            prisma.server.update({
              where: { id: server.id },
              data: {
                availabilityState: "ONLINE",
                lastCheckedAt: now,
                lastSshSuccessAt: now,
                lastCheckDurationMs: durationMs,
                lastFailureReason: null,
              },
            }),
            prisma.asset.update({
              where: { id: server.asset.id },
              data: { status: "ONLINE" },
            }),
            prisma.serverMetricSnapshot.create({
              data: {
                serverId: server.id,
                isOnline: true,
                sshReachable: true,
                checkDurationMs: durationMs,
                capturedAt: now,
              },
            }),
          ]);
        } else if (checkType === "CPU_RAM") {
          const metrics = await collectCpuAndMemoryMetrics(ssh);
          const finalDuration = Date.now() - checkStarted;

          await prisma.$transaction([
            prisma.server.update({
              where: { id: server.id },
              data: {
                availabilityState: "ONLINE",
                lastCheckedAt: now,
                lastSshSuccessAt: now,
                lastCheckDurationMs: finalDuration,
                lastFailureReason: null,
              },
            }),
            prisma.serverMetricSnapshot.create({
              data: {
                serverId: server.id,
                isOnline: true,
                sshReachable: true,
                checkDurationMs: finalDuration,
                cpuUsagePercent: metrics.cpuUsagePercent,
                loadAvg1: metrics.loadAvg1,
                loadAvg5: metrics.loadAvg5,
                loadAvg15: metrics.loadAvg15,
                cpuCoreCount: metrics.cpuCoreCount,
                ramTotalBytes: toBigIntOrNull(metrics.ramTotalBytes),
                ramAvailableBytes: toBigIntOrNull(metrics.ramAvailableBytes),
                ramUsedBytes: toBigIntOrNull(metrics.ramUsedBytes),
                ramCachedBytes: toBigIntOrNull(metrics.ramCachedBytes),
                swapTotalBytes: toBigIntOrNull(metrics.swapTotalBytes),
                swapUsedBytes: toBigIntOrNull(metrics.swapUsedBytes),
                memoryUsagePercent: metrics.memoryUsagePercent,
                capturedAt: now,
              },
            }),
          ]);
        } else if (checkType === "DISK") {
          const disks = await collectDiskMetrics(ssh);
          for (const d of disks) {
            if (d.thresholdLevel !== "OK") {
              logger.warn("Disk threshold exceeded", {
                serverId: server.id,
                mountPoint: d.mountPoint,
                usagePercent: d.usagePercent,
                inodeUsagePercent: d.inodeUsagePercent,
                thresholdLevel: d.thresholdLevel,
              });
            }
            await prisma.diskMetricSnapshot.create({
              data: {
                serverId: server.id,
                mountPoint: d.mountPoint,
                filesystem: d.filesystem,
                totalBytes: BigInt(Math.trunc(d.totalBytes)),
                usedBytes: BigInt(Math.trunc(d.usedBytes)),
                availableBytes: BigInt(Math.trunc(d.availableBytes)),
                usagePercent: d.usagePercent,
                inodeUsagePercent: d.inodeUsagePercent,
                thresholdLevel: d.thresholdLevel,
                capturedAt: now,
              },
            });
          }
        } else if (checkType === "NETWORK") {
          const samples = await collectNetworkMetrics(ssh);
          for (const s of samples) {
            const prev = await prisma.networkMetricSnapshot.findFirst({
              where: { serverId: server.id, interfaceName: s.interfaceName },
              orderBy: { capturedAt: "desc" },
            });

            const rate = prev
              ? calculateNetworkTrafficRates({
                  previousRxBytes: Number(prev.rxBytes),
                  previousTxBytes: Number(prev.txBytes),
                  previousCapturedAt: prev.capturedAt,
                  currentRxBytes: s.rxBytes,
                  currentTxBytes: s.txBytes,
                  currentCapturedAt: now,
                })
              : { rxBytesPerSec: null, txBytesPerSec: null, counterReset: false };

            await prisma.networkMetricSnapshot.create({
              data: {
                serverId: server.id,
                interfaceName: s.interfaceName,
                rxBytes: BigInt(Math.trunc(s.rxBytes)),
                txBytes: BigInt(Math.trunc(s.txBytes)),
                rxPackets: toBigIntOrNull(s.rxPackets),
                txPackets: toBigIntOrNull(s.txPackets),
                rxErrors: toBigIntOrNull(s.rxErrors),
                txErrors: toBigIntOrNull(s.txErrors),
                rxBytesPerSec: rate.rxBytesPerSec,
                txBytesPerSec: rate.txBytesPerSec,
                counterReset: rate.counterReset,
                capturedAt: now,
              },
            });
          }
        } else if (checkType === "DOCKER") {
          const docker = await collectDockerMetrics(ssh);
          if (docker.unhealthyCount > 0) {
            logger.warn("Unhealthy Docker containers detected", {
              serverId: server.id,
              unhealthyCount: docker.unhealthyCount,
            });
          }
          await prisma.dockerMetricSnapshot.create({
            data: {
              serverId: server.id,
              daemonAvailable: docker.daemonAvailable,
              runningCount: docker.runningCount,
              stoppedCount: docker.stoppedCount,
              unhealthyCount: docker.unhealthyCount,
              totalRestartCount: docker.totalRestartCount,
              containersMeta: JSON.stringify(docker.containers.slice(0, 100)),
              capturedAt: now,
            },
          });
        } else if (checkType === "SERVICES") {
          const services = await collectServiceMetrics(ssh);
          for (const svc of services) {
            if (svc.isFailed) {
              logger.warn("Failed systemd service detected", {
                serverId: server.id,
                serviceName: svc.serviceName,
                isCritical: svc.isCritical,
              });
            }
            await prisma.serviceMetricSnapshot.create({
              data: {
                serverId: server.id,
                serviceName: svc.serviceName,
                activeState: svc.activeState,
                isFailed: svc.isFailed,
                isCritical: svc.isCritical,
                capturedAt: now,
              },
            });
          }
        }
      });
    } catch (err) {
      failedCount++;
      const durationMs = Date.now() - checkStarted;
      const availabilityState = classifySshFailure(err);
      const failureReason = err instanceof Error ? err.message : String(err);

      logger.error("Server monitoring check failed", {
        serverId: server.id,
        checkType,
        availabilityState,
        error: failureReason,
      });

      await prisma.$transaction([
        prisma.server.update({
          where: { id: server.id },
          data: {
            availabilityState,
            lastCheckedAt: now,
            lastCheckDurationMs: durationMs,
            lastFailureReason: failureReason,
          },
        }),
        prisma.asset.update({
          where: { id: server.asset.id },
          data: {
            status: availabilityState === "OFFLINE" ? "OFFLINE" : "DEGRADED",
          },
        }),
        prisma.serverMetricSnapshot.create({
          data: {
            serverId: server.id,
            isOnline: availabilityState !== "OFFLINE",
            sshReachable: false,
            checkDurationMs: durationMs,
            failureReason,
            capturedAt: now,
          },
        }),
      ]);
    }
  }

  return { checkedCount, failedCount };
}

async function processWebsiteChecks(
  checkType: "WEBSITES" | "SSL",
  targetWebsiteId?: string
): Promise<{ checkedCount: number; failedCount: number }> {
  const websites = await prisma.website.findMany({
    where: {
      ...(targetWebsiteId ? { id: targetWebsiteId } : {}),
      ...(checkType === "SSL" ? { sslEnabled: true } : {}),
    },
    include: {
      server: {
        select: {
          id: true,
          hostname: true,
          asset: { select: { ipAddress: true } },
        },
      },
    },
  });

  let checkedCount = 0;
  let failedCount = 0;

  for (const site of websites) {
    checkedCount++;
    const now = new Date();
    const isHttps = site.sslEnabled || site.port === 443;
    const protocol = isHttps ? "https" : "http";
    const targetHost =
      site.domain !== "default-nginx" && site.domain !== "default-apache"
        ? site.domain
        : site.server.asset.ipAddress || site.server.hostname;
    const url = `${protocol}://${targetHost}:${site.port}/`;

    if (checkType === "WEBSITES") {
      const httpRes = await checkWebsiteHttp(url);
      if (!httpRes.isAvailable) failedCount++;

      await prisma.websiteMetricSnapshot.create({
        data: {
          websiteId: site.id,
          serverId: site.serverId,
          statusCode: httpRes.statusCode,
          responseTimeMs: httpRes.responseTimeMs,
          isAvailable: httpRes.isAvailable,
          isRedirect: httpRes.isRedirect,
          redirectUrl: httpRes.redirectUrl,
          errorCategory: httpRes.errorCategory,
          errorMessage: httpRes.errorMessage,
          capturedAt: now,
        },
      });
    } else {
      const sslRes = await checkSslCertificate(targetHost, site.port, site.domain);
      if (!sslRes.sslValid || sslRes.sslWarningLevel !== "OK") {
        if (!sslRes.sslValid) failedCount++;
        logger.warn("SSL certificate status alert", {
          websiteId: site.id,
          domain: site.domain,
          warningLevel: sslRes.sslWarningLevel,
          daysRemaining: sslRes.sslDaysRemaining,
        });
      }

      await prisma.websiteMetricSnapshot.create({
        data: {
          websiteId: site.id,
          serverId: site.serverId,
          isAvailable: sslRes.sslValid,
          sslIssuer: sslRes.sslIssuer,
          sslSubject: sslRes.sslSubject,
          sslExpiresAt: sslRes.sslExpiresAt,
          sslDaysRemaining: sslRes.sslDaysRemaining,
          sslValid: sslRes.sslValid,
          sslWarningLevel: sslRes.sslWarningLevel,
          errorMessage: sslRes.errorMessage,
          capturedAt: now,
        },
      });
    }
  }

  return { checkedCount, failedCount };
}

export async function processMonitoringJob(
  job: Job<MonitoringJobPayload, MonitoringJobResult>
): Promise<MonitoringJobResult> {
  const startedMs = Date.now();
  const { checkType, serverId, websiteId } = job.data;

  logger.info("Monitoring job started", {
    jobId: job.id,
    checkType,
  });

  const outcome =
    checkType === "WEBSITES" || checkType === "SSL"
      ? await processWebsiteChecks(checkType, websiteId)
      : await processServerChecks(checkType, serverId);

  if (checkType === "SSL") {
    await pruneExpiredMonitoringSnapshots();
  }

  const result: MonitoringJobResult = {
    checkType,
    checkedCount: outcome.checkedCount,
    failedCount: outcome.failedCount,
    durationMs: Date.now() - startedMs,
    completedAt: new Date().toISOString(),
  };

  logger.info("Monitoring job completed", {
    jobId: job.id,
    ...result,
  });

  return result;
}
