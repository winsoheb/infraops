import dotenv from "dotenv";
import { z } from "zod";

// Load environment variables from .env file
dotenv.config();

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
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url().default("postgresql://infraops_user:infraops_dev_secret_change_me@postgres:5432/infraops_db?schema=public"),
  REDIS_HOST: z.string().default("redis"),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_USERNAME: optionalNonEmptyString,
  REDIS_PASSWORD: optionalNonEmptyString,
  JWT_SECRET: z.string().min(16).default("super_secret_jwt_dev_key_must_be_changed_in_production_32chars"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  CREDENTIALS_ENCRYPTION_KEY: optionalNonEmptyString,
  SSH_CREDENTIALS_ENCRYPTION_KEY: optionalNonEmptyString,
  SECRET_PROVIDER: z.enum(["database", "vault"]).default("database"),
  VAULT_ADDR: optionalNonEmptyString,
  LOG_LEVEL: z.enum(["error", "warn", "info", "http", "verbose", "debug", "silly"]).default("info"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:", parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;
