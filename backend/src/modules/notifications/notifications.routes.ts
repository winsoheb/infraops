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
  createChannel,
  createRoutingRule,
  deleteChannel,
  deleteRoutingRule,
  listChannels,
  listDeliveries,
  listRoutingRules,
  updateChannel,
  updateRoutingRule,
} from "./notifications.service.js";

const uuidParamSchema = z.object({ id: z.string().uuid() });

const smtpConfigSchema = z.object({
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  username: z.string().trim().max(255).optional(),
  password: z.string().max(500).optional(),
  from: z.string().trim().email(),
  to: z.array(z.string().trim().email()).min(1).max(20),
});

const webhookConfigSchema = z.object({
  webhookUrl: z.string().trim().url(),
  signingSecret: z.string().max(500).optional(),
  headers: z.record(z.string()).optional(),
});

const createChannelSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(["EMAIL_SMTP", "WEBHOOK", "SLACK", "DISCORD"]),
  isEnabled: z.boolean().default(true),
  smtp: smtpConfigSchema.optional(),
  webhook: webhookConfigSchema.optional(),
});

const updateChannelSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isEnabled: z.boolean().optional(),
  smtp: smtpConfigSchema.partial().optional(),
  webhook: webhookConfigSchema.partial().optional(),
});

const createRoutingRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  channelId: z.string().uuid(),
  isEnabled: z.boolean().default(true),
  minSeverity: z.enum(["INFO", "WARNING", "CRITICAL"]).default("WARNING"),
  categories: z.array(z.string().trim().min(1).max(50)).default([]),
  notifyOnOpen: z.boolean().default(true),
  notifyOnResolved: z.boolean().default(true),
  escalationDelaySec: z.number().int().min(0).max(86400).default(0),
  cooldownSec: z.number().int().min(0).max(86400).default(300),
});

const updateRoutingRuleSchema = createRoutingRuleSchema.partial();

function actorCtx(req: Request) {
  const ctx = extractRequestContext(req);
  return {
    userId: req.user!.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  };
}

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth, requireCsrf);

notificationsRouter.get(
  "/channels",
  requirePermission(PERMISSIONS.NOTIFICATIONS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listChannels();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post(
  "/channels",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createChannelSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid notification channel payload",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      const data = await createChannel(parsed.data, actorCtx(req));
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.patch(
  "/channels/:id",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = updateChannelSchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid channel update payload" });
        return;
      }
      const data = await updateChannel(params.data.id, body.data, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.delete(
  "/channels/:id",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid channel ID" });
        return;
      }
      const data = await deleteChannel(params.data.id, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.get(
  "/routing-rules",
  requirePermission(PERMISSIONS.NOTIFICATIONS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listRoutingRules();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post(
  "/routing-rules",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createRoutingRuleSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid routing rule payload",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      const data = await createRoutingRule(parsed.data, actorCtx(req));
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.patch(
  "/routing-rules/:id",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = updateRoutingRuleSchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid routing rule update" });
        return;
      }
      const data = await updateRoutingRule(params.data.id, body.data, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.delete(
  "/routing-rules/:id",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid routing rule ID" });
        return;
      }
      const data = await deleteRoutingRule(params.data.id, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.get(
  "/deliveries",
  requirePermission(PERMISSIONS.NOTIFICATIONS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = Number(req.query.limit ?? 50);
      const data = await listDeliveries(Number.isFinite(limit) ? limit : 50);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
