import { PrismaClient } from "@prisma/client";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

declare global {
  // eslint-disable-next-line no-var
  var __workerPrisma: PrismaClient | undefined;
}

export const prisma =
  global.__workerPrisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: env.DATABASE_URL,
      },
    },
    log: [
      { emit: "event", level: "error" },
      { emit: "event", level: "warn" },
    ],
  });

if (env.NODE_ENV !== "production") {
  global.__workerPrisma = prisma;
}

(prisma as unknown as { $on: (event: string, cb: (e: { message?: string }) => void) => void }).$on(
  "error",
  (e) => {
    logger.error("Worker Prisma error", { message: e.message });
  }
);

export async function closePrismaConnection(): Promise<void> {
  await prisma.$disconnect();
  logger.info("Worker Prisma connection closed");
}
