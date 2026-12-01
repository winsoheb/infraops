import { z } from "zod";

export const generateSshKeySchema = z.object({
  name: z.string().trim().min(1, "Key name is required").max(100),
  username: z.string().trim().min(1).max(100).default("infraops"),
  assetGroupId: z.string().uuid().optional(),
  comment: z.string().trim().max(100).optional(),
});

export type GenerateSshKeyInput = z.infer<typeof generateSshKeySchema>;

export const rotateSshKeySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  comment: z.string().trim().max(100).optional(),
});

export type RotateSshKeyInput = z.infer<typeof rotateSshKeySchema>;

/**
 * Abstraction for production secret manager integration (e.g. HashiCorp Vault).
 */
export interface SecretManagerAdapter {
  readonly providerName: "database" | "vault";
  storeSecret(referenceKey: string, plaintext: string): Promise<string>;
}
