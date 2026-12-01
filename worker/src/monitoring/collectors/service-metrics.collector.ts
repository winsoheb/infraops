import { env } from "../../config/env.js";
import type { SshExecutor } from "../../discovery/discovery.types.js";
import { discoverLinuxServices } from "../../discovery/linux/services.discovery.js";

export interface ServiceMetricSample {
  serviceName: string;
  activeState: string;
  isFailed: boolean;
  isCritical: boolean;
}

export async function collectServiceMetrics(
  ssh: SshExecutor
): Promise<ServiceMetricSample[]> {
  const criticalSet = new Set(
    env.MONITOR_CRITICAL_SERVICES.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  const discovery = await discoverLinuxServices(ssh);

  return discovery.services
    .filter((s) => s.isFailed || criticalSet.has(s.name.toLowerCase()))
    .map((s) => ({
      serviceName: s.name,
      activeState: s.activeState,
      isFailed: s.isFailed,
      isCritical: criticalSet.has(s.name.toLowerCase()),
    }));
}
