import type { Job } from "bullmq";
import { z } from "zod";
import { withSshConnection } from "../connectors/ssh.connector.js";
import type {
  FullLinuxDiscoveryReport,
  SshExecutor,
} from "../discovery/discovery.types.js";
import { discoverLinuxApache } from "../discovery/linux/apache.discovery.js";
import { discoverLinuxDocker } from "../discovery/linux/docker.discovery.js";
import { discoverLinuxHardware } from "../discovery/linux/hardware.discovery.js";
import { discoverLinuxNetwork } from "../discovery/linux/network.discovery.js";
import { discoverLinuxNginx } from "../discovery/linux/nginx.discovery.js";
import { discoverLinuxServices } from "../discovery/linux/services.discovery.js";
import { discoverLinuxSoftware } from "../discovery/linux/software.discovery.js";
import { discoverLinuxStorage } from "../discovery/linux/storage.discovery.js";
import { discoverLinuxSystem } from "../discovery/linux/system.discovery.js";
import { decryptCredentialSecret } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";

export const DISCOVERY_TYPES = [
  "FULL_INVENTORY",
  "FULL",
  "QUICK",
  "OS_INFO",
  "NETWORK",
  "SERVICES",
] as const;
export type DiscoveryType = (typeof DISCOVERY_TYPES)[number];

export const discoveryJobPayloadSchema = z.object({
  assetId: z.string().trim().min(1, "assetId is required"),
  discoveryType: z.enum(DISCOVERY_TYPES),
  requestedBy: z.string().trim().min(1, "requestedBy is required"),
});

export type DiscoveryJobPayload = z.infer<typeof discoveryJobPayloadSchema>;

export interface DiscoveryJobSummary {
  assetId: string;
  serverId: string;
  hostname: string;
  modulesSucceeded: string[];
  modulesFailed: string[];
  disksDiscovered: number;
  interfacesDiscovered: number;
}

export interface DiscoveryJobResult {
  jobId: string;
  assetId: string;
  discoveryType: DiscoveryType;
  requestedBy: string;
  status: "COMPLETED" | "PARTIAL_SUCCESS";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  message: string;
  summary: DiscoveryJobSummary;
  report: FullLinuxDiscoveryReport;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function toNullableBigInt(value: number | null | undefined): bigint | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return BigInt(Math.trunc(value));
}

async function runModule<T>(
  moduleName: string,
  fn: () => Promise<T>,
  errors: Record<string, string>
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errors[moduleName] = message;
    logger.warn("Discovery module failed", { module: moduleName, error: message });
    return undefined;
  }
}

export async function executeLinuxDiscovery(
  ssh: SshExecutor,
  discoveryType: DiscoveryType,
  onProgress?: (percent: number) => Promise<void>
): Promise<FullLinuxDiscoveryReport> {
  const report: FullLinuxDiscoveryReport = {
    discoveredAt: new Date().toISOString(),
    moduleErrors: {},
  };

  const isFull = discoveryType === "FULL_INVENTORY" || discoveryType === "FULL";
  const isQuick = discoveryType === "QUICK" || discoveryType === "OS_INFO";
  const isNetwork = discoveryType === "NETWORK";
  const isServices = discoveryType === "SERVICES";

  if (isFull || isQuick) {
    report.system = await runModule("system", () => discoverLinuxSystem(ssh), report.moduleErrors);
    await onProgress?.(20);

    report.hardware = await runModule(
      "hardware",
      () => discoverLinuxHardware(ssh),
      report.moduleErrors
    );
    await onProgress?.(40);
  }

  if (isFull) {
    report.storage = await runModule(
      "storage",
      () => discoverLinuxStorage(ssh),
      report.moduleErrors
    );
    await onProgress?.(60);
  }

  if (isFull || isNetwork) {
    report.network = await runModule(
      "network",
      () => discoverLinuxNetwork(ssh),
      report.moduleErrors
    );
    await onProgress?.(80);
  }

  if (isFull) {
    report.software = await runModule(
      "software",
      () => discoverLinuxSoftware(ssh),
      report.moduleErrors
    );
    await onProgress?.(85);
  }

  if (isFull || isServices) {
    report.services = await runModule(
      "services",
      () => discoverLinuxServices(ssh),
      report.moduleErrors
    );
    await onProgress?.(90);

    report.docker = await runModule(
      "docker",
      () => discoverLinuxDocker(ssh),
      report.moduleErrors
    );
    await onProgress?.(93);

    report.nginx = await runModule(
      "nginx",
      () => discoverLinuxNginx(ssh),
      report.moduleErrors
    );
    report.apache = await runModule(
      "apache",
      () => discoverLinuxApache(ssh),
      report.moduleErrors
    );
    report.websites = [
      ...(report.nginx?.sites ?? []),
      ...(report.apache?.sites ?? []),
    ];
    await onProgress?.(96);
  }

  return report;
}

export async function persistDiscoveryReport(params: {
  assetId: string;
  serverId: string;
  existingHostname: string;
  existingOsType: string;
  existingOsVersion: string | null;
  existingKernelVersion: string | null;
  existingCpuCores: number | null;
  existingRamTotalMb: bigint | null;
  existingDiskTotalGb: number | null;
  targetHost: string;
  requestedBy: string;
  startedAt: Date;
  completedAt: Date;
  report: FullLinuxDiscoveryReport;
}): Promise<void> {
  const {
    assetId,
    serverId,
    existingHostname,
    existingOsType,
    existingOsVersion,
    existingKernelVersion,
    existingCpuCores,
    existingRamTotalMb,
    existingDiskTotalGb,
    targetHost,
    requestedBy,
    startedAt,
    completedAt,
    report,
  } = params;

  const ramTotalMb =
    report.hardware?.totalRamBytes !== null && report.hardware?.totalRamBytes !== undefined
      ? BigInt(Math.round(report.hardware.totalRamBytes / (1024 * 1024)))
      : existingRamTotalMb;

  await prisma.$transaction(async (tx) => {
    // Only update operational status; never overwrite manually maintained name/location/tags
    await tx.asset.update({
      where: { id: assetId },
      data: { status: "ONLINE" },
    });

    // Only update discovered server attributes; never overwrite sshPort or credentialId
    await tx.server.update({
      where: { id: serverId },
      data: {
        hostname: report.system?.hostname ?? existingHostname,
        osType: report.system?.osDistribution ?? existingOsType,
        osVersion: report.system?.osVersion ?? existingOsVersion,
        kernelVersion: report.system?.kernelVersion ?? existingKernelVersion,
        cpuCores: report.hardware?.totalCores ?? existingCpuCores,
        ramTotalMb,
        diskTotalGb: report.storage?.totalDiskGb ?? existingDiskTotalGb,
        lastDiscoveredAt: completedAt,
      },
    });

    if (report.hardware) {
      const hw = report.hardware;
      await tx.serverHardware.upsert({
        where: { serverId },
        create: {
          serverId,
          cpuModel: hw.cpuModel,
          cpuVendor: hw.cpuVendor,
          architecture: hw.architecture,
          physicalCpuCount: hw.physicalCpuCount,
          totalCores: hw.totalCores,
          totalThreads: hw.totalThreads,
          cpuFrequencyMhz: hw.cpuFrequencyMhz,
          ramTotalBytes: toNullableBigInt(hw.totalRamBytes),
          ramAvailableBytes: toNullableBigInt(hw.availableRamBytes),
          ramUsedBytes: toNullableBigInt(hw.usedRamBytes),
          ramFreeBytes: toNullableBigInt(hw.freeRamBytes),
          swapTotalBytes: toNullableBigInt(hw.swapTotalBytes),
          swapUsedBytes: toNullableBigInt(hw.swapUsedBytes),
          swapFreeBytes: toNullableBigInt(hw.swapFreeBytes),
          lastDiscoveredAt: completedAt,
        },
        update: {
          cpuModel: hw.cpuModel,
          cpuVendor: hw.cpuVendor,
          architecture: hw.architecture,
          physicalCpuCount: hw.physicalCpuCount,
          totalCores: hw.totalCores,
          totalThreads: hw.totalThreads,
          cpuFrequencyMhz: hw.cpuFrequencyMhz,
          ramTotalBytes: toNullableBigInt(hw.totalRamBytes),
          ramAvailableBytes: toNullableBigInt(hw.availableRamBytes),
          ramUsedBytes: toNullableBigInt(hw.usedRamBytes),
          ramFreeBytes: toNullableBigInt(hw.freeRamBytes),
          swapTotalBytes: toNullableBigInt(hw.swapTotalBytes),
          swapUsedBytes: toNullableBigInt(hw.swapUsedBytes),
          swapFreeBytes: toNullableBigInt(hw.swapFreeBytes),
          lastDiscoveredAt: completedAt,
        },
      });
    }

    if (report.storage) {
      for (const fs of report.storage.filesystems) {
        await tx.serverDisk.upsert({
          where: {
            serverId_deviceName_mountPoint: {
              serverId,
              deviceName: fs.deviceName,
              mountPoint: fs.mountPoint,
            },
          },
          create: {
            serverId,
            deviceName: fs.deviceName,
            diskModel: fs.diskModel,
            diskSizeBytes: toNullableBigInt(fs.diskSizeBytes),
            partitionName: fs.partitionName,
            filesystemType: fs.filesystemType,
            mountPoint: fs.mountPoint,
            isRoot: fs.isRoot,
            totalBytes: BigInt(Math.trunc(fs.totalBytes)),
            usedBytes: BigInt(Math.trunc(fs.usedBytes)),
            availableBytes: BigInt(Math.trunc(fs.availableBytes)),
            usagePercent: fs.usagePercent,
            inodeTotal: toNullableBigInt(fs.inodeTotal),
            inodeUsed: toNullableBigInt(fs.inodeUsed),
            inodeAvailable: toNullableBigInt(fs.inodeAvailable),
            inodeUsagePercent: fs.inodeUsagePercent,
            lastDiscoveredAt: completedAt,
          },
          update: {
            diskModel: fs.diskModel,
            diskSizeBytes: toNullableBigInt(fs.diskSizeBytes),
            partitionName: fs.partitionName,
            filesystemType: fs.filesystemType,
            isRoot: fs.isRoot,
            totalBytes: BigInt(Math.trunc(fs.totalBytes)),
            usedBytes: BigInt(Math.trunc(fs.usedBytes)),
            availableBytes: BigInt(Math.trunc(fs.availableBytes)),
            usagePercent: fs.usagePercent,
            inodeTotal: toNullableBigInt(fs.inodeTotal),
            inodeUsed: toNullableBigInt(fs.inodeUsed),
            inodeAvailable: toNullableBigInt(fs.inodeAvailable),
            inodeUsagePercent: fs.inodeUsagePercent,
            lastDiscoveredAt: completedAt,
          },
        });
      }
    }

    if (report.network) {
      for (const nic of report.network.interfaces) {
        await tx.serverNetworkInterface.upsert({
          where: {
            serverId_interfaceName: {
              serverId,
              interfaceName: nic.interfaceName,
            },
          },
          create: {
            serverId,
            interfaceName: nic.interfaceName,
            macAddress: nic.macAddress,
            ipv4Address: nic.ipv4Address,
            ipv6Address: nic.ipv6Address,
            ipv4Addresses: nic.ipv4Addresses,
            ipv6Addresses: nic.ipv6Addresses,
            state: nic.interfaceState,
            rxBytes: toNullableBigInt(nic.rxBytes),
            txBytes: toNullableBigInt(nic.txBytes),
            rxPackets: toNullableBigInt(nic.rxPackets),
            txPackets: toNullableBigInt(nic.txPackets),
            rxErrors: toNullableBigInt(nic.rxErrors),
            txErrors: toNullableBigInt(nic.txErrors),
            lastDiscoveredAt: completedAt,
          },
          update: {
            macAddress: nic.macAddress,
            ipv4Address: nic.ipv4Address,
            ipv6Address: nic.ipv6Address,
            ipv4Addresses: nic.ipv4Addresses,
            ipv6Addresses: nic.ipv6Addresses,
            state: nic.interfaceState,
            rxBytes: toNullableBigInt(nic.rxBytes),
            txBytes: toNullableBigInt(nic.txBytes),
            rxPackets: toNullableBigInt(nic.rxPackets),
            txPackets: toNullableBigInt(nic.txPackets),
            rxErrors: toNullableBigInt(nic.rxErrors),
            txErrors: toNullableBigInt(nic.txErrors),
            lastDiscoveredAt: completedAt,
          },
        });
      }
    }

    if (report.hardware || report.storage || report.network) {
      const rxTotal =
        report.network?.interfaces.reduce((sum, i) => sum + (i.rxBytes ?? 0), 0) ?? null;
      const txTotal =
        report.network?.interfaces.reduce((sum, i) => sum + (i.txBytes ?? 0), 0) ?? null;

      await tx.serverMetricSnapshot.create({
        data: {
          serverId,
          ramTotalBytes: toNullableBigInt(report.hardware?.totalRamBytes),
          ramAvailableBytes: toNullableBigInt(report.hardware?.availableRamBytes),
          ramUsedBytes: toNullableBigInt(report.hardware?.usedRamBytes),
          swapUsedBytes: toNullableBigInt(report.hardware?.swapUsedBytes),
          rootDiskTotalBytes: toNullableBigInt(report.storage?.rootFilesystem?.totalBytes),
          rootDiskUsedBytes: toNullableBigInt(report.storage?.rootFilesystem?.usedBytes),
          rxBytesTotal: toNullableBigInt(rxTotal),
          txBytesTotal: toNullableBigInt(txTotal),
          capturedAt: completedAt,
        },
      });
    }

    if (report.software) {
      const softwareEntries = new Map<
        string,
        {
          name: string;
          version: string;
          architecture: string | null;
          packageManager: string;
          isRuntime: boolean;
          isSecurityAgent: boolean;
        }
      >();

      for (const pkg of report.software.packages.slice(0, 500)) {
        softwareEntries.set(pkg.name, {
          name: pkg.name,
          version: pkg.version,
          architecture: pkg.architecture,
          packageManager: pkg.packageManager,
          isRuntime: pkg.isRuntime,
          isSecurityAgent: pkg.isSecurityAgent,
        });
      }

      for (const [rtName, rtVersion] of Object.entries(report.software.installedRuntimes)) {
        softwareEntries.set(`runtime:${rtName}`, {
          name: rtName,
          version: rtVersion,
          architecture: null,
          packageManager: "runtime",
          isRuntime: true,
          isSecurityAgent: false,
        });
      }

      for (const secName of report.software.securityAgents) {
        const existing = softwareEntries.get(secName);
        if (existing) {
          existing.isSecurityAgent = true;
        } else {
          softwareEntries.set(secName, {
            name: secName,
            version: "installed",
            architecture: null,
            packageManager: "security",
            isRuntime: false,
            isSecurityAgent: true,
          });
        }
      }

      for (const item of softwareEntries.values()) {
        await tx.serverSoftware.upsert({
          where: { serverId_name: { serverId, name: item.name } },
          create: {
            serverId,
            name: item.name,
            version: item.version.slice(0, 255),
            architecture: item.architecture,
            packageManager: item.packageManager,
            isRuntime: item.isRuntime,
            isSecurityAgent: item.isSecurityAgent,
            lastDiscoveredAt: completedAt,
          },
          update: {
            version: item.version.slice(0, 255),
            architecture: item.architecture,
            packageManager: item.packageManager,
            isRuntime: item.isRuntime,
            isSecurityAgent: item.isSecurityAgent,
            lastDiscoveredAt: completedAt,
          },
        });
      }
    }

    if (report.services) {
      for (const svc of report.services.services.slice(0, 400)) {
        await tx.serverService.upsert({
          where: { serverId_name: { serverId, name: svc.name } },
          create: {
            serverId,
            name: svc.name,
            loadState: svc.loadState,
            activeState: svc.activeState,
            subState: svc.subState,
            enabledState: svc.enabledState,
            description: svc.description.slice(0, 500),
            isFailed: svc.isFailed,
            lastDiscoveredAt: completedAt,
          },
          update: {
            loadState: svc.loadState,
            activeState: svc.activeState,
            subState: svc.subState,
            enabledState: svc.enabledState,
            description: svc.description.slice(0, 500),
            isFailed: svc.isFailed,
            lastDiscoveredAt: completedAt,
          },
        });
      }
    }

    if (report.docker) {
      await tx.dockerHost.upsert({
        where: { serverId },
        create: {
          serverId,
          installed: report.docker.installed,
          daemonRunning: report.docker.daemonReachable,
          dockerVersion: report.docker.serverVersion,
          composeVersion: report.docker.composeVersion,
          networks: report.docker.networks,
          volumes: report.docker.volumes,
          lastDiscoveredAt: completedAt,
        },
        update: {
          installed: report.docker.installed,
          daemonRunning: report.docker.daemonReachable,
          dockerVersion: report.docker.serverVersion,
          composeVersion: report.docker.composeVersion,
          networks: report.docker.networks,
          volumes: report.docker.volumes,
          lastDiscoveredAt: completedAt,
        },
      });

      for (const c of report.docker.containers) {
        await tx.dockerContainer.upsert({
          where: { serverId_containerId: { serverId, containerId: c.id } },
          create: {
            serverId,
            containerId: c.id,
            name: c.name,
            image: c.image,
            state: c.state,
            status: c.status,
            healthStatus: c.healthStatus,
            restartPolicy: c.restartPolicy,
            ports: c.ports,
            lastDiscoveredAt: completedAt,
          },
          update: {
            name: c.name,
            image: c.image,
            state: c.state,
            status: c.status,
            healthStatus: c.healthStatus,
            restartPolicy: c.restartPolicy,
            ports: c.ports,
            lastDiscoveredAt: completedAt,
          },
        });
      }
    }

    const discoveredWebsites = [
      ...(report.nginx?.sites ?? []),
      ...(report.apache?.sites ?? []),
      ...(report.websites ?? []),
    ];
    const uniqueWebsites = new Map<string, (typeof discoveredWebsites)[number]>();
    for (const site of discoveredWebsites) {
      uniqueWebsites.set(`${site.domain}:${site.port}`, site);
    }

    for (const site of uniqueWebsites.values()) {
      await tx.website.upsert({
        where: {
          serverId_domain_port: {
            serverId,
            domain: site.domain,
            port: site.port,
          },
        },
        create: {
          serverId,
          name: site.name,
          domain: site.domain,
          webServer: site.webServer,
          serviceStatus: site.serviceStatus,
          port: site.port,
          documentRoot: site.documentRoot,
          upstreams: site.upstreams,
          sslEnabled: site.sslEnabled,
          sslDetails: site.sslDetails,
          lastDiscoveredAt: completedAt,
        },
        update: {
          name: site.name,
          webServer: site.webServer,
          serviceStatus: site.serviceStatus,
          documentRoot: site.documentRoot,
          upstreams: site.upstreams,
          sslEnabled: site.sslEnabled,
          sslDetails: site.sslDetails,
          lastDiscoveredAt: completedAt,
        },
      });
    }

    await tx.discoveryJob.create({
      data: {
        targetRange: targetHost,
        status: "COMPLETED",
        triggeredBy: requestedBy,
        assetId,
        resultSummary: JSON.stringify({
          discoveredAt: report.discoveredAt,
          moduleErrors: report.moduleErrors,
          hostname: report.system?.hostname ?? existingHostname,
          disksCount: report.storage?.filesystems.length ?? 0,
          interfacesCount: report.network?.interfaces.length ?? 0,
        }),
        startedAt,
        completedAt,
      },
    });
  });
}

/**
 * Processes an asynchronous Linux SSH discovery job.
 * Credentials are retrieved from PostgreSQL, decrypted in memory only when needed,
 * and never logged or returned in job results.
 */
export async function processDiscoveryJob(
  job: Job<DiscoveryJobPayload, DiscoveryJobResult>
): Promise<DiscoveryJobResult> {
  const startedMs = Date.now();
  const startedAtDate = new Date(startedMs);
  const startedAt = startedAtDate.toISOString();
  const jobId = job.id ?? "unknown";

  logger.info("Discovery job started", {
    jobId,
    queue: job.queueName,
    attempt: job.attemptsMade + 1,
  });

  let validatedAssetId: string | null = null;
  let validatedRequestedBy: string | null = null;
  let targetHost = "unknown";

  try {
    const validation = discoveryJobPayloadSchema.safeParse(job.data);
    if (!validation.success) {
      const issues = validation.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`
      );
      throw new Error(`Invalid discovery job payload: ${issues.join("; ")}`);
    }

    const { assetId, discoveryType, requestedBy } = validation.data;
    validatedAssetId = assetId;
    validatedRequestedBy = requestedBy;

    if (!UUID_REGEX.test(assetId)) {
      throw new Error(`assetId '${assetId}' is not a valid Asset UUID in PostgreSQL`);
    }

    const asset = await prisma.asset.findUnique({
      where: { id: assetId },
      include: {
        server: {
          include: {
            credential: true,
          },
        },
      },
    });

    if (!asset) {
      throw new Error(`Asset '${assetId}' not found in PostgreSQL`);
    }
    if (!asset.server) {
      throw new Error(`Asset '${assetId}' does not have an associated Server record`);
    }
    if (!asset.server.credential) {
      throw new Error(`Server '${asset.server.hostname}' has no SSH credential configured`);
    }

    const host = asset.ipAddress?.trim() || asset.server.hostname.trim();
    if (!host) {
      throw new Error(`Server '${asset.server.id}' has no IP address or hostname`);
    }
    targetHost = host;

    const credential = asset.server.credential;
    if (credential.status !== "ACTIVE") {
      throw new Error(
        `SSH credential '${credential.name}' is ${credential.status} and cannot be used`
      );
    }

    let decryptedSecret: string | undefined = decryptCredentialSecret(
      credential.encryptedSecret
    );
    let decryptedPassphrase: string | undefined = credential.keyPassphrase
      ? decryptCredentialSecret(credential.keyPassphrase)
      : undefined;

    await prisma.auditLog.create({
      data: {
        action: "SSH_CONNECTION_ATTEMPT",
        resourceType: "Server",
        resourceId: asset.server.id,
        assetId: asset.id,
        success: true,
        details: JSON.stringify({
          host,
          port: asset.server.sshPort,
          credentialId: credential.id,
          authType: credential.authType,
          fingerprint: credential.fingerprint,
        }),
      },
    });

    let report: FullLinuxDiscoveryReport;
    try {
      report = await withSshConnection(
        {
          host,
          port: asset.server.sshPort,
          username: credential.username,
          authType: credential.authType,
          privateKey:
            credential.authType === "SSH_KEY" || credential.authType === "CERTIFICATE"
              ? decryptedSecret
              : undefined,
          password: credential.authType === "PASSWORD" ? decryptedSecret : undefined,
          passphrase: decryptedPassphrase,
          expectedHostFingerprint: asset.server.sshHostFingerprint ?? undefined,
        },
        (ssh) =>
          executeLinuxDiscovery(ssh, discoveryType, async (percent) => {
            await job.updateProgress(percent);
          })
      );
    } finally {
      // Clear decrypted secret references from memory immediately after SSH session
      decryptedSecret = undefined;
      decryptedPassphrase = undefined;
    }

    const modulesFailed = Object.keys(report.moduleErrors);
    const modulesSucceeded: string[] = [];
    if (report.system) modulesSucceeded.push("system");
    if (report.hardware) modulesSucceeded.push("hardware");
    if (report.storage) modulesSucceeded.push("storage");
    if (report.network) modulesSucceeded.push("network");

    if (modulesSucceeded.length === 0 && modulesFailed.length > 0) {
      throw new Error(`All discovery modules failed: ${JSON.stringify(report.moduleErrors)}`);
    }

    const completedAtDate = new Date();

    await persistDiscoveryReport({
      assetId: asset.id,
      serverId: asset.server.id,
      existingHostname: asset.server.hostname,
      existingOsType: asset.server.osType,
      existingOsVersion: asset.server.osVersion,
      existingKernelVersion: asset.server.kernelVersion,
      existingCpuCores: asset.server.cpuCores,
      existingRamTotalMb: asset.server.ramTotalMb,
      existingDiskTotalGb: asset.server.diskTotalGb,
      targetHost: host,
      requestedBy,
      startedAt: startedAtDate,
      completedAt: completedAtDate,
      report,
    });

    await job.updateProgress(100);

    const status: DiscoveryJobResult["status"] =
      modulesFailed.length > 0 ? "PARTIAL_SUCCESS" : "COMPLETED";

    const result: DiscoveryJobResult = {
      jobId,
      assetId,
      discoveryType,
      requestedBy,
      status,
      startedAt,
      completedAt: completedAtDate.toISOString(),
      durationMs: completedAtDate.getTime() - startedMs,
      message:
        status === "PARTIAL_SUCCESS"
          ? `Linux SSH discovery completed with partial failures (${modulesFailed.join(", ")})`
          : `Linux SSH discovery (${discoveryType}) completed successfully`,
      summary: {
        assetId,
        serverId: asset.server.id,
        hostname: report.system?.hostname ?? asset.server.hostname,
        modulesSucceeded,
        modulesFailed,
        disksDiscovered: report.storage?.filesystems.length ?? 0,
        interfacesDiscovered: report.network?.interfaces.length ?? 0,
      },
      report,
    };

    logger.info("Discovery job completed", {
      jobId,
      assetId,
      discoveryType,
      status,
      durationMs: result.durationMs,
      modulesSucceeded,
      modulesFailed,
    });

    return result;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);

    if (validatedAssetId && UUID_REGEX.test(validatedAssetId)) {
      try {
        await prisma.discoveryJob.create({
          data: {
            targetRange: targetHost,
            status: "FAILED",
            triggeredBy: validatedRequestedBy,
            assetId: validatedAssetId,
            errorDetails: errorMessage,
            startedAt: startedAtDate,
            completedAt: new Date(),
          },
        });
      } catch (dbErr) {
        logger.warn("Failed to record failed discovery job in PostgreSQL", {
          jobId,
          error: dbErr instanceof Error ? dbErr.message : String(dbErr),
        });
      }
    }

    logger.error("Discovery job failed", {
      jobId,
      error: errorMessage,
      durationMs: Date.now() - startedMs,
    });

    throw err instanceof Error ? err : new Error(errorMessage);
  }
}
