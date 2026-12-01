"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  AlertStatusBadge,
  AlertsNav,
  SeverityBadge,
  formatAlertAge,
} from "@/components/alerts/AlertsNav";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";

interface AlertItem {
  id: string;
  title: string;
  description: string;
  category: string;
  resourceKey: string | null;
  severity: "INFO" | "WARNING" | "CRITICAL";
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "SUPPRESSED";
  firstDetectedAt: string;
  lastDetectedAt: string;
  observedValue: string | null;
  thresholdValue: string | null;
  occurrenceCount: number;
  asset: { id: string; name: string; ipAddress: string | null } | null;
  server: { id: string; hostname: string } | null;
  website: { id: string; domain: string } | null;
  assignedTo: { id: string; firstName: string; lastName: string } | null;
  acknowledgedBy: { id: string; firstName: string; lastName: string } | null;
}

interface AlertsOverview {
  counts: {
    open: number;
    acknowledged: number;
    suppressed: number;
    activeTotal: number;
    resolved24h: number;
  };
  severity: {
    CRITICAL: number;
    WARNING: number;
    INFO: number;
  };
  rules: {
    enabled: number;
    total: number;
  };
}

export default function AlertsPage() {
  const { hasPermission } = useAuth();
  const canAck = hasPermission("alerts:acknowledge");
  const canResolve = hasPermission("alerts:resolve");

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [overview, setOverview] = useState<AlertsOverview | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("status", statusFilter);
      if (severityFilter !== "ALL") params.set("severity", severityFilter);
      if (search.trim()) params.set("search", search.trim());

      const [listRes, overviewRes] = await Promise.all([
        apiFetch<{ data?: { items: AlertItem[]; total: number }; message?: string }>(
          `/alerts?${params.toString()}`
        ),
        apiFetch<{ data?: AlertsOverview; message?: string }>("/alerts/overview"),
      ]);
      if (!listRes.ok || !listRes.data.data) {
        throw new Error(listRes.data.message || "Failed to load alerts");
      }
      if (!overviewRes.ok || !overviewRes.data.data) {
        throw new Error(overviewRes.data.message || "Failed to load alerts overview");
      }
      setAlerts(listRes.data.data.items);
      setOverview(overviewRes.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alerts");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleQuickAction = async (id: string, action: "acknowledge" | "resolve") => {
    setBusyId(id);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alerts/${id}/${action}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error(res.data.message || `Failed to ${action} alert`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} alert`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Alert Management</h1>
              <p className="text-sm text-muted-foreground">
                Real-time incident detection, acknowledgement, assignment, and rule evaluation.
              </p>
            </div>
            <button
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          <AlertsNav activeTab="active" />

          {overview && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Active Incidents</span>
                  <AlertTriangle className="w-4 h-4 text-red-400" />
                </div>
                <p className="text-2xl font-bold mt-2">{overview.counts.activeTotal}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {overview.counts.open} open / {overview.counts.acknowledged} ack
                </p>
              </div>
              <div className="p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Critical</span>
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                </div>
                <p className="text-2xl font-bold mt-2 text-red-400">{overview.severity.CRITICAL}</p>
                <p className="text-xs text-muted-foreground mt-1">Immediate attention</p>
              </div>
              <div className="p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Warning</span>
                  <Clock className="w-4 h-4 text-amber-400" />
                </div>
                <p className="text-2xl font-bold mt-2 text-amber-400">{overview.severity.WARNING}</p>
                <p className="text-xs text-muted-foreground mt-1">Degraded thresholds</p>
              </div>
              <div className="p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Suppressed</span>
                  <EyeOff className="w-4 h-4 text-purple-400" />
                </div>
                <p className="text-2xl font-bold mt-2">{overview.counts.suppressed}</p>
                <p className="text-xs text-muted-foreground mt-1">Maintenance windows</p>
              </div>
              <div className="p-4 rounded-xl border border-border bg-card">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Resolved (24h)</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-2xl font-bold mt-2 text-emerald-400">{overview.counts.resolved24h}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {overview.rules.enabled}/{overview.rules.total} rules active
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by asset, alert title, hostname, domain, or category..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            >
              <option value="ACTIVE">All Active (Open + Ack + Suppressed)</option>
              <option value="OPEN">Open Only</option>
              <option value="ACKNOWLEDGED">Acknowledged (Not Resolved)</option>
              <option value="SUPPRESSED">Suppressed</option>
            </select>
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
                    <th className="px-4 py-3">Alert &amp; Target</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Observed / Threshold</th>
                    <th className="px-4 py-3">Age / Last Seen</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading && alerts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Loading alerts...
                      </td>
                    </tr>
                  ) : alerts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        No active alerts matching the selected filters.
                      </td>
                    </tr>
                  ) : (
                    alerts.map((alert) => (
                      <tr key={alert.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 align-top">
                          <SeverityBadge severity={alert.severity} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-col gap-1">
                            <AlertStatusBadge status={alert.status} />
                            {alert.status === "ACKNOWLEDGED" && (
                              <span className="text-[11px] text-amber-400">
                                Still active (not resolved)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Link
                            href={`/alerts/${alert.id}`}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {alert.title}
                          </Link>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {alert.asset?.name ?? alert.server?.hostname ?? alert.website?.domain ?? alert.resourceKey ?? "Infrastructure"}
                            {alert.assignedTo && (
                              <span className="ml-2 text-sky-400">
                                • Assigned: {alert.assignedTo.firstName} {alert.assignedTo.lastName}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top text-xs font-mono text-muted-foreground">
                          {alert.category}
                        </td>
                        <td className="px-4 py-3 align-top text-xs">
                          <div className="font-mono">{alert.observedValue ?? "N/A"}</div>
                          <div className="text-muted-foreground">Rule: {alert.thresholdValue ?? "-"}</div>
                        </td>
                        <td className="px-4 py-3 align-top text-xs">
                          <div>Age: {formatAlertAge(alert.firstDetectedAt)}</div>
                          <div className="text-muted-foreground">
                            Last: {new Date(alert.lastDetectedAt).toLocaleString()}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top text-right">
                          <div className="inline-flex items-center gap-2">
                            {canAck && alert.status === "OPEN" && (
                              <button
                                onClick={() => void handleQuickAction(alert.id, "acknowledge")}
                                disabled={busyId === alert.id}
                                className="px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 text-xs font-medium"
                              >
                                Acknowledge
                              </button>
                            )}
                            {canResolve && alert.status !== "RESOLVED" && (
                              <button
                                onClick={() => void handleQuickAction(alert.id, "resolve")}
                                disabled={busyId === alert.id}
                                className="px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-xs font-medium"
                              >
                                Resolve
                              </button>
                            )}
                            <Link
                              href={`/alerts/${alert.id}`}
                              className="px-2.5 py-1 rounded border border-border bg-muted/40 hover:bg-muted text-xs font-medium"
                            >
                              Details
                            </Link>
                          </div>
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
