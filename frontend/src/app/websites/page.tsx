"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { apiFetch } from "@/lib/api";
import { Globe, Lock, Unlock, RefreshCw, AlertCircle } from "lucide-react";

interface WebsiteDto {
  id: string;
  name: string;
  domain: string;
  webServer: string;
  serviceStatus: string;
  port: number;
  documentRoot: string | null;
  upstreams: string[];
  sslEnabled: boolean;
  sslDetails: string | null;
  lastDiscoveredAt: string;
  server: {
    id: string;
    hostname: string;
    asset: { id: string; name: string; ipAddress: string | null };
  };
}

export default function WebsitesPage() {
  const [websites, setWebsites] = useState<WebsiteDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWebsites = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string; data?: WebsiteDto[] }>("/websites");
      if (!res.ok) throw new Error(res.data?.message || "Failed to load websites");
      setWebsites(res.data?.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load websites");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWebsites();
  }, [loadWebsites]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Website Inventory</h1>
              <p className="text-sm text-muted-foreground">
                Discovered Nginx & Apache virtual hosts, reverse proxies, document roots, and SSL status.
              </p>
            </div>
            <button
              onClick={() => void loadWebsites()}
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

          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2 text-sm font-semibold">
              <Globe className="h-4 w-4 text-primary" />
              Discovered Websites ({websites.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Website / Domain</th>
                    <th className="px-4 py-3">Hosting Server</th>
                    <th className="px-4 py-3">Web Server</th>
                    <th className="px-4 py-3">Port</th>
                    <th className="px-4 py-3">Document Root / Upstream</th>
                    <th className="px-4 py-3">SSL</th>
                    <th className="px-4 py-3">Discovered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Loading websites...
                      </td>
                    </tr>
                  ) : websites.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                        No websites discovered yet. Run server discovery on an Nginx or Apache host.
                      </td>
                    </tr>
                  ) : (
                    websites.map((w) => (
                      <tr key={w.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{w.domain}</div>
                          <div className="text-[11px] text-muted-foreground">{w.name}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{w.server.asset.name}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {w.server.hostname}
                          </div>
                        </td>
                        <td className="px-4 py-3 uppercase font-semibold text-[11px]">
                          {w.webServer} ({w.serviceStatus})
                        </td>
                        <td className="px-4 py-3 font-mono">{w.port}</td>
                        <td className="px-4 py-3 font-mono text-[11px]">
                          {w.documentRoot || (w.upstreams.length > 0 ? `proxy -> ${w.upstreams.join(", ")}` : "—")}
                        </td>
                        <td className="px-4 py-3">
                          {w.sslEnabled ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[10px] font-semibold">
                              <Lock className="h-3 w-3" />
                              HTTPS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-semibold">
                              <Unlock className="h-3 w-3" />
                              HTTP
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-muted-foreground">
                          {new Date(w.lastDiscoveredAt).toLocaleString()}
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
