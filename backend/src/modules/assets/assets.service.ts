import type { AssetStatus, AssetType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { recordAuditLog } from "../audit/audit.service.js";

function createHttpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export interface ActorCtx {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export async function listAssets(filter: {
  type?: AssetType;
  status?: AssetStatus;
  groupId?: string;
  search?: string;
}) {
  const where: Prisma.AssetWhereInput = {};
  if (filter.type) where.type = filter.type;
  if (filter.status) where.status = filter.status;
  if (filter.groupId) {
    where.groupMembers = { some: { groupId: filter.groupId } };
  }
  if (filter.search) {
    const q = filter.search.trim();
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { ipAddress: { contains: q, mode: "insensitive" } },
        { macAddress: { contains: q, mode: "insensitive" } },
        { location: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  return prisma.asset.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      server: { select: { id: true, hostname: true, availabilityState: true } },
      groupMembers: {
        include: {
          group: { select: { id: true, name: true, color: true } },
        },
      },
    },
  });
}

export async function createAsset(
  input: {
    name: string;
    type: AssetType;
    status: AssetStatus;
    ipAddress?: string | null;
    macAddress?: string | null;
    location?: string | null;
    tags?: string[];
    groupIds?: string[];
  },
  ctx: ActorCtx
) {
  const { groupIds, ...data } = input;

  const created = await prisma.asset.create({
    data: {
      ...data,
      tags: data.tags ?? [],
      ...(groupIds && groupIds.length > 0
        ? {
            groupMembers: {
              create: groupIds.map((groupId) => ({ groupId })),
            },
          }
        : {}),
    },
    include: {
      groupMembers: {
        include: { group: { select: { id: true, name: true, color: true } } },
      },
    },
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ASSET_CREATED",
    resourceType: "Asset",
    resourceId: created.id,
    assetId: created.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: created.name, type: created.type, status: created.status },
  });

  return created;
}

export async function updateAsset(
  id: string,
  input: {
    name?: string;
    status?: AssetStatus;
    ipAddress?: string | null;
    macAddress?: string | null;
    location?: string | null;
    tags?: string[];
    groupIds?: string[];
  },
  ctx: ActorCtx
) {
  const existing = await prisma.asset.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Asset not found");

  const { groupIds, ...rest } = input;

  const updated = await prisma.$transaction(async (tx) => {
    if (groupIds !== undefined) {
      await tx.assetGroupMember.deleteMany({ where: { assetId: id } });
      if (groupIds.length > 0) {
        await tx.assetGroupMember.createMany({
          data: groupIds.map((groupId) => ({ assetId: id, groupId })),
        });
      }
    }
    return tx.asset.update({
      where: { id },
      data: rest,
      include: {
        groupMembers: {
          include: { group: { select: { id: true, name: true, color: true } } },
        },
      },
    });
  });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ASSET_UPDATED",
    resourceType: "Asset",
    resourceId: id,
    assetId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { changes: input },
  });

  return updated;
}

export async function deleteAsset(id: string, ctx: ActorCtx) {
  const existing = await prisma.asset.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Asset not found");

  await prisma.asset.delete({ where: { id } });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ASSET_DELETED",
    resourceType: "Asset",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: existing.name, type: existing.type },
  });

  return { deleted: true, id };
}

export async function listAssetGroups() {
  return prisma.assetGroup.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { members: true } },
    },
  });
}

export async function createAssetGroup(
  input: { name: string; description?: string; color?: string },
  ctx: ActorCtx
) {
  const existing = await prisma.assetGroup.findUnique({ where: { name: input.name } });
  if (existing) {
    throw createHttpError(409, `Asset group '${input.name}' already exists`);
  }

  const group = await prisma.assetGroup.create({ data: input });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ASSET_GROUP_CREATED",
    resourceType: "AssetGroup",
    resourceId: group.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: group.name },
  });

  return group;
}

export async function deleteAssetGroup(id: string, ctx: ActorCtx) {
  const existing = await prisma.assetGroup.findUnique({ where: { id } });
  if (!existing) throw createHttpError(404, "Asset group not found");

  await prisma.assetGroup.delete({ where: { id } });

  await recordAuditLog({
    userId: ctx.userId,
    action: "ASSET_GROUP_DELETED",
    resourceType: "AssetGroup",
    resourceId: id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    details: { name: existing.name },
  });

  return { deleted: true, id };
}
