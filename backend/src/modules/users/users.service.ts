import { prisma } from "../../lib/prisma.js";
import type { AppError } from "../../middleware/errorHandler.js";
import {
  hashPassword,
  invalidateAllUserSessions,
} from "../auth/auth.service.js";
import { ROLES } from "../auth/rbac.constants.js";
import type { CreateUserInput, UpdateUserInput } from "./users.types.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createHttpError(message: string, statusCode: number): AppError {
  const err: AppError = new Error(message);
  err.statusCode = statusCode;
  return err;
}

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: {
    select: {
      id: true,
      name: true,
      description: true,
      permissions: {
        select: {
          permission: {
            select: { name: true },
          },
        },
      },
    },
  },
} as const;

function formatSafeUser(u: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  role: {
    id: string;
    name: string;
    description: string | null;
    permissions: Array<{ permission: { name: string } }>;
  };
}) {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    roleId: u.role.id,
    role: u.role.name,
    permissions: u.role.permissions.map((rp) => rp.permission.name),
  };
}

async function ensureNotLastActiveSuperAdmin(userId: string): Promise<void> {
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true, role: { select: { name: true } } },
  });
  if (!target) {
    throw createHttpError("User not found", 404);
  }

  if (target.isActive && target.role.name === ROLES.SUPER_ADMIN) {
    const activeSuperAdmins = await prisma.user.count({
      where: {
        isActive: true,
        role: { name: ROLES.SUPER_ADMIN },
      },
    });
    if (activeSuperAdmins <= 1) {
      throw createHttpError(
        "Cannot delete, deactivate, or demote the last active SUPER_ADMIN",
        400
      );
    }
  }
}

export async function listUsers(filters?: {
  search?: string;
  role?: string;
  isActive?: boolean;
}) {
  const where: Record<string, unknown> = {};

  if (filters?.isActive !== undefined) {
    where.isActive = filters.isActive;
  }
  if (filters?.role) {
    where.role = { name: filters.role };
  }
  if (filters?.search) {
    const q = filters.search.trim();
    if (q.length > 0) {
      where.OR = [
        { email: { contains: q, mode: "insensitive" } },
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  const users = await prisma.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    select: SAFE_USER_SELECT,
  });

  return users.map(formatSafeUser);
}

export async function getUserById(userId: string) {
  if (!UUID_REGEX.test(userId)) {
    throw createHttpError("Invalid user ID", 400);
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: SAFE_USER_SELECT,
  });
  if (!user) {
    throw createHttpError("User not found", 404);
  }
  return formatSafeUser(user);
}

export async function createUser(input: CreateUserInput) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    throw createHttpError("A user with this email already exists", 409);
  }

  const role = await prisma.role.findUnique({
    where: { name: input.role },
    select: { id: true, name: true },
  });
  if (!role) {
    throw createHttpError(`Role '${input.role}' not found`, 400);
  }

  const passwordHash = await hashPassword(input.password);

  const created = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      isActive: input.isActive,
      roleId: role.id,
    },
    select: SAFE_USER_SELECT,
  });

  return formatSafeUser(created);
}

export async function updateUser(
  userId: string,
  input: UpdateUserInput,
  actingUserId: string
) {
  if (!UUID_REGEX.test(userId)) {
    throw createHttpError("Invalid user ID", 400);
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      isActive: true,
      role: { select: { name: true } },
    },
  });
  if (!existing) {
    throw createHttpError("User not found", 404);
  }

  if (input.role !== undefined && input.role !== existing.role.name) {
    if (userId === actingUserId) {
      throw createHttpError("Users cannot modify or elevate their own role", 403);
    }
    if (existing.role.name === ROLES.SUPER_ADMIN) {
      await ensureNotLastActiveSuperAdmin(userId);
    }
  }

  if (input.isActive === false) {
    if (userId === actingUserId) {
      throw createHttpError("You cannot deactivate your own account", 400);
    }
    await ensureNotLastActiveSuperAdmin(userId);
  }

  let nextRoleId: string | undefined;
  if (input.role !== undefined) {
    const role = await prisma.role.findUnique({
      where: { name: input.role },
      select: { id: true },
    });
    if (!role) {
      throw createHttpError(`Role '${input.role}' not found`, 400);
    }
    nextRoleId = role.id;
  }

  if (input.email && input.email !== existing.email) {
    const dup = await prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (dup) {
      throw createHttpError("A user with this email already exists", 409);
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(nextRoleId !== undefined ? { roleId: nextRoleId } : {}),
    },
    select: SAFE_USER_SELECT,
  });

  if (input.isActive === false) {
    await invalidateAllUserSessions(userId);
  }

  return formatSafeUser(updated);
}

export async function updateUserStatus(
  userId: string,
  isActive: boolean,
  actingUserId: string
) {
  return updateUser(userId, { isActive }, actingUserId);
}

export async function updateUserRole(
  userId: string,
  roleName: string,
  actingUserId: string
) {
  const existing = await getUserById(userId);
  const updated = await updateUser(userId, { role: roleName }, actingUserId);
  return {
    previousRole: existing.role,
    user: updated,
  };
}

export async function deleteUser(userId: string, actingUserId: string): Promise<void> {
  if (!UUID_REGEX.test(userId)) {
    throw createHttpError("Invalid user ID", 400);
  }
  if (userId === actingUserId) {
    throw createHttpError("You cannot delete your own account", 400);
  }

  await ensureNotLastActiveSuperAdmin(userId);
  await invalidateAllUserSessions(userId);
  await prisma.user.delete({ where: { id: userId } });
}
