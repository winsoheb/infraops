"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { apiFetch } from "@/lib/api";
import { Package, RefreshCw, Search, AlertCircle } from "lucide-react";

interface SoftwareDto {
  id: string;
  name: string;
  version: string;
  architecture: string | null;
  packageManager: string;
  isRuntime: boolean;
  isSecurityAgent: boolean;
  lastDiscoveredAt: string;
  server: {
    id: string;
    hostname: string;
    asset: { id: string; name: string };
  };
}

export default function InfrastructureSoftwarePage() {
  const [items, setItems] = useState<SoftwareDto[]>([]);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<"all" | "runtime" | "security">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSoftware = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterType !== "all") params.set("type", filterType);
      if (search.trim()) params.set("search", search.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";

      const res = await apiFetch<{ message?: string; data?: SoftwareDto[] }>(
        `/infrastructure/software${qs}`
      );
      if (!res.ok) throw new Error(res.data?.message || "Failed to load software inventory");
      setItems(res.data?.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load software inventory");
    } finally {
      setLoading(false);
    }
  }, [filterType, search]);

  useEffect(() => {
    void loadSoftware();
  }, [loadSoftware]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Software Inventory</h1>
              <p className="text-sm text-muted-foreground">
                Installed OS packages, language runtimes, and security agents across discovered Linux servers.
              </p>
            </div>
            <button
              onClick={() => void loadSoftware()}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold self-start"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search package name..."
                className="w-full rounded-lg border border-input bg-card py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as "all" | "runtime" | "security")}
              className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
            >
              <option value="all">All Software</option>
              <option value="runtime">Runtimes Only</option>
              <option value="security">Security Agents Only</option>
            </select>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2 text-sm font-semibold">
              <Package className="h-4 w-4 text-primary" />
              Discovered Software ({items.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Package</th>
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3">Manager / Arch</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Server</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        Loading software inventory...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                        No software packages discovered yet.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.id} className="hover:bg-muted/20">
                        <td className="px-4 py-2.5 font-semibold font-mono">{item.name}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{item.version}</td>
                        <td className="px-4 py-2.5 text-[11px]">
                          {item.packageManager} {item.architecture ? `(${item.architecture})` : ""}
                        </td>
                        <td className="px-4 py-2.5 space-x-1">
                          {item.isSecurityAgent && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[10px] font-semibold">
                              Security Agent
                            </span>
                          )}
                          {item.isRuntime && (
                            <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 text-[10px] font-semibold">
                              Runtime
                            </span>
                          )}
                          {!item.isSecurityAgent && !item.isRuntime && (
                            <span className="text-muted-foreground text-[11px]">Package</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">{item.server.hostname}</td>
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
