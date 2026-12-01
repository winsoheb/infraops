"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { MonitoringNav, type TimeRangeOption } from "@/components/monitoring/MonitoringNav";
import { apiFetch } from "@/lib/api";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface DiskSnapshotDto {
  id: string;
  hostname: string;
  mountPoint: string;
  filesystem: string;
  usagePercent: number;
  inodeUsagePercent: number | null;
  thresholdLevel: string;
  capturedAt: string;
}

export default function MonitoringStoragePage() {
  const [range, setRange] = useState<TimeRangeOption>("24h");
  const [snapshots, setSnapshots] = useState<DiskSnapshotDto[]>([]);

  const load = useCallback(async () => {
    const res = await apiFetch<{ data?: { snapshots: DiskSnapshotDto[] } }>(
      `/monitoring/storage?range=${range}`
    );
    if (res.ok && res.data?.data) setSnapshots(res.data.data.snapshots);
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const latestByMount = Array.from(
    snapshots.reduce((m, s) => m.set(`${s.hostname}:${s.mountPoint}`, s), new Map<string, DiskSnapshotDto>()).values()
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <h1 className="text-2xl font-bold tracking-tight">Storage & Inode Monitoring</h1>
          <MonitoringNav activeTab="storage" range={range} onRangeChange={setRange} />

          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Latest Filesystem Usage (%)</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={latestByMount}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="mountPoint" stroke="#94a3b8" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="usagePercent" name="Space %" fill="#3b82f6" />
                  <Bar dataKey="inodeUsagePercent" name="Inode %" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Host</th>
                  <th className="px-4 py-3">Mount</th>
                  <th className="px-4 py-3">Filesystem</th>
                  <th className="px-4 py-3">Space %</th>
                  <th className="px-4 py-3">Inode %</th>
                  <th className="px-4 py-3">Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {latestByMount.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 font-mono">{d.hostname}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold">{d.mountPoint}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{d.filesystem}</td>
                    <td className="px-4 py-2.5">{d.usagePercent}%</td>
                    <td className="px-4 py-2.5">{d.inodeUsagePercent ?? "—"}%</td>
                    <td className="px-4 py-2.5 font-semibold">{d.thresholdLevel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </main>
      </div>
    </div>
  );
}
