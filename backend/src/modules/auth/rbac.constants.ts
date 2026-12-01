import bcrypt from "bcryptjs";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";

export const ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  INFRA_ADMIN: "INFRA_ADMIN",
  OPERATOR: "OPERATOR",
  VIEWER: "VIEWER",
} as const;

export type RoleName = (typeof ROLES)[keyof typeof ROLES];

export const PERMISSIONS = {
  USERS_READ: "users:read",
  USERS_MANAGE: "users:manage",
  ROLES_MANAGE: "roles:manage",
  ASSETS_READ: "assets:read",
  ASSETS_WRITE: "assets:write",
  ASSETS_DELETE: "assets:delete",
  SERVERS_READ: "servers:read",
  SERVERS_WRITE: "servers:write",
  SERVERS_DELETE: "servers:delete",
  DISCOVERY_READ: "discovery:read",
  DISCOVERY_RUN: "discovery:run",
  DISCOVERY_APPROVE: "discovery:approve",
  MONITORING_READ: "monitoring:read",
  ALERTS_READ: "alerts:read",
  ALERTS_ACKNOWLEDGE: "alerts:acknowledge",
  ALERTS_ASSIGN: "alerts:assign",
  ALERTS_RESOLVE: "alerts:resolve",
  ALERTS_RULES_MANAGE: "alerts:rules:manage",
  ALERTS_MANAGE: "alerts:manage",
  NOTIFICATIONS_READ: "notifications:read",
  NOTIFICATIONS_MANAGE: "notifications:manage",
  DOCKER_READ: "docker:read",
  DOCKER_MANAGE: "docker:manage",
  WEBSITES_READ: "websites:read",
  WEBSITES_MANAGE: "websites:manage",
  REPORTS_READ: "reports:read",
  AUTOMATION_READ: "automation:read",
  AUTOMATION_REQUEST: "automation:request",
  AUTOMATION_APPROVE: "automation:approve",
  AUDIT_READ: "audit:read",
} as const;

export type PermissionName = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const ROLE_PERMISSION_MATRIX: Record<RoleName, PermissionName[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  INFRA_ADMIN: [
    PERMISSIONS.ASSETS_READ,
    PERMISSIONS.ASSETS_WRITE,
    PERMISSIONS.ASSETS_DELETE,
    PERMISSIONS.SERVERS_READ,
    PERMISSIONS.SERVERS_WRITE,
    PERMISSIONS.SERVERS_DELETE,
    PERMISSIONS.DISCOVERY_READ,
    PERMISSIONS.DISCOVERY_RUN,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.ALERTS_ACKNOWLEDGE,
    PERMISSIONS.ALERTS_ASSIGN,
    PERMISSIONS.ALERTS_RESOLVE,
    PERMISSIONS.ALERTS_RULES_MANAGE,
    PERMISSIONS.ALERTS_MANAGE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_MANAGE,
    PERMISSIONS.DOCKER_READ,
    PERMISSIONS.DOCKER_MANAGE,
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.WEBSITES_MANAGE,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.AUTOMATION_READ,
    PERMISSIONS.AUTOMATION_REQUEST,
    PERMISSIONS.AUDIT_READ,
  ],
  OPERATOR: [
    PERMISSIONS.ASSETS_READ,
    PERMISSIONS.SERVERS_READ,
    PERMISSIONS.DISCOVERY_READ,
    PERMISSIONS.DISCOVERY_RUN,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.ALERTS_ACKNOWLEDGE,
    PERMISSIONS.ALERTS_ASSIGN,
    PERMISSIONS.ALERTS_RESOLVE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.DOCKER_READ,
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.AUTOMATION_READ,
    PERMISSIONS.AUTOMATION_REQUEST,
  ],
  VIEWER: [
    PERMISSIONS.ASSETS_READ,
    PERMISSIONS.SERVERS_READ,
    PERMISSIONS.DISCOVERY_READ,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.ALERTS_READ,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.DOCKER_READ,
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.REPORTS_READ,
  ],
};

const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  SUPER_ADMIN: "Full application access, user/role management, and automation approval",
  INFRA_ADMIN: "Manage assets and servers, run discovery, view monitoring, manage alerts",
  OPERATOR: "View infrastructure, run approved discovery jobs, acknowledge alerts",
  VIEWER: "Read-only access to dashboards, reports, and inventory",
};

/**
 * Idempotently seeds roles, permissions, role-permission mappings,
 * and an initial SUPER_ADMIN user if no users exist yet.
 */
export async function ensureRbacSeeded(): Promise<void> {
  const permissionRecords = new Map<string, string>();

  for (const permName of ALL_PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { name: permName },
      create: { name: permName, description: permName },
      update: {},
    });
    permissionRecords.set(permName, perm.id);
  }

  let superAdminRoleId: string | null = null;

  for (const roleName of Object.values(ROLES)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      create: {
        name: roleName,
        description: ROLE_DESCRIPTIONS[roleName],
      },
      update: {
        description: ROLE_DESCRIPTIONS[roleName],
      },
    });

    if (roleName === ROLES.SUPER_ADMIN) {
      superAdminRoleId = role.id;
    }

    const allowedPermissionIds: string[] = [];
    for (const permName of ROLE_PERMISSION_MATRIX[roleName]) {
      const permissionId = permissionRecords.get(permName);
      if (!permissionId) continue;
      allowedPermissionIds.push(permissionId);

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId,
          },
        },
        create: {
          roleId: role.id,
          permissionId,
        },
        update: {},
      });
    }

    await prisma.rolePermission.deleteMany({
      where: {
        roleId: role.id,
        permissionId: { notIn: allowedPermissionIds },
      },
    });
  }

  const userCount = await prisma.user.count();
  if (userCount === 0 && superAdminRoleId) {
    const initialEmail = process.env.ADMIN_EMAIL || "admin@infraops.local";
    const initialPassword = process.env.ADMIN_PASSWORD || "InfraOps@2026!";
    const passwordHash = await bcrypt.hash(initialPassword, 12);

    await prisma.user.create({
      data: {
        email: initialEmail.toLowerCase(),
        passwordHash,
        firstName: "System",
        lastName: "Admin",
        isActive: true,
        roleId: superAdminRoleId,
      },
    });

    logger.info("Seeded initial SUPER_ADMIN account", { email: initialEmail });
  }
}
