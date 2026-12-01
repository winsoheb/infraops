import type { HardwareDiscoveryInfo, SshExecutor } from "../discovery.types.js";

interface LscpuJsonField {
  field?: string;
  data?: string;
}

function toFiniteInt(val: string | undefined): number | null {
  if (!val) return null;
  const n = Number.parseInt(val.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toFiniteFloat(val: string | undefined): number | null {
  if (!val) return null;
  const n = Number.parseFloat(val.trim());
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function parseLscpu(jsonOutput: string, textOutput: string): {
  cpuModel: string | null;
  cpuVendor: string | null;
  architecture: string | null;
  physicalCpuCount: number | null;
  totalCores: number | null;
  totalThreads: number | null;
  cpuFrequencyMhz: number | null;
} {
  const fields = new Map<string, string>();

  if (jsonOutput.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(jsonOutput) as { lscpu?: LscpuJsonField[] };
      for (const entry of parsed.lscpu ?? []) {
        if (entry.field && entry.data) {
          fields.set(entry.field.replace(/:$/, "").trim().toLowerCase(), entry.data.trim());
        }
      }
    } catch {
      // Fallback to text parsing
    }
  }

  if (fields.size === 0 && textOutput.trim().length > 0) {
    for (const line of textOutput.split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      if (key && val) {
        fields.set(key, val);
      }
    }
  }

  const totalThreads = toFiniteInt(fields.get("cpu(s)"));
  const sockets = toFiniteInt(fields.get("socket(s)"));
  const coresPerSocket = toFiniteInt(fields.get("core(s) per socket"));

  const totalCores =
    coresPerSocket !== null
      ? coresPerSocket * (sockets ?? 1)
      : totalThreads;

  const cpuFrequencyMhz =
    toFiniteFloat(fields.get("cpu max mhz")) ??
    toFiniteFloat(fields.get("cpu mhz"));

  return {
    cpuModel: fields.get("model name") ?? null,
    cpuVendor: fields.get("vendor id") ?? null,
    architecture: fields.get("architecture") ?? null,
    physicalCpuCount: sockets,
    totalCores,
    totalThreads,
    cpuFrequencyMhz,
  };
}

interface MemoryMetrics {
  totalRamBytes: number | null;
  availableRamBytes: number | null;
  usedRamBytes: number | null;
  freeRamBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  swapFreeBytes: number | null;
}

function parseFreeBytes(freeOutput: string): MemoryMetrics {
  const metrics: MemoryMetrics = {
    totalRamBytes: null,
    availableRamBytes: null,
    usedRamBytes: null,
    freeRamBytes: null,
    swapTotalBytes: null,
    swapUsedBytes: null,
    swapFreeBytes: null,
  };

  for (const line of freeOutput.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0]?.startsWith("Mem:") && parts.length >= 4) {
      metrics.totalRamBytes = toFiniteInt(parts[1]);
      metrics.usedRamBytes = toFiniteInt(parts[2]);
      metrics.freeRamBytes = toFiniteInt(parts[3]);
      if (parts.length >= 7) {
        metrics.availableRamBytes = toFiniteInt(parts[6]);
      }
    } else if (parts[0]?.startsWith("Swap:") && parts.length >= 4) {
      metrics.swapTotalBytes = toFiniteInt(parts[1]);
      metrics.swapUsedBytes = toFiniteInt(parts[2]);
      metrics.swapFreeBytes = toFiniteInt(parts[3]);
    }
  }

  return metrics;
}

function parseProcMeminfoBytes(meminfoOutput: string): MemoryMetrics {
  const bytesByKey = new Map<string, number>();

  for (const line of meminfoOutput.split(/\r?\n/)) {
    const match = /^([^:]+):\s+(\d+)\s*kB/i.exec(line);
    if (match?.[1] && match[2]) {
      const kb = Number.parseInt(match[2], 10);
      if (Number.isFinite(kb)) {
        bytesByKey.set(match[1].trim(), kb * 1024);
      }
    }
  }

  const totalRamBytes = bytesByKey.get("MemTotal") ?? null;
  const freeRamBytes = bytesByKey.get("MemFree") ?? null;
  const availableRamBytes = bytesByKey.get("MemAvailable") ?? null;

  let usedRamBytes: number | null = null;
  if (totalRamBytes !== null && availableRamBytes !== null) {
    usedRamBytes = Math.max(0, totalRamBytes - availableRamBytes);
  } else if (totalRamBytes !== null && freeRamBytes !== null) {
    usedRamBytes = Math.max(0, totalRamBytes - freeRamBytes);
  }

  const swapTotalBytes = bytesByKey.get("SwapTotal") ?? null;
  const swapFreeBytes = bytesByKey.get("SwapFree") ?? null;
  const swapUsedBytes =
    swapTotalBytes !== null && swapFreeBytes !== null
      ? Math.max(0, swapTotalBytes - swapFreeBytes)
      : null;

  return {
    totalRamBytes,
    availableRamBytes,
    usedRamBytes,
    freeRamBytes,
    swapTotalBytes,
    swapUsedBytes,
    swapFreeBytes,
  };
}

export async function discoverLinuxHardware(ssh: SshExecutor): Promise<HardwareDiscoveryInfo> {
  const [lscpuJsonRes, lscpuTextRes, freeRes, meminfoRes] = await Promise.all([
    ssh.run("LSCPU_JSON"),
    ssh.run("LSCPU_TEXT"),
    ssh.run("FREE_BYTES"),
    ssh.run("PROC_MEMINFO"),
  ]);

  const cpu = parseLscpu(lscpuJsonRes.stdout, lscpuTextRes.stdout);
  const freeMem = parseFreeBytes(freeRes.stdout);
  const procMem = parseProcMeminfoBytes(meminfoRes.stdout);

  return {
    cpuModel: cpu.cpuModel,
    cpuVendor: cpu.cpuVendor,
    architecture: cpu.architecture,
    physicalCpuCount: cpu.physicalCpuCount,
    totalCores: cpu.totalCores,
    totalThreads: cpu.totalThreads,
    cpuFrequencyMhz: cpu.cpuFrequencyMhz,
    totalRamBytes: freeMem.totalRamBytes ?? procMem.totalRamBytes,
    availableRamBytes: freeMem.availableRamBytes ?? procMem.availableRamBytes,
    usedRamBytes: freeMem.usedRamBytes ?? procMem.usedRamBytes,
    freeRamBytes: freeMem.freeRamBytes ?? procMem.freeRamBytes,
    swapTotalBytes: freeMem.swapTotalBytes ?? procMem.swapTotalBytes,
    swapUsedBytes: freeMem.swapUsedBytes ?? procMem.swapUsedBytes,
    swapFreeBytes: freeMem.swapFreeBytes ?? procMem.swapFreeBytes,
  };
}
