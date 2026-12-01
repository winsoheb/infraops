import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { monitoringQueue } from "./monitoring.queue.js";
import type { MonitoringCheckType } from "./monitoring.types.js";

export interface MonitoringScheduleDefinition {
  schedulerId: string;
  checkType: MonitoringCheckType;
  everyMs: number;
}

export function getMonitoringSchedules(): MonitoringScheduleDefinition[] {
  return [
    {
      schedulerId: "monitoring-sched:SERVER_HEALTH",
      checkType: "SERVER_HEALTH",
      everyMs: env.MONITOR_HEALTH_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:CPU_RAM",
      checkType: "CPU_RAM",
      everyMs: env.MONITOR_CPU_RAM_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:DISK",
      checkType: "DISK",
      everyMs: env.MONITOR_DISK_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:NETWORK",
      checkType: "NETWORK",
      everyMs: env.MONITOR_NETWORK_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:DOCKER",
      checkType: "DOCKER",
      everyMs: env.MONITOR_DOCKER_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:SERVICES",
      checkType: "SERVICES",
      everyMs: env.MONITOR_SERVICES_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:WEBSITES",
      checkType: "WEBSITES",
      everyMs: env.MONITOR_WEBSITES_INTERVAL_MS,
    },
    {
      schedulerId: "monitoring-sched:SSL",
      checkType: "SSL",
      everyMs: env.MONITOR_SSL_INTERVAL_MS,
    },
  ];
}

/**
 * Registers BullMQ repeatable job schedulers using deterministic scheduler IDs
 * so multiple worker instances never create duplicate scheduled jobs.
 */
export async function registerMonitoringSchedules(): Promise<void> {
  const schedules = getMonitoringSchedules();

  for (const sched of schedules) {
    await monitoringQueue.upsertJobScheduler(
      sched.schedulerId,
      { every: sched.everyMs },
      {
        name: `monitor:${sched.checkType}`,
        data: { checkType: sched.checkType },
      }
    );
  }

  logger.info("Registered BullMQ monitoring schedules", {
    count: schedules.length,
  });
}
