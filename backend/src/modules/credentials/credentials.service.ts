import { env } from "../../config/env.js";
import {
  buildLinuxSetupInstructions,
  encryptCredentialSecret,
  generateEd25519SshKeypair,
} from "../../lib/crypto.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import type { AppError } from "../../middleware/errorHandler.js";
import type {
  GenerateSshKeyInput,
  RotateSshKeyInput,
  SecretManagerAdapter,
} from "./credentials.types.js";

function createHttpError(message: string, statusCode: number): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

class DatabaseEncryptedSecretAdapter implements SecretManagerAdapter {
  public readonly providerName = "database" as const;

  public async storeSecret(_referenceKey: string, plaintext: string): Promise<string> {
    return encryptCredentialSecret(plaintext);
  }
}

class VaultSecretAdapter implements SecretManagerAdapter {
  public readonly providerName = "vault" as const;

  public async storeSecret(): Promise<string> {
    throw createHttpError(
      `External Vault adapter (${env.VAULT_ADDR ?? "unconfigured"}) requires Vault AppRole/Token runtime configuration`,
      501
    );
  }
}

function getSecretAdapter(): SecretManagerAdapter {
  return env.SECRET_PROVIDER === "vault"
    ? new VaultSecretAdapter()
    : new DatabaseEncryptedSecretAdapter();
}

const SAFE_CREDENTIAL_SELECT = {
  id: true,
  name: true,
  authType: true,
  username: true,
  isManaged: true,
  keyAlgorithm: true,
  publicKey: true,
  fingerprint: true,
  status: true,
  rotatedFromId: true,
  revokedAt: true,
  assetGroupId: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: { servers: true },
  },
} as const;

export async function listSshKeys() {
  return prisma.serverCredential.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    select: SAFE_CREDENTIAL_SELECT,
  });
}

export async function generateManagedSshKey(
  input: GenerateSshKeyInput,
  actingUserId?: string
) {
  const comment = input.comment || `infraops-${input.name.toLowerCase().replace(/[^a-z0-9-_]/g, "-")}`;
  const { privateKeyPem, publicKey, fingerprint } = generateEd25519SshKeypair(comment);

  const adapter = getSecretAdapter();
  const encryptedSecret = await adapter.storeSecret(fingerprint, privateKeyPem);

  const created = await prisma.serverCredential.create({
    data: {
      name: input.name,
      authType: "SSH_KEY",
      username: input.username,
      encryptedSecret,
      isManaged: true,
      keyAlgorithm: "ed25519",
      publicKey,
      fingerprint,
      status: "ACTIVE",
      createdByUserId: actingUserId ?? null,
      assetGroupId: input.assetGroupId ?? null,
    },
    select: SAFE_CREDENTIAL_SELECT,
  });

  logger.info("Generated managed Ed25519 SSH key", {
    credentialId: created.id,
    fingerprint: created.fingerprint,
    username: created.username,
  });

  return {
    credential: created,
    setupInstructions: buildLinuxSetupInstructions(publicKey, created.username),
  };
}

export async function rotateSshKey(
  credentialId: string,
  input: RotateSshKeyInput,
  actingUserId?: string
) {
  const existing = await prisma.serverCredential.findUnique({
    where: { id: credentialId },
    select: {
      id: true,
      name: true,
      username: true,
      status: true,
      assetGroupId: true,
    },
  });

  if (!existing) {
    throw createHttpError(`SSH key '${credentialId}' not found`, 404);
  }
  if (existing.status === "REVOKED") {
    throw createHttpError("Cannot rotate a revoked SSH key", 400);
  }

  const newName = input.name ?? `${existing.name}-rotated`;
  const comment = input.comment ?? `infraops-rotated-${Date.now()}`;
  const { privateKeyPem, publicKey, fingerprint } = generateEd25519SshKeypair(comment);
  const adapter = getSecretAdapter();
  const encryptedSecret = await adapter.storeSecret(fingerprint, privateKeyPem);

  const rotated = await prisma.$transaction(async (tx) => {
    await tx.serverCredential.update({
      where: { id: existing.id },
      data: { status: "ROTATED" },
    });

    const replacement = await tx.serverCredential.create({
      data: {
        name: newName,
        authType: "SSH_KEY",
        username: existing.username,
        encryptedSecret,
        isManaged: true,
        keyAlgorithm: "ed25519",
        publicKey,
        fingerprint,
        status: "ACTIVE",
        rotatedFromId: existing.id,
        createdByUserId: actingUserId ?? null,
        assetGroupId: existing.assetGroupId,
      },
      select: SAFE_CREDENTIAL_SELECT,
    });

    await tx.server.updateMany({
      where: { credentialId: existing.id },
      data: { credentialId: replacement.id },
    });

    return replacement;
  });

  logger.info("Rotated SSH key", {
    previousCredentialId: existing.id,
    newCredentialId: rotated.id,
    fingerprint: rotated.fingerprint,
  });

  return {
    credential: rotated,
    setupInstructions: buildLinuxSetupInstructions(publicKey, rotated.username),
  };
}

export async function revokeSshKey(credentialId: string) {
  const existing = await prisma.serverCredential.findUnique({
    where: { id: credentialId },
    select: { id: true, status: true },
  });

  if (!existing) {
    throw createHttpError(`SSH key '${credentialId}' not found`, 404);
  }
  if (existing.status === "REVOKED") {
    throw createHttpError("SSH key is already revoked", 400);
  }

  const revoked = await prisma.serverCredential.update({
    where: { id: credentialId },
    data: {
      status: "REVOKED",
      revokedAt: new Date(),
    },
    select: SAFE_CREDENTIAL_SELECT,
  });

  logger.info("Revoked SSH key", {
    credentialId: revoked.id,
    fingerprint: revoked.fingerprint,
  });

  return revoked;
}
