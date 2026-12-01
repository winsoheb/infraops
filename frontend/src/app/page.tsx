"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { AlertStatusBadge, SeverityBadge, formatAlertAge } from "@/components/alerts/AlertsNav";
import { useAuth } from "@/context/AuthContext";
import { API_URL, apiFetch } from "@/lib/api";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Container,
  Globe,
  HardDrive,
  RefreshCw,
  Server,
  Shield,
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

interface ApiHealthResponse {
  status: string;
  application?: string;
}

interface MonitoringOverview {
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
}

interface ServerPoint {
  capturedAt: string;
  cpuUsagePercent: number | null;
  memoryUsagePercent: number | null;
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
}

interface ActiveAlertItem {
  id: string;
  title: string;
  severity: string;
  status: string;
  category: string;
  firstDetectedAt: string;
  resourceKey: string | null;
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const canReadAssets = hasPermission("assets:read");
  const canReadMonitoring = hasPermission("monitoring:read");
  const canReadAlerts = hasPermission("alerts:read");

  const [apiHealth, setApiHealth] = useState<ApiHealthResponse | null>(null);
  const [assetCount, setAssetCount] = useState<number>(0);
  const [monOverview, setMonOverview] = useState<MonitoringOverview | null>(null);
  const [snapshots, setSnapshots] = useState<ServerPoint[]>([]);
  const [alertsOverview, setAlertsOverview] = useState<AlertsOverview | null>(null);
  const [activeAlerts, setActiveAlerts] = useState<ActiveAlertItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const healthPromise = fetch(`${API_URL}/health`)
        .then(async (r) => (r.ok ? ((await r.json()) as ApiHealthResponse) : { status: "degraded" }))
        .catch(() => ({ status: "offline" }));

      const [health, assetsRes, monOvRes, monSrvRes, alOvRes, alListRes] = await Promise.all([
        healthPromise,
        canReadAssets ? apiFetch<{ data?: unknown[] }>("/assets") : Promise.resolve(null),
        canReadMonitoring
          ? apiFetch<{ data?: MonitoringOverview }>("/monitoring/overview")
          : Promise.resolve(null),
        canReadMonitoring
          ? apiFetch<{ data?: { snapshots: ServerPoint[] } }>("/monitoring/servers?range=24h")
          : Promise.resolve(null),
        canReadAlerts
          ? apiFetch<{ data?: AlertsOverview }>("/alerts/overview")
          : Promise.resolve(null),
        canReadAlerts
          ? apiFetch<{ data?: { items: ActiveAlertItem[] } }>("/alerts?status=ACTIVE&limit=5")
          : Promise.resolve(null),
      ]);

      setApiHealth(health);
      if (assetsRes?.ok && Array.isArray(assetsRes.data.data)) {
        setAssetCount(assetsRes.data.data.length);
      }
      if (monOvRes?.ok && monOvRes.data.data) {
        setMonOverview(monOvRes.data.data);
      }
      if (monSrvRes?.ok && monSrvRes.data.data) {
        setSnapshots(monSrvRes.data.data.snapshots);
      }
      if (alOvRes?.ok && alOvRes.data.data) {
        setAlertsOverview(alOvRes.data.data);
      }
      if (alListRes?.ok && alListRes.data.data) {
        setActiveAlerts(alListRes.data.data.items);
      }
    } finally {
      setLoading(false);
    }
  }, [canReadAssets, canReadMonitoring, canReadAlerts]);

  useEffect(() => {
    if (user) {
      void loadDashboard();
    } else {
      setLoading(false);
    }
  }, [user, loadDashboard]);

  const chartData = snapshots.slice(-40).map((s) => ({
    time: new Date(s.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    cpu: s.cpuUsagePercent ?? 0,
    ram: s.memoryUsagePercent ?? 0,
  }));

  const summary = monOverview?.summary;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-border">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Infrastructure Overview
              </h1>
              <p className="text-sm text-muted-foreground">
                Live inventory, monitoring telemetry, and active incident posture across your environment.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => void loadDashboard()}
                disabled={loading}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <Link
                href="/servers"
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-sm transition-colors"
              >
                <Server className="h-3.5 w-3.5" />
                Manage Servers
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground uppercase">
                <span>Total Assets</span>
                <HardDrive className="h-4 w-4 text-primary" />
              </div>
              <p className="text-2xl font-bold">{assetCount}</p>
              <p className="text-xs text-muted-foreground">Tracked in PostgreSQL</p>
            </div>

            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground uppercase">
                <span>Servers Online</span>
                <Server className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="text-2xl font-bold">
                {summary ? `${summary.onlineServers}/${summary.totalServers}` : "0/0"}
              </p>
              <p className="text-xs text-muted-foreground">
                {summary ? `${summary.offlineServers + summary.sshUnreachableServers} offline/unreachable` : "Awaiting check"}
              </p>
            </div>

            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground uppercase">
                <span>Docker Running</span>
                <Container className="h-4 w-4 text-sky-400" />
              </div>
              <p className="text-2xl font-bold">{summary?.dockerRunningContainers ?? 0}</p>
              <p className="text-xs text-muted-foreground">
                {summary?.dockerUnhealthyContainers ?? 0} unhealthy containers
              </p>
            </div>

            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground uppercase">
                <span>Websites Up</span>
                <Globe className="h-4 w-4 text-indigo-400" />
              </div>
              <p className="text-2xl font-bold">
                {summary ? `${summary.websitesUp}/${summary.websitesTotal}` : "0/0"}
              </p>
              <p className="text-xs text-muted-foreground">HTTP &amp; SSL monitored</p>
            </div>

            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground uppercase">
                <span>Active Alerts</span>
                <AlertTriangle className="h-4 w-4 text-red-400" />
              </div>
              <p className="text-2xl font-bold text-red-400">
                {alertsOverview?.counts.activeTotal ?? 0}
              </p>
              <p className="text-xs text-muted-foreground">
                {alertsOverview?.severity.CRITICAL ?? 0} critical / {alertsOverview?.severity.WARNING ?? 0} warning
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 p-5 rounded-xl border border-border bg-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Activity className="w-4 h-4 text-primary" />
                  24h CPU &amp; Memory Utilization
                </h2>
                <Link href="/monitoring/servers" className="text-xs text-primary hover:underline">
                  Full Telemetry →
                </Link>
              </div>
              {chartData.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
                  No server metric snapshots collected yet. Register a server to begin monitoring.
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip />
                      <Area type="monotone" dataKey="cpu" name="CPU %" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="ram" name="RAM %" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="p-5 rounded-xl border border-border bg-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  Active Incidents &amp; API
                </h2>
                <Link href="/alerts" className="text-xs text-primary hover:underline">
                  View All →
                </Link>
              </div>

              <div className="p-3 rounded-lg border border-border bg-muted/20 flex items-center justify-between text-xs">
                <span>Backend API Health</span>
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {apiHealth?.status ?? "checking"}
                </span>
              </div>

              <div className="space-y-2">
                {activeAlerts.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    No active alerts. Infrastructure is healthy.
                  </p>
                ) : (
                  activeAlerts.map((a) => (
                    <Link
                      key={a.id}
                      href={`/alerts/${a.id}`}
                      className="block p-3 rounded-lg border border-border hover:bg-muted/40 transition-colors space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <SeverityBadge severity={a.severity} />
                        <AlertStatusBadge status={a.status} />
                      </div>
                      <div className="text-sm font-medium truncate">{a.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {a.category} • {formatAlertAge(a.firstDetectedAt)}
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
