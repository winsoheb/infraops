import type { NextFunction, Request, Response } from "express";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import {
  generateManagedSshKey,
  listSshKeys,
  revokeSshKey,
  rotateSshKey,
} from "./credentials.service.js";
import {
  generateSshKeySchema,
  rotateSshKeySchema,
} from "./credentials.types.js";

function extractIdParam(rawId: string | string[] | undefined): string {
  return typeof rawId === "string" ? rawId.trim() : "";
}

export async function listSshKeysHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const keys = await listSshKeys();
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SSH_KEYS_LISTED",
      resourceType: "ServerCredential",
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { count: keys.length },
    });

    res.status(200).json({ success: true, data: keys });
  } catch (err) {
    next(err);
  }
}

export async function generateSshKeyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = generateSshKeySchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid SSH key generation payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const result = await generateManagedSshKey(parsed.data, req.user?.id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SSH_KEY_GENERATED",
      resourceType: "ServerCredential",
      resourceId: result.credential.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        name: result.credential.name,
        fingerprint: result.credential.fingerprint,
        keyAlgorithm: result.credential.keyAlgorithm,
      },
    });

    res.status(201).json({
      success: true,
      message: "Managed Ed25519 SSH key generated successfully",
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function rotateSshKeyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    const parsed = rotateSshKeySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const err: AppError = new Error("Invalid SSH key rotation payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const result = await rotateSshKey(id, parsed.data, req.user?.id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SSH_KEY_ROTATED",
      resourceType: "ServerCredential",
      resourceId: result.credential.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        previousCredentialId: id,
        newFingerprint: result.credential.fingerprint,
      },
    });

    res.status(200).json({
      success: true,
      message: "SSH key rotated successfully",
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeSshKeyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    const revoked = await revokeSshKey(id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SSH_KEY_REVOKED",
      resourceType: "ServerCredential",
      resourceId: revoked.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        fingerprint: revoked.fingerprint,
      },
    });

    res.status(200).json({
      success: true,
      message: "SSH key revoked successfully",
      data: revoked,
    });
  } catch (err) {
    next(err);
  }
}
