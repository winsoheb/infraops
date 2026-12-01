import type {
  DiscoveredWebsiteInfo,
  NginxDiscoveryInfo,
  SshExecutor,
} from "../discovery.types.js";

function extractNginxServerBlocks(confText: string): string[] {
  const blocks: string[] = [];
  const regex = /\bserver\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(confText)) !== null) {
    let depth = 1;
    let idx = match.index + match[0].length;
    const start = idx;

    while (idx < confText.length && depth > 0) {
      const ch = confText[idx];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      idx++;
    }

    if (depth === 0) {
      blocks.push(confText.slice(start, idx - 1));
    }
  }

  return blocks;
}

function parseNginxBlock(
  block: string,
  serviceStatus: string
): DiscoveredWebsiteInfo[] {
  const sites: DiscoveredWebsiteInfo[] = [];
  const cleaned = block
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, "").trim())
    .join("\n");

  const listenMatches = Array.from(cleaned.matchAll(/\blisten\s+([^;]+);/g));
  const ports = new Set<number>();
  let sslEnabled = false;

  for (const m of listenMatches) {
    const raw = m[1] ?? "";
    if (/\bssl\b/i.test(raw)) sslEnabled = true;
    const portMatch = /(?:^|:|\s)(\d{2,5})(?:\s|$)/.exec(raw);
    if (portMatch?.[1]) {
      const port = Number.parseInt(portMatch[1], 10);
      if (Number.isFinite(port)) {
        ports.add(port);
        if (port === 443) sslEnabled = true;
      }
    }
  }
  if (ports.size === 0) ports.add(80);

  const sslCertMatch = /\bssl_certificate\s+([^;]+);/.exec(cleaned);
  if (sslCertMatch?.[1]) sslEnabled = true;

  const serverNameMatch = /\bserver_name\s+([^;]+);/.exec(cleaned);
  const domains = (serverNameMatch?.[1] ?? "_")
    .split(/\s+/)
    .map((d) => d.trim())
    .filter((d) => d && d !== "_");

  const effectiveDomains = domains.length > 0 ? domains : ["default-nginx"];
  const rootMatch = /\broot\s+([^;]+);/.exec(cleaned);
  const documentRoot = rootMatch?.[1]?.trim() || null;

  const upstreams = Array.from(
    cleaned.matchAll(/\bproxy_pass\s+([^;]+);/g),
    (m) => (m[1] ?? "").trim()
  ).filter(Boolean);

  for (const domain of effectiveDomains) {
    for (const port of ports) {
      sites.push({
        name: domain,
        domain,
        webServer: "nginx",
        serviceStatus,
        port,
        documentRoot,
        upstreams,
        sslEnabled,
        sslDetails: sslCertMatch?.[1]?.trim() ? "ssl_certificate configured" : null,
      });
    }
  }

  return sites;
}

export async function discoverLinuxNginx(ssh: SshExecutor): Promise<NginxDiscoveryInfo> {
  const [verRes, statusRes, confRes] = await Promise.all([
    ssh.run("NGINX_VERSION"),
    ssh.run("NGINX_SERVICE_STATUS"),
    ssh.run("NGINX_CONF_DUMP"),
  ]);

  const verMatch = /nginx\/([^\s]+)/i.exec(verRes.stdout);
  const version = verMatch?.[1] ?? null;
  const serviceStatus = statusRes.stdout.trim() || "unknown";
  const installed = version !== null || confRes.stdout.trim().length > 0;

  if (!installed) {
    return {
      installed: false,
      version: null,
      serviceStatus: "not_installed",
      sites: [],
    };
  }

  const blocks = extractNginxServerBlocks(confRes.stdout);
  const sites = blocks.flatMap((b) => parseNginxBlock(b, serviceStatus));

  return {
    installed: true,
    version,
    serviceStatus,
    sites,
  };
}
