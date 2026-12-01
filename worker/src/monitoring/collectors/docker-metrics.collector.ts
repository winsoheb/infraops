import type { SshExecutor } from "../../discovery/discovery.types.js";

export interface DockerContainerMetricItem {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  runningFor: string;
  restartCount: number;
  startedAt: string | null;
  healthStatus: string | null;
}

export interface DockerMetricsSample {
  daemonAvailable: boolean;
  runningCount: number;
  stoppedCount: number;
  unhealthyCount: number;
  totalRestartCount: number;
  containers: DockerContainerMetricItem[];
}

export async function collectDockerMetrics(
  ssh: SshExecutor
): Promise<DockerMetricsSample> {
  const [infoRes, psRes, inspectRes] = await Promise.all([
    ssh.run("DOCKER_INFO_JSON"),
    ssh.run("DOCKER_MONITOR_PS"),
    ssh.run("DOCKER_MONITOR_INSPECT"),
  ]);

  let daemonAvailable = false;
  if (infoRes.stdout.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(infoRes.stdout) as { ServerVersion?: string };
      if (parsed.ServerVersion) daemonAvailable = true;
    } catch {
      // Ignore
    }
  }

  const inspectMap = new Map<
    string,
    { restartCount: number; startedAt: string | null; healthStatus: string | null }
  >();
  for (const line of inspectRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [id, restarts, startedAt, health] = trimmed.split("\t");
    if (id) {
      const parsedRestarts = Number.parseInt(restarts ?? "0", 10);
      inspectMap.set(id, {
        restartCount: Number.isFinite(parsedRestarts) ? parsedRestarts : 0,
        startedAt: startedAt?.trim() || null,
        healthStatus: health?.trim() || null,
      });
    }
  }

  const containers: DockerContainerMetricItem[] = [];
  for (const line of psRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [id, name, image, state, status, runningFor] = trimmed.split("\t");
    if (!id || !name) continue;
    daemonAvailable = true;
    const meta = inspectMap.get(id);
    containers.push({
      id,
      name,
      image: image ?? "unknown",
      state: state ?? "unknown",
      status: status ?? "unknown",
      runningFor: runningFor ?? "",
      restartCount: meta?.restartCount ?? 0,
      startedAt: meta?.startedAt ?? null,
      healthStatus: meta?.healthStatus ?? null,
    });
  }

  const runningCount = containers.filter(
    (c) => c.state.toLowerCase() === "running"
  ).length;
  const stoppedCount = containers.length - runningCount;
  const unhealthyCount = containers.filter(
    (c) => c.healthStatus?.toLowerCase() === "unhealthy"
  ).length;
  const totalRestartCount = containers.reduce((sum, c) => sum + c.restartCount, 0);

  return {
    daemonAvailable,
    runningCount,
    stoppedCount,
    unhealthyCount,
    totalRestartCount,
    containers,
  };
}
