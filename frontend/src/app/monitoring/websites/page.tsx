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

interface WebsiteSnapshotDto {
  id: string;
  websiteId: string;
  statusCode: number | null;
  responseTimeMs: number | null;
  isAvailable: boolean;
  errorCategory: string | null;
  sslIssuer: string | null;
  sslDaysRemaining: number | null;
  sslWarningLevel: string | null;
  capturedAt: string;
  website: { domain: string; port: number; webServer: string };
}

export default function MonitoringWebsitesPage() {
  const [range, setRange] = useState<TimeRangeOption>("24h");
  const [snapshots, setSnapshots] = useState<WebsiteSnapshotDto[]>([]);

  const load = useCallback(async () => {
    const res = await apiFetch<{ data?: { snapshots: WebsiteSnapshotDto[] } }>(
      `/monitoring/websites?range=${range}`
    );
    if (res.ok && res.data?.data) setSnapshots(res.data.data.snapshots);
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData = snapshots
    .filter((s) => s.responseTimeMs !== null)
    .map((s) => ({
      time: new Date(s.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      ms: s.responseTimeMs ?? 0,
    }));

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <h1 className="text-2xl font-bold tracking-tight">Website & SSL Monitoring</h1>
          <MonitoringNav activeTab="websites" range={range} onRangeChange={setRange} />

          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">HTTP Response Time (ms)</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} unit=" ms" />
                  <Tooltip />
                  <Line type="monotone" dataKey="ms" name="Response (ms)" stroke="#3b82f6" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Website</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Latency</th>
                  <th className="px-4 py-3">SSL Issuer / Days</th>
                  <th className="px-4 py-3">Checked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {snapshots.slice(-30).reverse().map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">
                      {w.website.domain}:{w.website.port}
                    </td>
                    <td className="px-4 py-2.5">
                      {w.isAvailable ? `UP (${w.statusCode ?? "TLS"})` : w.errorCategory ?? "DOWN"}
                    </td>
                    <td className="px-4 py-2.5">
                      {w.responseTimeMs !== null ? `${w.responseTimeMs} ms` : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      {w.sslDaysRemaining !== null
                        ? `${w.sslIssuer ?? "Cert"} · ${w.sslDaysRemaining}d (${w.sslWarningLevel})`
                        : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {new Date(w.capturedAt).toLocaleString()}
                    </td>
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
