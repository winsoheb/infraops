import { Router } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  createUserHandler,
  deleteUserHandler,
  getUserByIdHandler,
  listUsersHandler,
  updateUserHandler,
  updateUserRoleHandler,
  updateUserStatusHandler,
} from "./users.controller.js";

export const usersRouter = Router();

usersRouter.use(requireAuth, requireCsrf);

usersRouter.get("/", requirePermission(PERMISSIONS.USERS_READ), listUsersHandler);
usersRouter.post("/", requirePermission(PERMISSIONS.USERS_MANAGE), createUserHandler);
usersRouter.get("/:id", requirePermission(PERMISSIONS.USERS_READ), getUserByIdHandler);
usersRouter.patch("/:id", requirePermission(PERMISSIONS.USERS_MANAGE), updateUserHandler);
usersRouter.delete("/:id", requirePermission(PERMISSIONS.USERS_MANAGE), deleteUserHandler);
usersRouter.patch(
  "/:id/status",
  requirePermission(PERMISSIONS.USERS_MANAGE),
  updateUserStatusHandler
);
usersRouter.patch(
  "/:id/role",
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  updateUserRoleHandler
);
