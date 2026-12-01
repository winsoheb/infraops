import { env } from "./config/env.js";
import { alertsWorker, closeAlertsResources } from "./alerts/alerts.queue.js";
import { registerAlertSchedules } from "./alerts/alerts.scheduler.js";
import {
  automationWorker,
  closeAutomationResources,
} from "./automation/automation.queue.js";
import {
  closeNotificationsResources,
  notificationsWorker,
} from "./notifications/notifications.queue.js";
import { registerNotificationSchedules } from "./notifications/notifications.scheduler.js";
import { logger } from "./lib/logger.js";
import { closePrismaConnection } from "./lib/prisma.js";
import { closeRedisConnection } from "./lib/redis.js";
import {
  closeMonitoringResources,
  monitoringWorker,
} from "./monitoring/monitoring.queue.js";
import { registerMonitoringSchedules } from "./monitoring/monitoring.scheduler.js";
import { DISCOVERY_QUEUE_NAME, discoveryWorker } from "./queues/discovery.worker.js";

let isShuttingDown = false;

async function shutdown(reason: string, exitCode: number): Promise<void> {
  if (isShuttingDown) {
    logger.warn("Shutdown already in progress, ignoring duplicate trigger", { reason });
    return;
  }

  isShuttingDown = true;
  logger.info("Initiating graceful worker shutdown", { reason, exitCode });

  let finalExitCode = exitCode;

  try {
    await discoveryWorker.close();
    await closeMonitoringResources();
    await closeAlertsResources();
    await closeNotificationsResources();
    await closeAutomationResources();
    logger.info("BullMQ workers closed", { queue: DISCOVERY_QUEUE_NAME });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("Failed to close BullMQ worker cleanly", { error: message });
    finalExitCode = 1;
  }

  try {
    await closeRedisConnection();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("Failed to close Redis connection cleanly", { error: message });
    finalExitCode = 1;
  }

  try {
    await closePrismaConnection();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("Failed to close Prisma connection cleanly", { error: message });
    finalExitCode = 1;
  }

  logger.info("Worker shutdown complete", { exitCode: finalExitCode });
  process.exit(finalExitCode);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT", 0);
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM", 0);
});

process.on("uncaughtException", (err: Error) => {
  logger.error("Uncaught exception in worker process", {
    error: err.message,
    stack: err.stack,
  });
  void shutdown("uncaughtException", 1);
});

process.on("unhandledRejection", (reason: unknown) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  const stack = reason instanceof Error ? reason.stack : undefined;
  logger.error("Unhandled promise rejection in worker process", {
    error: message,
    stack,
  });
  void shutdown("unhandledRejection", 1);
});

void registerMonitoringSchedules().catch((err) => {
  logger.error("Failed to register monitoring schedules", {
    error: err instanceof Error ? err.message : String(err),
  });
});

void registerAlertSchedules().catch((err) => {
  logger.error("Failed to register alert evaluation schedule", {
    error: err instanceof Error ? err.message : String(err),
  });
});

void registerNotificationSchedules().catch((err) => {
  logger.error("Failed to register notification dispatch schedule", {
    error: err instanceof Error ? err.message : String(err),
  });
});

logger.info("InfraOps worker started", {
  environment: env.NODE_ENV,
  queue: DISCOVERY_QUEUE_NAME,
  monitoringQueue: monitoringWorker.name,
  alertsQueue: alertsWorker.name,
  notificationsQueue: notificationsWorker.name,
  automationQueue: automationWorker.name,
  concurrency: env.WORKER_CONCURRENCY,
  redisHost: env.REDIS_HOST,
  redisPort: env.REDIS_PORT,
});
