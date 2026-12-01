"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { apiFetch } from "@/lib/api";
import { Activity, RefreshCw, Search, AlertCircle } from "lucide-react";

interface ServiceDto {
  id: string;
  name: string;
  loadState: string;
  activeState: string;
  subState: string;
  enabledState: string;
  description: string;
  isFailed: boolean;
  lastDiscoveredAt: string;
  server: {
    id: string;
    hostname: string;
    asset: { id: string; name: string };
  };
}

export default function InfrastructureServicesPage() {
  const [services, setServices] = useState<ServiceDto[]>([]);
  const [search, setSearch] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (failedOnly) params.set("failedOnly", "true");
      if (search.trim()) params.set("search", search.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";

      const res = await apiFetch<{ message?: string; data?: ServiceDto[] }>(
        `/infrastructure/services${qs}`
      );
      if (!res.ok) throw new Error(res.data?.message || "Failed to load systemd services");
      setServices(res.data?.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load systemd services");
    } finally {
      setLoading(false);
    }
  }, [failedOnly, search]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const failedCount = services.filter((s) => s.isFailed).length;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Systemd Services</h1>
              <p className="text-sm text-muted-foreground">
                Active, enabled, and failed systemd units across managed Linux servers.
              </p>
            </div>
            <button
              onClick={() => void loadServices()}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold self-start"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search service name..."
                className="w-full rounded-lg border border-input bg-card py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={failedOnly}
                onChange={(e) => setFailedOnly(e.target.checked)}
              />
              <span>Failed services only ({failedCount})</span>
            </label>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2 text-sm font-semibold">
              <Activity className="h-4 w-4 text-primary" />
              Discovered Services ({services.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Active / Sub</th>
                    <th className="px-4 py-3">Enabled</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Server</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        Loading systemd services...
                      </td>
                    </tr>
                  ) : services.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                        No systemd services discovered yet.
                      </td>
                    </tr>
                  ) : (
                    services.map((s) => (
                      <tr key={s.id} className="hover:bg-muted/20">
                        <td className="px-4 py-2.5 font-mono font-semibold">{s.name}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              s.isFailed
                                ? "bg-destructive/10 text-destructive"
                                : s.activeState === "active"
                                ? "bg-emerald-500/10 text-emerald-500"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {s.activeState} ({s.subState})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">{s.enabledState}</td>
                        <td className="px-4 py-2.5 text-[11px] text-muted-foreground max-w-md truncate">
                          {s.description || "—"}
                        </td>
                        <td className="px-4 py-2.5">{s.server.hostname}</td>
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
