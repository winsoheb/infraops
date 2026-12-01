import type {
  NetworkDiscoveryInfo,
  NetworkInterfaceInfo,
  SshExecutor,
} from "../discovery.types.js";

interface IpAddrJsonItem {
  ifname?: string;
  operstate?: string;
  address?: string;
  addr_info?: Array<{
    family?: string;
    local?: string;
    prefixlen?: number;
  }>;
}

interface NetTrafficCounters {
  rxBytes: number | null;
  txBytes: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

function toFiniteNonNeg(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseSysClassNetStats(output: string): Map<string, NetTrafficCounters> {
  const map = new Map<string, NetTrafficCounters>();
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("\t");
    if (parts.length < 7 || !parts[0]) continue;
    map.set(parts[0], {
      rxBytes: toFiniteNonNeg(parts[1]),
      txBytes: toFiniteNonNeg(parts[2]),
      rxPackets: toFiniteNonNeg(parts[3]),
      txPackets: toFiniteNonNeg(parts[4]),
      rxErrors: toFiniteNonNeg(parts[5]),
      txErrors: toFiniteNonNeg(parts[6]),
    });
  }
  return map;
}

function parseProcNetDev(output: string): Map<string, NetTrafficCounters> {
  const map = new Map<string, NetTrafficCounters>();
  for (const line of output.split(/\r?\n/).slice(2)) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const ifname = line.slice(0, colonIdx).trim();
    const nums = line
      .slice(colonIdx + 1)
      .trim()
      .split(/\s+/);
    if (ifname && nums.length >= 11) {
      map.set(ifname, {
        rxBytes: toFiniteNonNeg(nums[0]),
        rxPackets: toFiniteNonNeg(nums[1]),
        rxErrors: toFiniteNonNeg(nums[2]),
        txBytes: toFiniteNonNeg(nums[8]),
        txPackets: toFiniteNonNeg(nums[9]),
        txErrors: toFiniteNonNeg(nums[10]),
      });
    }
  }
  return map;
}

export async function discoverLinuxNetwork(ssh: SshExecutor): Promise<NetworkDiscoveryInfo> {
  const [ipAddrRes, sysNetRes, procNetDevRes] = await Promise.all([
    ssh.run("IP_ADDR_JSON"),
    ssh.run("SYS_CLASS_NET_STATS"),
    ssh.run("PROC_NET_DEV"),
  ]);

  const sysStats = parseSysClassNetStats(sysNetRes.stdout);
  const procStats = parseProcNetDev(procNetDevRes.stdout);
  const interfaces: NetworkInterfaceInfo[] = [];

  if (ipAddrRes.stdout.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(ipAddrRes.stdout) as IpAddrJsonItem[];
      for (const item of parsed) {
        const interfaceName = item.ifname?.trim();
        if (!interfaceName) continue;

        const ipv4Addresses: string[] = [];
        const ipv6Addresses: string[] = [];

        for (const addr of item.addr_info ?? []) {
          if (!addr.local) continue;
          const cidr =
            typeof addr.prefixlen === "number" ? `${addr.local}/${addr.prefixlen}` : addr.local;
          if (addr.family === "inet") {
            ipv4Addresses.push(cidr);
          } else if (addr.family === "inet6") {
            ipv6Addresses.push(cidr);
          }
        }

        const counters = sysStats.get(interfaceName) ?? procStats.get(interfaceName);
        const primaryIpv4 = ipv4Addresses[0]?.split("/")[0] ?? null;
        const primaryIpv6 = ipv6Addresses[0]?.split("/")[0] ?? null;

        interfaces.push({
          interfaceName,
          macAddress: item.address?.trim() || null,
          ipv4Address: primaryIpv4,
          ipv6Address: primaryIpv6,
          ipv4Addresses,
          ipv6Addresses,
          interfaceState: item.operstate?.trim() || "UNKNOWN",
          rxBytes: counters?.rxBytes ?? null,
          txBytes: counters?.txBytes ?? null,
          rxPackets: counters?.rxPackets ?? null,
          txPackets: counters?.txPackets ?? null,
          rxErrors: counters?.rxErrors ?? null,
          txErrors: counters?.txErrors ?? null,
        });
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  return { interfaces };
}
