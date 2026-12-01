export type AuthType = "PASSWORD" | "SSH_KEY" | "CERTIFICATE";

export interface SshCommandResult {
  commandId: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  truncated: boolean;
  durationMs: number;
}

export interface SshExecutor {
  run(commandId: DiscoveryCommandId): Promise<SshCommandResult>;
}

/**
 * Exhaustive allowlist of safe, read-only discovery commands.
 * Arbitrary shell commands are never accepted or executed.
 */
export const ALLOWED_DISCOVERY_COMMANDS = {
  // System
  HOSTNAMECTL: "hostnamectl 2>/dev/null || true",
  UNAME_ALL: "uname -s -n -r -m",
  OS_RELEASE: "cat /etc/os-release 2>/dev/null || true",
  UPTIME_SINCE: "uptime -s 2>/dev/null || true",
  UPTIME_PRETTY: "uptime -p 2>/dev/null || uptime",
  // Hardware
  LSCPU_JSON: "lscpu -J 2>/dev/null || true",
  LSCPU_TEXT: "lscpu 2>/dev/null || true",
  FREE_BYTES: "free -b 2>/dev/null || true",
  PROC_MEMINFO: "cat /proc/meminfo 2>/dev/null || true",
  // Storage
  LSBLK_JSON: "lsblk -J -b -o NAME,SIZE,TYPE,MOUNTPOINT,FSTYPE,MODEL 2>/dev/null || true",
  DF_BYTES: "df -B1 -P -T 2>/dev/null || df -P -k 2>/dev/null || true",
  DF_INODES: "df -i -P 2>/dev/null || true",
  // Network
  IP_ADDR_JSON: "ip -j address 2>/dev/null || true",
  IP_LINK_STATS_JSON: "ip -j -s link 2>/dev/null || true",
  SYS_CLASS_NET_STATS:
    "sh -c 'for d in /sys/class/net/*; do n=$(basename \"$d\"); [ -d \"$d/statistics\" ] && printf \"%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n\" \"$n\" \"$(cat \"$d/statistics/rx_bytes\" 2>/dev/null || echo 0)\" \"$(cat \"$d/statistics/tx_bytes\" 2>/dev/null || echo 0)\" \"$(cat \"$d/statistics/rx_packets\" 2>/dev/null || echo 0)\" \"$(cat \"$d/statistics/tx_packets\" 2>/dev/null || echo 0)\" \"$(cat \"$d/statistics/rx_errors\" 2>/dev/null || echo 0)\" \"$(cat \"$d/statistics/tx_errors\" 2>/dev/null || echo 0)\"; done' 2>/dev/null || true",
  PROC_NET_DEV: "cat /proc/net/dev 2>/dev/null || true",
  // Software
  DPKG_LIST: "dpkg-query -W -f='${Package}\\t${Version}\\t${Architecture}\\n' 2>/dev/null | head -n 500 || true",
  RPM_LIST: "rpm -qa --qf '%{NAME}\\t%{VERSION}-%{RELEASE}\\t%{ARCH}\\n' 2>/dev/null | head -n 500 || true",
  APK_LIST: "apk info -v 2>/dev/null | head -n 500 || true",
  RUNTIMES_CHECK:
    "sh -c 'for c in node python3 go java php ruby docker nginx apache2 httpd caddy; do p=$(command -v $c 2>/dev/null); if [ -n \"$p\" ]; then v=$($c --version 2>&1 | head -n 1); [ -z \"$v\" ] && v=$($c -v 2>&1 | head -n 1); echo \"$c=$v\"; fi; done' 2>/dev/null || true",
  SECURITY_AGENTS_CHECK:
    "sh -c 'for c in fail2ban-client ufw auditd aide clamscan osqueryd wazuh-agent falconctl; do p=$(command -v $c 2>/dev/null); [ -n \"$p\" ] && echo \"$c=$p\"; done' 2>/dev/null || true",
  // Services
  SYSTEMCTL_SERVICES_JSON: "systemctl list-units --type=service --all --no-pager --no-legend --output=json 2>/dev/null | head -c 524288 || true",
  SYSTEMCTL_SERVICES_TEXT: "systemctl list-units --type=service --all --no-pager --no-legend 2>/dev/null | head -n 300 || true",
  SYSTEMCTL_UNIT_FILES: "systemctl list-unit-files --type=service --no-pager --no-legend 2>/dev/null | head -n 400 || true",
  // Docker
  DOCKER_VERSION: "docker --version 2>/dev/null || true",
  DOCKER_COMPOSE_VERSION: "docker compose version 2>/dev/null || docker-compose --version 2>/dev/null || true",
  DOCKER_INFO_JSON: "docker info --format '{{json .}}' 2>/dev/null || true",
  DOCKER_PS_JSON: "docker ps -a --no-trunc --format '{{json .}}' 2>/dev/null | head -n 200 || true",
  DOCKER_INSPECT_META:
    "sh -c 'ids=$(docker ps -aq 2>/dev/null | head -n 100); [ -n \"$ids\" ] && docker inspect --format \"{{.Id}}\\t{{.HostConfig.RestartPolicy.Name}}\\t{{if .State.Health}}{{.State.Health.Status}}{{end}}\" $ids' 2>/dev/null || true",
  DOCKER_NETWORKS_JSON: "docker network ls --format '{{json .}}' 2>/dev/null || true",
  DOCKER_VOLUMES_JSON: "docker volume ls --format '{{json .}}' 2>/dev/null || true",
  // Monitoring
  CPU_LOAD_PROC_STAT:
    "sh -c 'cat /proc/loadavg 2>/dev/null; grep \"^cpu \" /proc/stat 2>/dev/null; sleep 0.2; grep \"^cpu \" /proc/stat 2>/dev/null; nproc 2>/dev/null' || true",
  DOCKER_MONITOR_PS:
    "docker ps -a --no-trunc --format '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}\t{{.RunningFor}}' 2>/dev/null | head -n 200 || true",
  DOCKER_MONITOR_INSPECT:
    "sh -c 'ids=$(docker ps -aq 2>/dev/null | head -n 100); [ -n \"$ids\" ] && docker inspect --format \"{{.Id}}\\t{{.RestartCount}}\\t{{.State.StartedAt}}\\t{{if .State.Health}}{{.State.Health.Status}}{{end}}\" $ids' 2>/dev/null || true",
  // Webserver / Nginx / Apache
  SS_LISTEN_TCP: "ss -tlnp 2>/dev/null || netstat -tln 2>/dev/null || true",
  NGINX_VERSION: "nginx -v 2>&1 || true",
  NGINX_SERVICE_STATUS: "systemctl is-active nginx 2>/dev/null || true",
  NGINX_CONF_DUMP:
    "nginx -T 2>/dev/null | head -c 524288 || cat /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | head -c 524288 || true",
  APACHE_VERSION: "apache2 -v 2>/dev/null || httpd -v 2>/dev/null || true",
  APACHE_SERVICE_STATUS: "systemctl is-active apache2 2>/dev/null || systemctl is-active httpd 2>/dev/null || true",
  APACHE_VHOSTS_DUMP: "apache2ctl -S 2>/dev/null || httpd -S 2>/dev/null || true",
  APACHE_CONF_DUMP:
    "cat /etc/apache2/sites-enabled/*.conf /etc/httpd/conf.d/*.conf 2>/dev/null | head -c 524288 || true",
  CADDY_VERSION: "caddy version 2>/dev/null || true",
  // Controlled Automation Runbooks
  RUNBOOK_SYSTEM_HEALTH_CHECK: "uptime && free -m",
  RUNBOOK_DISK_USAGE_INSPECT: "df -hP",
  RUNBOOK_FAILED_SERVICES_INSPECT: "systemctl --failed --no-pager",
  RUNBOOK_DOCKER_PS_INSPECT: 'docker ps -a --format "table {{.Names}}\t{{.Status}}\t{{.Image}}"',
  RUNBOOK_NGINX_CONFIG_TEST: "nginx -t",
  RUNBOOK_JOURNALCTL_RECENT_ERRORS: "journalctl -p err -n 50 --no-pager",
} as const;

export type DiscoveryCommandId = keyof typeof ALLOWED_DISCOVERY_COMMANDS;

export interface SystemDiscoveryInfo {
  hostname: string;
  osDistribution: string;
  osVersion: string | null;
  kernelVersion: string;
  architecture: string;
  uptime: string | null;
  bootTime: string | null;
  ipAddresses: string[];
}

export interface HardwareDiscoveryInfo {
  cpuModel: string | null;
  cpuVendor: string | null;
  architecture: string | null;
  physicalCpuCount: number | null;
  totalCores: number | null;
  totalThreads: number | null;
  cpuFrequencyMhz: number | null;
  totalRamBytes: number | null;
  availableRamBytes: number | null;
  usedRamBytes: number | null;
  freeRamBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  swapFreeBytes: number | null;
}

export interface StoragePartitionInfo {
  name: string;
  sizeBytes: number | null;
  filesystemType: string | null;
  mountPoint: string | null;
}

export interface StorageDeviceInfo {
  deviceName: string;
  diskModel: string | null;
  diskSizeBytes: number | null;
  partitions: StoragePartitionInfo[];
}

export interface FilesystemUsageInfo {
  deviceName: string;
  partitionName: string | null;
  diskModel: string | null;
  diskSizeBytes: number | null;
  filesystemType: string | null;
  mountPoint: string;
  isRoot: boolean;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  inodeTotal: number | null;
  inodeUsed: number | null;
  inodeAvailable: number | null;
  inodeUsagePercent: number | null;
}

export interface StorageDiscoveryInfo {
  devices: StorageDeviceInfo[];
  filesystems: FilesystemUsageInfo[];
  rootFilesystem: FilesystemUsageInfo | null;
  totalDiskBytes: number;
  totalDiskGb: number;
  totalFilesystemBytes: number;
}

export interface NetworkInterfaceInfo {
  interfaceName: string;
  macAddress: string | null;
  ipv4Address: string | null;
  ipv6Address: string | null;
  ipv4Addresses: string[];
  ipv6Addresses: string[];
  interfaceState: string;
  rxBytes: number | null;
  txBytes: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

export interface NetworkDiscoveryInfo {
  interfaces: NetworkInterfaceInfo[];
}

export interface SoftwarePackageInfo {
  name: string;
  version: string;
  architecture: string | null;
  packageManager: "dpkg" | "rpm" | "apk" | "runtime" | "security";
  isRuntime: boolean;
  isSecurityAgent: boolean;
}

export interface SoftwareDiscoveryInfo {
  packageManager: "dpkg" | "rpm" | "apk" | "unknown";
  packageCount: number;
  packages: SoftwarePackageInfo[];
  installedRuntimes: Record<string, string>;
  securityAgents: string[];
}

export interface SystemdServiceInfo {
  name: string;
  loadState: string;
  activeState: string;
  subState: string;
  enabledState: string;
  description: string;
  isFailed: boolean;
}

export interface ServicesDiscoveryInfo {
  initSystem: "systemd" | "unknown";
  totalCount: number;
  activeCount: number;
  failedCount: number;
  failedServices: SystemdServiceInfo[];
  services: SystemdServiceInfo[];
}

export interface DockerContainerInfo {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  healthStatus: string | null;
  restartPolicy: string | null;
  ports: string;
}

export interface DockerDiscoveryInfo {
  installed: boolean;
  daemonReachable: boolean;
  serverVersion: string | null;
  composeVersion: string | null;
  networks: string[];
  volumes: string[];
  containersTotal: number;
  containersRunning: number;
  containers: DockerContainerInfo[];
}

export interface DiscoveredWebsiteInfo {
  name: string;
  domain: string;
  webServer: "nginx" | "apache" | "caddy";
  serviceStatus: string;
  port: number;
  documentRoot: string | null;
  upstreams: string[];
  sslEnabled: boolean;
  sslDetails: string | null;
}

export interface NginxDiscoveryInfo {
  installed: boolean;
  version: string | null;
  serviceStatus: string;
  sites: DiscoveredWebsiteInfo[];
}

export interface ApacheDiscoveryInfo {
  installed: boolean;
  version: string | null;
  serviceStatus: string;
  sites: DiscoveredWebsiteInfo[];
}

export interface WebserverInstanceInfo {
  name: "nginx" | "apache" | "caddy";
  version: string;
  listeningPorts: number[];
}

export interface WebserverDiscoveryInfo {
  webservers: WebserverInstanceInfo[];
  httpListeners: Array<{ port: number; process: string | null; address: string }>;
}

export interface FullLinuxDiscoveryReport {
  discoveredAt: string;
  system?: SystemDiscoveryInfo;
  hardware?: HardwareDiscoveryInfo;
  storage?: StorageDiscoveryInfo;
  network?: NetworkDiscoveryInfo;
  software?: SoftwareDiscoveryInfo;
  services?: ServicesDiscoveryInfo;
  docker?: DockerDiscoveryInfo;
  nginx?: NginxDiscoveryInfo;
  apache?: ApacheDiscoveryInfo;
  webserver?: WebserverDiscoveryInfo;
  websites?: DiscoveredWebsiteInfo[];
  moduleErrors: Record<string, string>;
}
