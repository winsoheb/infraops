"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { MonitoringNav, type TimeRangeOption } from "@/components/monitoring/MonitoringNav";
import { apiFetch } from "@/lib/api";
import {
  Activity,
  AlertTriangle,
  Container,
  Globe,
  RefreshCw,
  Server,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface OverviewData {
  summary: {
    totalServers: number;
    onlineServers: number;
    offlineServers: number;
    sshUnreachableServers: number;
    dockerRunningContainers: number;
    dockerUnhealthyContainers: number;
    websitesUp: number;
    websitesTotal: number;
  };
  recentFailures: Array<{
    id: string;
    type: "SERVER" | "WEBSITE";
    target: string;
    reason: string;
    capturedAt: string;
  }>;
}

interface ServerSnapshotPoint {
  capturedAt: string;
  hostname: string;
  cpuUsagePercent: number | null;
  memoryUsagePercent: number | null;
}

export default function MonitoringOverviewPage() {
  const [range, setRange] = useState<TimeRangeOption>("24h");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [snapshots, setSnapshots] = useState<ServerSnapshotPoint[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, srvRes] = await Promise.all([
        apiFetch<{ data?: OverviewData }>("/monitoring/overview"),
        apiFetch<{ data?: { snapshots: ServerSnapshotPoint[] } }>(
          `/monitoring/servers?range=${range}`
        ),
      ]);
      if (ovRes.ok && ovRes.data?.data) setOverview(ovRes.data.data);
      if (srvRes.ok && srvRes.data?.data) setSnapshots(srvRes.data.data.snapshots);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const chartData = snapshots.map((s) => ({
    time: new Date(s.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    cpu: s.cpuUsagePercent ?? 0,
    memory: s.memoryUsagePercent ?? 0,
  }));

  const s = overview?.summary;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Infrastructure Monitoring</h1>
              <p className="text-sm text-muted-foreground">
                Real-time and historical telemetry from PostgreSQL monitoring snapshots.
              </p>
            </div>
            <button
              onClick={() => void loadData()}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          <MonitoringNav activeTab="overview" range={range} onRangeChange={setRange} />

          {/* Summary Widgets */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-border bg-card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Online / Offline Servers</span>
                <Server className="h-4 w-4 text-primary" />
              </div>
              <p className="text-2xl font-bold">
                {s ? `${s.onlineServers} / ${s.totalServers}` : "—"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {s ? `${s.offlineServers} offline · ${s.sshUnreachableServers} SSH unreachable` : "Loading..."}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Docker Health</span>
                <Container className="h-4 w-4 text-blue-500" />
              </div>
              <p className="text-2xl font-bold">{s ? s.dockerRunningContainers : "—"}</p>
              <p className="text-[11px] text-muted-foreground">
                {s ? `${s.dockerUnhealthyContainers} unhealthy containers` : "Loading..."}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Website Availability</span>
                <Globe className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="text-2xl font-bold">
                {s ? `${s.websitesUp} / ${s.websitesTotal}` : "—"}
              </p>
              <p className="text-[11px] text-muted-foreground">HTTP/HTTPS endpoints reachable</p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Recent Failures</span>
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              </div>
              <p className="text-2xl font-bold">{overview?.recentFailures.length ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">Failed server or website checks</p>
            </div>
          </div>

          {/* CPU & Memory Historical Chart */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              CPU & Memory Utilization ({range})
            </h2>
            {loading ? (
              <p className="text-xs text-muted-foreground py-12 text-center">Loading chart...</p>
            ) : chartData.length === 0 ? (
              <p className="text-xs text-muted-foreground py-12 text-center">
                No metric snapshots recorded in this time window yet.
              </p>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} unit="%" />
                    <Tooltip />
                    <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="memory" name="RAM %" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Recent Failures Table */}
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="px-5 py-3 border-b border-border text-sm font-semibold">
              Recent Monitoring Failures
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground text-[11px] uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Target</th>
                    <th className="px-4 py-2.5">Reason</th>
                    <th className="px-4 py-2.5">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {!overview || overview.recentFailures.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                        No recent monitoring failures recorded.
                      </td>
                    </tr>
                  ) : (
                    overview.recentFailures.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-2.5 font-semibold">{f.type}</td>
                        <td className="px-4 py-2.5 font-mono">{f.target}</td>
                        <td className="px-4 py-2.5 text-destructive">{f.reason}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">
                          {new Date(f.capturedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
