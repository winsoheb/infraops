"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { AlertsNav, SeverityBadge } from "@/components/alerts/AlertsNav";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { Plus, RefreshCw, Trash2 } from "lucide-react";

interface AlertRuleItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string;
  metricKey: string;
  operator: string;
  threshold: number | null;
  severity: "INFO" | "WARNING" | "CRITICAL";
  evaluationWindowSec: number;
  consecutiveFailures: number;
  staleAfterSec: number;
  isEnabled: boolean;
  isBuiltIn: boolean;
  suppressUntil: string | null;
  _count?: { alerts: number };
}

export default function AlertRulesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("alerts:rules:manage");

  const [rules, setRules] = useState<AlertRuleItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState<boolean>(false);

  const [newKey, setNewKey] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("CPU");
  const [newMetricKey, setNewMetricKey] = useState("cpu.usage_percent");
  const [newOperator, setNewOperator] = useState("GT");
  const [newThreshold, setNewThreshold] = useState("85");
  const [newSeverity, setNewSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">("WARNING");
  const [newConsecutive, setNewConsecutive] = useState("2");

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data?: AlertRuleItem[]; message?: string }>(
        "/alert-rules"
      );
      if (!res.ok || !res.data.data) {
        throw new Error(res.data.message || "Failed to load alert rules");
      }
      setRules(res.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alert rules");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const toggleRule = async (rule: AlertRuleItem) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alert-rules/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isEnabled: !rule.isEnabled }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to update rule");
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update rule");
    }
  };

  const suppressRule1h = async (rule: AlertRuleItem) => {
    setError(null);
    const isSuppressed =
      rule.suppressUntil && new Date(rule.suppressUntil).getTime() > Date.now();
    try {
      const res = await apiFetch<{ message?: string }>(`/alert-rules/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          suppressUntil: isSuppressed
            ? null
            : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to update suppression");
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update suppression");
    }
  };

  const deleteRule = async (rule: AlertRuleItem) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/alert-rules/${rule.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to delete rule");
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete rule");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>("/alert-rules", {
        method: "POST",
        body: JSON.stringify({
          key: newKey.trim(),
          name: newName.trim(),
          category: newCategory,
          metricKey: newMetricKey,
          operator: newOperator,
          threshold: Number(newThreshold),
          severity: newSeverity,
          consecutiveFailures: Number(newConsecutive),
        }),
      });
      if (!res.ok) throw new Error(res.data.message || "Failed to create rule");
      setShowCreate(false);
      setNewKey("");
      setNewName("");
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create rule");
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
              <h1 className="text-2xl font-bold tracking-tight">Alert Rules</h1>
              <p className="text-sm text-muted-foreground">
                Configure thresholds, consecutive failure counts, and maintenance suppressions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void loadRules()}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {canManage && (
                <button
                  onClick={() => setShowCreate((v) => !v)}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
                >
                  <Plus className="w-4 h-4" />
                  New Custom Rule
                </button>
              )}
            </div>
          </div>

          <AlertsNav activeTab="rules" />

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {showCreate && canManage && (
            <form
              onSubmit={handleCreate}
              className="p-5 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-4 gap-4"
            >
              <input
                required
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Rule key (e.g. cpu-warn-85)"
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Display Name"
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <select
                value={newMetricKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewMetricKey(val);
                  if (val.startsWith("cpu")) setNewCategory("CPU");
                  else if (val.startsWith("ram")) setNewCategory("RAM");
                  else if (val.startsWith("disk")) setNewCategory("DISK");
                  else if (val.startsWith("website.response")) setNewCategory("WEBSITE");
                }}
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              >
                <option value="cpu.usage_percent">cpu.usage_percent</option>
                <option value="ram.usage_percent">ram.usage_percent</option>
                <option value="disk.usage_percent">disk.usage_percent</option>
                <option value="website.response_time_ms">website.response_time_ms</option>
              </select>
              <select
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as "INFO" | "WARNING" | "CRITICAL")}
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              >
                <option value="INFO">INFO</option>
                <option value="WARNING">WARNING</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
              <select
                value={newOperator}
                onChange={(e) => setNewOperator(e.target.value)}
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              >
                <option value="GT">GT (&gt;)</option>
                <option value="GTE">GTE (&gt;=)</option>
                <option value="LT">LT (&lt;)</option>
                <option value="LTE">LTE (&lt;=)</option>
                <option value="EQ">EQ (==)</option>
              </select>
              <input
                type="number"
                step="any"
                required
                value={newThreshold}
                onChange={(e) => setNewThreshold(e.target.value)}
                placeholder="Threshold"
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <input
                type="number"
                min={1}
                max={20}
                required
                value={newConsecutive}
                onChange={(e) => setNewConsecutive(e.target.value)}
                placeholder="Consecutive failures"
                className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
              >
                Create Rule
              </button>
            </form>
          )}

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Rule</th>
                    <th className="px-4 py-3">Category / Metric</th>
                    <th className="px-4 py-3">Condition</th>
                    <th className="px-4 py-3">Severity</th>
                    <th className="px-4 py-3">Consecutive / Stale</th>
                    <th className="px-4 py-3">State</th>
                    {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rules.map((rule) => {
                    const suppressed =
                      rule.suppressUntil &&
                      new Date(rule.suppressUntil).getTime() > Date.now();
                    return (
                      <tr key={rule.id} className="hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <div className="font-medium">{rule.name}</div>
                          <div className="text-xs text-muted-foreground font-mono">
                            {rule.key} {rule.isBuiltIn ? "• built-in" : "• custom"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold">{rule.category}</div>
                          <div className="font-mono text-muted-foreground">{rule.metricKey}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {rule.operator} {rule.threshold ?? "-"}
                        </td>
                        <td className="px-4 py-3">
                          <SeverityBadge severity={rule.severity} />
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {rule.consecutiveFailures}x • stale {rule.staleAfterSec}s
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full border ${
                              rule.isEnabled
                                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                : "bg-muted text-muted-foreground border-border"
                            }`}
                          >
                            {rule.isEnabled ? "Enabled" : "Disabled"}
                          </span>
                          {suppressed && (
                            <span className="ml-2 px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30">
                              Suppressed
                            </span>
                          )}
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 text-right space-x-2">
                            <button
                              onClick={() => void toggleRule(rule)}
                              className="px-2.5 py-1 rounded border border-border bg-muted/40 hover:bg-muted text-xs"
                            >
                              {rule.isEnabled ? "Disable" : "Enable"}
                            </button>
                            <button
                              onClick={() => void suppressRule1h(rule)}
                              className="px-2.5 py-1 rounded border border-purple-500/40 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 text-xs"
                            >
                              {suppressed ? "Unsuppress" : "Suppress 1h"}
                            </button>
                            {!rule.isBuiltIn && (
                              <button
                                onClick={() => void deleteRule(rule)}
                                className="inline-flex items-center px-2 py-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
