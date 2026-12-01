import { z } from "zod";

export const createRoleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Role name must be at least 2 characters")
    .max(50)
    .regex(/^[A-Z0-9_]+$/, "Role name must be uppercase alphanumeric with underscores"),
  description: z.string().trim().max(255).optional(),
  permissions: z.array(z.string().trim().min(1)).default([]),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  description: z.string().trim().max(255).optional(),
  permissions: z.array(z.string().trim().min(1)).optional(),
});

export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
