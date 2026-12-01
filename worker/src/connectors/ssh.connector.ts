import crypto from "node:crypto";
import fs from "node:fs";
import { Client, type ConnectConfig } from "ssh2";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import {
  ALLOWED_DISCOVERY_COMMANDS,
  type AuthType,
  type DiscoveryCommandId,
  type SshCommandResult,
  type SshExecutor,
} from "../discovery/discovery.types.js";

export interface SshConnectionOptions {
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKey?: string;
  password?: string;
  passphrase?: string;
  expectedHostFingerprint?: string;
  knownHostsPath?: string;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
  maxOutputBytes?: number;
}

export function validateHostAndPort(host: string, port: number): void {
  const trimmedHost = host.trim();
  if (!trimmedHost || /[\s/\\;|&$`]/.test(trimmedHost)) {
    throw new Error("Invalid SSH target host");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid SSH port: ${port}`);
  }
}

/**
 * Verifies an SSH server's SHA-256 hex host key digest against an expected
 * OpenSSH `SHA256:<base64>` fingerprint, hex fingerprint, or known_hosts entry.
 * Rejects untrusted or changed host keys (never trusts-all automatically).
 */
export function verifySshHostFingerprint(
  hashedHex: string,
  expectedFingerprint?: string,
  knownHostsPath?: string,
  host?: string
): boolean {
  const normalizedHex = hashedHex.trim().toLowerCase();
  const sha256Base64 = `SHA256:${Buffer.from(normalizedHex, "hex")
    .toString("base64")
    .replace(/=+$/, "")}`;

  if (expectedFingerprint && expectedFingerprint.trim().length > 0) {
    const expected = expectedFingerprint.trim();
    const candidate = expected.startsWith("SHA256:")
      ? sha256Base64
      : normalizedHex;

    const candidateBuf = Buffer.from(candidate, "utf8");
    const expectedBuf = Buffer.from(
      expected.startsWith("SHA256:") ? expected : expected.toLowerCase(),
      "utf8"
    );

    if (candidateBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(candidateBuf, expectedBuf);
  }

  const khPath = knownHostsPath ?? env.SSH_KNOWN_HOSTS_PATH;
  if (khPath && host && fs.existsSync(khPath)) {
    const content = fs.readFileSync(khPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 3 || !parts[0] || !parts[2]) continue;
      const hosts = parts[0].split(",");
      if (!hosts.includes(host)) continue;
      try {
        const keyBytes = Buffer.from(parts[2], "base64");
        const khDigest = `SHA256:${crypto
          .createHash("sha256")
          .update(keyBytes)
          .digest("base64")
          .replace(/=+$/, "")}`;
        if (khDigest === sha256Base64) {
          return true;
        }
      } catch {
        // Ignore malformed known_hosts line
      }
    }
  }

  return false;
}

export class SshConnection implements SshExecutor {
  private readonly client: Client;
  private readonly host: string;
  private readonly port: number;
  private readonly commandTimeoutMs: number;
  private readonly maxOutputBytes: number;
  private disposed = false;

  constructor(
    client: Client,
    host: string,
    port: number,
    commandTimeoutMs: number,
    maxOutputBytes: number
  ) {
    this.client = client;
    this.host = host;
    this.port = port;
    this.commandTimeoutMs = commandTimeoutMs;
    this.maxOutputBytes = maxOutputBytes;
  }

  public async run(commandId: DiscoveryCommandId): Promise<SshCommandResult> {
    if (this.disposed) {
      throw new Error("SSH connection has already been disposed");
    }

    const command = ALLOWED_DISCOVERY_COMMANDS[commandId];
    if (!command) {
      throw new Error(`Disallowed discovery command ID: ${String(commandId)}`);
    }

    const startedAt = Date.now();

    return new Promise<SshCommandResult>((resolve, reject) => {
      let settled = false;
      let truncated = false;
      let stdoutSize = 0;
      let stderrSize = 0;
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              `SSH command '${commandId}' timed out after ${this.commandTimeoutMs}ms on ${this.host}:${this.port}`
            )
          );
        }
      }, this.commandTimeoutMs);

      this.client.exec(command, (execErr, stream) => {
        if (execErr) {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(execErr);
          }
          return;
        }

        stream.on("data", (chunk: Buffer) => {
          if (stdoutSize < this.maxOutputBytes) {
            const remaining = this.maxOutputBytes - stdoutSize;
            if (chunk.length > remaining) {
              stdoutChunks.push(chunk.subarray(0, remaining));
              stdoutSize += remaining;
              truncated = true;
              stream.close();
            } else {
              stdoutChunks.push(chunk);
              stdoutSize += chunk.length;
            }
          } else {
            truncated = true;
          }
        });

        stream.stderr.on("data", (chunk: Buffer) => {
          if (stderrSize < this.maxOutputBytes) {
            const remaining = this.maxOutputBytes - stderrSize;
            if (chunk.length > remaining) {
              stderrChunks.push(chunk.subarray(0, remaining));
              stderrSize += remaining;
              truncated = true;
            } else {
              stderrChunks.push(chunk);
              stderrSize += chunk.length;
            }
          }
        });

        stream.on("close", (code: number | null) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve({
              commandId,
              stdout: Buffer.concat(stdoutChunks).toString("utf8"),
              stderr: Buffer.concat(stderrChunks).toString("utf8"),
              exitCode: typeof code === "number" ? code : 0,
              truncated,
              durationMs: Date.now() - startedAt,
            });
          }
        });

        stream.on("error", (streamErr: Error) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(streamErr);
          }
        });
      });
    });
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.client.end();
    } catch {
      this.client.destroy();
    }
  }
}

export async function connectSsh(options: SshConnectionOptions): Promise<SshConnection> {
  validateHostAndPort(options.host, options.port);

  const connectTimeoutMs = options.connectTimeoutMs ?? env.SSH_CONNECT_TIMEOUT_MS;
  const commandTimeoutMs = options.commandTimeoutMs ?? env.SSH_COMMAND_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? env.SSH_MAX_OUTPUT_BYTES;

  const client = new Client();

  const connectConfig: ConnectConfig = {
    host: options.host.trim(),
    port: options.port,
    username: options.username,
    readyTimeout: connectTimeoutMs,
    hostHash: "sha256",
    hostVerifier: (hashedHex: string) => {
      const trusted = verifySshHostFingerprint(
        hashedHex,
        options.expectedHostFingerprint,
        options.knownHostsPath,
        options.host.trim()
      );
      if (!trusted) {
        logger.error("SSH host key verification failed: untrusted or mismatched host key", {
          host: options.host,
          port: options.port,
        });
      }
      return trusted;
    },
  };

  if (options.authType === "SSH_KEY" || options.authType === "CERTIFICATE") {
    if (!options.privateKey) {
      throw new Error("SSH private key is required for key-based authentication");
    }
    connectConfig.privateKey = options.privateKey;
    if (options.passphrase) {
      connectConfig.passphrase = options.passphrase;
    }
  } else if (options.authType === "PASSWORD") {
    if (!options.password) {
      throw new Error("SSH password is required for password authentication");
    }
    connectConfig.password = options.password;
  }

  logger.debug("Opening SSH connection", {
    host: options.host,
    port: options.port,
    username: options.username,
    authType: options.authType,
    readyTimeoutMs: connectTimeoutMs,
  });

  return new Promise<SshConnection>((resolve, reject) => {
    let settled = false;

    const clearSecretsFromConfig = () => {
      connectConfig.privateKey = undefined;
      connectConfig.password = undefined;
      connectConfig.passphrase = undefined;
    };

    const cleanupOnFail = () => {
      clearSecretsFromConfig();
      try {
        client.end();
      } catch {
        client.destroy();
      }
    };

    client.once("ready", () => {
      clearSecretsFromConfig();
      if (!settled) {
        settled = true;
        logger.info("SSH connection established", {
          host: options.host,
          port: options.port,
          username: options.username,
        });
        resolve(
          new SshConnection(
            client,
            options.host,
            options.port,
            commandTimeoutMs,
            maxOutputBytes
          )
        );
      }
    });

    client.once("error", (err: Error) => {
      if (!settled) {
        settled = true;
        cleanupOnFail();
        logger.error("SSH connection failed", {
          host: options.host,
          port: options.port,
          username: options.username,
          error: err.message,
        });
        reject(new Error(`SSH connection to ${options.host}:${options.port} failed: ${err.message}`));
      }
    });

    client.once("timeout", () => {
      if (!settled) {
        settled = true;
        cleanupOnFail();
        reject(
          new Error(
            `SSH connection to ${options.host}:${options.port} timed out after ${connectTimeoutMs}ms`
          )
        );
      }
    });

    client.connect(connectConfig);
  });
}

export async function withSshConnection<T>(
  options: SshConnectionOptions,
  fn: (ssh: SshExecutor) => Promise<T>
): Promise<T> {
  const connection = await connectSsh(options);
  try {
    return await fn(connection);
  } finally {
    connection.dispose();
    logger.debug("SSH connection closed", {
      host: options.host,
      port: options.port,
    });
  }
}
