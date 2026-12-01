import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { notificationsQueue } from "./notifications.queue.js";

export const NOTIFICATIONS_SCHEDULER_ID = "notifications-sched:DISPATCH" as const;

export async function registerNotificationSchedules(): Promise<void> {
  await notificationsQueue.upsertJobScheduler(
    NOTIFICATIONS_SCHEDULER_ID,
    { every: env.NOTIFICATION_DISPATCH_INTERVAL_MS },
    {
      name: "notifications:DISPATCH",
      data: { trigger: "SCHEDULED" },
    }
  );

  logger.info("Registered BullMQ notification dispatch schedule", {
    schedulerId: NOTIFICATIONS_SCHEDULER_ID,
    everyMs: env.NOTIFICATION_DISPATCH_INTERVAL_MS,
  });
}
