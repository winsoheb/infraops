import crypto from "node:crypto";
import { env } from "../config/env.js";

const ENCRYPTED_PREFIX = "enc:v1:";

function resolveSshMasterKey(): Buffer | null {
  const rawKey =
    env.SSH_CREDENTIALS_ENCRYPTION_KEY ?? env.CREDENTIALS_ENCRYPTION_KEY;

  if (!rawKey) {
    if (env.NODE_ENV === "production") {
      throw new Error(
        "SSH_CREDENTIALS_ENCRYPTION_KEY is required in production"
      );
    }
    return null;
  }

  return /^[0-9a-fA-F]{64}$/.test(rawKey)
    ? Buffer.from(rawKey, "hex")
    : crypto.createHash("sha256").update(rawKey, "utf8").digest();
}

/**
 * Encrypts SSH credential material using AES-256-GCM with the dedicated SSH master key.
 */
export function encryptCredentialSecret(plaintext: string): string {
  const keyBuffer = resolveSshMasterKey();

  if (!keyBuffer) {
    // Non-production fallback when no master key is configured in .env
    const devFallbackKey = crypto
      .createHash("sha256")
      .update(`${env.JWT_SECRET}:ssh-dev-only`, "utf8")
      .digest();
    try {
      return encryptWithKey(plaintext, devFallbackKey);
    } finally {
      devFallbackKey.fill(0);
    }
  }

  try {
    return encryptWithKey(plaintext, keyBuffer);
  } finally {
    keyBuffer.fill(0);
  }
}

function encryptWithKey(plaintext: string, keyBuffer: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, iv);
  const plainBuf = Buffer.from(plaintext, "utf8");
  try {
    const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${ENCRYPTED_PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
  } finally {
    plainBuf.fill(0);
  }
}

function sshString(data: Buffer | string): Buffer {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function sshUint32(val: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(val, 0);
  return buf;
}

/**
 * Generates an Ed25519 SSH keypair in standard OpenSSH (`openssh-key-v1`) format.
 * Returns OpenSSH private key, OpenSSH public key, and SHA256 fingerprint.
 */
export function generateEd25519SshKeypair(comment = "infraops-managed"): {
  privateKeyPem: string;
  publicKey: string;
  fingerprint: string;
} {
  const { publicKey: pubKeyObj, privateKey: privKeyObj } =
    crypto.generateKeyPairSync("ed25519");

  const spkiDer = pubKeyObj.export({ type: "spki", format: "der" });
  const pkcs8Der = privKeyObj.export({ type: "pkcs8", format: "der" });

  const rawPubKey = spkiDer.subarray(spkiDer.length - 32);
  const rawSeed = pkcs8Der.subarray(pkcs8Der.length - 32);

  const pubWireBuf = Buffer.concat([sshString("ssh-ed25519"), sshString(rawPubKey)]);
  const openSshPublicKey = `ssh-ed25519 ${pubWireBuf.toString("base64")} ${comment}`;
  const fingerprint = `SHA256:${crypto
    .createHash("sha256")
    .update(pubWireBuf)
    .digest("base64")
    .replace(/=+$/, "")}`;

  const checkInt = crypto.randomBytes(4).readUInt32BE(0);
  const privPayloadNoPad = Buffer.concat([
    sshUint32(checkInt),
    sshUint32(checkInt),
    sshString("ssh-ed25519"),
    sshString(rawPubKey),
    sshString(Buffer.concat([rawSeed, rawPubKey])),
    sshString(comment),
  ]);

  const padLen = (8 - (privPayloadNoPad.length % 8)) % 8;
  const padding = Buffer.alloc(padLen);
  for (let i = 0; i < padLen; i++) {
    padding[i] = i + 1;
  }
  const privPayload = Buffer.concat([privPayloadNoPad, padding]);

  const openSshKeyBinary = Buffer.concat([
    Buffer.from("openssh-key-v1\0", "ascii"),
    sshString("none"),
    sshString("none"),
    sshString(Buffer.alloc(0)),
    sshUint32(1),
    sshString(pubWireBuf),
    sshString(privPayload),
  ]);

  const b64 = openSshKeyBinary.toString("base64");
  const wrapped = b64.match(/.{1,70}/g)?.join("\n") ?? b64;
  const privateKeyPem = `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrapped}\n-----END OPENSSH PRIVATE KEY-----\n`;

  rawSeed.fill(0);
  privPayload.fill(0);

  return {
    privateKeyPem,
    publicKey: openSshPublicKey,
    fingerprint,
  };
}

export function buildLinuxSetupInstructions(
  publicKey: string,
  username = "infraops"
): string[] {
  const safeUser = username.replace(/[^a-zA-Z0-9._-]/g, "") || "infraops";
  return [
    `# 1. Create dedicated least-privilege discovery user (no root SSH required):`,
    `sudo useradd --system --create-home --shell /bin/bash ${safeUser}`,
    `# 2. Configure SSH authorized_keys for ${safeUser}:`,
    `sudo install -d -m 700 -o ${safeUser} -g ${safeUser} /home/${safeUser}/.ssh`,
    `echo '${publicKey}' | sudo tee -a /home/${safeUser}/.ssh/authorized_keys >/dev/null`,
    `sudo chmod 600 /home/${safeUser}/.ssh/authorized_keys && sudo chown ${safeUser}:${safeUser} /home/${safeUser}/.ssh/authorized_keys`,
    `# 3. Get the server's SSH host key fingerprint for strict verification in InfraOps:`,
    `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub | awk '{print $2}'`,
  ];
}
