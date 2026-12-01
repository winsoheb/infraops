import type {
  ApacheDiscoveryInfo,
  DiscoveredWebsiteInfo,
  SshExecutor,
} from "../discovery.types.js";

function parseApacheVirtualHostBlocks(
  confText: string,
  serviceStatus: string
): DiscoveredWebsiteInfo[] {
  const sites: DiscoveredWebsiteInfo[] = [];
  const vhostRegex = /<VirtualHost\s+([^>]+)>([\s\S]*?)<\/VirtualHost>/gi;
  let match: RegExpExecArray | null;

  while ((match = vhostRegex.exec(confText)) !== null) {
    const header = match[1] ?? "*:80";
    const body = match[2] ?? "";

    const portMatch = /:(\d{2,5})/.exec(header);
    const port = portMatch?.[1] ? Number.parseInt(portMatch[1], 10) : 80;

    const serverNameMatch = /^\s*ServerName\s+(\S+)/im.exec(body);
    const serverName = serverNameMatch?.[1]?.trim() || "default-apache";

    const aliases = Array.from(
      body.matchAll(/^\s*ServerAlias\s+(.+)$/gim),
      (m) => (m[1] ?? "").trim().split(/\s+/)
    ).flat();

    const docRootMatch = /^\s*DocumentRoot\s+["']?([^"'\r\n]+)["']?/im.exec(body);
    const documentRoot = docRootMatch?.[1]?.trim() || null;

    const sslEngineOn = /^\s*SSLEngine\s+on\b/im.test(body);
    const sslCertMatch = /^\s*SSLCertificateFile\s+(\S+)/im.exec(body);
    const sslEnabled = sslEngineOn || Boolean(sslCertMatch) || port === 443;

    const domains = [serverName, ...aliases.filter(Boolean)];
    for (const domain of domains) {
      sites.push({
        name: serverName,
        domain,
        webServer: "apache",
        serviceStatus,
        port,
        documentRoot,
        upstreams: [],
        sslEnabled,
        sslDetails: sslCertMatch ? "SSLCertificateFile configured" : null,
      });
    }
  }

  return sites;
}

function parseApacheCtlSummary(
  vhostsDump: string,
  serviceStatus: string
): DiscoveredWebsiteInfo[] {
  const sites: DiscoveredWebsiteInfo[] = [];
  for (const line of vhostsDump.split(/\r?\n/)) {
    const m = /port\s+(\d+)\s+namevhost\s+(\S+)/i.exec(line);
    if (m?.[1] && m[2]) {
      const port = Number.parseInt(m[1], 10);
      const domain = m[2];
      sites.push({
        name: domain,
        domain,
        webServer: "apache",
        serviceStatus,
        port: Number.isFinite(port) ? port : 80,
        documentRoot: null,
        upstreams: [],
        sslEnabled: port === 443,
        sslDetails: null,
      });
    }
  }
  return sites;
}

export async function discoverLinuxApache(ssh: SshExecutor): Promise<ApacheDiscoveryInfo> {
  const [verRes, statusRes, vhostsRes, confRes] = await Promise.all([
    ssh.run("APACHE_VERSION"),
    ssh.run("APACHE_SERVICE_STATUS"),
    ssh.run("APACHE_VHOSTS_DUMP"),
    ssh.run("APACHE_CONF_DUMP"),
  ]);

  const verMatch = /Apache\/([^\s]+)/i.exec(verRes.stdout);
  const version = verMatch?.[1] ?? null;
  const serviceStatus = statusRes.stdout.trim() || "unknown";
  const installed =
    version !== null ||
    confRes.stdout.trim().length > 0 ||
    vhostsRes.stdout.trim().length > 0;

  if (!installed) {
    return {
      installed: false,
      version: null,
      serviceStatus: "not_installed",
      sites: [],
    };
  }

  let sites = parseApacheVirtualHostBlocks(confRes.stdout, serviceStatus);
  if (sites.length === 0) {
    sites = parseApacheCtlSummary(vhostsRes.stdout, serviceStatus);
  }

  return {
    installed: true,
    version,
    serviceStatus,
    sites,
  };
}
