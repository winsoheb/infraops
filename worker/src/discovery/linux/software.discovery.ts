import type {
  SoftwareDiscoveryInfo,
  SoftwarePackageInfo,
  SshExecutor,
} from "../discovery.types.js";

const SECURITY_AGENT_PACKAGES = new Set([
  "fail2ban",
  "ufw",
  "auditd",
  "aide",
  "clamav",
  "clamav-daemon",
  "osquery",
  "wazuh-agent",
  "falcon-sensor",
  "crowdstrike-falcon",
  "apparmor",
  "selinux-policy-targeted",
]);

const RUNTIME_PACKAGES = new Set([
  "nodejs",
  "python3",
  "golang",
  "golang-go",
  "openjdk-17-jre",
  "openjdk-21-jre",
  "php",
  "ruby",
  "docker-ce",
  "docker.io",
  "nginx",
  "apache2",
  "httpd",
]);

function parseTabSeparatedPackages(
  output: string,
  pm: "dpkg" | "rpm"
): SoftwarePackageInfo[] {
  const packages: SoftwarePackageInfo[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [name, version, architecture] = trimmed.split("\t");
    if (name && version) {
      const lower = name.toLowerCase();
      packages.push({
        name,
        version,
        architecture: architecture ?? null,
        packageManager: pm,
        isRuntime: RUNTIME_PACKAGES.has(lower),
        isSecurityAgent: SECURITY_AGENT_PACKAGES.has(lower),
      });
    }
  }
  return packages;
}

function parseApkPackages(output: string): SoftwarePackageInfo[] {
  const packages: SoftwarePackageInfo[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^(.+)-([0-9][^-]*-r\d+)$/.exec(trimmed);
    const name = match?.[1] ?? trimmed;
    const version = match?.[2] ?? "unknown";
    const lower = name.toLowerCase();
    packages.push({
      name,
      version,
      architecture: null,
      packageManager: "apk",
      isRuntime: RUNTIME_PACKAGES.has(lower),
      isSecurityAgent: SECURITY_AGENT_PACKAGES.has(lower),
    });
  }
  return packages;
}

function parseKeyEqualsLines(output: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key && val) {
      map[key] = val;
    }
  }
  return map;
}

export async function discoverLinuxSoftware(ssh: SshExecutor): Promise<SoftwareDiscoveryInfo> {
  const [dpkgRes, rpmRes, apkRes, runtimesRes, securityRes] = await Promise.all([
    ssh.run("DPKG_LIST"),
    ssh.run("RPM_LIST"),
    ssh.run("APK_LIST"),
    ssh.run("RUNTIMES_CHECK"),
    ssh.run("SECURITY_AGENTS_CHECK"),
  ]);

  let packageManager: SoftwareDiscoveryInfo["packageManager"] = "unknown";
  let packages: SoftwarePackageInfo[] = [];

  if (dpkgRes.stdout.trim().length > 0) {
    packageManager = "dpkg";
    packages = parseTabSeparatedPackages(dpkgRes.stdout, "dpkg");
  } else if (rpmRes.stdout.trim().length > 0) {
    packageManager = "rpm";
    packages = parseTabSeparatedPackages(rpmRes.stdout, "rpm");
  } else if (apkRes.stdout.trim().length > 0) {
    packageManager = "apk";
    packages = parseApkPackages(apkRes.stdout);
  }

  const installedRuntimes = parseKeyEqualsLines(runtimesRes.stdout);
  const securityBinaryMap = parseKeyEqualsLines(securityRes.stdout);

  const securityAgents = new Set<string>(Object.keys(securityBinaryMap));
  for (const pkg of packages) {
    if (pkg.isSecurityAgent) {
      securityAgents.add(pkg.name);
    }
  }

  return {
    packageManager,
    packageCount: packages.length,
    packages,
    installedRuntimes,
    securityAgents: Array.from(securityAgents).sort(),
  };
}
