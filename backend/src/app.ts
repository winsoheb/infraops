import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Application } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { demoIsolationMiddleware } from "./modules/demo/demo.middleware.js";
import { automationRouter } from "./modules/automation/automation.routes.js";
import { alertRulesRouter, alertsRouter } from "./modules/alerts/alerts.routes.js";
import { assetsRouter } from "./modules/assets/assets.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { credentialsRouter } from "./modules/credentials/credentials.routes.js";
import { discoveryRouter } from "./modules/discovery/discovery.routes.js";
import { monitoringRouter } from "./modules/monitoring/monitoring.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { permissionsRouter } from "./modules/roles/permissions.routes.js";
import { rolesRouter } from "./modules/roles/roles.routes.js";
import { serversRouter } from "./modules/servers/servers.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import {
  dockerRouter,
  infrastructureRouter,
  websitesRouter,
} from "./routes/protected-modules.routes.js";

export const createApp = (): Application => {
  const app = express();
  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  // Security middleware
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin '${origin}' not allowed by CORS`));
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    })
  );

  app.use(cookieParser());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // HTTP Request Logging (never logs cookies, tokens, or request bodies)
  app.use((req, _res, next) => {
    logger.http(`${req.method} ${req.originalUrl}`);
    next();
  });

  // Public Health & Authentication Routes
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);

  // Strict Demo Mode Isolation Boundary (blocks all production DB/SSH/worker access)
  app.use("/api", demoIsolationMiddleware);

  // Protected API Routes (RBAC enforced)
  app.use("/api/users", usersRouter);
  app.use("/api/roles", rolesRouter);
  app.use("/api/permissions", permissionsRouter);
  app.use("/api/audit-logs", auditRouter);
  app.use("/api/credentials", credentialsRouter);
  app.use("/api/discovery", discoveryRouter);
  app.use("/api/servers", serversRouter);
  app.use("/api/assets", assetsRouter);
  app.use("/api/infrastructure", infrastructureRouter);
  app.use("/api/docker", dockerRouter);
  app.use("/api/websites", websitesRouter);
  app.use("/api/monitoring", monitoringRouter);
  app.use("/api/alerts", alertsRouter);
  app.use("/api/alert-rules", alertRulesRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/automation", automationRouter);
  app.use("/api/reports", reportsRouter);

  // 404 Route
  app.use((req, res) => {
    res.status(404).json({
      status: "error",
      message: `Route ${req.method} ${req.originalUrl} not found`,
    });
  });

  // Centralized Error Handling
  app.use(errorHandler);

  return app;
};
