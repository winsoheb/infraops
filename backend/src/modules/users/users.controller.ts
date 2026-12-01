import type { NextFunction, Request, Response } from "express";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import { PERMISSIONS, ROLES } from "../auth/rbac.constants.js";
import {
  createUser,
  deleteUser,
  getUserById,
  listUsers,
  updateUser,
  updateUserRole,
  updateUserStatus,
} from "./users.service.js";
import {
  createUserSchema,
  updateUserRoleSchema,
  updateUserSchema,
  updateUserStatusSchema,
} from "./users.types.js";

function extractIdParam(rawId: string | string[] | undefined): string {
  return typeof rawId === "string" ? rawId.trim() : "";
}

export async function listUsersHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const role = typeof req.query.role === "string" && req.query.role ? req.query.role : undefined;
    const isActive =
      req.query.isActive === "true"
        ? true
        : req.query.isActive === "false"
        ? false
        : undefined;

    const users = await listUsers({ search, role, isActive });
    res.status(200).json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
}

export async function getUserByIdHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = extractIdParam(req.params.id);
    const user = await getUserById(userId);
    res.status(200).json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
}

export async function createUserHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid user creation payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const user = await createUser(parsed.data);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "USER_CREATED",
      resourceType: "User",
      resourceId: user.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { email: user.email, role: user.role },
    });

    res.status(201).json({
      success: true,
      message: "User created successfully",
      data: user,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateUserHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = extractIdParam(req.params.id);
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid user update payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    if (parsed.data.role !== undefined) {
      const canManageRoles =
        req.user?.role === ROLES.SUPER_ADMIN ||
        req.user?.permissions.includes(PERMISSIONS.ROLES_MANAGE);
      if (!canManageRoles) {
        res.status(403).json({
          status: "error",
          message: `Insufficient permissions: requires '${PERMISSIONS.ROLES_MANAGE}'`,
        });
        return;
      }
    }

    const user = await updateUser(userId, parsed.data, req.user?.id ?? "");
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "USER_UPDATED",
      resourceType: "User",
      resourceId: user.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { updatedFields: Object.keys(parsed.data) },
    });

    res.status(200).json({
      success: true,
      message: "User updated successfully",
      data: user,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateUserStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = extractIdParam(req.params.id);
    const parsed = updateUserStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid status update payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const user = await updateUserStatus(
      userId,
      parsed.data.isActive,
      req.user?.id ?? ""
    );

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "USER_STATUS_CHANGED",
      resourceType: "User",
      resourceId: user.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { isActive: user.isActive },
    });

    res.status(200).json({
      success: true,
      message: "User status updated",
      data: user,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateUserRoleHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = extractIdParam(req.params.id);
    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid role update payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const { previousRole, user } = await updateUserRole(
      userId,
      parsed.data.role,
      req.user?.id ?? ""
    );

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "USER_ROLE_CHANGED",
      resourceType: "User",
      resourceId: user.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { previousRole, newRole: user.role },
    });

    res.status(200).json({
      success: true,
      message: "User role updated",
      data: user,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteUserHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = extractIdParam(req.params.id);
    await deleteUser(userId, req.user?.id ?? "");

    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "USER_DELETED",
      resourceType: "User",
      resourceId: userId,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (err) {
    next(err);
  }
}
