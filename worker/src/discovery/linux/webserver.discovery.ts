import type {
  SshExecutor,
  WebserverDiscoveryInfo,
  WebserverInstanceInfo,
} from "../discovery.types.js";

function parseListeningPorts(ssOutput: string): Array<{
  port: number;
  process: string | null;
  address: string;
}> {
  const listeners: Array<{ port: number; process: string | null; address: string }> = [];

  for (const rawLine of ssOutput.split(/\r?\n/).slice(1)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const localAddr = parts[3];
    if (!localAddr) continue;

    const lastColon = localAddr.lastIndexOf(":");
    if (lastColon === -1) continue;

    const port = Number.parseInt(localAddr.slice(lastColon + 1), 10);
    if (!Number.isFinite(port)) continue;

    if (port === 80 || port === 443 || port === 8080 || port === 8443) {
      const procMatch = /users:\(\("([^"]+)"/.exec(line);
      listeners.push({
        port,
        address: localAddr.slice(0, lastColon),
        process: procMatch?.[1] ?? null,
      });
    }
  }

  return listeners;
}

export async function discoverLinuxWebserver(ssh: SshExecutor): Promise<WebserverDiscoveryInfo> {
  const [ssRes, nginxRes, apacheRes, caddyRes] = await Promise.all([
    ssh.run("SS_LISTEN_TCP"),
    ssh.run("NGINX_VERSION"),
    ssh.run("APACHE_VERSION"),
    ssh.run("CADDY_VERSION"),
  ]);

  const httpListeners = parseListeningPorts(ssRes.stdout);
  const webservers: WebserverInstanceInfo[] = [];

  const portsFor = (names: string[]): number[] =>
    httpListeners
      .filter((l) => l.process && names.some((n) => l.process?.toLowerCase().includes(n)))
      .map((l) => l.port);

  const nginxMatch = /nginx\/([^\s]+)/i.exec(nginxRes.stdout);
  if (nginxMatch?.[1]) {
    webservers.push({
      name: "nginx",
      version: nginxMatch[1],
      listeningPorts: portsFor(["nginx"]),
    });
  }

  const apacheMatch = /Apache\/([^\s]+)/i.exec(apacheRes.stdout);
  if (apacheMatch?.[1]) {
    webservers.push({
      name: "apache",
      version: apacheMatch[1],
      listeningPorts: portsFor(["apache", "httpd"]),
    });
  }

  const caddyLine = caddyRes.stdout.trim();
  if (caddyLine.startsWith("v") || caddyLine.toLowerCase().includes("caddy")) {
    webservers.push({
      name: "caddy",
      version: caddyLine.split(/\s+/)[0] ?? caddyLine,
      listeningPorts: portsFor(["caddy"]),
    });
  }

  return {
    webservers,
    httpListeners,
  };
}
