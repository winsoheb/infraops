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
  createAsset,
  createAssetGroup,
  deleteAsset,
  deleteAssetGroup,
  listAssetGroups,
  listAssets,
  updateAsset,
} from "./assets.service.js";

const uuidParamSchema = z.object({ id: z.string().uuid() });
const assetTypeSchema = z.enum([
  "SERVER",
  "CLOUD_INSTANCE",
  "PROXMOX_VM",
  "DESKTOP",
  "DOCKER_CONTAINER",
  "WEBSITE",
]);
const assetStatusSchema = z.enum([
  "ONLINE",
  "OFFLINE",
  "DEGRADED",
  "MAINTENANCE",
  "UNKNOWN",
]);

const listQuerySchema = z.object({
  type: assetTypeSchema.optional(),
  status: assetStatusSchema.optional(),
  groupId: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
});

const createAssetSchema = z.object({
  name: z.string().trim().min(2).max(255),
  type: assetTypeSchema,
  status: assetStatusSchema.default("UNKNOWN"),
  ipAddress: z.string().trim().max(45).nullable().optional(),
  macAddress: z.string().trim().max(17).nullable().optional(),
  location: z.string().trim().max(100).nullable().optional(),
  tags: z.array(z.string().trim().max(50)).optional(),
  groupIds: z.array(z.string().uuid()).optional(),
});

const updateAssetSchema = createAssetSchema.partial().omit({ type: true });

const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(255).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

function actorCtx(req: Request) {
  const ctx = extractRequestContext(req);
  return {
    userId: req.user!.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  };
}

export const assetsRouter = Router();
assetsRouter.use(requireAuth, requireCsrf);

assetsRouter.get(
  "/groups",
  requirePermission(PERMISSIONS.ASSETS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listAssetGroups();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.post(
  "/groups",
  requirePermission(PERMISSIONS.ASSETS_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createGroupSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ status: "error", message: "Invalid asset group payload" });
        return;
      }
      const data = await createAssetGroup(parsed.data, actorCtx(req));
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.delete(
  "/groups/:id",
  requirePermission(PERMISSIONS.ASSETS_DELETE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid group ID" });
        return;
      }
      const data = await deleteAssetGroup(params.data.id, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.get(
  "/",
  requirePermission(PERMISSIONS.ASSETS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ status: "error", message: "Invalid asset query" });
        return;
      }
      const data = await listAssets(parsed.data);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.post(
  "/",
  requirePermission(PERMISSIONS.ASSETS_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createAssetSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          status: "error",
          message: "Invalid asset payload",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      const data = await createAsset(parsed.data, actorCtx(req));
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.patch(
  "/:id",
  requirePermission(PERMISSIONS.ASSETS_WRITE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      const body = updateAssetSchema.safeParse(req.body ?? {});
      if (!params.success || !body.success) {
        res.status(400).json({ status: "error", message: "Invalid asset update" });
        return;
      }
      const data = await updateAsset(params.data.id, body.data, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

assetsRouter.delete(
  "/:id",
  requirePermission(PERMISSIONS.ASSETS_DELETE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = uuidParamSchema.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ status: "error", message: "Invalid asset ID" });
        return;
      }
      const data = await deleteAsset(params.data.id, actorCtx(req));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
