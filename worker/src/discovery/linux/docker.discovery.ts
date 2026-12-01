import type {
  DockerContainerInfo,
  DockerDiscoveryInfo,
  SshExecutor,
} from "../discovery.types.js";

interface DockerInfoJson {
  ServerVersion?: string;
}

interface DockerPsJsonLine {
  ID?: string;
  Names?: string;
  Image?: string;
  State?: string;
  Status?: string;
  Ports?: string;
}

interface DockerInspectMeta {
  restartPolicy: string | null;
  healthStatus: string | null;
}

function parseInspectMeta(output: string): Map<string, DockerInspectMeta> {
  const map = new Map<string, DockerInspectMeta>();
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [id, restartPolicy, healthStatus] = trimmed.split("\t");
    if (id) {
      map.set(id, {
        restartPolicy: restartPolicy?.trim() || null,
        healthStatus: healthStatus?.trim() || null,
      });
    }
  }
  return map;
}

function parseJsonLinesNames(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as { Name?: string };
      if (parsed.Name) {
        names.push(parsed.Name);
      }
    } catch {
      // Ignore malformed line
    }
  }
  return names;
}

export async function discoverLinuxDocker(ssh: SshExecutor): Promise<DockerDiscoveryInfo> {
  const [
    versionRes,
    composeRes,
    infoRes,
    psRes,
    inspectRes,
    networksRes,
    volumesRes,
  ] = await Promise.all([
    ssh.run("DOCKER_VERSION"),
    ssh.run("DOCKER_COMPOSE_VERSION"),
    ssh.run("DOCKER_INFO_JSON"),
    ssh.run("DOCKER_PS_JSON"),
    ssh.run("DOCKER_INSPECT_META"),
    ssh.run("DOCKER_NETWORKS_JSON"),
    ssh.run("DOCKER_VOLUMES_JSON"),
  ]);

  let serverVersion: string | null = null;
  let daemonReachable = false;

  if (infoRes.stdout.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(infoRes.stdout) as DockerInfoJson;
      if (parsed.ServerVersion) {
        serverVersion = parsed.ServerVersion;
        daemonReachable = true;
      }
    } catch {
      // Ignore parse error
    }
  }

  if (!serverVersion && versionRes.stdout.toLowerCase().includes("docker version")) {
    const m = /Docker version\s+([^,\s]+)/i.exec(versionRes.stdout);
    if (m?.[1]) serverVersion = m[1];
  }

  const composeLine = composeRes.stdout.trim();
  const composeMatch = /(?:version\s+v?|v)([0-9]+\.[0-9]+\.[0-9]+)/i.exec(composeLine);
  const composeVersion = composeMatch?.[1] ?? (composeLine || null);

  const inspectById = parseInspectMeta(inspectRes.stdout);
  const containers: DockerContainerInfo[] = [];

  for (const line of psRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const item = JSON.parse(trimmed) as DockerPsJsonLine;
      if (!item.ID) continue;
      daemonReachable = true;
      const meta = inspectById.get(item.ID);
      containers.push({
        id: item.ID,
        name: item.Names ?? "unknown",
        image: item.Image ?? "unknown",
        state: item.State ?? "unknown",
        status: item.Status ?? "unknown",
        healthStatus: meta?.healthStatus ?? null,
        restartPolicy: meta?.restartPolicy ?? null,
        ports: item.Ports ?? "",
      });
    } catch {
      // Ignore malformed line
    }
  }

  const installed = daemonReachable || versionRes.stdout.trim().length > 0;
  const containersRunning = containers.filter(
    (c) => c.state.toLowerCase() === "running"
  ).length;

  return {
    installed,
    daemonReachable,
    serverVersion,
    composeVersion,
    networks: parseJsonLinesNames(networksRes.stdout),
    volumes: parseJsonLinesNames(volumesRes.stdout),
    containersTotal: containers.length,
    containersRunning,
    containers,
  };
}
