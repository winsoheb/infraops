import type { Job } from "bullmq";
import { withSshConnection } from "../connectors/ssh.connector.js";
import type {
  DiscoveryCommandId,
  SshExecutor,
} from "../discovery/discovery.types.js";
import { decryptCredentialSecret } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import {
  ALLOWED_RUNBOOK_ACTIONS,
  type AutomationJobPayload,
  type AutomationJobResult,
} from "./automation.types.js";

const MAX_OUTPUT_CHARS = 16384;

function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [truncated]`;
}

export function resolveAllowlistedCommand(
  actionKey: string
): DiscoveryCommandId | null {
  if (Object.prototype.hasOwnProperty.call(ALLOWED_RUNBOOK_ACTIONS, actionKey)) {
    return ALLOWED_RUNBOOK_ACTIONS[actionKey] ?? null;
  }
  return null;
}

export async function executeAutomationRun(
  runId: string,
  customExecutor?: SshExecutor
): Promise<AutomationJobResult> {
  const startedMs = Date.now();
  const run = await prisma.automationRun.findUnique({
    where: { id: runId },
    include: {
      runbook: true,
      server: {
        include: {
          asset: { select: { ipAddress: true } },
          credential: true,
        },
      },
    },
  });

  if (!run) {
    throw new Error(`AutomationRun '${runId}' not found`);
  }

  if (run.status !== "QUEUED" && run.status !== "APPROVED") {
    throw new Error(
      `AutomationRun '${runId}' is in status '${run.status}' and cannot be executed`
    );
  }

  const commandId = resolveAllowlistedCommand(run.runbook.actionKey);
  if (!commandId) {
    await prisma.automationRun.update({
      where: { id: runId },
      data: {
        status: "FAILED",
        errorMessage: `Action key '${run.runbook.actionKey}' is not allowlisted`,
        completedAt: new Date(),
      },
    });
    return { runId, status: "FAILED", durationMs: Date.now() - startedMs };
  }

  await prisma.automationRun.update({
    where: { id: runId },
    data: { status: "RUNNING", startedAt: new Date() },
  });

  try {
    let stdout = "";
    let stderr = "";
    let exitCode = 0;

    if (customExecutor) {
      const res = await customExecutor.run(commandId);
      stdout = res.stdout;
      stderr = res.stderr;
      exitCode = res.exitCode;
    } else {
      const host = run.server.asset.ipAddress ?? run.server.hostname;
      if (!run.server.credential?.encryptedSecret) {
        throw new Error("Server has no encrypted SSH credential configured");
      }
      if (!run.server.sshHostFingerprint) {
        throw new Error("Server has no trusted SSH host key fingerprint");
      }
      const decryptedSecret = decryptCredentialSecret(
        run.server.credential.encryptedSecret
      );
      const auth =
        run.server.credential.authType === "PASSWORD"
          ? { password: decryptedSecret }
          : { privateKey: decryptedSecret };

      const res = await withSshConnection(
        {
          host,
          port: run.server.sshPort,
          username: run.server.credential.username,
          authType: run.server.credential.authType,
          expectedHostFingerprint: run.server.sshHostFingerprint,
          ...auth,
        },
        async (exec) => exec.run(commandId)
      );
      stdout = res.stdout;
      stderr = res.stderr;
      exitCode = res.exitCode;
    }

    const durationMs = Date.now() - startedMs;
    const combinedOutput = truncateOutput(
      [stdout.trim(), stderr.trim() ? `STDERR:\n${stderr.trim()}` : ""]
        .filter(Boolean)
        .join("\n\n")
    );

    const status = exitCode === 0 ? "COMPLETED" : "FAILED";
    await prisma.automationRun.update({
      where: { id: runId },
      data: {
        status,
        output: combinedOutput || "(no output)",
        errorMessage: exitCode === 0 ? null : `Command exited with code ${exitCode}`,
        durationMs,
        completedAt: new Date(),
      },
    });

    return { runId, status, durationMs };
  } catch (err) {
    const durationMs = Date.now() - startedMs;
    const message = err instanceof Error ? err.message : String(err);
    await prisma.automationRun.update({
      where: { id: runId },
      data: {
        status: "FAILED",
        errorMessage: message,
        durationMs,
        completedAt: new Date(),
      },
    });
    return { runId, status: "FAILED", durationMs };
  }
}

export async function processAutomationJob(
  job: Job<AutomationJobPayload, AutomationJobResult>
): Promise<AutomationJobResult> {
  logger.info("Automation runbook job started", {
    jobId: job.id,
    runId: job.data.runId,
  });

  const result = await executeAutomationRun(job.data.runId);

  logger.info("Automation runbook job completed", {
    jobId: job.id,
    ...result,
  });

  return result;
}
