import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { redisConnection } from "../lib/redis.js";
import {
  processDiscoveryJob,
  type DiscoveryJobPayload,
  type DiscoveryJobResult,
} from "../processors/discovery.processor.js";

export const DISCOVERY_QUEUE_NAME = "infraops-discovery";

const activeJobStartTimes = new Map<string, number>();

function getJobDurationMs(job: Job<DiscoveryJobPayload, DiscoveryJobResult> | undefined): number | undefined {
  if (!job?.id) {
    return undefined;
  }

  const trackedStart = activeJobStartTimes.get(job.id);
  activeJobStartTimes.delete(job.id);

  if (trackedStart !== undefined) {
    return Date.now() - trackedStart;
  }

  if (typeof job.processedOn === "number") {
    const end = typeof job.finishedOn === "number" ? job.finishedOn : Date.now();
    return Math.max(0, end - job.processedOn);
  }

  return undefined;
}

export const discoveryWorker = new Worker<DiscoveryJobPayload, DiscoveryJobResult>(
  DISCOVERY_QUEUE_NAME,
  processDiscoveryJob,
  {
    connection: redisConnection,
    concurrency: env.WORKER_CONCURRENCY,
  }
);

discoveryWorker.on("active", (job) => {
  if (job.id) {
    activeJobStartTimes.set(job.id, Date.now());
  }
  logger.info("Job active", {
    jobId: job.id,
    queue: DISCOVERY_QUEUE_NAME,
    assetId: job.data?.assetId,
    discoveryType: job.data?.discoveryType,
  });
});

discoveryWorker.on("completed", (job, result) => {
  const durationMs = getJobDurationMs(job) ?? result.durationMs;
  logger.info("Job completed", {
    jobId: job.id,
    queue: DISCOVERY_QUEUE_NAME,
    durationMs,
    status: result.status,
  });
});

discoveryWorker.on("failed", (job, err) => {
  const durationMs = getJobDurationMs(job);
  logger.error("Job failed", {
    jobId: job?.id ?? "unknown",
    queue: DISCOVERY_QUEUE_NAME,
    durationMs,
    error: err.message,
  });
});

discoveryWorker.on("stalled", (jobId) => {
  logger.warn("Job stalled", {
    jobId,
    queue: DISCOVERY_QUEUE_NAME,
  });
});

discoveryWorker.on("error", (err) => {
  logger.error("Worker error", {
    queue: DISCOVERY_QUEUE_NAME,
    error: err.message,
  });
});
