import type { NextFunction, Request, Response } from "express";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import {
  enqueueDiscoveryJob,
  getDiscoveryJobStatus,
} from "./discovery.service.js";
import { createDiscoveryJobSchema } from "./discovery.types.js";

export async function createDiscoveryJobHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createDiscoveryJobSchema.safeParse(req.body);

    if (!parsed.success) {
      const err: AppError = new Error("Invalid discovery job request payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const data = await enqueueDiscoveryJob({
      ...parsed.data,
      requestedBy: req.user?.email ?? parsed.data.requestedBy,
    });

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "DISCOVERY_JOB_QUEUED",
      resourceType: "DiscoveryJob",
      resourceId: data.jobId,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: {
        assetId: parsed.data.assetId,
        discoveryType: parsed.data.discoveryType,
      },
    });

    res.status(202).json({
      success: true,
      message: "Discovery job queued successfully",
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function getDiscoveryJobStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawJobId = req.params.jobId;
    const jobId = typeof rawJobId === "string" ? rawJobId.trim() : "";

    if (!jobId) {
      const err: AppError = new Error("jobId parameter is required");
      err.statusCode = 400;
      next(err);
      return;
    }

    const data = await getDiscoveryJobStatus(jobId);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
}
