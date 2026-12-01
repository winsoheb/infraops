import { Queue, Worker } from "bullmq";
import { logger } from "../lib/logger.js";
import { redisConnection } from "../lib/redis.js";
import { processAlertEvaluationJob } from "./alerts.processor.js";
import {
  ALERTS_QUEUE_NAME,
  type AlertEvaluationJobPayload,
  type AlertEvaluationJobResult,
} from "./alerts.types.js";

export const alertsQueue = new Queue<
  AlertEvaluationJobPayload,
  AlertEvaluationJobResult
>(ALERTS_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: {
      count: 200,
    },
    removeOnFail: {
      count: 500,
    },
  },
});

export const alertsWorker = new Worker<
  AlertEvaluationJobPayload,
  AlertEvaluationJobResult
>(ALERTS_QUEUE_NAME, processAlertEvaluationJob, {
  connection: redisConnection,
  concurrency: 1,
});

alertsWorker.on("failed", (job, err) => {
  logger.error("Alert evaluation job failed", {
    jobId: job?.id,
    error: err.message,
  });
});

alertsWorker.on("error", (err) => {
  logger.error("Alerts worker error", { error: err.message });
});

export async function closeAlertsResources(): Promise<void> {
  await alertsWorker.close();
  await alertsQueue.close();
  logger.info("Alerts worker and queue closed", { queue: ALERTS_QUEUE_NAME });
}
