import { Router } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  createServerHandler,
  deleteServerHandler,
  getServerByIdHandler,
  listServersHandler,
  triggerServerDiscoveryHandler,
} from "./servers.controller.js";

export const serversRouter = Router();

serversRouter.use(requireAuth, requireCsrf);

serversRouter.get("/", requirePermission(PERMISSIONS.SERVERS_READ), listServersHandler);
serversRouter.post("/", requirePermission(PERMISSIONS.SERVERS_WRITE), createServerHandler);
serversRouter.get("/:id", requirePermission(PERMISSIONS.SERVERS_READ), getServerByIdHandler);
serversRouter.post(
  "/:id/discover",
  requirePermission(PERMISSIONS.DISCOVERY_RUN),
  triggerServerDiscoveryHandler
);
serversRouter.delete(
  "/:id",
  requirePermission(PERMISSIONS.SERVERS_DELETE),
  deleteServerHandler
);
