import { Router } from "express";
import {
  requireAuth,
  requireCsrf,
  requirePermission,
} from "../../middleware/auth.middleware.js";
import { PERMISSIONS } from "../auth/rbac.constants.js";
import {
  generateSshKeyHandler,
  listSshKeysHandler,
  revokeSshKeyHandler,
  rotateSshKeyHandler,
} from "./credentials.controller.js";

export const credentialsRouter = Router();

credentialsRouter.use(requireAuth, requireCsrf);

credentialsRouter.get(
  "/ssh-keys",
  requirePermission(PERMISSIONS.SERVERS_READ),
  listSshKeysHandler
);
credentialsRouter.post(
  "/ssh-keys/generate",
  requirePermission(PERMISSIONS.SERVERS_WRITE),
  generateSshKeyHandler
);
credentialsRouter.post(
  "/ssh-keys/:id/rotate",
  requirePermission(PERMISSIONS.SERVERS_WRITE),
  rotateSshKeyHandler
);
credentialsRouter.post(
  "/ssh-keys/:id/revoke",
  requirePermission(PERMISSIONS.SERVERS_DELETE),
  revokeSshKeyHandler
);
