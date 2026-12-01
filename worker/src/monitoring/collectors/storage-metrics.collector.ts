import type { SshExecutor } from "../../discovery/discovery.types.js";
import { discoverLinuxStorage } from "../../discovery/linux/storage.discovery.js";

export type DiskThresholdLevel = "OK" | "WARNING" | "CRITICAL";

export interface DiskMetricSample {
  mountPoint: string;
  filesystem: string;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  inodeUsagePercent: number | null;
  thresholdLevel: DiskThresholdLevel;
}

export function evaluateDiskThreshold(
  usagePercent: number,
  inodeUsagePercent: number | null
): DiskThresholdLevel {
  const maxPct = Math.max(usagePercent, inodeUsagePercent ?? 0);
  if (maxPct >= 90) return "CRITICAL";
  if (maxPct >= 80) return "WARNING";
  return "OK";
}

export async function collectDiskMetrics(
  ssh: SshExecutor
): Promise<DiskMetricSample[]> {
  const storage = await discoverLinuxStorage(ssh);

  return storage.filesystems.map((fs) => ({
    mountPoint: fs.mountPoint,
    filesystem: fs.deviceName,
    totalBytes: fs.totalBytes,
    usedBytes: fs.usedBytes,
    availableBytes: fs.availableBytes,
    usagePercent: fs.usagePercent,
    inodeUsagePercent: fs.inodeUsagePercent,
    thresholdLevel: evaluateDiskThreshold(fs.usagePercent, fs.inodeUsagePercent),
  }));
}
