import { Router, type NextFunction, type Request, type Response } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../middleware/auth.middleware.js";
import {
  PERMISSIONS,
  type PermissionName,
} from "../modules/auth/rbac.constants.js";
import { prisma } from "../lib/prisma.js";

function createProtectedModuleRouter(
  moduleName: string,
  readPermission: PermissionName,
  writePermission?: PermissionName
): Router {
  const router = Router();
  router.use(requireAuth, requireCsrf);

  router.get(
    "/",
    requirePermission(readPermission),
    (_req: Request, res: Response) => {
      res.status(200).json({
        success: true,
        module: moduleName,
        data: [],
      });
    }
  );

  if (writePermission) {
    router.post(
      "/",
      requirePermission(writePermission),
      (_req: Request, res: Response) => {
        res.status(501).json({
          status: "error",
          message: `${moduleName} write operations are not yet implemented`,
        });
      }
    );
  }

  return router;
}

export const assetsRouter = Router();
assetsRouter.use(requireAuth, requireCsrf);
assetsRouter.get(
  "/",
  requirePermission(PERMISSIONS.ASSETS_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const assets = await prisma.asset.findMany({
        orderBy: { createdAt: "desc" },
      });
      res.status(200).json({ success: true, data: assets });
    } catch (err) {
      next(err);
    }
  }
);

export const dockerRouter = Router();
dockerRouter.use(requireAuth, requireCsrf);
dockerRouter.get(
  "/",
  requirePermission(PERMISSIONS.DOCKER_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [hosts, containers] = await Promise.all([
        prisma.dockerHost.findMany({
          orderBy: { lastDiscoveredAt: "desc" },
          include: {
            server: {
              select: {
                id: true,
                hostname: true,
                asset: { select: { id: true, name: true, ipAddress: true } },
              },
            },
          },
        }),
        prisma.dockerContainer.findMany({
          orderBy: [{ state: "asc" }, { name: "asc" }],
          include: {
            server: {
              select: {
                id: true,
                hostname: true,
                asset: { select: { id: true, name: true, ipAddress: true } },
              },
            },
          },
        }),
      ]);

      res.status(200).json({
        success: true,
        data: { hosts, containers },
      });
    } catch (err) {
      next(err);
    }
  }
);

export const websitesRouter = Router();
websitesRouter.use(requireAuth, requireCsrf);
websitesRouter.get(
  "/",
  requirePermission(PERMISSIONS.WEBSITES_READ),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const websites = await prisma.website.findMany({
        orderBy: [{ domain: "asc" }, { port: "asc" }],
        include: {
          server: {
            select: {
              id: true,
              hostname: true,
              asset: { select: { id: true, name: true, ipAddress: true } },
            },
          },
        },
      });
      res.status(200).json({ success: true, data: websites });
    } catch (err) {
      next(err);
    }
  }
);

export const infrastructureRouter = Router();
infrastructureRouter.use(requireAuth, requireCsrf);

infrastructureRouter.get(
  "/software",
  requirePermission(PERMISSIONS.ASSETS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const serverId = typeof req.query.serverId === "string" ? req.query.serverId.trim() : undefined;
      const filterType = typeof req.query.type === "string" ? req.query.type : undefined;
      const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

      const where: Record<string, unknown> = {};
      if (serverId) where.serverId = serverId;
      if (filterType === "runtime") where.isRuntime = true;
      if (filterType === "security") where.isSecurityAgent = true;
      if (search) {
        where.name = { contains: search, mode: "insensitive" };
      }

      const software = await prisma.serverSoftware.findMany({
        where,
        orderBy: [{ isSecurityAgent: "desc" }, { isRuntime: "desc" }, { name: "asc" }],
        take: 500,
        include: {
          server: {
            select: {
              id: true,
              hostname: true,
              asset: { select: { id: true, name: true } },
            },
          },
        },
      });

      res.status(200).json({ success: true, data: software });
    } catch (err) {
      next(err);
    }
  }
);

infrastructureRouter.get(
  "/services",
  requirePermission(PERMISSIONS.ASSETS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const serverId = typeof req.query.serverId === "string" ? req.query.serverId.trim() : undefined;
      const failedOnly = req.query.failedOnly === "true";
      const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

      const where: Record<string, unknown> = {};
      if (serverId) where.serverId = serverId;
      if (failedOnly) where.isFailed = true;
      if (search) {
        where.name = { contains: search, mode: "insensitive" };
      }

      const services = await prisma.serverService.findMany({
        where,
        orderBy: [{ isFailed: "desc" }, { activeState: "asc" }, { name: "asc" }],
        take: 500,
        include: {
          server: {
            select: {
              id: true,
              hostname: true,
              asset: { select: { id: true, name: true } },
            },
          },
        },
      });

      res.status(200).json({ success: true, data: services });
    } catch (err) {
      next(err);
    }
  }
);

export const reportsRouter = createProtectedModuleRouter(
  "reports",
  PERMISSIONS.REPORTS_READ
);
