import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeRedisConnection } from "./config/redis.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { ensureRbacSeeded } from "./modules/auth/rbac.constants.js";
import { closeDiscoveryQueue } from "./modules/discovery/discovery.queue.js";

const app = createApp();

void ensureRbacSeeded().catch((err) => {
  logger.error("Failed to seed RBAC roles and permissions", {
    error: err instanceof Error ? err.message : String(err),
  });
});

const server = app.listen(env.PORT, () => {
  logger.info(`🚀 InfraOps Backend API running on port ${env.PORT} [${env.NODE_ENV}]`);
  logger.info(`👉 Healthcheck: http://localhost:${env.PORT}/api/health`);
});

// Graceful shutdown handling
const gracefulShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Shutting down gracefully...`);
  
  server.close(async () => {
    logger.info("HTTP server closed.");
    try {
      await closeDiscoveryQueue();
      await closeRedisConnection();
      await prisma.$disconnect();
      logger.info("Database and Redis connections closed.");
      process.exit(0);
    } catch (err) {
      logger.error("Error during graceful shutdown", { error: err });
      process.exit(1);
    }
  });

  // Force close after 10s
  setTimeout(() => {
    logger.error("Could not close connections in time, forcefully shutting down");
    process.exit(1);
  }, 10000);
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
