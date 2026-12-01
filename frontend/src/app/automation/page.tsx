"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { CheckCircle2, Play, RefreshCw, ShieldAlert, XCircle, Zap } from "lucide-react";

interface RunbookItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
  actionKey: string;
  riskLevel: string;
  requiresApproval: boolean;
}

interface ServerOption {
  id: string;
  hostname: string;
  asset: { id: string; name: string };
}

interface RunItem {
  id: string;
  status: string;
  reason: string | null;
  rejectionReason: string | null;
  output: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
  runbook: { id: string; name: string; actionKey: string; riskLevel: string };
  server: { id: string; hostname: string; asset: { name: string } };
  requestedBy: { firstName: string; lastName: string } | null;
  approvedBy: { firstName: string; lastName: string } | null;
}

export default function AutomationPage() {
  const { hasPermission } = useAuth();
  const canRequest = hasPermission("automation:request");
  const canApprove = hasPermission("automation:approve");

  const [runbooks, setRunbooks] = useState<RunbookItem[]>([]);
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [servers, setServers] = useState<ServerOption[]>([]);
  const [selectedRunbookId, setSelectedRunbookId] = useState("");
  const [selectedServerId, setSelectedServerId] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rbRes, runsRes, srvRes] = await Promise.all([
        apiFetch<{ data?: RunbookItem[]; message?: string }>("/automation/runbooks"),
        apiFetch<{ data?: RunItem[]; message?: string }>("/automation/runs"),
        apiFetch<{ data?: ServerOption[] }>("/servers"),
      ]);
      if (!rbRes.ok || !rbRes.data.data) throw new Error(rbRes.data.message || "Failed to load runbooks");
      if (!runsRes.ok || !runsRes.data.data) throw new Error(runsRes.data.message || "Failed to load runs");
      setRunbooks(rbRes.data.data);
      setRuns(runsRes.data.data);
      if (!selectedRunbookId && rbRes.data.data.length > 0) setSelectedRunbookId(rbRes.data.data[0]!.id);
      if (srvRes.ok && Array.isArray(srvRes.data.data)) {
        setServers(srvRes.data.data);
        if (!selectedServerId && srvRes.data.data.length > 0) setSelectedServerId(srvRes.data.data[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load automation");
    } finally {
      setLoading(false);
    }
  }, [selectedRunbookId, selectedServerId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRequestRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch<{ message?: string }>("/automation/runs", {
      method: "POST",
      body: JSON.stringify({
        runbookId: selectedRunbookId,
        serverId: selectedServerId,
        reason: reason.trim() || undefined,
      }),
    });
    if (!res.ok) setError(res.data.message || "Failed to request runbook");
    else {
      setReason("");
      await loadAll();
    }
  };

  const handleDecision = async (id: string, action: "approve" | "reject") => {
    setError(null);
    const res = await apiFetch<{ message?: string }>(`/automation/runs/${id}/${action}`, {
      method: "POST",
      body: JSON.stringify(action === "reject" ? { reason: "Rejected by approver" } : {}),
    });
    if (!res.ok) setError(res.data.message || `Failed to ${action} run`);
    else await loadAll();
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
                <Zap className="w-6 h-6 text-primary" />
                Controlled Automation &amp; Runbooks
              </h1>
              <p className="text-sm text-muted-foreground">
                Allowlisted diagnostic runbooks with mandatory approval gating and full audit logging.
              </p>
            </div>
            <button
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {canRequest && (
            <form onSubmit={handleRequestRun} className="p-5 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Allowlisted Runbook</label>
                <select
                  value={selectedRunbookId}
                  onChange={(e) => setSelectedRunbookId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                >
                  {runbooks.map((rb) => (
                    <option key={rb.id} value={rb.id}>
                      {rb.name} ({rb.riskLevel})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Target Server</label>
                <select
                  value={selectedServerId}
                  onChange={(e) => setSelectedServerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                >
                  {servers.length === 0 ? (
                    <option value="">No servers registered</option>
                  ) : (
                    servers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.asset.name} ({s.hostname})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Justification / Ticket</label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Optional reason for execution..."
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={!selectedRunbookId || !selectedServerId}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                Request Execution
              </button>
            </form>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Runbook Execution Queue &amp; History</h2>
            <div className="space-y-3">
              {runs.length === 0 ? (
                <div className="p-8 rounded-xl border border-border bg-card text-center text-muted-foreground">
                  No runbook executions requested yet.
                </div>
              ) : (
                runs.map((run) => (
                  <div key={run.id} className="p-4 rounded-xl border border-border bg-card space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{run.runbook.name}</span>
                          <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted">
                            {run.status}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Target: {run.server.asset.name} ({run.server.hostname}) • Requested by{" "}
                          {run.requestedBy ? `${run.requestedBy.firstName} ${run.requestedBy.lastName}` : "Unknown"}
                          {run.reason ? ` • "${run.reason}"` : ""}
                        </p>
                      </div>
                      {canApprove && run.status === "PENDING_APPROVAL" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => void handleDecision(run.id, "approve")}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 text-xs font-medium"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve &amp; Run
                          </button>
                          <button
                            onClick={() => void handleDecision(run.id, "reject")}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/15 text-red-300 text-xs font-medium"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </div>

                    {run.output && (
                      <pre className="p-3 rounded-lg bg-muted/40 border border-border text-xs font-mono overflow-x-auto whitespace-pre-wrap">
                        {run.output}
                      </pre>
                    )}
                    {run.errorMessage && (
                      <div className="flex items-center gap-2 text-xs text-red-400">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {run.errorMessage}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
