import winston from "winston";
import { env } from "../config/env.js";

const { combine, timestamp, printf, colorize, json, errors } = winston.format;

const SERVICE_NAME = "infraops-worker";

const devFormat = printf(({ level, message, timestamp: ts, service, stack, ...metadata }) => {
  const serviceLabel = typeof service === "string" ? service : SERVICE_NAME;
  const metaKeys = Object.keys(metadata);
  const metaSuffix = metaKeys.length > 0 ? ` ${JSON.stringify(metadata)}` : "";
  const stackSuffix = typeof stack === "string" ? `\n${stack}` : "";
  return `${String(ts)} [${serviceLabel}] [${level}]: ${String(message)}${metaSuffix}${stackSuffix}`;
});

export const logger = winston.createLogger({
  level: env.LOG_LEVEL,
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3,
  },
  defaultMeta: { service: SERVICE_NAME },
  format:
    env.NODE_ENV === "production"
      ? combine(errors({ stack: true }), timestamp(), json())
      : combine(
          errors({ stack: true }),
          colorize(),
          timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
          devFormat
        ),
  transports: [new winston.transports.Console()],
});
