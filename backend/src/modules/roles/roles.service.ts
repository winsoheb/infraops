import { prisma } from "../../lib/prisma.js";
import type { AppError } from "../../middleware/errorHandler.js";
import { ROLES } from "../auth/rbac.constants.js";
import type { CreateRoleInput, UpdateRoleInput } from "./roles.types.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SYSTEM_ROLE_NAMES = new Set<string>(Object.values(ROLES));

function createHttpError(message: string, statusCode: number): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function listRoles() {
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: {
      permissions: {
        include: {
          permission: {
            select: { id: true, name: true, description: true },
          },
        },
      },
      _count: {
        select: { users: true },
      },
    },
  });

  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    isSystem: SYSTEM_ROLE_NAMES.has(r.name),
    usersCount: r._count.users,
    permissions: r.permissions.map((rp) => rp.permission.name).sort(),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
}

export async function listPermissions() {
  return prisma.permission.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      createdAt: true,
    },
  });
}

async function resolvePermissionIds(permissionNames: string[]): Promise<string[]> {
  if (permissionNames.length === 0) return [];
  const uniqueNames = Array.from(new Set(permissionNames));
  const perms = await prisma.permission.findMany({
    where: { name: { in: uniqueNames } },
    select: { id: true, name: true },
  });

  if (perms.length !== uniqueNames.length) {
    const found = new Set(perms.map((p) => p.name));
    const missing = uniqueNames.filter((n) => !found.has(n));
    throw createHttpError(`Unknown permission(s): ${missing.join(", ")}`, 400);
  }

  return perms.map((p) => p.id);
}

export async function createRole(input: CreateRoleInput) {
  const existing = await prisma.role.findUnique({
    where: { name: input.name },
    select: { id: true },
  });
  if (existing) {
    throw createHttpError(`Role '${input.name}' already exists`, 409);
  }

  const permissionIds = await resolvePermissionIds(input.permissions);

  const created = await prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        name: input.name,
        description: input.description ?? null,
      },
    });

    if (permissionIds.length > 0) {
      await tx.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({
          roleId: role.id,
          permissionId,
        })),
      });
    }

    return role;
  });

  const all = await listRoles();
  return all.find((r) => r.id === created.id)!;
}

export async function updateRole(roleId: string, input: UpdateRoleInput) {
  if (!UUID_REGEX.test(roleId)) {
    throw createHttpError("Invalid role ID", 400);
  }

  const existing = await prisma.role.findUnique({
    where: { id: roleId },
    select: { id: true, name: true },
  });
  if (!existing) {
    throw createHttpError("Role not found", 404);
  }

  if (existing.name === ROLES.SUPER_ADMIN && input.permissions !== undefined) {
    throw createHttpError("Cannot restrict SUPER_ADMIN permissions", 400);
  }

  const permissionIds =
    input.permissions !== undefined
      ? await resolvePermissionIds(input.permissions)
      : null;

  await prisma.$transaction(async (tx) => {
    if (input.description !== undefined) {
      await tx.role.update({
        where: { id: roleId },
        data: { description: input.description },
      });
    }

    if (permissionIds !== null) {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({
            roleId,
            permissionId,
          })),
        });
      }
    }
  });

  const all = await listRoles();
  return all.find((r) => r.id === roleId)!;
}

export async function deleteRole(roleId: string): Promise<void> {
  if (!UUID_REGEX.test(roleId)) {
    throw createHttpError("Invalid role ID", 400);
  }

  const existing = await prisma.role.findUnique({
    where: { id: roleId },
    include: { _count: { select: { users: true } } },
  });
  if (!existing) {
    throw createHttpError("Role not found", 404);
  }

  if (SYSTEM_ROLE_NAMES.has(existing.name)) {
    throw createHttpError(`Built-in system role '${existing.name}' cannot be deleted`, 400);
  }

  if (existing._count.users > 0) {
    throw createHttpError(
      `Role '${existing.name}' is currently assigned to ${existing._count.users} user(s) and cannot be deleted`,
      400
    );
  }

  await prisma.role.delete({ where: { id: roleId } });
}
