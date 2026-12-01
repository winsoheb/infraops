import { z } from "zod";
import { DISCOVERY_TYPES } from "../discovery/discovery.types.js";

export const SERVER_AUTH_MODES = [
  "MANAGED_KEY",
  "EXISTING_KEY",
  "PASSWORD",
] as const;

export const createServerSchema = z
  .object({
    name: z.string().trim().min(1, "name is required").max(255),
    hostname: z.string().trim().min(1, "hostname is required").max(255),
    ipAddress: z.string().trim().min(1, "ipAddress is required").max(45),
    location: z.string().trim().max(100).optional(),
    environment: z.string().trim().max(50).optional().default("production"),
    tags: z.array(z.string().trim().min(1)).optional().default([]),
    sshPort: z.coerce.number().int().min(1).max(65535).default(22),
    sshHostFingerprint: z.string().trim().max(128).optional(),
    sshHostKeyAlgorithm: z.string().trim().max(50).optional(),
    authMode: z.enum(SERVER_AUTH_MODES).default("MANAGED_KEY"),
    credentialId: z.string().uuid().optional(),
    generateNewKey: z.boolean().optional().default(false),
    sshUsername: z.string().trim().min(1).max(100).default("infraops"),
    credential: z
      .object({
        name: z.string().trim().min(1).max(100).optional(),
        authType: z.enum(["SSH_KEY", "PASSWORD", "CERTIFICATE"]).optional(),
        username: z.string().trim().min(1).max(100).optional(),
        secret: z.string().min(1).optional(),
        passphrase: z.string().optional(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.authMode === "MANAGED_KEY") {
      if (!data.credentialId && !data.generateNewKey) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Select an existing InfraOps Managed SSH Key or enable 'Generate New SSH Key'",
          path: ["credentialId"],
        });
      }
    } else if (data.authMode === "EXISTING_KEY") {
      if (!data.credentialId && !data.credential?.secret) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Select an existing SSH key or provide an SSH key in advanced mode",
          path: ["credential"],
        });
      }
    } else if (data.authMode === "PASSWORD") {
      if (!data.credential?.secret) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "SSH password is required when using Password authentication",
          path: ["credential"],
        });
      }
    }
  });

export type CreateServerInput = z.infer<typeof createServerSchema>;

export const triggerServerDiscoverySchema = z.object({
  discoveryType: z.enum(DISCOVERY_TYPES).default("FULL_INVENTORY"),
  requestedBy: z.string().trim().min(1).default("admin"),
});

export type TriggerServerDiscoveryInput = z.infer<typeof triggerServerDiscoverySchema>;
