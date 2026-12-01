import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { extractRequestContext } from "../audit/audit.service.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import { exportReportData, getReportsSummary } from "./reports.service.js";

const summaryQuerySchema = z.object({
  range: z.enum(["24h", "7d", "30d"]).default("7d"),
});

const exportQuerySchema = z.object({
  type: z.enum(["servers", "websites", "alerts", "audit"]).default("servers"),
  range: z.enum(["24h", "7d", "30d"]).default("7d"),
  format: z.enum(["csv", "json"]).default("csv"),
});

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireCsrf);

reportsRouter.get(
  "/",
  requirePermission(PERMISSIONS.REPORTS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getReportsSummary("7d");
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  "/summary",
  requirePermission(PERMISSIONS.REPORTS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = summaryQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ status: "error", message: "Invalid report range" });
        return;
      }
      const data = await getReportsSummary(parsed.data.range);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  "/export",
  requirePermission(PERMISSIONS.REPORTS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = exportQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ status: "error", message: "Invalid export parameters" });
        return;
      }
      const ctx = extractRequestContext(req);
      const result = await exportReportData(
        parsed.data.type,
        parsed.data.range,
        parsed.data.format,
        {
          userId: req.user!.id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        }
      );

      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.status(200).send(result.body);
    } catch (err) {
      next(err);
    }
  }
);
