import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { extractRequestContext } from "../audit/audit.service.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  approveAutomationRun,
  listAutomationRuns,
  listRunbooks,
  rejectAutomationRun,
  requestAutomationRun,
} from "./automation.service.js";

const uuidParamSchema = z.object({ id: z.string().uuid() });

const requestRunSchema = z.object({
  runbookId: z.string().uuid(),
  serverId: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

const rejectRunSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

function actorCtx(req: Request) {
  const ctx = extractRequestContext(req);
  return {
    userId: req.user!.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  };
}

export const automationRouter = Router();
automationRouter.use(requireAuth, requireCsrf);

automationRouter.get(
  "/runbooks",
  requirePermission(PERMISSIONS.AUTOMATION_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listRunbooks();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

automationRouter.get(
  "/runs",
  requirePermission(PERMISSIONS.AUTOMATION_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listAutomationRuns();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

automationRouter.post(
  "/runs",
  requirePermission(PERMISSIONS.AUTOMATION_REQUEST),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = requestRunSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid runbook request payload",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      const data = await requestAutomationRun(parsed.data, actorCtx(req));
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

automationRouter.post(
  "/runs/:id/approve",
  requirePermission(PERMISSIONS.AUTOMATION_APPROVE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid run ID" });
        return;
      }
      const data = await approveAutomationRun(params.data.id, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

automationRouter.post(
  "/runs/:id/reject",
  requirePermission(PERMISSIONS.AUTOMATION_APPROVE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = rejectRunSchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Rejection reason is required" });
        return;
      }
      const data = await rejectAutomationRun(
        params.data.id,
        body.data.reason,
        actorCtx(req)
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
