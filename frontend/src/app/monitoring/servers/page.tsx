"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { MonitoringNav, type TimeRangeOption } from "@/components/monitoring/MonitoringNav";
import { apiFetch } from "@/lib/api";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface ServerStatusItem {
  id: string;
  hostname: string;
  availabilityState: string;
  lastCheckedAt: string | null;
  lastSshSuccessAt: string | null;
  lastCheckDurationMs: number | null;
  lastFailureReason: string | null;
}

interface ServerSnapshotItem {
  capturedAt: string;
  hostname: string;
  cpuUsagePercent: number | null;
  memoryUsagePercent: number | null;
  loadAvg1: number | null;
  loadAvg5: number | null;
  loadAvg15: number | null;
}

export default function MonitoringServersPage() {
  const [range, setRange] = useState<TimeRangeOption>("24h");
  const [serverId, setServerId] = useState("");
  const [servers, setServers] = useState<ServerStatusItem[]>([]);
  const [snapshots, setSnapshots] = useState<ServerSnapshotItem[]>([]);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ range });
    if (serverId) qs.set("serverId", serverId);
    const res = await apiFetch<{
      data?: { servers: ServerStatusItem[]; snapshots: ServerSnapshotItem[] };
    }>(`/monitoring/servers?${qs.toString()}`);
    if (res.ok && res.data?.data) {
      setServers(res.data.data.servers);
      setSnapshots(res.data.data.snapshots);
    }
  }, [range, serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData = snapshots.map((s) => ({
    time: new Date(s.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    cpu: s.cpuUsagePercent ?? 0,
    ram: s.memoryUsagePercent ?? 0,
    load1: s.loadAvg1 ?? 0,
  }));

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold tracking-tight">Server Availability, CPU & RAM</h1>
            <select
              value={serverId}
              onChange={(e) => setServerId(e.target.value)}
              className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
            >
              <option value="">All Servers</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.hostname}
                </option>
              ))}
            </select>
          </div>

          <MonitoringNav activeTab="servers" range={range} onRangeChange={setRange} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">CPU & Memory Utilization (%)</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                    <Tooltip />
                    <Line type="monotone" dataKey="cpu" name="CPU %" stroke="#3b82f6" dot={false} />
                    <Line type="monotone" dataKey="ram" name="RAM %" stroke="#10b981" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Load Average (1m)</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip />
                    <Line type="monotone" dataKey="load1" name="Load 1m" stroke="#f59e0b" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Hostname</th>
                  <th className="px-4 py-3">Availability</th>
                  <th className="px-4 py-3">Last Check</th>
                  <th className="px-4 py-3">Last SSH Success</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Failure Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {servers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{s.hostname}</td>
                    <td className="px-4 py-2.5 font-semibold">{s.availabilityState}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {s.lastCheckedAt ? new Date(s.lastCheckedAt).toLocaleString() : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {s.lastSshSuccessAt ? new Date(s.lastSshSuccessAt).toLocaleString() : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      {s.lastCheckDurationMs !== null ? `${s.lastCheckDurationMs} ms` : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-destructive">{s.lastFailureReason ?? "—"}</td>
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
