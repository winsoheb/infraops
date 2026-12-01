import type {
  FilesystemUsageInfo,
  SshExecutor,
  StorageDeviceInfo,
  StorageDiscoveryInfo,
  StoragePartitionInfo,
} from "../discovery.types.js";

const EXCLUDED_FILESYSTEM_TYPES = new Set([
  "tmpfs",
  "devtmpfs",
  "squashfs",
  "overlay",
  "proc",
  "sysfs",
  "cgroup",
  "cgroup2",
  "devpts",
  "efivarfs",
  "securityfs",
  "debugfs",
  "tracefs",
  "fusectl",
  "configfs",
  "pstore",
  "mqueue",
  "hugetlbfs",
  "autofs",
  "rpc_pipefs",
  "binfmt_misc",
]);

const EXCLUDED_DEVICE_NAMES = new Set([
  "tmpfs",
  "devtmpfs",
  "udev",
  "none",
  "overlay",
  "shm",
]);

interface LsblkRawNode {
  name?: string;
  size?: number | string | null;
  type?: string;
  mountpoint?: string | null;
  fstype?: string | null;
  model?: string | null;
  children?: LsblkRawNode[];
}

interface PartitionParentInfo {
  parentDiskName: string;
  diskModel: string | null;
  diskSizeBytes: number | null;
  partitionName: string;
  filesystemType: string | null;
}

function toSizeBytes(raw: number | string | null | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw === "string") {
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function collectPartitionsRecursive(
  nodes: LsblkRawNode[],
  rootDiskName: string,
  rootDiskModel: string | null,
  rootDiskSize: number | null,
  partitionsOut: StoragePartitionInfo[],
  byDevicePath: Map<string, PartitionParentInfo>,
  byMountPoint: Map<string, PartitionParentInfo>
): void {
  for (const node of nodes) {
    const name = node.name?.trim();
    if (!name) continue;

    const sizeBytes = toSizeBytes(node.size);
    const fsType = node.fstype?.trim() || null;
    const mountPoint = node.mountpoint?.trim() || null;

    partitionsOut.push({
      name,
      sizeBytes,
      filesystemType: fsType,
      mountPoint,
    });

    const info: PartitionParentInfo = {
      parentDiskName: rootDiskName,
      diskModel: rootDiskModel,
      diskSizeBytes: rootDiskSize,
      partitionName: name,
      filesystemType: fsType,
    };

    byDevicePath.set(`/dev/${name}`, info);
    byDevicePath.set(name, info);
    if (mountPoint) {
      byMountPoint.set(mountPoint, info);
    }

    if (Array.isArray(node.children) && node.children.length > 0) {
      collectPartitionsRecursive(
        node.children,
        rootDiskName,
        rootDiskModel,
        rootDiskSize,
        partitionsOut,
        byDevicePath,
        byMountPoint
      );
    }
  }
}

function parseLsblk(lsblkJson: string): {
  devices: StorageDeviceInfo[];
  byDevicePath: Map<string, PartitionParentInfo>;
  byMountPoint: Map<string, PartitionParentInfo>;
} {
  const devices: StorageDeviceInfo[] = [];
  const byDevicePath = new Map<string, PartitionParentInfo>();
  const byMountPoint = new Map<string, PartitionParentInfo>();

  if (!lsblkJson.trim().startsWith("{")) {
    return { devices, byDevicePath, byMountPoint };
  }

  try {
    const parsed = JSON.parse(lsblkJson) as { blockdevices?: LsblkRawNode[] };
    for (const dev of parsed.blockdevices ?? []) {
      const devName = dev.name?.trim();
      if (!devName) continue;
      const devType = dev.type?.trim().toLowerCase() ?? "";
      if (devType === "loop" || devType === "rom") continue;

      const diskModel = dev.model?.trim() || null;
      const diskSizeBytes = toSizeBytes(dev.size);
      const partitions: StoragePartitionInfo[] = [];

      const selfInfo: PartitionParentInfo = {
        parentDiskName: devName,
        diskModel,
        diskSizeBytes,
        partitionName: devName,
        filesystemType: dev.fstype?.trim() || null,
      };
      byDevicePath.set(`/dev/${devName}`, selfInfo);
      byDevicePath.set(devName, selfInfo);
      if (dev.mountpoint?.trim()) {
        byMountPoint.set(dev.mountpoint.trim(), selfInfo);
      }

      if (Array.isArray(dev.children) && dev.children.length > 0) {
        collectPartitionsRecursive(
          dev.children,
          devName,
          diskModel,
          diskSizeBytes,
          partitions,
          byDevicePath,
          byMountPoint
        );
      }

      devices.push({
        deviceName: devName,
        diskModel,
        diskSizeBytes,
        partitions,
      });
    }
  } catch {
    // Ignore malformed lsblk JSON
  }

  return { devices, byDevicePath, byMountPoint };
}

interface InodeEntry {
  total: number;
  used: number;
  available: number;
  usagePercent: number;
}

function parseDfInodes(output: string): Map<string, InodeEntry> {
  const map = new Map<string, InodeEntry>();
  for (const line of output.split(/\r?\n/).slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 6) continue;
    const total = Number.parseInt(parts[1] ?? "", 10);
    const used = Number.parseInt(parts[2] ?? "", 10);
    const available = Number.parseInt(parts[3] ?? "", 10);
    const pct = Number.parseInt((parts[4] ?? "").replace("%", ""), 10);
    const mountPoint = parts.slice(5).join(" ");

    if (mountPoint && Number.isFinite(total)) {
      map.set(mountPoint, {
        total,
        used: Number.isFinite(used) ? used : 0,
        available: Number.isFinite(available) ? available : 0,
        usagePercent: Number.isFinite(pct) ? pct : 0,
      });
    }
  }
  return map;
}

function parseDfFilesystems(
  output: string,
  inodesByMount: Map<string, InodeEntry>,
  byDevicePath: Map<string, PartitionParentInfo>,
  byMountPoint: Map<string, PartitionParentInfo>
): FilesystemUsageInfo[] {
  const filesystems: FilesystemUsageInfo[] = [];
  const lines = output.split(/\r?\n/);
  const header = lines[0] ?? "";
  const hasTypeCol = header.includes("Type");
  const isKilobytes = header.includes("1024-blocks") || header.includes("1K-blocks");
  const multiplier = isKilobytes ? 1024 : 1;

  for (const line of lines.slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < (hasTypeCol ? 7 : 6)) continue;

    const rawSource = parts[0] ?? "";
    const rawFsType = hasTypeCol ? (parts[1] ?? null) : null;
    const offset = hasTypeCol ? 1 : 0;

    const totalBytes = Number.parseInt(parts[1 + offset] ?? "", 10) * multiplier;
    const usedBytes = Number.parseInt(parts[2 + offset] ?? "", 10) * multiplier;
    const availableBytes = Number.parseInt(parts[3 + offset] ?? "", 10) * multiplier;
    const usagePercent = Number.parseInt((parts[4 + offset] ?? "").replace("%", ""), 10);
    const mountPoint = parts.slice(5 + offset).join(" ");

    if (!rawSource || !mountPoint) continue;

    const normalizedSource = rawSource.toLowerCase();
    const normalizedFsType = rawFsType?.toLowerCase() ?? "";

    if (
      EXCLUDED_DEVICE_NAMES.has(normalizedSource) ||
      (normalizedFsType && EXCLUDED_FILESYSTEM_TYPES.has(normalizedFsType))
    ) {
      continue;
    }

    const parent = byDevicePath.get(rawSource) ?? byMountPoint.get(mountPoint);
    const inodes = inodesByMount.get(mountPoint);

    filesystems.push({
      deviceName: parent ? `/dev/${parent.parentDiskName}` : rawSource,
      partitionName: parent?.partitionName ?? null,
      diskModel: parent?.diskModel ?? null,
      diskSizeBytes: parent?.diskSizeBytes ?? null,
      filesystemType: rawFsType ?? parent?.filesystemType ?? null,
      mountPoint,
      isRoot: mountPoint === "/",
      totalBytes: Number.isFinite(totalBytes) ? totalBytes : 0,
      usedBytes: Number.isFinite(usedBytes) ? usedBytes : 0,
      availableBytes: Number.isFinite(availableBytes) ? availableBytes : 0,
      usagePercent: Number.isFinite(usagePercent) ? usagePercent : 0,
      inodeTotal: inodes?.total ?? null,
      inodeUsed: inodes?.used ?? null,
      inodeAvailable: inodes?.available ?? null,
      inodeUsagePercent: inodes?.usagePercent ?? null,
    });
  }

  return filesystems;
}

export async function discoverLinuxStorage(ssh: SshExecutor): Promise<StorageDiscoveryInfo> {
  const [lsblkRes, dfBytesRes, dfInodesRes] = await Promise.all([
    ssh.run("LSBLK_JSON"),
    ssh.run("DF_BYTES"),
    ssh.run("DF_INODES"),
  ]);

  const { devices, byDevicePath, byMountPoint } = parseLsblk(lsblkRes.stdout);
  const inodesByMount = parseDfInodes(dfInodesRes.stdout);
  const filesystems = parseDfFilesystems(
    dfBytesRes.stdout,
    inodesByMount,
    byDevicePath,
    byMountPoint
  );

  const rootFilesystem = filesystems.find((fs) => fs.isRoot) ?? null;

  // Keep physical disk total separate from filesystem capacity total
  const totalDiskBytes = devices.reduce((sum, d) => sum + (d.diskSizeBytes ?? 0), 0);
  const totalFilesystemBytes = filesystems.reduce((sum, fs) => sum + fs.totalBytes, 0);
  const capacityBasisBytes = totalDiskBytes > 0 ? totalDiskBytes : totalFilesystemBytes;
  const totalDiskGb = Math.round((capacityBasisBytes / (1024 * 1024 * 1024)) * 100) / 100;

  return {
    devices,
    filesystems,
    rootFilesystem,
    totalDiskBytes,
    totalDiskGb,
    totalFilesystemBytes,
  };
}
