"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { MonitoringNav, type TimeRangeOption } from "@/components/monitoring/MonitoringNav";
import { apiFetch } from "@/lib/api";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface DockerSnapshotDto {
  id: string;
  hostname: string;
  daemonAvailable: boolean;
  runningCount: number;
  stoppedCount: number;
  unhealthyCount: number;
  totalRestartCount: number;
  capturedAt: string;
}

export default function MonitoringDockerPage() {
  const [range, setRange] = useState<TimeRangeOption>("24h");
  const [snapshots, setSnapshots] = useState<DockerSnapshotDto[]>([]);

  const load = useCallback(async () => {
    const res = await apiFetch<{ data?: { snapshots: DockerSnapshotDto[] } }>(
      `/monitoring/docker?range=${range}`
    );
    if (res.ok && res.data?.data) setSnapshots(res.data.data.snapshots);
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData = snapshots.map((d) => ({
    time: new Date(d.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    running: d.runningCount,
    stopped: d.stoppedCount,
    unhealthy: d.unhealthyCount,
  }));

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <h1 className="text-2xl font-bold tracking-tight">Docker Health Monitoring</h1>
          <MonitoringNav activeTab="docker" range={range} onRangeChange={setRange} />

          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Container States Over Time</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip />
                  <Area type="monotone" dataKey="running" name="Running" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                  <Area type="monotone" dataKey="stopped" name="Stopped" stroke="#64748b" fill="#64748b" fillOpacity={0.2} />
                  <Area type="monotone" dataKey="unhealthy" name="Unhealthy" stroke="#ef4444" fill="#ef4444" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
