import { Queue, Worker } from "bullmq";
import { logger } from "../lib/logger.js";
import { redisConnection } from "../lib/redis.js";
import { processNotificationJob } from "./notifications.dispatcher.js";
import {
  NOTIFICATIONS_QUEUE_NAME,
  type NotificationJobPayload,
  type NotificationJobResult,
} from "./notifications.types.js";

export const notificationsQueue = new Queue<
  NotificationJobPayload,
  NotificationJobResult
>(NOTIFICATIONS_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 500 },
  },
});

export const notificationsWorker = new Worker<
  NotificationJobPayload,
  NotificationJobResult
>(NOTIFICATIONS_QUEUE_NAME, processNotificationJob, {
  connection: redisConnection,
  concurrency: 1,
});

notificationsWorker.on("failed", (job, err) => {
  logger.error("Notification job failed", { jobId: job?.id, error: err.message });
});

notificationsWorker.on("error", (err) => {
  logger.error("Notifications worker error", { error: err.message });
});

export async function closeNotificationsResources(): Promise<void> {
  await notificationsWorker.close();
  await notificationsQueue.close();
  logger.info("Notifications worker and queue closed", {
    queue: NOTIFICATIONS_QUEUE_NAME,
  });
}
