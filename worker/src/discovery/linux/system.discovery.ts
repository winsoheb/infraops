import type { SshExecutor, SystemDiscoveryInfo } from "../discovery.types.js";

function parseKeyValueLines(output: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of output.split(/\r?\n/)) {
    const idx = rawLine.indexOf("=");
    if (idx === -1) continue;
    const key = rawLine.slice(0, idx).trim();
    const val = rawLine.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (key) {
      map[key] = val;
    }
  }
  return map;
}

function parseHostnamectl(output: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of output.split(/\r?\n/)) {
    const idx = rawLine.indexOf(":");
    if (idx === -1) continue;
    const key = rawLine.slice(0, idx).trim().toLowerCase();
    const val = rawLine.slice(idx + 1).trim();
    if (key && val) {
      map[key] = val;
    }
  }
  return map;
}

interface IpAddrEntry {
  ifname?: string;
  addr_info?: Array<{ family?: string; local?: string }>;
}

function extractIpAddresses(ipJsonOutput: string): string[] {
  const ips: string[] = [];
  try {
    const parsed = JSON.parse(ipJsonOutput) as IpAddrEntry[];
    if (!Array.isArray(parsed)) return ips;
    for (const iface of parsed) {
      if (iface.ifname === "lo" || !Array.isArray(iface.addr_info)) continue;
      for (const addr of iface.addr_info) {
        if (addr.local && addr.local !== "127.0.0.1" && addr.local !== "::1") {
          ips.push(addr.local);
        }
      }
    }
  } catch {
    // Ignore malformed JSON if ip -j is unavailable
  }
  return ips;
}

export async function discoverLinuxSystem(ssh: SshExecutor): Promise<SystemDiscoveryInfo> {
  const [hostnamectlRes, unameRes, osReleaseRes, uptimeSinceRes, uptimePrettyRes, ipRes] =
    await Promise.all([
      ssh.run("HOSTNAMECTL"),
      ssh.run("UNAME_ALL"),
      ssh.run("OS_RELEASE"),
      ssh.run("UPTIME_SINCE"),
      ssh.run("UPTIME_PRETTY"),
      ssh.run("IP_ADDR_JSON"),
    ]);

  const hctl = parseHostnamectl(hostnamectlRes.stdout);
  const osRel = parseKeyValueLines(osReleaseRes.stdout);
  const unameParts = unameRes.stdout.trim().split(/\s+/);

  const hostname =
    hctl["static hostname"] ?? hctl["transient hostname"] ?? unameParts[1] ?? "unknown";
  const osDistribution = osRel["NAME"] ?? osRel["ID"] ?? hctl["operating system"] ?? "Linux";
  const osVersion = osRel["VERSION_ID"] ?? osRel["VERSION"] ?? null;
  const kernelVersion = unameParts[2] ?? hctl["kernel"] ?? "unknown";
  const architecture = unameParts[3] ?? hctl["architecture"] ?? "unknown";
  const bootTime = uptimeSinceRes.stdout.trim() || null;
  const uptime = uptimePrettyRes.stdout.trim() || null;
  const ipAddresses = extractIpAddresses(ipRes.stdout);

  return {
    hostname,
    osDistribution,
    osVersion,
    kernelVersion,
    architecture,
    uptime,
    bootTime,
    ipAddresses,
  };
}
