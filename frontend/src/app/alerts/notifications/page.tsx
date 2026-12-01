"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { AlertsNav, SeverityBadge } from "@/components/alerts/AlertsNav";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { Bell, Plus, RefreshCw, Trash2 } from "lucide-react";

interface ChannelItem {
  id: string;
  name: string;
  type: "EMAIL_SMTP" | "WEBHOOK" | "SLACK" | "DISCORD";
  isEnabled: boolean;
  configJson: Record<string, unknown>;
  hasSecret: boolean;
}

interface RoutingRuleItem {
  id: string;
  name: string;
  channelId: string;
  isEnabled: boolean;
  minSeverity: "INFO" | "WARNING" | "CRITICAL";
  categories: string[];
  notifyOnOpen: boolean;
  notifyOnResolved: boolean;
  escalationDelaySec: number;
  cooldownSec: number;
  channel: { id: string; name: string; type: string; isEnabled: boolean };
}

interface DeliveryItem {
  id: string;
  eventType: string;
  status: string;
  responseCode: number | null;
  errorMessage: string | null;
  createdAt: string;
  channel: { id: string; name: string; type: string };
  alert: { id: string; title: string; severity: string } | null;
}

export default function NotificationsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("notifications:manage");

  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [routingRules, setRoutingRules] = useState<RoutingRuleItem[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showChannelForm, setShowChannelForm] = useState(false);
  const [chName, setChName] = useState("");
  const [chType, setChType] = useState<ChannelItem["type"]>("SLACK");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpFrom, setSmtpFrom] = useState("");
  const [smtpTo, setSmtpTo] = useState("");

  const [showRuleForm, setShowRuleForm] = useState(false);
  const [ruleName, setRuleName] = useState("");
  const [ruleChannelId, setRuleChannelId] = useState("");
  const [ruleMinSeverity, setRuleMinSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">("WARNING");
  const [ruleEscalationSec, setRuleEscalationSec] = useState("0");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [chRes, rrRes, delRes] = await Promise.all([
        apiFetch<{ data?: ChannelItem[]; message?: string }>("/notifications/channels"),
        apiFetch<{ data?: RoutingRuleItem[]; message?: string }>("/notifications/routing-rules"),
        apiFetch<{ data?: DeliveryItem[]; message?: string }>("/notifications/deliveries?limit=30"),
      ]);
      if (!chRes.ok || !chRes.data.data) throw new Error(chRes.data.message || "Failed to load channels");
      if (!rrRes.ok || !rrRes.data.data) throw new Error(rrRes.data.message || "Failed to load routing rules");
      if (!delRes.ok || !delRes.data.data) throw new Error(delRes.data.message || "Failed to load deliveries");
      setChannels(chRes.data.data);
      setRoutingRules(rrRes.data.data);
      setDeliveries(delRes.data.data);
      if (!ruleChannelId && chRes.data.data.length > 0) {
        setRuleChannelId(chRes.data.data[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, [ruleChannelId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload =
        chType === "EMAIL_SMTP"
          ? {
              name: chName.trim(),
              type: chType,
              smtp: {
                host: smtpHost.trim(),
                port: Number(smtpPort),
                secure: Number(smtpPort) === 465,
                from: smtpFrom.trim(),
                to: smtpTo.split(",").map((s) => s.trim()).filter(Boolean),
              },
            }
          : {
              name: chName.trim(),
              type: chType,
              webhook: { webhookUrl: webhookUrl.trim() },
            };

      const res = await apiFetch<{ message?: string }>("/notifications/channels", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to create channel");
      setShowChannelForm(false);
      setChName("");
      setWebhookUrl("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create channel");
    }
  };

  const handleCreateRoutingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>("/notifications/routing-rules", {
        method: "POST",
        body: JSON.stringify({
          name: ruleName.trim(),
          channelId: ruleChannelId,
          minSeverity: ruleMinSeverity,
          escalationDelaySec: Number(ruleEscalationSec),
        }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to create routing rule");
      setShowRuleForm(false);
      setRuleName("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create routing rule");
    }
  };

  const toggleChannel = async (ch: ChannelItem) => {
    const res = await apiFetch<{ message?: string }>(`/notifications/channels/${ch.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isEnabled: !ch.isEnabled }),
    });
    if (!res.ok) setError(res.data.message || "Failed to update channel");
    else await loadAll();
  };

  const deleteChannel = async (id: string) => {
    const res = await apiFetch<{ message?: string }>(`/notifications/channels/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) setError(res.data.message || "Failed to delete channel");
    else await loadAll();
  };

  const deleteRule = async (id: string) => {
    const res = await apiFetch<{ message?: string }>(`/notifications/routing-rules/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) setError(res.data.message || "Failed to delete routing rule");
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
                <Bell className="w-6 h-6 text-primary" />
                Notifications &amp; Escalation Routing
              </h1>
              <p className="text-sm text-muted-foreground">
                Configure Email/SMTP, Slack, Discord, and signed Webhook delivery channels.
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

          <AlertsNav activeTab="notifications" />

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {/* Channels */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Notification Channels ({channels.length})</h2>
              {canManage && (
                <button
                  onClick={() => setShowChannelForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
                >
                  <Plus className="w-4 h-4" />
                  Add Channel
                </button>
              )}
            </div>

            {showChannelForm && canManage && (
              <form onSubmit={handleCreateChannel} className="p-4 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  value={chName}
                  onChange={(e) => setChName(e.target.value)}
                  placeholder="Channel Name (e.g. Ops Slack)"
                  className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
                />
                <select
                  value={chType}
                  onChange={(e) => setChType(e.target.value as ChannelItem["type"])}
                  className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
                >
                  <option value="SLACK">Slack Webhook</option>
                  <option value="DISCORD">Discord Webhook</option>
                  <option value="WEBHOOK">Generic Signed Webhook</option>
                  <option value="EMAIL_SMTP">Email (SMTP)</option>
                </select>
                {chType === "EMAIL_SMTP" ? (
                  <>
                    <input required value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="SMTP Host" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                    <input required type="number" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} placeholder="Port (587)" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                    <input required type="email" value={smtpFrom} onChange={(e) => setSmtpFrom(e.target.value)} placeholder="From Email" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                    <input required value={smtpTo} onChange={(e) => setSmtpTo(e.target.value)} placeholder="To Emails (comma separated)" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                  </>
                ) : (
                  <input
                    required
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://hooks.slack.com/services/..."
                    className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
                  />
                )}
                <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
                  Save Channel
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {channels.map((ch) => (
                <div key={ch.id} className="p-4 rounded-xl border border-border bg-card space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{ch.name}</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted">{ch.type}</span>
                  </div>
                  <div className="text-xs text-muted-foreground font-mono truncate">
                    {String(ch.configJson.maskedTarget ?? ch.configJson.host ?? "Configured")}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                    <span className={ch.isEnabled ? "text-emerald-400" : "text-muted-foreground"}>
                      {ch.isEnabled ? "Enabled" : "Disabled"}
                    </span>
                    {canManage && (
                      <div className="flex items-center gap-2">
                        <button onClick={() => void toggleChannel(ch)} className="px-2 py-1 rounded border border-border hover:bg-muted">
                          {ch.isEnabled ? "Disable" : "Enable"}
                        </button>
                        <button onClick={() => void deleteChannel(ch.id)} className="p-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Routing & Escalation */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Routing &amp; Escalation Policies ({routingRules.length})</h2>
              {canManage && channels.length > 0 && (
                <button
                  onClick={() => setShowRuleForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
                >
                  <Plus className="w-4 h-4" />
                  Add Routing Policy
                </button>
              )}
            </div>

            {showRuleForm && canManage && (
              <form onSubmit={handleCreateRoutingRule} className="p-4 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-5 gap-3">
                <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Policy Name" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                <select value={ruleChannelId} onChange={(e) => setRuleChannelId(e.target.value)} className="px-3 py-2 rounded-lg border border-border bg-background text-sm">
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.type})</option>
                  ))}
                </select>
                <select value={ruleMinSeverity} onChange={(e) => setRuleMinSeverity(e.target.value as "INFO" | "WARNING" | "CRITICAL")} className="px-3 py-2 rounded-lg border border-border bg-background text-sm">
                  <option value="INFO">Min: INFO</option>
                  <option value="WARNING">Min: WARNING</option>
                  <option value="CRITICAL">Min: CRITICAL</option>
                </select>
                <input type="number" min={0} value={ruleEscalationSec} onChange={(e) => setRuleEscalationSec(e.target.value)} placeholder="Escalation delay (sec, 0=immediate)" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
                  Save Policy
                </button>
              </form>
            )}

            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Policy</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3">Min Severity</th>
                    <th className="px-4 py-3">Escalation</th>
                    {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {routingRules.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No routing policies configured.</td></tr>
                  ) : (
                    routingRules.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-medium">{r.name}</td>
                        <td className="px-4 py-3 text-xs">{r.channel.name} ({r.channel.type})</td>
                        <td className="px-4 py-3"><SeverityBadge severity={r.minSeverity} /></td>
                        <td className="px-4 py-3 text-xs">{r.escalationDelaySec > 0 ? `Escalate after ${r.escalationDelaySec}s` : "Immediate"}</td>
                        {canManage && (
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => void deleteRule(r.id)} className="p-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Deliveries */}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Recent Deliveries</h2>
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3">Alert</th>
                    <th className="px-4 py-3">Response</th>
                    <th className="px-4 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {deliveries.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">No notification deliveries recorded yet.</td></tr>
                  ) : (
                    deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span className={d.status === "SENT" ? "text-emerald-400" : "text-red-400"}>{d.status}</span>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono">{d.eventType}</td>
                        <td className="px-4 py-3 text-xs">{d.channel.name}</td>
                        <td className="px-4 py-3 text-xs">{d.alert?.title ?? "-"}</td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">{d.responseCode ?? d.errorMessage ?? "-"}</td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
