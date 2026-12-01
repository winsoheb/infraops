import { PrismaClient } from "@prisma/client";
import { logger } from "./logger.js";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma =
  global.__prisma ||
  new PrismaClient({
    log: [
      { emit: "event", level: "query" },
      { emit: "event", level: "error" },
      { emit: "event", level: "info" },
      { emit: "event", level: "warn" },
    ],
  });

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}

// Log Prisma events through Winston
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(prisma as any).$on?.("error", (e: any) => {
  logger.error("Prisma Error", { target: e.target, message: e.message });
});
