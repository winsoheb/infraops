import type { AlertSeverity, AlertStatus } from "@prisma/client";

export const ALERTS_QUEUE_NAME = "infraops-alerts" as const;

export type AlertRuleOperator = "GT" | "GTE" | "LT" | "LTE" | "EQ" | "NEQ";

export interface AlertEvaluationJobPayload {
  trigger: "SCHEDULED" | "MANUAL";
  ruleKey?: string;
  assetId?: string;
}

export interface AlertEvaluationJobResult {
  evaluatedRules: number;
  openedCount: number;
  updatedCount: number;
  resolvedCount: number;
  suppressedCount: number;
  skippedStaleCount: number;
  durationMs: number;
  completedAt: string;
}

export interface BuiltInAlertRuleSeed {
  key: string;
  name: string;
  description: string;
  category: string;
  metricKey: string;
  operator: AlertRuleOperator;
  threshold: number;
  severity: AlertSeverity;
  evaluationWindowSec: number;
  consecutiveFailures: number;
  staleAfterSec: number;
  isEnabled: boolean;
  isBuiltIn: boolean;
}

export interface EvaluationCandidate {
  fingerprint: string;
  assetId: string | null;
  serverId: string | null;
  websiteId: string | null;
  resourceKey: string | null;
  title: string;
  description: string;
  observedNumeric: number | null;
  observedLabel: string;
  capturedAt: Date | null;
  isStaleOrIncomplete: boolean;
  staleReason?: string;
  metadata?: Record<string, unknown>;
}

export interface RuleStateDecision {
  status: "OK" | "BREACHED" | "STALE";
  nextConsecutiveFailures: number;
  shouldOpenOrUpdate: boolean;
  shouldResolve: boolean;
  targetAlertStatus: AlertStatus;
}
