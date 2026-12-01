export const MONITORING_QUEUE_NAME = "infraops-monitoring";

export const MONITORING_CHECK_TYPES = [
  "SERVER_HEALTH",
  "CPU_RAM",
  "DISK",
  "NETWORK",
  "DOCKER",
  "SERVICES",
  "WEBSITES",
  "SSL",
] as const;

export type MonitoringCheckType = (typeof MONITORING_CHECK_TYPES)[number];

export interface MonitoringJobPayload {
  checkType: MonitoringCheckType;
  serverId?: string;
  websiteId?: string;
}

export interface MonitoringJobResult {
  checkType: MonitoringCheckType;
  checkedCount: number;
  failedCount: number;
  durationMs: number;
  completedAt: string;
}

export interface CpuRamMetrics {
  cpuUsagePercent: number | null;
  loadAvg1: number | null;
  loadAvg5: number | null;
  loadAvg15: number | null;
  cpuCoreCount: number | null;
  ramTotalBytes: number | null;
  ramAvailableBytes: number | null;
  ramUsedBytes: number | null;
  ramCachedBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  memoryUsagePercent: number | null;
}

export interface NetworkRateResult {
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
  counterReset: boolean;
}

export interface WebsiteHttpCheckResult {
  statusCode: number | null;
  responseTimeMs: number;
  isAvailable: boolean;
  isRedirect: boolean;
  redirectUrl: string | null;
  errorCategory:
    | "DNS_ERROR"
    | "TIMEOUT"
    | "TLS_ERROR"
    | "CONNECTION_ERROR"
    | "HTTP_ERROR"
    | null;
  errorMessage: string | null;
}

export type SslWarningLevel =
  | "OK"
  | "WARNING_30D"
  | "WARNING_15D"
  | "CRITICAL_7D"
  | "EXPIRED";

export interface SslCertCheckResult {
  sslIssuer: string | null;
  sslSubject: string | null;
  sslExpiresAt: Date | null;
  sslDaysRemaining: number | null;
  sslValid: boolean;
  sslWarningLevel: SslWarningLevel;
  errorMessage: string | null;
}
