import winston from "winston";
import { env } from "../config/env.js";

const { combine, timestamp, printf, colorize, json } = winston.format;

// Human-readable format for development, JSON for production
const devFormat = printf(({ level, message, timestamp, ...metadata }) => {
  let msg = `${timestamp} [${level}]: ${message}`;
  if (Object.keys(metadata).length > 0) {
    msg += ` ${JSON.stringify(metadata)}`;
  }
  return msg;
});

export const logger = winston.createLogger({
  level: env.LOG_LEVEL,
  format: env.NODE_ENV === "production" 
    ? combine(timestamp(), json()) 
    : combine(colorize(), timestamp({ format: "YYYY-MM-DD HH:mm:ss" }), devFormat),
  transports: [
    new winston.transports.Console()
  ],
});
