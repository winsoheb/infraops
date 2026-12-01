import { Queue } from "bullmq";
import { redisConnection } from "../../config/redis.js";
import { logger } from "../../lib/logger.js";
import {
  DISCOVERY_QUEUE_NAME,
  type DiscoveryJobPayload,
  type DiscoveryJobResult,
} from "./discovery.types.js";

export const discoveryQueue = new Queue<DiscoveryJobPayload, DiscoveryJobResult>(
  DISCOVERY_QUEUE_NAME,
  {
    connection: redisConnection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 1000,
      },
      removeOnComplete: false,
      removeOnFail: false,
    },
  }
);

discoveryQueue.on("error", (err: Error) => {
  logger.error("Discovery queue error", {
    queue: DISCOVERY_QUEUE_NAME,
    error: err.message,
  });
});

export async function closeDiscoveryQueue(): Promise<void> {
  await discoveryQueue.close();
  logger.info("Discovery queue closed", { queue: DISCOVERY_QUEUE_NAME });
}
