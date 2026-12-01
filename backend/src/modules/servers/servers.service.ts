import {
  buildLinuxSetupInstructions,
  encryptCredentialSecret,
  generateEd25519SshKeypair,
} from "../../lib/crypto.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import type { AppError } from "../../middleware/errorHandler.js";
import type { CreateServerInput } from "./servers.types.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createHttpError(message: string, statusCode: number): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function toSafeNumber(val: bigint | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  return Number(val);
}

export async function listServers() {
  const assets = await prisma.asset.findMany({
    where: { type: "SERVER" },
    orderBy: { createdAt: "desc" },
    include: {
      server: {
        include: {
          credential: {
            select: {
              id: true,
              name: true,
              authType: true,
              username: true,
              isManaged: true,
              keyAlgorithm: true,
              publicKey: true,
              fingerprint: true,
              status: true,
            },
          },
          hardware: true,
          _count: {
            select: {
              disks: true,
              networkInterfaces: true,
            },
          },
        },
      },
    },
  });

  return assets.map((asset) => ({
    id: asset.id,
    name: asset.name,
    type: asset.type,
    status: asset.status,
    ipAddress: asset.ipAddress,
    macAddress: asset.macAddress,
    location: asset.location,
    tags: asset.tags,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    server: asset.server
      ? {
          id: asset.server.id,
          hostname: asset.server.hostname,
          osType: asset.server.osType,
          osVersion: asset.server.osVersion,
          kernelVersion: asset.server.kernelVersion,
          cpuCores: asset.server.cpuCores,
          ramTotalMb: toSafeNumber(asset.server.ramTotalMb),
          diskTotalGb: asset.server.diskTotalGb,
          sshPort: asset.server.sshPort,
          environment: asset.server.environment,
          sshHostFingerprint: asset.server.sshHostFingerprint,
          lastDiscoveredAt: asset.server.lastDiscoveredAt,
          credential: asset.server.credential,
          disksCount: asset.server._count.disks,
          interfacesCount: asset.server._count.networkInterfaces,
          hardware: asset.server.hardware
            ? {
                cpuModel: asset.server.hardware.cpuModel,
                cpuVendor: asset.server.hardware.cpuVendor,
                architecture: asset.server.hardware.architecture,
                totalCores: asset.server.hardware.totalCores,
                totalThreads: asset.server.hardware.totalThreads,
                ramTotalBytes: toSafeNumber(asset.server.hardware.ramTotalBytes),
                ramUsedBytes: toSafeNumber(asset.server.hardware.ramUsedBytes),
                ramAvailableBytes: toSafeNumber(asset.server.hardware.ramAvailableBytes),
              }
            : null,
        }
      : null,
  }));
}

export async function getServerById(assetId: string) {
  if (!UUID_REGEX.test(assetId)) {
    throw createHttpError(`Invalid server asset ID '${assetId}'`, 400);
  }

  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: {
      server: {
        include: {
          credential: {
            select: {
              id: true,
              name: true,
              authType: true,
              username: true,
              isManaged: true,
              keyAlgorithm: true,
              publicKey: true,
              fingerprint: true,
              status: true,
            },
          },
          hardware: true,
          disks: {
            orderBy: [{ isRoot: "desc" }, { mountPoint: "asc" }],
          },
          networkInterfaces: {
            orderBy: { interfaceName: "asc" },
          },
          metricSnapshots: {
            orderBy: { capturedAt: "desc" },
            take: 10,
          },
        },
      },
      discoveryJobs: {
        orderBy: { createdAt: "desc" },
        take: 10,
      },
    },
  });

  if (!asset || asset.type !== "SERVER") {
    throw createHttpError(`Server '${assetId}' not found`, 404);
  }

  return {
    id: asset.id,
    name: asset.name,
    type: asset.type,
    status: asset.status,
    ipAddress: asset.ipAddress,
    macAddress: asset.macAddress,
    location: asset.location,
    tags: asset.tags,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    discoveryJobs: asset.discoveryJobs,
    server: asset.server
      ? {
          id: asset.server.id,
          hostname: asset.server.hostname,
          osType: asset.server.osType,
          osVersion: asset.server.osVersion,
          kernelVersion: asset.server.kernelVersion,
          cpuCores: asset.server.cpuCores,
          ramTotalMb: toSafeNumber(asset.server.ramTotalMb),
          diskTotalGb: asset.server.diskTotalGb,
          sshPort: asset.server.sshPort,
          environment: asset.server.environment,
          sshHostFingerprint: asset.server.sshHostFingerprint,
          lastDiscoveredAt: asset.server.lastDiscoveredAt,
          credential: asset.server.credential,
          hardware: asset.server.hardware
            ? {
                cpuModel: asset.server.hardware.cpuModel,
                cpuVendor: asset.server.hardware.cpuVendor,
                architecture: asset.server.hardware.architecture,
                physicalCpuCount: asset.server.hardware.physicalCpuCount,
                totalCores: asset.server.hardware.totalCores,
                totalThreads: asset.server.hardware.totalThreads,
                cpuFrequencyMhz: asset.server.hardware.cpuFrequencyMhz,
                ramTotalBytes: toSafeNumber(asset.server.hardware.ramTotalBytes),
                ramAvailableBytes: toSafeNumber(asset.server.hardware.ramAvailableBytes),
                ramUsedBytes: toSafeNumber(asset.server.hardware.ramUsedBytes),
                ramFreeBytes: toSafeNumber(asset.server.hardware.ramFreeBytes),
                swapTotalBytes: toSafeNumber(asset.server.hardware.swapTotalBytes),
                swapUsedBytes: toSafeNumber(asset.server.hardware.swapUsedBytes),
                swapFreeBytes: toSafeNumber(asset.server.hardware.swapFreeBytes),
                lastDiscoveredAt: asset.server.hardware.lastDiscoveredAt,
              }
            : null,
          disks: asset.server.disks.map((d) => ({
            id: d.id,
            deviceName: d.deviceName,
            diskModel: d.diskModel,
            diskSizeBytes: toSafeNumber(d.diskSizeBytes),
            partitionName: d.partitionName,
            filesystemType: d.filesystemType,
            mountPoint: d.mountPoint,
            isRoot: d.isRoot,
            totalBytes: toSafeNumber(d.totalBytes),
            usedBytes: toSafeNumber(d.usedBytes),
            availableBytes: toSafeNumber(d.availableBytes),
            usagePercent: d.usagePercent,
            inodeTotal: toSafeNumber(d.inodeTotal),
            inodeUsed: toSafeNumber(d.inodeUsed),
            inodeAvailable: toSafeNumber(d.inodeAvailable),
            inodeUsagePercent: d.inodeUsagePercent,
            lastDiscoveredAt: d.lastDiscoveredAt,
          })),
          networkInterfaces: asset.server.networkInterfaces.map((n) => ({
            id: n.id,
            interfaceName: n.interfaceName,
            macAddress: n.macAddress,
            ipv4Address: n.ipv4Address,
            ipv6Address: n.ipv6Address,
            ipv4Addresses: n.ipv4Addresses,
            ipv6Addresses: n.ipv6Addresses,
            state: n.state,
            rxBytes: toSafeNumber(n.rxBytes),
            txBytes: toSafeNumber(n.txBytes),
            rxPackets: toSafeNumber(n.rxPackets),
            txPackets: toSafeNumber(n.txPackets),
            rxErrors: toSafeNumber(n.rxErrors),
            txErrors: toSafeNumber(n.txErrors),
            lastDiscoveredAt: n.lastDiscoveredAt,
          })),
          metricSnapshots: asset.server.metricSnapshots.map((m) => ({
            id: m.id,
            ramTotalBytes: toSafeNumber(m.ramTotalBytes),
            ramAvailableBytes: toSafeNumber(m.ramAvailableBytes),
            ramUsedBytes: toSafeNumber(m.ramUsedBytes),
            swapUsedBytes: toSafeNumber(m.swapUsedBytes),
            rootDiskTotalBytes: toSafeNumber(m.rootDiskTotalBytes),
            rootDiskUsedBytes: toSafeNumber(m.rootDiskUsedBytes),
            rxBytesTotal: toSafeNumber(m.rxBytesTotal),
            txBytesTotal: toSafeNumber(m.txBytesTotal),
            capturedAt: m.capturedAt,
          })),
        }
      : null,
  };
}

export async function createServer(
  input: CreateServerInput,
  actingUserId?: string
) {
  let provisionedPublicKey: string | null = null;
  let provisionedUsername = input.credential?.username || input.sshUsername;

  const created = await prisma.$transaction(async (tx) => {
    let resolvedCredentialId: string;

    if (input.credentialId) {
      const existingCred = await tx.serverCredential.findUnique({
        where: { id: input.credentialId },
        select: { id: true, status: true, username: true, publicKey: true },
      });
      if (!existingCred) {
        throw createHttpError(`Credential '${input.credentialId}' not found`, 404);
      }
      if (existingCred.status !== "ACTIVE") {
        throw createHttpError(
          `Credential '${input.credentialId}' is ${existingCred.status} and cannot be assigned`,
          400
        );
      }
      resolvedCredentialId = existingCred.id;
      provisionedPublicKey = existingCred.publicKey;
      provisionedUsername = existingCred.username;
    } else if (input.authMode === "MANAGED_KEY" && input.generateNewKey) {
      const comment = `infraops-${input.hostname.toLowerCase().replace(/[^a-z0-9-_]/g, "-")}`;
      const { privateKeyPem, publicKey, fingerprint } =
        generateEd25519SshKeypair(comment);
      const encryptedSecret = encryptCredentialSecret(privateKeyPem);

      const newCred = await tx.serverCredential.create({
        data: {
          name: `${input.name}-ed25519`,
          authType: "SSH_KEY",
          username: provisionedUsername,
          encryptedSecret,
          isManaged: true,
          keyAlgorithm: "ed25519",
          publicKey,
          fingerprint,
          status: "ACTIVE",
          createdByUserId: actingUserId ?? null,
        },
        select: { id: true },
      });
      resolvedCredentialId = newCred.id;
      provisionedPublicKey = publicKey;
    } else {
      const secret = input.credential?.secret;
      if (!secret) {
        throw createHttpError("Credential secret is required", 400);
      }
      const authType =
        input.authMode === "PASSWORD" ? "PASSWORD" : "SSH_KEY";
      const encryptedSecret = encryptCredentialSecret(secret);
      const encryptedPassphrase = input.credential?.passphrase
        ? encryptCredentialSecret(input.credential.passphrase)
        : null;

      const newCred = await tx.serverCredential.create({
        data: {
          name: input.credential?.name ?? `${input.name}-ssh`,
          authType,
          username: provisionedUsername,
          encryptedSecret,
          keyPassphrase: encryptedPassphrase,
          isManaged: false,
          status: "ACTIVE",
          createdByUserId: actingUserId ?? null,
        },
        select: { id: true },
      });
      resolvedCredentialId = newCred.id;
    }

    const asset = await tx.asset.create({
      data: {
        name: input.name,
        type: "SERVER",
        status: "UNKNOWN",
        ipAddress: input.ipAddress,
        location: input.location ?? null,
        tags: input.tags,
        server: {
          create: {
            hostname: input.hostname,
            osType: "Linux",
            sshPort: input.sshPort,
            environment: input.environment,
            sshHostFingerprint: input.sshHostFingerprint ?? null,
            sshHostKeyAlgorithm: input.sshHostKeyAlgorithm ?? null,
            credentialId: resolvedCredentialId,
          },
        },
      },
      include: {
        server: true,
      },
    });

    return { asset };
  });

  logger.info("Registered new server asset", {
    assetId: created.asset.id,
    hostname: input.hostname,
    sshPort: input.sshPort,
    authMode: input.authMode,
  });

  const detail = await getServerById(created.asset.id);
  return {
    ...detail,
    setupInstructions: provisionedPublicKey
      ? buildLinuxSetupInstructions(provisionedPublicKey, provisionedUsername)
      : null,
  };
}

export async function deleteServer(assetId: string): Promise<void> {
  if (!UUID_REGEX.test(assetId)) {
    throw createHttpError(`Invalid server asset ID '${assetId}'`, 400);
  }

  const existing = await prisma.asset.findUnique({
    where: { id: assetId },
    select: { id: true, type: true },
  });

  if (!existing || existing.type !== "SERVER") {
    throw createHttpError(`Server '${assetId}' not found`, 404);
  }

  await prisma.asset.delete({
    where: { id: assetId },
  });

  logger.info("Deleted server asset", { assetId });
}
