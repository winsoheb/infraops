import { Queue, Worker } from "bullmq";
import { logger } from "../lib/logger.js";
import { redisConnection } from "../lib/redis.js";
import { processAutomationJob } from "./automation.processor.js";
import {
  AUTOMATION_QUEUE_NAME,
  type AutomationJobPayload,
  type AutomationJobResult,
} from "./automation.types.js";

export const automationQueue = new Queue<
  AutomationJobPayload,
  AutomationJobResult
>(AUTOMATION_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 500 },
  },
});

export const automationWorker = new Worker<
  AutomationJobPayload,
  AutomationJobResult
>(AUTOMATION_QUEUE_NAME, processAutomationJob, {
  connection: redisConnection,
  concurrency: 2,
});

automationWorker.on("failed", (job, err) => {
  logger.error("Automation job failed", { jobId: job?.id, error: err.message });
});

automationWorker.on("error", (err) => {
  logger.error("Automation worker error", { error: err.message });
});

export async function closeAutomationResources(): Promise<void> {
  await automationWorker.close();
  await automationQueue.close();
  logger.info("Automation worker and queue closed", {
    queue: AUTOMATION_QUEUE_NAME,
  });
}
