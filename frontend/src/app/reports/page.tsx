"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { API_URL, apiFetch } from "@/lib/api";
import { Download, FileText, Globe, RefreshCw, Server, ShieldCheck } from "lucide-react";

type ReportRange = "24h" | "7d" | "30d";

interface ReportsSummary {
  range: ReportRange;
  generatedAt: string;
  servers: Array<{
    serverId: string;
    name: string;
    hostname: string;
    ipAddress: string | null;
    availabilityState: string;
    sampleCount: number;
    uptimePercent: number | null;
    avgCpuPercent: number | null;
    maxCpuPercent: number | null;
    avgRamPercent: number | null;
    maxRamPercent: number | null;
    peakDiskPercent: number | null;
  }>;
  websites: Array<{
    websiteId: string;
    domain: string;
    port: number;
    hostname: string;
    sslEnabled: boolean;
    sampleCount: number;
    uptimePercent: number | null;
    avgLatencyMs: number | null;
    sslDaysRemaining: number | null;
    sslWarningLevel: string | null;
  }>;
  alertsSummary: {
    total: number;
    active: number;
    resolved: number;
    critical: number;
    warning: number;
    info: number;
    mttrMinutes: number | null;
  };
  auditSummary: {
    totalEvents: number;
    failedEvents: number;
  };
}

export default function ReportsPage() {
  const [range, setRange] = useState<ReportRange>("7d");
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data?: ReportsSummary; message?: string }>(
        `/reports/summary?range=${range}`
      );
      if (!res.ok || !res.data.data) {
        throw new Error(res.data.message || "Failed to load reports");
      }
      setSummary(res.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const triggerExport = (type: "servers" | "websites" | "alerts" | "audit", format: "csv" | "json") => {
    window.open(`${API_URL}/reports/export?type=${type}&range=${range}&format=${format}`, "_blank");
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                <FileText className="w-6 h-6 text-primary" />
                Reports &amp; Capacity Exports
              </h1>
              <p className="text-sm text-muted-foreground">
                SLA uptime, resource capacity, SSL compliance, and audit exports.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={range}
                onChange={(e) => setRange(e.target.value as ReportRange)}
                className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
              >
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
              <button
                onClick={() => void loadSummary()}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {summary && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-border bg-card">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Monitored Servers</span>
                    <Server className="w-4 h-4 text-primary" />
                  </div>
                  <p className="text-2xl font-bold mt-2">{summary.servers.length}</p>
                </div>
                <div className="p-4 rounded-xl border border-border bg-card">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Monitored Websites</span>
                    <Globe className="w-4 h-4 text-sky-400" />
                  </div>
                  <p className="text-2xl font-bold mt-2">{summary.websites.length}</p>
                </div>
                <div className="p-4 rounded-xl border border-border bg-card">
                  <div className="text-xs text-muted-foreground">Incidents / MTTR</div>
                  <p className="text-2xl font-bold mt-2">
                    {summary.alertsSummary.total}{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      ({summary.alertsSummary.mttrMinutes !== null ? `${summary.alertsSummary.mttrMinutes}m MTTR` : "N/A"})
                    </span>
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-border bg-card">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Audit Events</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-2xl font-bold mt-2">
                    {summary.auditSummary.totalEvents}{" "}
                    <span className="text-xs font-normal text-amber-400">
                      ({summary.auditSummary.failedEvents} denied/failed)
                    </span>
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm font-medium">Download Compliance &amp; Capacity Exports</div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {(["servers", "websites", "alerts", "audit"] as const).map((t) => (
                    <div key={t} className="inline-flex rounded-lg border border-border overflow-hidden">
                      <button
                        onClick={() => triggerExport(t, "csv")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-muted/40 hover:bg-muted capitalize"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t} CSV
                      </button>
                      <button
                        onClick={() => triggerExport(t, "json")}
                        className="px-2 py-1.5 border-l border-border bg-card hover:bg-muted/60 uppercase"
                      >
                        JSON
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <section className="space-y-2">
                <h2 className="text-lg font-semibold">Server SLA &amp; Capacity Summary</h2>
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Server</th>
                        <th className="px-4 py-3">State</th>
                        <th className="px-4 py-3">Uptime</th>
                        <th className="px-4 py-3">Avg / Max CPU</th>
                        <th className="px-4 py-3">Avg / Max RAM</th>
                        <th className="px-4 py-3">Peak Disk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {summary.servers.length === 0 ? (
                        <tr><td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">No servers registered.</td></tr>
                      ) : (
                        summary.servers.map((s) => (
                          <tr key={s.serverId}>
                            <td className="px-4 py-3">
                              <div className="font-medium">{s.name}</div>
                              <div className="text-xs text-muted-foreground font-mono">{s.hostname}</div>
                            </td>
                            <td className="px-4 py-3 text-xs font-mono">{s.availabilityState}</td>
                            <td className="px-4 py-3 font-mono">{s.uptimePercent !== null ? `${s.uptimePercent}%` : "N/A"}</td>
                            <td className="px-4 py-3 font-mono text-xs">
                              {s.avgCpuPercent !== null ? `${s.avgCpuPercent}% / ${s.maxCpuPercent}%` : "N/A"}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">
                              {s.avgRamPercent !== null ? `${s.avgRamPercent}% / ${s.maxRamPercent}%` : "N/A"}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">
                              {s.peakDiskPercent !== null ? `${s.peakDiskPercent}%` : "N/A"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="space-y-2">
                <h2 className="text-lg font-semibold">Website Uptime &amp; SSL Compliance</h2>
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Domain</th>
                        <th className="px-4 py-3">Host</th>
                        <th className="px-4 py-3">Uptime</th>
                        <th className="px-4 py-3">Avg Latency</th>
                        <th className="px-4 py-3">SSL Expiry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {summary.websites.length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No websites discovered.</td></tr>
                      ) : (
                        summary.websites.map((w) => (
                          <tr key={w.websiteId}>
                            <td className="px-4 py-3 font-medium">{w.domain}:{w.port}</td>
                            <td className="px-4 py-3 text-xs font-mono text-muted-foreground">{w.hostname}</td>
                            <td className="px-4 py-3 font-mono">{w.uptimePercent !== null ? `${w.uptimePercent}%` : "N/A"}</td>
                            <td className="px-4 py-3 font-mono text-xs">{w.avgLatencyMs !== null ? `${w.avgLatencyMs} ms` : "N/A"}</td>
                            <td className="px-4 py-3 text-xs font-mono">
                              {w.sslEnabled
                                ? w.sslDaysRemaining !== null
                                  ? `${w.sslDaysRemaining}d (${w.sslWarningLevel})`
                                  : "Pending"
                                : "HTTP Only"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
