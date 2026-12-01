import type { NextFunction, Request, Response } from "express";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  extractRequestContext,
  recordAuditLog,
} from "../audit/audit.service.js";
import {
  createRole,
  deleteRole,
  listPermissions,
  listRoles,
  updateRole,
} from "./roles.service.js";
import { createRoleSchema, updateRoleSchema } from "./roles.types.js";

function extractIdParam(rawId: string | string[] | undefined): string {
  return typeof rawId === "string" ? rawId.trim() : "";
}

export async function listRolesHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const roles = await listRoles();
    res.status(200).json({ success: true, data: roles });
  } catch (err) {
    next(err);
  }
}

export async function createRoleHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = createRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid role creation payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const role = await createRole(parsed.data);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "ROLE_CREATED",
      resourceType: "Role",
      resourceId: role.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { name: role.name, permissions: role.permissions },
    });

    res.status(201).json({
      success: true,
      message: "Role created successfully",
      data: role,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateRoleHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    const parsed = updateRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: AppError = new Error("Invalid role update payload");
      err.statusCode = 400;
      err.details = parsed.error.flatten().fieldErrors;
      next(err);
      return;
    }

    const role = await updateRole(id, parsed.data);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "ROLE_UPDATED",
      resourceType: "Role",
      resourceId: role.id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      details: { name: role.name, permissions: role.permissions },
    });

    res.status(200).json({
      success: true,
      message: "Role updated successfully",
      data: role,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteRoleHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = extractIdParam(req.params.id);
    await deleteRole(id);
    const ctx = extractRequestContext(req);
    await recordAuditLog({
      userId: req.user?.id,
      action: "ROLE_DELETED",
      resourceType: "Role",
      resourceId: id,
      success: true,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    res.status(200).json({
      success: true,
      message: "Role deleted successfully",
    });
  } catch (err) {
    next(err);
  }
}

export async function listPermissionsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const permissions = await listPermissions();
    res.status(200).json({ success: true, data: permissions });
  } catch (err) {
    next(err);
  }
}
