import crypto from "node:crypto";
import { logger } from "../../lib/logger.js";
import type { AppError } from "../../middleware/errorHandler.js";
import { discoveryQueue } from "./discovery.queue.js";
import type {
  CreateDiscoveryJobInput,
  DiscoveryJobStatusData,
  QueuedDiscoveryJobData,
} from "./discovery.types.js";

function createHttpError(message: string, statusCode: number): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function enqueueDiscoveryJob(
  input: CreateDiscoveryJobInput
): Promise<QueuedDiscoveryJobData> {
  const jobId = `disc-${crypto.randomUUID()}`;

  const job = await discoveryQueue.add("discovery", input, {
    jobId,
  });

  const state = await job.getState();

  logger.info("Discovery job queued", {
    jobId: job.id ?? jobId,
    assetId: input.assetId,
    discoveryType: input.discoveryType,
    requestedBy: input.requestedBy,
    status: state,
  });

  return {
    jobId: job.id ?? jobId,
    status: state,
  };
}

export async function getDiscoveryJobStatus(
  jobId: string
): Promise<DiscoveryJobStatusData> {
  const job = await discoveryQueue.getJob(jobId);

  if (!job) {
    throw createHttpError(`Discovery job '${jobId}' not found`, 404);
  }

  const state = await job.getState();

  return {
    jobId: job.id ?? jobId,
    assetId: job.data.assetId,
    discoveryType: job.data.discoveryType,
    requestedBy: job.data.requestedBy,
    status: state,
    progress: job.progress,
    createdAt: new Date(job.timestamp).toISOString(),
    completedAt:
      typeof job.finishedOn === "number"
        ? new Date(job.finishedOn).toISOString()
        : null,
    errorMessage: job.failedReason ?? null,
    result: job.returnvalue ?? null,
  };
}
