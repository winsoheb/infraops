import { Router } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  createRoleHandler,
  deleteRoleHandler,
  listRolesHandler,
  updateRoleHandler,
} from "./roles.controller.js";

export const rolesRouter = Router();

rolesRouter.use(requireAuth, requireCsrf);

rolesRouter.get("/", requirePermission(PERMISSIONS.USERS_READ), listRolesHandler);
rolesRouter.post("/", requirePermission(PERMISSIONS.ROLES_MANAGE), createRoleHandler);
rolesRouter.patch("/:id", requirePermission(PERMISSIONS.ROLES_MANAGE), updateRoleHandler);
rolesRouter.delete("/:id", requirePermission(PERMISSIONS.ROLES_MANAGE), deleteRoleHandler);
