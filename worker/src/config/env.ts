import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// Load local .env first, then fallback to monorepo root .env without overriding existing variables
dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

const optionalNonEmptyString = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined) {
      return undefined;
    }
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug"]).default("info"),
  DATABASE_URL: z
    .string({ required_error: "DATABASE_URL is required" })
    .min(1, "DATABASE_URL cannot be empty")
    .url("DATABASE_URL must be a valid PostgreSQL connection URL"),
  REDIS_HOST: z
    .string({ required_error: "REDIS_HOST is required" })
    .min(1, "REDIS_HOST cannot be empty"),
  REDIS_PORT: z.coerce
    .number()
    .int("REDIS_PORT must be an integer")
    .min(1, "REDIS_PORT must be >= 1")
    .max(65535, "REDIS_PORT must be <= 65535")
    .default(6379),
  REDIS_USERNAME: optionalNonEmptyString,
  REDIS_PASSWORD: optionalNonEmptyString,
  WORKER_CONCURRENCY: z.coerce
    .number()
    .int("WORKER_CONCURRENCY must be an integer")
    .min(1, "WORKER_CONCURRENCY must be >= 1")
    .max(100, "WORKER_CONCURRENCY must be <= 100")
    .default(5),
  CREDENTIALS_ENCRYPTION_KEY: optionalNonEmptyString,
  SSH_CREDENTIALS_ENCRYPTION_KEY: optionalNonEmptyString,
  JWT_SECRET: optionalNonEmptyString,
  SSH_KNOWN_HOSTS_PATH: optionalNonEmptyString,
  SSH_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  SSH_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  SSH_MAX_OUTPUT_BYTES: z.coerce.number().int().min(4096).max(10485760).default(1048576),
  MONITOR_HEALTH_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_CPU_RAM_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_DISK_INTERVAL_MS: z.coerce.number().int().min(10000).default(600000),
  MONITOR_NETWORK_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_DOCKER_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_SERVICES_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_WEBSITES_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  MONITOR_SSL_INTERVAL_MS: z.coerce.number().int().min(60000).default(86400000),
  MONITOR_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  MONITOR_CRITICAL_SERVICES: z
    .string()
    .default("ssh.service,sshd.service,postgresql.service,redis-server.service,docker.service,nginx.service,apache2.service,httpd.service"),
  ALERT_EVAL_INTERVAL_MS: z.coerce.number().int().min(10000).default(60000),
  NOTIFICATION_DISPATCH_INTERVAL_MS: z.coerce.number().int().min(10000).default(30000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "[infraops-worker] Invalid environment configuration:",
    JSON.stringify(parsed.error.flatten().fieldErrors, null, 2)
  );
  process.exit(1);
}

export type Env = z.infer<typeof envSchema>;
export const env: Env = parsed.data;
