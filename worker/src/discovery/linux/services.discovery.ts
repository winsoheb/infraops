import type {
  ServicesDiscoveryInfo,
  SshExecutor,
  SystemdServiceInfo,
} from "../discovery.types.js";

interface SystemctlJsonUnit {
  unit?: string;
  load?: string;
  active?: string;
  sub?: string;
  description?: string;
}

function parseUnitFilesEnabledState(output: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts[0] && parts[1]) {
      map.set(parts[0], parts[1]);
    }
  }
  return map;
}

function parseSystemctlJson(
  output: string,
  enabledMap: Map<string, string>
): SystemdServiceInfo[] {
  const services: SystemdServiceInfo[] = [];
  if (!output.trim().startsWith("[")) {
    return services;
  }

  try {
    const parsed = JSON.parse(output) as SystemctlJsonUnit[];
    for (const item of parsed) {
      if (!item.unit) continue;
      const activeState = item.active ?? "unknown";
      services.push({
        name: item.unit,
        loadState: item.load ?? "unknown",
        activeState,
        subState: item.sub ?? "unknown",
        enabledState: enabledMap.get(item.unit) ?? "unknown",
        description: item.description ?? "",
        isFailed: activeState === "failed" || item.sub === "failed",
      });
    }
  } catch {
    // Ignore truncated JSON and fall back to text output
  }

  return services;
}

function parseSystemctlText(
  output: string,
  enabledMap: Map<string, string>
): SystemdServiceInfo[] {
  const services: SystemdServiceInfo[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("UNIT ")) continue;
    const match = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
    if (match?.[1] && match[2] && match[3] && match[4]) {
      const name = match[1];
      const activeState = match[3];
      const subState = match[4];
      services.push({
        name,
        loadState: match[2],
        activeState,
        subState,
        enabledState: enabledMap.get(name) ?? "unknown",
        description: match[5]?.trim() ?? "",
        isFailed: activeState === "failed" || subState === "failed",
      });
    }
  }
  return services;
}

export async function discoverLinuxServices(ssh: SshExecutor): Promise<ServicesDiscoveryInfo> {
  const [jsonRes, unitFilesRes] = await Promise.all([
    ssh.run("SYSTEMCTL_SERVICES_JSON"),
    ssh.run("SYSTEMCTL_UNIT_FILES"),
  ]);

  const enabledMap = parseUnitFilesEnabledState(unitFilesRes.stdout);
  let services = parseSystemctlJson(jsonRes.stdout, enabledMap);

  if (services.length === 0) {
    const textRes = await ssh.run("SYSTEMCTL_SERVICES_TEXT");
    services = parseSystemctlText(textRes.stdout, enabledMap);
  }

  const initSystem: ServicesDiscoveryInfo["initSystem"] =
    services.length > 0 ? "systemd" : "unknown";

  const activeCount = services.filter((s) => s.activeState === "active").length;
  const failedServices = services.filter((s) => s.isFailed);

  return {
    initSystem,
    totalCount: services.length,
    activeCount,
    failedCount: failedServices.length,
    failedServices,
    services,
  };
}
