export interface ServerCredentialSummary {
  id: string;
  name: string;
  authType: "SSH_KEY" | "PASSWORD" | "CERTIFICATE";
  username: string;
  isManaged?: boolean;
  keyAlgorithm?: string | null;
  publicKey?: string | null;
  fingerprint?: string | null;
  status?: "ACTIVE" | "ROTATED" | "REVOKED";
  rotatedFromId?: string | null;
  revokedAt?: string | null;
  createdAt?: string;
  _count?: { servers: number };
}

export interface ServerHardwareDto {
  cpuModel: string | null;
  cpuVendor: string | null;
  architecture: string | null;
  physicalCpuCount?: number | null;
  totalCores: number | null;
  totalThreads: number | null;
  cpuFrequencyMhz?: number | null;
  ramTotalBytes: number | null;
  ramAvailableBytes: number | null;
  ramUsedBytes: number | null;
  ramFreeBytes?: number | null;
  swapTotalBytes?: number | null;
  swapUsedBytes?: number | null;
  swapFreeBytes?: number | null;
  lastDiscoveredAt?: string;
}

export interface ServerDiskDto {
  id: string;
  deviceName: string;
  diskModel: string | null;
  diskSizeBytes: number | null;
  partitionName: string | null;
  filesystemType: string | null;
  mountPoint: string;
  isRoot: boolean;
  totalBytes: number | null;
  usedBytes: number | null;
  availableBytes: number | null;
  usagePercent: number;
  inodeTotal: number | null;
  inodeUsed: number | null;
  inodeAvailable: number | null;
  inodeUsagePercent: number | null;
}

export interface ServerNetworkInterfaceDto {
  id: string;
  interfaceName: string;
  macAddress: string | null;
  ipv4Address: string | null;
  ipv6Address: string | null;
  ipv4Addresses: string[];
  ipv6Addresses: string[];
  state: string;
  rxBytes: number | null;
  txBytes: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

export interface DiscoveryJobHistoryDto {
  id: string;
  targetRange: string;
  status: string;
  triggeredBy: string | null;
  errorDetails: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ServerAssetListItem {
  id: string;
  name: string;
  type: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  location: string | null;
  tags: string[];
  createdAt: string;
  server: {
    id: string;
    hostname: string;
    osType: string;
    osVersion: string | null;
    kernelVersion: string | null;
    cpuCores: number | null;
    ramTotalMb: number | null;
    diskTotalGb: number | null;
    sshPort: number;
    environment?: string | null;
    sshHostFingerprint?: string | null;
    lastDiscoveredAt: string | null;
    credential: ServerCredentialSummary | null;
    disksCount: number;
    interfacesCount: number;
    hardware: ServerHardwareDto | null;
  } | null;
}

export interface ServerAssetDetail {
  id: string;
  name: string;
  type: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  location: string | null;
  tags: string[];
  discoveryJobs: DiscoveryJobHistoryDto[];
  server: {
    id: string;
    hostname: string;
    osType: string;
    osVersion: string | null;
    kernelVersion: string | null;
    cpuCores: number | null;
    ramTotalMb: number | null;
    diskTotalGb: number | null;
    sshPort: number;
    environment?: string | null;
    sshHostFingerprint?: string | null;
    lastDiscoveredAt: string | null;
    credential: ServerCredentialSummary | null;
    hardware: ServerHardwareDto | null;
    disks: ServerDiskDto[];
    networkInterfaces: ServerNetworkInterfaceDto[];
  } | null;
}
