"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  AlertStatusBadge,
  AlertsNav,
  SeverityBadge,
} from "@/components/alerts/AlertsNav";
import { apiFetch } from "@/lib/api";
import { RefreshCw, Search } from "lucide-react";

interface ResolvedAlertItem {
  id: string;
  title: string;
  category: string;
  resourceKey: string | null;
  severity: string;
  status: string;
  firstDetectedAt: string;
  resolvedAt: string | null;
  observedValue: string | null;
  asset: { id: string; name: string } | null;
  resolvedBy: { id: string; firstName: string; lastName: string } | null;
}

export default function AlertHistoryPage() {
  const [alerts, setAlerts] = useState<ResolvedAlertItem[]>([]);
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ status: "RESOLVED", limit: "100" });
      if (severityFilter !== "ALL") params.set("severity", severityFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await apiFetch<{
        data?: { items: ResolvedAlertItem[] };
        message?: string;
      }>(`/alerts?${params.toString()}`);
      if (!res.ok || !res.data.data) {
        throw new Error(res.data.message || "Failed to load alert history");
      }
      setAlerts(res.data.data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alert history");
    } finally {
      setLoading(false);
    }
  }, [severityFilter, search]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Resolved Alert History</h1>
              <p className="text-sm text-muted-foreground">
                Historical record of auto-recovered and operator-resolved incidents.
              </p>
            </div>
            <button
              onClick={() => void loadHistory()}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          <AlertsNav activeTab="history" />

          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search resolved alerts..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm"
              />
            </div>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            >
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">Critical</option>
              <option value="WARNING">Warning</option>
              <option value="INFO">Info</option>
            </select>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Severity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Alert</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Resolution</th>
                    <th className="px-4 py-3">Resolved At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {alerts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        {loading ? "Loading history..." : "No resolved alerts recorded yet."}
                      </td>
                    </tr>
                  ) : (
                    alerts.map((alert) => (
                      <tr key={alert.id} className="hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <SeverityBadge severity={alert.severity} />
                        </td>
                        <td className="px-4 py-3">
                          <AlertStatusBadge status={alert.status} />
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/alerts/${alert.id}`}
                            className="font-medium hover:text-primary hover:underline"
                          >
                            {alert.title}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            {alert.asset?.name ?? alert.resourceKey ?? "Infrastructure"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-muted-foreground">
                          {alert.category}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {alert.resolvedBy
                            ? `${alert.resolvedBy.firstName} ${alert.resolvedBy.lastName}`
                            : "Auto-recovered"}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {alert.resolvedAt ? new Date(alert.resolvedAt).toLocaleString() : "-"}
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
