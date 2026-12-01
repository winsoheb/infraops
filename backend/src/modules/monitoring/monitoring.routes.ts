import { Router, type NextFunction, type Request, type Response } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  getDockerMetricsHistory,
  getMonitoringOverview,
  getNetworkMetricsHistory,
  getServerMetricsHistory,
  getStorageMetricsHistory,
  getWebsiteMetricsHistory,
} from "./monitoring.service.js";

export const monitoringRouter = Router();

monitoringRouter.use(requireAuth, requireCsrf, requirePermission(PERMISSIONS.MONITORING_READ));

monitoringRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getMonitoringOverview();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/overview", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getMonitoringOverview();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/servers", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const range = typeof req.query.range === "string" ? req.query.range : undefined;
    const serverId = typeof req.query.serverId === "string" ? req.query.serverId : undefined;
    const data = await getServerMetricsHistory({ range, serverId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/storage", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const range = typeof req.query.range === "string" ? req.query.range : undefined;
    const serverId = typeof req.query.serverId === "string" ? req.query.serverId : undefined;
    const data = await getStorageMetricsHistory({ range, serverId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/network", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const range = typeof req.query.range === "string" ? req.query.range : undefined;
    const serverId = typeof req.query.serverId === "string" ? req.query.serverId : undefined;
    const data = await getNetworkMetricsHistory({ range, serverId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/docker", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const range = typeof req.query.range === "string" ? req.query.range : undefined;
    const serverId = typeof req.query.serverId === "string" ? req.query.serverId : undefined;
    const data = await getDockerMetricsHistory({ range, serverId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

monitoringRouter.get("/websites", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const range = typeof req.query.range === "string" ? req.query.range : undefined;
    const websiteId = typeof req.query.websiteId === "string" ? req.query.websiteId : undefined;
    const data = await getWebsiteMetricsHistory({ range, websiteId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
