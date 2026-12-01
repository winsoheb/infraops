import { Router } from "express";
import {
  requireAuth,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import { listPermissionsHandler } from "./roles.controller.js";

export const permissionsRouter = Router();

permissionsRouter.use(requireAuth);

permissionsRouter.get("/", requirePermission(PERMISSIONS.USERS_READ), listPermissionsHandler);
