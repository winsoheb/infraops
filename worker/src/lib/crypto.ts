import crypto from "node:crypto";
import { env } from "../config/env.js";

const ENCRYPTED_PREFIX = "enc:v1:";

function resolveSshMasterKey(): Buffer {
  const rawKey =
    env.SSH_CREDENTIALS_ENCRYPTION_KEY ?? env.CREDENTIALS_ENCRYPTION_KEY;

  if (!rawKey) {
    if (env.NODE_ENV === "production") {
      throw new Error(
        "SSH_CREDENTIALS_ENCRYPTION_KEY is required in production"
      );
    }
    const devSecret =
      env.JWT_SECRET ??
      "super_secret_jwt_dev_key_must_be_changed_in_production_32chars";
    return crypto
      .createHash("sha256")
      .update(`${devSecret}:ssh-dev-only`, "utf8")
      .digest();
  }

  return /^[0-9a-fA-F]{64}$/.test(rawKey)
    ? Buffer.from(rawKey, "hex")
    : crypto.createHash("sha256").update(rawKey, "utf8").digest();
}

/**
 * Decrypts a credential secret stored in PostgreSQL using AES-256-GCM.
 * Clears key and intermediate buffers after decryption.
 */
export function decryptCredentialSecret(storedValue: string): string {
  if (!storedValue) {
    throw new Error("Stored credential secret is empty");
  }

  if (!storedValue.startsWith(ENCRYPTED_PREFIX)) {
    if (env.NODE_ENV === "production") {
      throw new Error("Unencrypted credential secret is not permitted in production");
    }
    return storedValue;
  }

  const parts = storedValue.slice(ENCRYPTED_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted credential envelope format");
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  if (!ivHex || !authTagHex || !cipherHex) {
    throw new Error("Incomplete encrypted credential envelope");
  }

  const keyBuffer = resolveSshMasterKey();
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      keyBuffer,
      Buffer.from(ivHex, "hex")
    );
    decipher.setAuthTag(Buffer.from(authTagHex, "hex"));

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, "hex")),
      decipher.final(),
    ]);
    try {
      return decrypted.toString("utf8");
    } finally {
      decrypted.fill(0);
    }
  } finally {
    keyBuffer.fill(0);
  }
}
