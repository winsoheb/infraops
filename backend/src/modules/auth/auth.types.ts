import { z } from "zod";

export const ACCESS_TOKEN_COOKIE = "infraops_access_token";
export const CSRF_TOKEN_COOKIE = "infraops_csrf_token";
export const CSRF_HEADER_NAME = "x-csrf-token";

export const loginSchema = z.object({
  email: z
    .string({ required_error: "Email is required" })
    .trim()
    .email("Must be a valid email address")
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ required_error: "Password is required" })
    .min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export interface JwtAccessPayload {
  sub: string;
  sid: string;
  role: string;
  isDemo?: boolean;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  id: string;
  sid: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  isDemo?: boolean;
  role: string;
  permissions: string[];
  lastLoginAt: Date | null;
  createdAt: Date;
}
