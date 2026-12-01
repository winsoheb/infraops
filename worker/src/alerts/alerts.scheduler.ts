import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { alertsQueue } from "./alerts.queue.js";
import { ensureBuiltInAlertRules } from "./alerts.rules.js";

export const ALERTS_SCHEDULER_ID = "alerts-sched:EVALUATE" as const;

export async function registerAlertSchedules(): Promise<void> {
  await ensureBuiltInAlertRules();

  await alertsQueue.upsertJobScheduler(
    ALERTS_SCHEDULER_ID,
    { every: env.ALERT_EVAL_INTERVAL_MS },
    {
      name: "alerts:EVALUATE",
      data: { trigger: "SCHEDULED" },
    }
  );

  logger.info("Registered BullMQ alert evaluation schedule", {
    schedulerId: ALERTS_SCHEDULER_ID,
    everyMs: env.ALERT_EVAL_INTERVAL_MS,
  });
}
