import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import type {
  DiscoveryCommandId,
  SshCommandResult,
  SshExecutor,
} from "../discovery.types.js";
import { discoverLinuxHardware } from "../linux/hardware.discovery.js";
import { discoverLinuxNetwork } from "../linux/network.discovery.js";
import { discoverLinuxStorage } from "../linux/storage.discovery.js";
import {
  executeLinuxDiscovery,
  persistDiscoveryReport,
} from "../../processors/discovery.processor.js";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";

function createMockSsh(
  responses: Partial<Record<DiscoveryCommandId, string>>,
  failOn: Set<DiscoveryCommandId> = new Set()
): SshExecutor {
  return {
    async run(commandId: DiscoveryCommandId): Promise<SshCommandResult> {
      if (failOn.has(commandId)) {
        throw new Error(`SSH connection lost during ${commandId}`);
      }
      return {
        commandId,
        stdout: responses[commandId] ?? "",
        stderr: "",
        exitCode: 0,
        truncated: false,
        durationMs: 1,
      };
    },
  };
}

describe("Linux Hardware Discovery", () => {
  it("parses CPU and memory metrics from lscpu JSON and free -b", async () => {
    const ssh = createMockSsh({
      LSCPU_JSON: JSON.stringify({
        lscpu: [
          { field: "Architecture:", data: "x86_64" },
          { field: "CPU(s):", data: "16" },
          { field: "Vendor ID:", data: "GenuineIntel" },
          { field: "Model name:", data: "Intel(R) Xeon(R) Gold 6226R" },
          { field: "Core(s) per socket:", data: "8" },
          { field: "Socket(s):", data: "2" },
          { field: "CPU max MHz:", data: "3900.0000" },
        ],
      }),
      FREE_BYTES: [
        "               total        used        free      shared  buff/cache   available",
        "Mem:     34359738368  8589934592 17179869184   134217728  8589934592 25769803776",
        "Swap:     4294967296   536870912  3758096384",
      ].join("\n"),
    });

    const hw = await discoverLinuxHardware(ssh);
    assert.equal(hw.cpuModel, "Intel(R) Xeon(R) Gold 6226R");
    assert.equal(hw.cpuVendor, "GenuineIntel");
    assert.equal(hw.architecture, "x86_64");
    assert.equal(hw.physicalCpuCount, 2);
    assert.equal(hw.totalCores, 16);
    assert.equal(hw.totalThreads, 16);
    assert.equal(hw.cpuFrequencyMhz, 3900);
    assert.equal(hw.totalRamBytes, 34359738368);
    assert.equal(hw.usedRamBytes, 8589934592);
    assert.equal(hw.freeRamBytes, 17179869184);
    assert.equal(hw.availableRamBytes, 25769803776);
    assert.equal(hw.swapTotalBytes, 4294967296);
    assert.equal(hw.swapUsedBytes, 536870912);
    assert.equal(hw.swapFreeBytes, 3758096384);
  });

  it("falls back to /proc/meminfo and text lscpu when optional JSON/free are missing", async () => {
    const ssh = createMockSsh({
      LSCPU_TEXT: [
        "Architecture:          aarch64",
        "CPU(s):                4",
        "Vendor ID:             ARM",
        "Model name:            Neoverse-N1",
        "CPU MHz:               2500.5",
      ].join("\n"),
      PROC_MEMINFO: [
        "MemTotal:        8192000 kB",
        "MemFree:         2048000 kB",
        "MemAvailable:    6144000 kB",
        "SwapTotal:       1024000 kB",
        "SwapFree:         512000 kB",
      ].join("\n"),
    });

    const hw = await discoverLinuxHardware(ssh);
    assert.equal(hw.architecture, "aarch64");
    assert.equal(hw.totalCores, 4);
    assert.equal(hw.cpuFrequencyMhz, 2500.5);
    assert.equal(hw.totalRamBytes, 8192000 * 1024);
    assert.equal(hw.availableRamBytes, 6144000 * 1024);
    assert.equal(hw.usedRamBytes, (8192000 - 6144000) * 1024);
    assert.equal(hw.swapTotalBytes, 1024000 * 1024);
    assert.equal(hw.swapUsedBytes, 512000 * 1024);
  });
});

describe("Linux Storage Discovery", () => {
  it("handles multiple disks, partitions, root filesystem, inodes, and excludes tmpfs", async () => {
    const ssh = createMockSsh({
      LSBLK_JSON: JSON.stringify({
        blockdevices: [
          {
            name: "sda",
            size: 100000000000,
            type: "disk",
            model: "Samsung SSD 870",
            children: [
              { name: "sda1", size: 1073741824, type: "part", fstype: "ext4", mountpoint: "/boot" },
              { name: "sda2", size: 98926258176, type: "part", fstype: "ext4", mountpoint: "/" },
            ],
          },
          {
            name: "nvme0n1",
            size: 500000000000,
            type: "disk",
            model: "WD Black SN850",
            children: [
              { name: "nvme0n1p1", size: 500000000000, type: "part", fstype: "xfs", mountpoint: "/mnt/data" },
            ],
          },
        ],
      }),
      DF_BYTES: [
        "Filesystem     Type     1B-blocks        Used   Available Capacity Mounted on",
        "/dev/sda2      ext4   96000000000 32000000000 60000000000      35% /",
        "/dev/sda1      ext4    1000000000   250000000   700000000      27% /boot",
        "/dev/nvme0n1p1 xfs   490000000000 10000000000 480000000000      2% /mnt/data",
        "tmpfs          tmpfs   4000000000           0  4000000000       0% /run",
        "devtmpfs       devtmpfs 4000000000          0  4000000000       0% /dev",
      ].join("\n"),
      DF_INODES: [
        "Filesystem      Inodes  IUsed   IFree IUse% Mounted on",
        "/dev/sda2      6000000 150000 5850000    3% /",
        "/dev/sda1        65536    412   65124    1% /boot",
        "/dev/nvme0n1p1 1000000   5000  995000    1% /mnt/data",
      ].join("\n"),
    });

    const storage = await discoverLinuxStorage(ssh);
    assert.equal(storage.devices.length, 2);
    assert.equal(storage.filesystems.length, 3);
    assert.ok(storage.rootFilesystem);
    assert.equal(storage.rootFilesystem?.mountPoint, "/");
    assert.equal(storage.rootFilesystem?.isRoot, true);
    assert.equal(storage.rootFilesystem?.deviceName, "/dev/sda");
    assert.equal(storage.rootFilesystem?.diskModel, "Samsung SSD 870");
    assert.equal(storage.rootFilesystem?.inodeTotal, 6000000);
    assert.equal(storage.rootFilesystem?.inodeUsed, 150000);
    assert.equal(storage.totalDiskBytes, 600000000000);
    assert.notEqual(storage.totalDiskBytes, storage.totalFilesystemBytes);
  });

  it("handles missing lsblk gracefully using df output", async () => {
    const ssh = createMockSsh({
      DF_BYTES: [
        "Filesystem 1024-blocks    Used Available Capacity Mounted on",
        "/dev/vda1    40000000 10000000  30000000      25% /",
      ].join("\n"),
    });

    const storage = await discoverLinuxStorage(ssh);
    assert.equal(storage.devices.length, 0);
    assert.equal(storage.filesystems.length, 1);
    assert.equal(storage.filesystems[0]?.isRoot, true);
    assert.equal(storage.filesystems[0]?.totalBytes, 40000000 * 1024);
  });
});

describe("Linux Network Discovery", () => {
  it("parses IPv4, IPv6, MAC, state, and /sys/class/net traffic counters", async () => {
    const ssh = createMockSsh({
      IP_ADDR_JSON: JSON.stringify([
        {
          ifname: "eth0",
          operstate: "UP",
          address: "52:54:00:12:34:56",
          addr_info: [
            { family: "inet", local: "10.0.10.25", prefixlen: 24 },
            { family: "inet6", local: "fe80::5054:ff:fe12:3456", prefixlen: 64 },
          ],
        },
      ]),
      SYS_CLASS_NET_STATS: "eth0\t123456\t654321\t1000\t2000\t2\t1\n",
    });

    const net = await discoverLinuxNetwork(ssh);
    assert.equal(net.interfaces.length, 1);
    const eth0 = net.interfaces[0];
    assert.ok(eth0);
    assert.equal(eth0.interfaceName, "eth0");
    assert.equal(eth0.macAddress, "52:54:00:12:34:56");
    assert.equal(eth0.ipv4Address, "10.0.10.25");
    assert.equal(eth0.ipv6Address, "fe80::5054:ff:fe12:3456");
    assert.equal(eth0.interfaceState, "UP");
    assert.equal(eth0.rxBytes, 123456);
    assert.equal(eth0.txBytes, 654321);
    assert.equal(eth0.rxPackets, 1000);
    assert.equal(eth0.txPackets, 2000);
    assert.equal(eth0.rxErrors, 2);
    assert.equal(eth0.txErrors, 1);
  });
});

describe("Discovery Orchestration & Partial Failure Handling", () => {
  it("continues with partial success when SSH fails on an individual module", async () => {
    const ssh = createMockSsh(
      {
        UNAME_ALL: "Linux web-01 6.8.0-45-generic x86_64",
        OS_RELEASE: 'NAME="Ubuntu"\nVERSION_ID="24.04"',
        LSCPU_JSON: JSON.stringify({
          lscpu: [{ field: "CPU(s):", data: "4" }],
        }),
        IP_ADDR_JSON: JSON.stringify([
          { ifname: "eth0", operstate: "UP", address: "00:11:22:33:44:55", addr_info: [] },
        ]),
      },
      new Set<DiscoveryCommandId>(["DF_BYTES"])
    );

    const progressMarks: number[] = [];
    const report = await executeLinuxDiscovery(ssh, "FULL_INVENTORY", async (p) => {
      progressMarks.push(p);
    });

    assert.deepEqual(progressMarks, [20, 40, 60, 80, 85, 90, 93, 96]);
    assert.ok(report.system);
    assert.ok(report.hardware);
    assert.equal(report.storage, undefined);
    assert.ok(report.moduleErrors.storage?.includes("SSH connection lost"));
    assert.ok(report.network);
  });
});

describe("PostgreSQL Persistence Integration", () => {
  const createdAssetIds: string[] = [];

  after(async () => {
    if (createdAssetIds.length > 0) {
      await prisma.asset.deleteMany({
        where: { id: { in: createdAssetIds } },
      });
    }
    await closePrismaConnection();
  });

  it("upserts ServerHardware, ServerDisk, and ServerNetworkInterface without duplicates on repeated discovery", async () => {
    const asset = await prisma.asset.create({
      data: {
        name: "Manual Asset Name",
        type: "SERVER",
        status: "UNKNOWN",
        ipAddress: "10.20.30.40",
        location: "Rack-A1",
        tags: ["prod"],
        server: {
          create: {
            hostname: "initial-host",
            osType: "Linux",
            sshPort: 2222,
          },
        },
      },
      include: { server: true },
    });

    createdAssetIds.push(asset.id);
    assert.ok(asset.server);
    const serverId = asset.server.id;

    const sampleReport = {
      discoveredAt: new Date().toISOString(),
      system: {
        hostname: "prod-ubuntu-01",
        osDistribution: "Ubuntu",
        osVersion: "24.04",
        kernelVersion: "6.8.0-45-generic",
        architecture: "x86_64",
        uptime: "up 5 days",
        bootTime: "2026-11-25 10:00:00",
        ipAddresses: ["10.20.30.40"],
      },
      hardware: {
        cpuModel: "AMD EPYC 7543",
        cpuVendor: "AuthenticAMD",
        architecture: "x86_64",
        physicalCpuCount: 1,
        totalCores: 8,
        totalThreads: 16,
        cpuFrequencyMhz: 2800,
        totalRamBytes: 17179869184,
        availableRamBytes: 12000000000,
        usedRamBytes: 5179869184,
        freeRamBytes: 8000000000,
        swapTotalBytes: 2147483648,
        swapUsedBytes: 0,
        swapFreeBytes: 2147483648,
      },
      storage: {
        devices: [],
        filesystems: [
          {
            deviceName: "/dev/sda",
            partitionName: "sda1",
            diskModel: "QEMU HARDDISK",
            diskSizeBytes: 100000000000,
            filesystemType: "ext4",
            mountPoint: "/",
            isRoot: true,
            totalBytes: 98000000000,
            usedBytes: 25000000000,
            availableBytes: 73000000000,
            usagePercent: 26,
            inodeTotal: 6000000,
            inodeUsed: 120000,
            inodeAvailable: 5880000,
            inodeUsagePercent: 2,
          },
          {
            deviceName: "/dev/sdb",
            partitionName: "sdb1",
            diskModel: "QEMU HARDDISK",
            diskSizeBytes: 200000000000,
            filesystemType: "xfs",
            mountPoint: "/var/data",
            isRoot: false,
            totalBytes: 198000000000,
            usedBytes: 10000000000,
            availableBytes: 188000000000,
            usagePercent: 5,
            inodeTotal: 10000000,
            inodeUsed: 5000,
            inodeAvailable: 9995000,
            inodeUsagePercent: 1,
          },
        ],
        rootFilesystem: null,
        totalDiskBytes: 300000000000,
        totalDiskGb: 279.4,
        totalFilesystemBytes: 296000000000,
      },
      network: {
        interfaces: [
          {
            interfaceName: "eth0",
            macAddress: "52:54:00:aa:bb:cc",
            ipv4Address: "10.20.30.40",
            ipv6Address: "fe80::1",
            ipv4Addresses: ["10.20.30.40/24"],
            ipv6Addresses: ["fe80::1/64"],
            interfaceState: "UP",
            rxBytes: 10000,
            txBytes: 20000,
            rxPackets: 100,
            txPackets: 200,
            rxErrors: 0,
            txErrors: 0,
          },
        ],
      },
      moduleErrors: {},
    };

    const runParams = {
      assetId: asset.id,
      serverId,
      existingHostname: "initial-host",
      existingOsType: "Linux",
      existingOsVersion: null,
      existingKernelVersion: null,
      existingCpuCores: null,
      existingRamTotalMb: null,
      existingDiskTotalGb: null,
      targetHost: "10.20.30.40",
      requestedBy: `test-${crypto.randomUUID()}`,
      startedAt: new Date(),
      completedAt: new Date(),
      report: sampleReport,
    };

    // Run discovery persistence twice
    await persistDiscoveryReport(runParams);
    await persistDiscoveryReport({
      ...runParams,
      startedAt: new Date(),
      completedAt: new Date(),
    });

    const refreshedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
      include: {
        server: {
          include: {
            hardware: true,
            disks: true,
            networkInterfaces: true,
            metricSnapshots: true,
          },
        },
      },
    });

    assert.ok(refreshedAsset);
    // Manually maintained fields preserved
    assert.equal(refreshedAsset.name, "Manual Asset Name");
    assert.equal(refreshedAsset.location, "Rack-A1");
    assert.equal(refreshedAsset.status, "ONLINE");
    assert.equal(refreshedAsset.server?.sshPort, 2222);
    assert.equal(refreshedAsset.server?.hostname, "prod-ubuntu-01");

    // No duplicates on repeated discovery
    assert.ok(refreshedAsset.server?.hardware);
    assert.equal(refreshedAsset.server?.hardware.cpuModel, "AMD EPYC 7543");
    assert.equal(refreshedAsset.server?.disks.length, 2);
    assert.equal(refreshedAsset.server?.networkInterfaces.length, 1);

    // Historical monitoring snapshots preserved across both runs
    assert.equal(refreshedAsset.server?.metricSnapshots.length, 2);
  });
});
