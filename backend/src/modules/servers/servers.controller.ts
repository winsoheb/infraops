import type { NextFunction, Request, Response } from "express";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import { enqueueDiscoveryJob } from "../discovery/discovery.service.js";
import {
  createServer,
  deleteServer,
  getServerById,
  listServers,
} from "./servers.service.js";
import {
  createServerSchema,
  triggerServerDiscoverySchema,
} from "./servers.types.js";

function extractIdParam(rawId: string | string[] | undefined): string {
  return typeof rawId === "string" ? rawId.trim() : "";
}

export async function listServersHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const servers = await listServers();
    res.status(200).json({
      success: true,
      data: servers,
    });
  } catch (err) {
    next(err);
  }
}

export async function getServerByIdHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    const server = await getServerById(id);
    res.status(200).json({
      success: true,
      data: server,
    });
  } catch (err) {
    next(err);
  }
}

export async function createServerHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createServerSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid server registration payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const server = await createServer(parsed.data, req.user?.id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SERVER_CREATED",
      resourceType: "Server",
      resourceId: server.id,
      assetId: server.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        name: server.name,
        hostname: parsed.data.hostname,
        sshPort: parsed.data.sshPort,
      },
    });

    res.status(201).json({
      success: true,
      message: "Server registered successfully",
      data: server,
    });
  } catch (err) {
    next(err);
  }
}

export async function triggerServerDiscoveryHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    // Ensure the server exists before enqueueing
    await getServerById(id);

    const parsed = triggerServerDiscoverySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const err: AppError = new Error("Invalid discovery trigger payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const queued = await enqueueDiscoveryJob({
      assetId: id,
      discoveryType: parsed.data.discoveryType,
      requestedBy: req.user?.email ?? parsed.data.requestedBy,
    });

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "DISCOVERY_JOB_QUEUED",
      resourceType: "DiscoveryJob",
      resourceId: queued.jobId,
      assetId: id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { discoveryType: parsed.data.discoveryType },
    });

    res.status(202).json({
      success: true,
      message: "Discovery job queued successfully",
      data: queued,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteServerHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    await deleteServer(id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "SERVER_DELETED",
      resourceType: "Server",
      resourceId: id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    res.status(200).json({
      success: true,
      message: "Server deleted successfully",
    });
  } catch (err) {
    next(err);
  }
}
