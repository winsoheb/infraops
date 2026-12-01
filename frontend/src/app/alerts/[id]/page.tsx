"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  AlertStatusBadge,
  SeverityBadge,
  formatAlertAge,
} from "@/components/alerts/AlertsNav";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { ArrowLeft, CheckCircle2, MessageSquare, UserPlus } from "lucide-react";

interface SafeUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface AlertDetail {
  id: string;
  fingerprint: string;
  category: string;
  resourceKey: string | null;
  title: string;
  description: string;
  severity: string;
  status: string;
  firstDetectedAt: string;
  lastDetectedAt: string;
  acknowledgedAt: string | null;
  assignedAt: string | null;
  resolvedAt: string | null;
  observedValue: string | null;
  thresholdValue: string | null;
  occurrenceCount: number;
  consecutiveCount: number;
  rule: { id: string; key: string; name: string } | null;
  asset: { id: string; name: string; ipAddress: string | null } | null;
  server: { id: string; hostname: string } | null;
  website: { id: string; domain: string } | null;
  acknowledgedBy: SafeUser | null;
  assignedTo: SafeUser | null;
  resolvedBy: SafeUser | null;
  events: Array<{
    id: string;
    eventType: string;
    previousStatus: string | null;
    newStatus: string | null;
    message: string;
    createdAt: string;
    actor: SafeUser | null;
  }>;
  comments: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: SafeUser | null;
  }>;
}

export default function AlertDetailPage() {
  const params = useParams<{ id: string }>();
  const alertId = params?.id;
  const { hasPermission } = useAuth();
  const canAck = hasPermission("alerts:acknowledge");
  const canAssign = hasPermission("alerts:assign");
  const canResolve = hasPermission("alerts:resolve");
  const canListUsers = hasPermission("users:read");

  const [alert, setAlert] = useState<AlertDetail | null>(null);
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [commentBody, setCommentBody] = useState<string>("");
  const [actionNote, setActionNote] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!alertId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data?: AlertDetail; message?: string }>(
        `/alerts/${alertId}`
      );
      if (!res.ok || !res.data.data) {
        throw new Error(res.data.message || "Failed to load alert details");
      }
      setAlert(res.data.data);
      if (res.data.data.assignedTo?.id) setAssigneeId(res.data.data.assignedTo.id);

      if (canListUsers) {
        const uRes = await apiFetch<{ data?: SafeUser[] }>("/users");
        setUsers(uRes.ok && Array.isArray(uRes.data.data) ? uRes.data.data : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alert details");
    } finally {
      setLoading(false);
    }
  }, [alertId, canListUsers]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const runLifecycleAction = async (endpoint: "acknowledge" | "resolve") => {
    if (!alertId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alerts/${alertId}/${endpoint}`, {
        method: "POST",
        body: JSON.stringify({ note: actionNote.trim() || undefined }),
      });
      if (!res.ok) throw new Error(res.data.message || `Failed to ${endpoint} alert`);
      setActionNote("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${endpoint} alert`);
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertId || !assigneeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alerts/${alertId}/assign`, {
        method: "POST",
        body: JSON.stringify({ assignedToId: assigneeId }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to assign alert");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign alert");
    } finally {
      setBusy(false);
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertId || !commentBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alerts/${alertId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to post comment");
      setCommentBody("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-center gap-3">
            <Link
              href="/alerts"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Alerts
            </Link>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {loading || !alert ? (
            <div className="p-8 rounded-xl border border-border bg-card text-center text-muted-foreground">
              {loading ? "Loading alert details..." : "Alert not found."}
            </div>
          ) : (
            <>
              <div className="p-6 rounded-xl border border-border bg-card space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={alert.severity} />
                      <AlertStatusBadge status={alert.status} />
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                        {alert.category}
                      </span>
                    </div>
                    <h1 className="text-xl font-bold">{alert.title}</h1>
                    <p className="text-sm text-muted-foreground">{alert.description}</p>
                  </div>
                </div>

                {alert.status === "ACKNOWLEDGED" && (
                  <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-sm text-amber-300">
                    <strong>Acknowledged (Still Active):</strong> This alert has been acknowledged by{" "}
                    {alert.acknowledgedBy
                      ? `${alert.acknowledgedBy.firstName} ${alert.acknowledgedBy.lastName}`
                      : "an operator"}
                    , but the underlying condition is <strong>not yet resolved</strong>.
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-border text-sm">
                  <div>
                    <div className="text-xs text-muted-foreground">Observed / Threshold</div>
                    <div className="font-mono mt-0.5">
                      {alert.observedValue ?? "N/A"} / {alert.thresholdValue ?? "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">First Detected (Age)</div>
                    <div className="mt-0.5">
                      {formatAlertAge(alert.firstDetectedAt)} (
                      {new Date(alert.firstDetectedAt).toLocaleString()})
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Last Detected</div>
                    <div className="mt-0.5">{new Date(alert.lastDetectedAt).toLocaleString()}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Assigned To</div>
                    <div className="mt-0.5">
                      {alert.assignedTo
                        ? `${alert.assignedTo.firstName} ${alert.assignedTo.lastName}`
                        : "Unassigned"}
                    </div>
                  </div>
                </div>

                {(canAck || canResolve || canAssign) && alert.status !== "RESOLVED" && (
                  <div className="pt-4 border-t border-border flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        type="text"
                        value={actionNote}
                        onChange={(e) => setActionNote(e.target.value)}
                        placeholder="Optional acknowledgement / resolution note..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-border bg-background text-sm"
                      />
                      {canAck && alert.status === "OPEN" && (
                        <button
                          onClick={() => void runLifecycleAction("acknowledge")}
                          disabled={busy}
                          className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 text-sm font-medium"
                        >
                          Acknowledge
                        </button>
                      )}
                      {canResolve && (
                        <button
                          onClick={() => void runLifecycleAction("resolve")}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 text-sm font-medium"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Resolve
                        </button>
                      )}
                    </div>

                    {canAssign && (
                      <form onSubmit={handleAssign} className="flex items-center gap-2">
                        {users.length > 0 ? (
                          <select
                            value={assigneeId}
                            onChange={(e) => setAssigneeId(e.target.value)}
                            className="px-3 py-1.5 rounded-lg border border-border bg-background text-sm"
                          >
                            <option value="">Select assignee...</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.firstName} {u.lastName} ({u.email})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={assigneeId}
                            onChange={(e) => setAssigneeId(e.target.value)}
                            placeholder="Assignee User UUID"
                            className="px-3 py-1.5 rounded-lg border border-border bg-background text-sm"
                          />
                        )}
                        <button
                          type="submit"
                          disabled={busy || !assigneeId}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-muted/60 hover:bg-muted text-sm font-medium"
                        >
                          <UserPlus className="w-4 h-4" />
                          Assign
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-xl border border-border bg-card space-y-4">
                  <h2 className="text-base font-semibold">Audit &amp; Lifecycle History</h2>
                  <div className="space-y-3">
                    {alert.events.map((ev) => (
                      <div key={ev.id} className="p-3 rounded-lg border border-border/70 bg-muted/20 text-sm">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">{ev.eventType}</span>
                          <span>{new Date(ev.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="mt-1">{ev.message}</p>
                        {ev.actor && (
                          <p className="text-xs text-muted-foreground mt-1">
                            By {ev.actor.firstName} {ev.actor.lastName} ({ev.actor.email})
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-border bg-card space-y-4">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <MessageSquare className="w-4 h-4" />
                    Investigation Comments ({alert.comments.length})
                  </h2>
                  <div className="space-y-3">
                    {alert.comments.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No comments yet.</p>
                    ) : (
                      alert.comments.map((c) => (
                        <div key={c.id} className="p-3 rounded-lg border border-border/70 bg-muted/20 text-sm">
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {c.author ? `${c.author.firstName} ${c.author.lastName}` : "System"}
                            </span>
                            <span>{new Date(c.createdAt).toLocaleString()}</span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap">{c.body}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {canAck && (
                    <form onSubmit={handleComment} className="space-y-2 pt-2 border-t border-border">
                      <textarea
                        rows={3}
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Add investigation notes or root cause findings..."
                        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy || !commentBody.trim()}
                        className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
                      >
                        Post Comment
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
