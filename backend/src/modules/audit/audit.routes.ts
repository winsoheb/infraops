import { Router, type NextFunction, type Request, type Response } from "express";
import {
  requireAuth,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import { listAuditLogs } from "./audit.service.js";

export const auditRouter = Router();

auditRouter.use(requireAuth);

auditRouter.get(
  "/",
  requirePermission(PERMISSIONS.AUDIT_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limitRaw = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : 100;
      const logs = await listAuditLogs(Number.isFinite(limitRaw) ? limitRaw : 100);
      res.status(200).json({ success: true, data: logs });
    } catch (err) {
      next(err);
    }
  }
);
