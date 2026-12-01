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
  acknowledgeAlert,
  addAlertComment,
  assignAlert,
  createAlertRule,
  deleteAlertRule,
  getAlertById,
  getAlertsOverview,
  listAlertRules,
  listAlerts,
  resolveAlert,
  updateAlertRule,
} from "./alerts.service.js";

const uuidParamSchema = z.object({ id: z.string().uuid() });

const listAlertsQuerySchema = z.object({
  status: z
    .enum(["OPEN", "ACKNOWLEDGED", "RESOLVED", "SUPPRESSED", "ACTIVE"])
    .optional(),
  severity: z.enum(["INFO", "WARNING", "CRITICAL"]).optional(),
  category: z.string().trim().min(1).max(50).optional(),
  assetId: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const noteBodySchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

const assignBodySchema = z.object({
  assignedToId: z.string().uuid("Valid user ID is required"),
});

const commentBodySchema = z.object({
  body: z.string().trim().min(1, "Comment cannot be empty").max(2000),
});

const operatorSchema = z.enum(["GT", "GTE", "LT", "LTE", "EQ", "NEQ"]);
const severitySchema = z.enum(["INFO", "WARNING", "CRITICAL"]);

const createRuleBodySchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/, "Rule key must use lowercase letters, numbers, and hyphens"),
  name: z.string().trim().min(2).max(255),
  description: z.string().trim().max(1000).optional(),
  category: z.string().trim().min(2).max(50),
  metricKey: z.string().trim().min(2).max(100),
  operator: operatorSchema,
  threshold: z.number().finite().nullable().optional(),
  severity: severitySchema.default("WARNING"),
  evaluationWindowSec: z.number().int().min(30).max(86400).default(300),
  consecutiveFailures: z.number().int().min(1).max(20).default(1),
  staleAfterSec: z.number().int().min(60).max(604800).default(600),
  isEnabled: z.boolean().default(true),
  suppressUntil: z.string().datetime().nullable().optional(),
  maintenanceWindow: z.string().trim().max(255).nullable().optional(),
  targetAssetId: z.string().uuid().nullable().optional(),
});

const updateRuleBodySchema = z.object({
  name: z.string().trim().min(2).max(255).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  operator: operatorSchema.optional(),
  threshold: z.number().finite().nullable().optional(),
  severity: severitySchema.optional(),
  evaluationWindowSec: z.number().int().min(30).max(86400).optional(),
  consecutiveFailures: z.number().int().min(1).max(20).optional(),
  staleAfterSec: z.number().int().min(60).max(604800).optional(),
  isEnabled: z.boolean().optional(),
  suppressUntil: z.string().datetime().nullable().optional(),
  maintenanceWindow: z.string().trim().max(255).nullable().optional(),
  targetAssetId: z.string().uuid().nullable().optional(),
});

function buildActorContext(req: Request) {
  const ctx = extractRequestContext(req);
  return {
    userId: req.user!.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  };
}

export const alertsRouter = Router();
alertsRouter.use(requireAuth, requireCsrf);

alertsRouter.get(
  "/",
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listAlertsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid query parameters",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await listAlerts(parsed.data);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.get(
  "/overview",
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getAlertsOverview();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.get(
  "/:id",
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid alert ID" });
        return;
      }
      const data = await getAlertById(params.data.id);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.post(
  "/:id/acknowledge",
  requirePermission(PERMISSIONS.ALERTS_ACKNOWLEDGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = noteBodySchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid acknowledge request" });
        return;
      }
      const data = await acknowledgeAlert(
        params.data.id,
        buildActorContext(req),
        body.data.note
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.post(
  "/:id/assign",
  requirePermission(PERMISSIONS.ALERTS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = assignBodySchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid assignment request" });
        return;
      }
      const data = await assignAlert(
        params.data.id,
        body.data.assignedToId,
        buildActorContext(req)
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.post(
  "/:id/resolve",
  requirePermission(PERMISSIONS.ALERTS_RESOLVE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = noteBodySchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid resolve request" });
        return;
      }
      const data = await resolveAlert(
        params.data.id,
        buildActorContext(req),
        body.data.note
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertsRouter.post(
  "/:id/comments",
  requirePermission(PERMISSIONS.ALERTS_ACKNOWLEDGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = commentBodySchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid comment request" });
        return;
      }
      const data = await addAlertComment(
        params.data.id,
        body.data.body,
        buildActorContext(req)
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const alertRulesRouter = Router();
alertRulesRouter.use(requireAuth, requireCsrf);

alertRulesRouter.get(
  "/",
  requirePermission(PERMISSIONS.ALERTS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listAlertRules();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertRulesRouter.post(
  "/",
  requirePermission(PERMISSIONS.ALERTS_RULES_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createRuleBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid alert rule payload",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await createAlertRule(
        {
          ...parsed.data,
          suppressUntil: parsed.data.suppressUntil
            ? new Date(parsed.data.suppressUntil)
            : null,
        },
        buildActorContext(req)
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertRulesRouter.patch(
  "/:id",
  requirePermission(PERMISSIONS.ALERTS_RULES_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = updateRuleBodySchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid alert rule update payload",
        });
        return;
      }

      const { suppressUntil, ...rest } = body.data;
      const data = await updateAlertRule(
        params.data.id,
        {
          ...rest,
          ...(suppressUntil !== undefined
            ? { suppressUntil: suppressUntil ? new Date(suppressUntil) : null }
            : {}),
        },
        buildActorContext(req)
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

alertRulesRouter.delete(
  "/:id",
  requirePermission(PERMISSIONS.ALERTS_RULES_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid rule ID" });
        return;
      }

      const data = await deleteAlertRule(params.data.id, buildActorContext(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
