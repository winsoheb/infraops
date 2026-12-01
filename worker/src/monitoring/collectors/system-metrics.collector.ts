import type { SshExecutor } from "../../discovery/discovery.types.js";
import type { CpuRamMetrics } from "../monitoring.types.js";

interface CpuStatSample {
  total: number;
  idle: number;
}

function parseCpuStatLine(line: string): CpuStatSample | null {
  const parts = line.trim().split(/\s+/);
  if (parts[0] !== "cpu" || parts.length < 5) return null;
  const nums = parts.slice(1).map((n) => Number.parseInt(n, 10));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
  const total = nums.reduce((sum, n) => sum + n, 0);
  return { total, idle };
}

export function parseCpuAndLoadOutput(output: string): {
  cpuUsagePercent: number | null;
  loadAvg1: number | null;
  loadAvg5: number | null;
  loadAvg15: number | null;
  cpuCoreCount: number | null;
} {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let loadAvg1: number | null = null;
  let loadAvg5: number | null = null;
  let loadAvg15: number | null = null;
  let cpuCoreCount: number | null = null;
  const cpuSamples: CpuStatSample[] = [];

  for (const line of lines) {
    if (line.startsWith("cpu ")) {
      const sample = parseCpuStatLine(line);
      if (sample) cpuSamples.push(sample);
    } else if (/^\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+/.test(line)) {
      const parts = line.split(/\s+/);
      const l1 = Number.parseFloat(parts[0] ?? "");
      const l5 = Number.parseFloat(parts[1] ?? "");
      const l15 = Number.parseFloat(parts[2] ?? "");
      if (Number.isFinite(l1)) loadAvg1 = l1;
      if (Number.isFinite(l5)) loadAvg5 = l5;
      if (Number.isFinite(l15)) loadAvg15 = l15;
    } else if (/^\d+$/.test(line)) {
      const n = Number.parseInt(line, 10);
      if (Number.isFinite(n) && n > 0) cpuCoreCount = n;
    }
  }

  let cpuUsagePercent: number | null = null;
  if (cpuSamples.length >= 2) {
    const s1 = cpuSamples[0]!;
    const s2 = cpuSamples[1]!;
    const totalDelta = s2.total - s1.total;
    const idleDelta = s2.idle - s1.idle;
    if (totalDelta > 0) {
      const busy = Math.max(0, totalDelta - idleDelta);
      cpuUsagePercent = Math.round((busy / totalDelta) * 10000) / 100;
    }
  }

  return {
    cpuUsagePercent,
    loadAvg1,
    loadAvg5,
    loadAvg15,
    cpuCoreCount,
  };
}

export function parseProcMeminfoForMonitoring(meminfoOutput: string): {
  ramTotalBytes: number | null;
  ramAvailableBytes: number | null;
  ramUsedBytes: number | null;
  ramCachedBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  memoryUsagePercent: number | null;
} {
  const bytesByKey = new Map<string, number>();
  for (const line of meminfoOutput.split(/\r?\n/)) {
    const m = /^([^:]+):\s+(\d+)\s*kB/i.exec(line);
    if (m?.[1] && m[2]) {
      const kb = Number.parseInt(m[2], 10);
      if (Number.isFinite(kb)) bytesByKey.set(m[1].trim(), kb * 1024);
    }
  }

  const ramTotalBytes = bytesByKey.get("MemTotal") ?? null;
  const ramFreeBytes = bytesByKey.get("MemFree") ?? null;
  const ramAvailableBytes = bytesByKey.get("MemAvailable") ?? ramFreeBytes;
  const cached = bytesByKey.get("Cached") ?? 0;
  const buffers = bytesByKey.get("Buffers") ?? 0;
  const ramCachedBytes = cached + buffers > 0 ? cached + buffers : null;

  const ramUsedBytes =
    ramTotalBytes !== null && ramAvailableBytes !== null
      ? Math.max(0, ramTotalBytes - ramAvailableBytes)
      : null;

  const memoryUsagePercent =
    ramTotalBytes && ramTotalBytes > 0 && ramUsedBytes !== null
      ? Math.round((ramUsedBytes / ramTotalBytes) * 10000) / 100
      : null;

  const swapTotalBytes = bytesByKey.get("SwapTotal") ?? null;
  const swapFreeBytes = bytesByKey.get("SwapFree") ?? null;
  const swapUsedBytes =
    swapTotalBytes !== null && swapFreeBytes !== null
      ? Math.max(0, swapTotalBytes - swapFreeBytes)
      : null;

  return {
    ramTotalBytes,
    ramAvailableBytes,
    ramUsedBytes,
    ramCachedBytes,
    swapTotalBytes,
    swapUsedBytes,
    memoryUsagePercent,
  };
}

export async function collectCpuAndMemoryMetrics(
  ssh: SshExecutor
): Promise<CpuRamMetrics> {
  const [cpuRes, meminfoRes] = await Promise.all([
    ssh.run("CPU_LOAD_PROC_STAT"),
    ssh.run("PROC_MEMINFO"),
  ]);

  const cpu = parseCpuAndLoadOutput(cpuRes.stdout);
  const mem = parseProcMeminfoForMonitoring(meminfoRes.stdout);

  return {
    ...cpu,
    ...mem,
  };
}

export function classifySshFailure(err: unknown): "OFFLINE" | "SSH_UNREACHABLE" {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (
    msg.includes("etimedout") ||
    msg.includes("timed out") ||
    msg.includes("ehostunreach") ||
    msg.includes("enetunreach") ||
    msg.includes("unreachable")
  ) {
    return "OFFLINE";
  }
  return "SSH_UNREACHABLE";
}
