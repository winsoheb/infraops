import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, describe, it } from "node:test";
import type { DiscoveryCommandId, SshCommandResult, SshExecutor } from "../../discovery/discovery.types.js";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";
import { closeRedisConnection } from "../../lib/redis.js";
import { collectDockerMetrics } from "../collectors/docker-metrics.collector.js";
import { calculateNetworkTrafficRates } from "../collectors/network-metrics.collector.js";
import { collectServiceMetrics } from "../collectors/service-metrics.collector.js";
import { collectDiskMetrics } from "../collectors/storage-metrics.collector.js";
import {
  classifySshFailure,
  collectCpuAndMemoryMetrics,
} from "../collectors/system-metrics.collector.js";
import {
  calculateDaysRemaining,
  checkWebsiteHttp,
  classifySslWarningLevel,
} from "../collectors/website-metrics.collector.js";
import { pruneExpiredMonitoringSnapshots } from "../monitoring.processor.js";
import { closeMonitoringResources, monitoringQueue } from "../monitoring.queue.js";
import { registerMonitoringSchedules } from "../monitoring.scheduler.js";

function mockSsh(responses: Partial<Record<DiscoveryCommandId, string>>): SshExecutor {
  return {
    async run(commandId: DiscoveryCommandId): Promise<SshCommandResult> {
      return {
        commandId,
        stdout: responses[commandId] ?? "",
        stderr: "",
        exitCode: 0,
        truncated: false,
        durationMs: 1,
      };
    },
  };
}

describe("Phase 3 Monitoring Collectors", () => {
  it("collects CPU utilization %, load average, core count, and RAM/cached/swap metrics", async () => {
    const ssh = mockSsh({
      CPU_LOAD_PROC_STAT: [
        "0.42 0.35 0.28 1/245 1234",
        "cpu  1000 0 500 8500 0 0 0 0 0 0",
        "cpu  1200 0 600 9200 0 0 0 0 0 0",
        "8",
      ].join("\n"),
      PROC_MEMINFO: [
        "MemTotal:        8000000 kB",
        "MemFree:         1000000 kB",
        "MemAvailable:    4000000 kB",
        "Buffers:          200000 kB",
        "Cached:          1800000 kB",
        "SwapTotal:       2000000 kB",
        "SwapFree:        1500000 kB",
      ].join("\n"),
    });

    const m = await collectCpuAndMemoryMetrics(ssh);
    assert.equal(m.loadAvg1, 0.42);
    assert.equal(m.loadAvg5, 0.35);
    assert.equal(m.loadAvg15, 0.28);
    assert.equal(m.cpuCoreCount, 8);
    assert.equal(m.cpuUsagePercent, 30);
    assert.equal(m.ramTotalBytes, 8000000 * 1024);
    assert.equal(m.ramUsedBytes, 4000000 * 1024);
    assert.equal(m.ramCachedBytes, 2000000 * 1024);
    assert.equal(m.swapUsedBytes, 500000 * 1024);
    assert.equal(m.memoryUsagePercent, 50);
  });

  it("evaluates disk 80% warning and 90% critical thresholds", async () => {
    const ssh = mockSsh({
      DF_BYTES: [
        "Filesystem Type 1B-blocks Used Available Capacity Mounted on",
        "/dev/sda1 ext4 1000 500 500 50% /",
        "/dev/sdb1 ext4 1000 820 180 82% /var/lib/docker",
        "/dev/sdc1 ext4 1000 950 50 95% /mnt/archive",
      ].join("\n"),
      DF_INODES: [
        "Filesystem Inodes IUsed IFree IUse% Mounted on",
        "/dev/sda1 1000 100 900 10% /",
        "/dev/sdb1 1000 810 190 81% /var/lib/docker",
        "/dev/sdc1 1000 200 800 20% /mnt/archive",
      ].join("\n"),
    });

    const disks = await collectDiskMetrics(ssh);
    assert.equal(disks.length, 3);
    assert.equal(disks[0]?.thresholdLevel, "OK");
    assert.equal(disks[1]?.thresholdLevel, "WARNING");
    assert.equal(disks[2]?.thresholdLevel, "CRITICAL");
  });

  it("calculates network rates and handles counter resets safely", () => {
    const t1 = new Date("2026-12-01T00:00:00Z");
    const t2 = new Date("2026-12-01T00:00:10Z");

    const normal = calculateNetworkTrafficRates({
      previousRxBytes: 1000,
      previousTxBytes: 2000,
      previousCapturedAt: t1,
      currentRxBytes: 11000,
      currentTxBytes: 7000,
      currentCapturedAt: t2,
    });
    assert.equal(normal.counterReset, false);
    assert.equal(normal.rxBytesPerSec, 1000);
    assert.equal(normal.txBytesPerSec, 500);

    const reset = calculateNetworkTrafficRates({
      previousRxBytes: 50000,
      previousTxBytes: 50000,
      previousCapturedAt: t1,
      currentRxBytes: 100,
      currentTxBytes: 200,
      currentCapturedAt: t2,
    });
    assert.equal(reset.counterReset, true);
    assert.equal(reset.rxBytesPerSec, null);
  });

  it("distinguishes SSH failure from host offline", () => {
    assert.equal(classifySshFailure(new Error("connect ETIMEDOUT 10.0.0.5:22")), "OFFLINE");
    assert.equal(classifySshFailure(new Error("All configured authentication methods failed")), "SSH_UNREACHABLE");
  });

  it("handles unavailable Docker daemon safely", async () => {
    const docker = await collectDockerMetrics(mockSsh({}));
    assert.equal(docker.daemonAvailable, false);
    assert.equal(docker.runningCount, 0);
  });

  it("flags failed and critical systemd services", async () => {
    const ssh = mockSsh({
      SYSTEMCTL_SERVICES_JSON: JSON.stringify([
        { unit: "nginx.service", load: "loaded", active: "active", sub: "running", description: "Nginx" },
        { unit: "docker.service", load: "loaded", active: "failed", sub: "failed", description: "Docker" },
      ]),
    });

    const svcs = await collectServiceMetrics(ssh);
    const failedDocker = svcs.find((s) => s.serviceName === "docker.service");
    assert.ok(failedDocker);
    assert.equal(failedDocker.isFailed, true);
    assert.equal(failedDocker.isCritical, true);
  });

  it("detects HTTP website timeout and classifies SSL expiry thresholds", async () => {
    const stalledServer = http.createServer(() => {
      // Intentionally never respond to trigger timeout
    });
    await new Promise<void>((resolve) => stalledServer.listen(0, "127.0.0.1", resolve));
    const addr = stalledServer.address();
    const port = addr && typeof addr === "object" ? addr.port : 0;

    try {
      const httpRes = await checkWebsiteHttp(`http://127.0.0.1:${port}/`, 150);
      assert.equal(httpRes.isAvailable, false);
      assert.equal(httpRes.errorCategory, "TIMEOUT");
    } finally {
      await new Promise<void>((resolve) => stalledServer.close(() => resolve()));
    }

    const now = new Date("2026-12-01T00:00:00Z");
    assert.equal(calculateDaysRemaining(new Date("2026-12-11T00:00:00Z"), now), 10);
    assert.equal(classifySslWarningLevel(45, true), "OK");
    assert.equal(classifySslWarningLevel(25, true), "WARNING_30D");
    assert.equal(classifySslWarningLevel(12, true), "WARNING_15D");
    assert.equal(classifySslWarningLevel(5, true), "CRITICAL_7D");
    assert.equal(classifySslWarningLevel(-1, true), "EXPIRED");
  });
});

describe("Phase 3 Scheduler Deduplication & PostgreSQL Persistence", () => {
  const createdAssetIds: string[] = [];

  after(async () => {
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
    }
    await closeMonitoringResources();
    await closeRedisConnection();
    await closePrismaConnection();
  });

  it("prevents duplicate scheduled jobs when registerMonitoringSchedules is called multiple times", async () => {
    await registerMonitoringSchedules();
    await registerMonitoringSchedules();

    const schedulers = await monitoringQueue.getJobSchedulers();
    const monitoringIds = schedulers
      .map((s) => (s as { key?: string; id?: string; name?: string }).key ?? s.id ?? s.name)
      .filter((id) => String(id).startsWith("monitoring-sched:"));

    assert.equal(monitoringIds.length, 8);
  });

  it("persists snapshots and prunes expired monitoring records", async () => {
    const asset = await prisma.asset.create({
      data: {
        name: "Monitor Test Host",
        type: "SERVER",
        status: "ONLINE",
        ipAddress: "10.50.60.70",
        server: {
          create: {
            hostname: `mon-${crypto.randomUUID().slice(0, 8)}`,
            osType: "Ubuntu",
          },
        },
      },
      include: { server: true },
    });
    createdAssetIds.push(asset.id);
    const serverId = asset.server!.id;

    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await prisma.serverMetricSnapshot.create({
      data: {
        serverId,
        cpuUsagePercent: 25,
        memoryUsagePercent: 45,
        capturedAt: oldDate,
      },
    });
    await prisma.serverMetricSnapshot.create({
      data: {
        serverId,
        cpuUsagePercent: 30,
        memoryUsagePercent: 50,
        capturedAt: new Date(),
      },
    });

    await pruneExpiredMonitoringSnapshots(30);
    const remaining = await prisma.serverMetricSnapshot.count({ where: { serverId } });
    assert.equal(remaining, 1);
  });
});
