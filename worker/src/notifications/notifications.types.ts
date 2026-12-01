import type { AlertSeverity, NotificationChannelType } from "@prisma/client";

export const NOTIFICATIONS_QUEUE_NAME = "infraops-notifications" as const;

export type NotificationEventKind = "OPEN" | "ESCALATION" | "RESOLVED" | "TEST";

export interface NotificationJobPayload {
  trigger: "SCHEDULED" | "MANUAL" | "TEST";
  channelId?: string;
  alertId?: string;
}

export interface NotificationJobResult {
  evaluatedAlerts: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  durationMs: number;
  completedAt: string;
}

export interface SmtpChannelConfig {
  host: string;
  port: number;
  secure: boolean;
  username?: string;
  from: string;
  to: string[];
}

export interface WebhookChannelConfig {
  maskedTarget: string;
  headers?: Record<string, string>;
}

export interface ChannelSecretPayload {
  password?: string;
  webhookUrl?: string;
  signingSecret?: string;
}

export interface NotificationMessage {
  eventType: NotificationEventKind;
  title: string;
  severity: AlertSeverity | "INFO";
  status: string;
  category: string;
  target: string;
  observedValue?: string | null;
  thresholdValue?: string | null;
  description: string;
  alertId?: string;
  timestamp: string;
}

export interface DispatchResult {
  ok: boolean;
  responseCode: number | null;
  errorMessage?: string;
}

export interface ChannelRecordForDispatch {
  id: string;
  name: string;
  type: NotificationChannelType;
  isEnabled: boolean;
  configJson: unknown;
  encryptedSecret: string | null;
}
