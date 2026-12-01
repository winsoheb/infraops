import type { DiscoveryCommandId } from "../discovery/discovery.types.js";

export const AUTOMATION_QUEUE_NAME = "infraops-automation" as const;

export const ALLOWED_RUNBOOK_ACTIONS: Record<string, DiscoveryCommandId> = {
  SYSTEM_HEALTH_CHECK: "RUNBOOK_SYSTEM_HEALTH_CHECK",
  DISK_USAGE_INSPECT: "RUNBOOK_DISK_USAGE_INSPECT",
  FAILED_SERVICES_INSPECT: "RUNBOOK_FAILED_SERVICES_INSPECT",
  DOCKER_PS_INSPECT: "RUNBOOK_DOCKER_PS_INSPECT",
  NGINX_CONFIG_TEST: "RUNBOOK_NGINX_CONFIG_TEST",
  JOURNALCTL_RECENT_ERRORS: "RUNBOOK_JOURNALCTL_RECENT_ERRORS",
};

export interface AutomationJobPayload {
  runId: string;
}

export interface AutomationJobResult {
  runId: string;
  status: "COMPLETED" | "FAILED";
  durationMs: number;
}
