import { Queue, Worker } from "bullmq";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { redisConnection } from "../lib/redis.js";
import { processMonitoringJob } from "./monitoring.processor.js";
import {
  MONITORING_QUEUE_NAME,
  type MonitoringJobPayload,
  type MonitoringJobResult,
} from "./monitoring.types.js";

export const monitoringQueue = new Queue<MonitoringJobPayload, MonitoringJobResult>(
  MONITORING_QUEUE_NAME,
  {
    connection: redisConnection,
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  }
);

export const monitoringWorker = new Worker<MonitoringJobPayload, MonitoringJobResult>(
  MONITORING_QUEUE_NAME,
  processMonitoringJob,
  {
    connection: redisConnection,
    concurrency: env.WORKER_CONCURRENCY,
  }
);

monitoringWorker.on("failed", (job, err) => {
  logger.error("Monitoring job failed", {
    jobId: job?.id ?? "unknown",
    checkType: job?.data?.checkType,
    error: err.message,
  });
});

monitoringWorker.on("error", (err) => {
  logger.error("Monitoring worker error", { error: err.message });
});

export async function closeMonitoringResources(): Promise<void> {
  await monitoringWorker.close();
  await monitoringQueue.close();
  logger.info("Monitoring worker and queue closed", { queue: MONITORING_QUEUE_NAME });
}
