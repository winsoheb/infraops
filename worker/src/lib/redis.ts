import { Redis, type RedisOptions } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

const MAX_RETRY_DELAY_MS = 5000;
const RETRY_BASE_DELAY_MS = 250;

export const redisOptions: RedisOptions = {
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  username: env.REDIS_USERNAME,
  password: env.REDIS_PASSWORD,
  // Required by BullMQ so blocking commands do not fail after default retries
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy(times: number): number {
    const delay = Math.min(times * RETRY_BASE_DELAY_MS, MAX_RETRY_DELAY_MS);
    logger.warn("Redis connection retry scheduled", {
      attempt: times,
      delayMs: delay,
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
    });
    return delay;
  },
};

export const redisConnection = new Redis(redisOptions);

redisConnection.on("connect", () => {
  logger.info("Connecting to Redis", {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
  });
});

redisConnection.on("ready", () => {
  logger.info("Redis connection ready", {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
  });
});

redisConnection.on("error", (err: Error) => {
  logger.error("Redis connection error", {
    message: err.message,
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
  });
});

redisConnection.on("close", () => {
  logger.info("Redis connection closed");
});

redisConnection.on("reconnecting", (delayMs: number) => {
  logger.warn("Redis client reconnecting", { delayMs });
});

export async function closeRedisConnection(): Promise<void> {
  if (redisConnection.status === "end") {
    return;
  }

  try {
    await redisConnection.quit();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn("Redis quit failed, forcing disconnect", { message });
    redisConnection.disconnect();
  }
}
