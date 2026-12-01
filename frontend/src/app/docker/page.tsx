"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { apiFetch } from "@/lib/api";
import { Container, RefreshCw, Server, AlertCircle, CheckCircle2 } from "lucide-react";

interface DockerHostDto {
  id: string;
  installed: boolean;
  daemonRunning: boolean;
  dockerVersion: string | null;
  composeVersion: string | null;
  networks: string[];
  volumes: string[];
  lastDiscoveredAt: string;
  server: {
    id: string;
    hostname: string;
    asset: { id: string; name: string; ipAddress: string | null };
  };
}

interface DockerContainerDto {
  id: string;
  containerId: string;
  name: string;
  image: string;
  state: string;
  status: string;
  healthStatus: string | null;
  restartPolicy: string | null;
  ports: string;
  lastDiscoveredAt: string;
  server: {
    id: string;
    hostname: string;
    asset: { id: string; name: string; ipAddress: string | null };
  };
}

export default function DockerPage() {
  const [hosts, setHosts] = useState<DockerHostDto[]>([]);
  const [containers, setContainers] = useState<DockerContainerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDocker = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        message?: string;
        data?: { hosts: DockerHostDto[]; containers: DockerContainerDto[] };
      }>("/docker");
      if (!res.ok) throw new Error(res.data?.message || "Failed to load Docker inventory");
      setHosts(res.data?.data?.hosts ?? []);
      setContainers(res.data?.data?.containers ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Docker inventory");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocker();
  }, [loadDocker]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Docker Management</h1>
              <p className="text-sm text-muted-foreground">
                Read-only inventory of discovered Docker hosts, containers, networks, and volumes.
              </p>
            </div>
            <button
              onClick={() => void loadDocker()}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
          )}

          {/* Docker Hosts */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {hosts.map((h) => (
              <div key={h.id} className="rounded-xl border border-border bg-card p-5 space-y-2 shadow-sm text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm flex items-center gap-2">
                    <Server className="h-4 w-4 text-primary" />
                    {h.server.asset.name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      h.daemonRunning
                        ? "bg-emerald-500/10 text-emerald-500"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {h.daemonRunning ? "DAEMON ACTIVE" : "INACTIVE"}
                  </span>
                </div>
                <p className="text-muted-foreground font-mono">{h.server.hostname}</p>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div>
                    <span className="text-muted-foreground">Docker</span>
                    <p className="font-semibold">{h.dockerVersion ?? "—"}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Compose</span>
                    <p className="font-semibold">{h.composeVersion ?? "—"}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Networks</span>
                    <p className="font-semibold">{h.networks.length}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Volumes</span>
                    <p className="font-semibold">{h.volumes.length}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Containers Table */}
          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2 text-sm font-semibold">
              <Container className="h-4 w-4 text-primary" />
              Discovered Containers ({containers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Container</th>
                    <th className="px-4 py-3">Host</th>
                    <th className="px-4 py-3">Image</th>
                    <th className="px-4 py-3">State / Health</th>
                    <th className="px-4 py-3">Restart Policy</th>
                    <th className="px-4 py-3">Ports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        Loading Docker containers...
                      </td>
                    </tr>
                  ) : containers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                        No Docker containers discovered yet. Run server discovery on a Docker host.
                      </td>
                    </tr>
                  ) : (
                    containers.map((c) => (
                      <tr key={c.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{c.name}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {c.containerId.slice(0, 12)}
                          </div>
                        </td>
                        <td className="px-4 py-3">{c.server.hostname}</td>
                        <td className="px-4 py-3 font-mono text-[11px]">{c.image}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              c.state === "running"
                                ? "bg-emerald-500/10 text-emerald-500"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {c.state}
                            {c.healthStatus ? ` (${c.healthStatus})` : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px]">{c.restartPolicy ?? "—"}</td>
                        <td className="px-4 py-3 font-mono text-[11px]">{c.ports || "—"}</td>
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
