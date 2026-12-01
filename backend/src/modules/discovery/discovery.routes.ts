import { Router } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  createDiscoveryJobHandler,
  getDiscoveryJobStatusHandler,
} from "./discovery.controller.js";

export const discoveryRouter = Router();

discoveryRouter.use(requireAuth, requireCsrf);

discoveryRouter.post(
  "/jobs",
  requirePermission(PERMISSIONS.DISCOVERY_RUN),
  createDiscoveryJobHandler
);
discoveryRouter.get(
  "/jobs/:jobId",
  requirePermission(PERMISSIONS.DISCOVERY_READ),
  getDiscoveryJobStatusHandler
);
