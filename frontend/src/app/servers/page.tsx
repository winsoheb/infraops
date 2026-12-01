"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import type {
  ServerAssetDetail,
  ServerAssetListItem,
  ServerCredentialSummary,
} from "@/types/servers";
import {
  Cpu,
  HardDrive,
  Network,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  KeyRound,
  Copy,
  Check,
  RotateCw,
  Ban,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export default function ServersPage() {
  const { hasPermission } = useAuth();
  const canWriteServers = hasPermission("servers:write");
  const canDeleteServers = hasPermission("servers:delete");
  const canRunDiscovery = hasPermission("discovery:run");

  const [servers, setServers] = useState<ServerAssetListItem[]>([]);
  const [sshKeys, setSshKeys] = useState<ServerCredentialSummary[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<ServerAssetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showKeysPanel, setShowKeysPanel] = useState(false);
  const [discoveringId, setDiscoveringId] = useState<string | null>(null);
  const [jobProgressMsg, setJobProgressMsg] = useState<string | null>(null);

  // Provisioned Public Key & Instructions Banner (never includes private key)
  const [provisionedKey, setProvisionedKey] = useState<{
    publicKey: string;
    fingerprint: string | null;
    instructions: string[];
  } | null>(null);
  const [copiedPubKey, setCopiedPubKey] = useState(false);

  // Register Linux Server Form state
  const [name, setName] = useState("");
  const [hostname, setHostname] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUsername, setSshUsername] = useState("infraops");
  const [location, setLocation] = useState("");
  const [environment, setEnvironment] = useState("production");
  const [sshHostFingerprint, setSshHostFingerprint] = useState("");
  const [authMode, setAuthMode] = useState<"MANAGED_KEY" | "EXISTING_KEY" | "PASSWORD">(
    "MANAGED_KEY"
  );
  const [selectedCredentialId, setSelectedCredentialId] = useState("");
  const [generateNewKeyOnRegister, setGenerateNewKeyOnRegister] = useState(true);
  const [showAdvancedKeyPaste, setShowAdvancedKeyPaste] = useState(false);
  const [advancedSecret, setAdvancedSecret] = useState("");
  const [advancedPassphrase, setAdvancedPassphrase] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Standalone SSH Key Generation state
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyUser, setNewKeyUser] = useState("infraops");
  const [generatingKey, setGeneratingKey] = useState(false);

  const fetchServers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ message?: string; data?: ServerAssetListItem[] }>("/servers");
      if (!res.ok) throw new Error(res.data?.message || "Failed to load servers");
      setServers(res.data?.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load servers");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSshKeys = useCallback(async () => {
    try {
      const res = await apiFetch<{ data?: ServerCredentialSummary[] }>("/credentials/ssh-keys");
      if (res.ok && res.data?.data) {
        setSshKeys(res.data.data);
      }
    } catch {
      // Handled silently if user lacks permission
    }
  }, []);

  const fetchServerDetail = useCallback(async (assetId: string) => {
    try {
      const res = await apiFetch<{ message?: string; data?: ServerAssetDetail }>(
        `/servers/${assetId}`
      );
      if (!res.ok) throw new Error(res.data?.message || "Failed to load server details");
      if (res.data?.data) setSelectedDetail(res.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load server details");
    }
  }, []);

  useEffect(() => {
    void fetchServers();
    void fetchSshKeys();
  }, [fetchServers, fetchSshKeys]);

  const activeManagedKeys = sshKeys.filter(
    (k) => k.status === "ACTIVE" && k.authType === "SSH_KEY" && k.isManaged
  );
  const activeAnyKeys = sshKeys.filter(
    (k) => k.status === "ACTIVE" && k.authType === "SSH_KEY"
  );

  const handleCopyPublicKey = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPubKey(true);
      setTimeout(() => setCopiedPubKey(false), 2000);
    } catch {
      setError("Failed to copy public key to clipboard");
    }
  };

  const handleGenerateStandaloneKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setGeneratingKey(true);
    setError(null);

    try {
      const res = await apiFetch<{
        message?: string;
        data?: {
          credential: ServerCredentialSummary;
          setupInstructions: string[];
        };
      }>("/credentials/ssh-keys/generate", {
        method: "POST",
        body: JSON.stringify({
          name: newKeyName.trim(),
          username: newKeyUser.trim() || "infraops",
        }),
      });
      if (!res.ok || !res.data?.data) {
        throw new Error(res.data?.message || "Failed to generate SSH key");
      }

      const { credential, setupInstructions } = res.data.data;
      setProvisionedKey({
        publicKey: credential.publicKey ?? "",
        fingerprint: credential.fingerprint ?? null,
        instructions: setupInstructions,
      });
      setNewKeyName("");
      setSelectedCredentialId(credential.id);
      setGenerateNewKeyOnRegister(false);
      await fetchSshKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate SSH key");
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleRotateKey = async (keyId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{
        message?: string;
        data?: {
          credential: ServerCredentialSummary;
          setupInstructions: string[];
        };
      }>(`/credentials/ssh-keys/${keyId}/rotate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!res.ok || !res.data?.data) {
        throw new Error(res.data?.message || "Failed to rotate SSH key");
      }
      setProvisionedKey({
        publicKey: res.data.data.credential.publicKey ?? "",
        fingerprint: res.data.data.credential.fingerprint ?? null,
        instructions: res.data.data.setupInstructions,
      });
      await fetchSshKeys();
      await fetchServers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Key rotation failed");
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(
        `/credentials/ssh-keys/${keyId}/revoke`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error(res.data?.message || "Failed to revoke SSH key");
      await fetchSshKeys();
      await fetchServers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Key revocation failed");
    }
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        name,
        hostname,
        ipAddress,
        sshPort: Number(sshPort) || 22,
        sshUsername: sshUsername.trim() || "infraops",
        location: location || undefined,
        environment,
        sshHostFingerprint: sshHostFingerprint.trim() || undefined,
        authMode,
      };

      if (authMode === "MANAGED_KEY") {
        if (generateNewKeyOnRegister || !selectedCredentialId) {
          payload.generateNewKey = true;
        } else {
          payload.credentialId = selectedCredentialId;
        }
      } else if (authMode === "EXISTING_KEY") {
        if (selectedCredentialId && !showAdvancedKeyPaste) {
          payload.credentialId = selectedCredentialId;
        } else {
          payload.credential = {
            authType: "SSH_KEY",
            username: sshUsername.trim() || "infraops",
            secret: advancedSecret,
            passphrase: advancedPassphrase || undefined,
          };
        }
      } else if (authMode === "PASSWORD") {
        payload.credential = {
          authType: "PASSWORD",
          username: sshUsername.trim() || "infraops",
          secret: advancedSecret,
        };
      }

      const res = await apiFetch<{
        message?: string;
        data?: ServerAssetDetail & { setupInstructions?: string[] | null };
      }>("/servers", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data?.data) {
        throw new Error(res.data?.message || "Failed to register server");
      }

      const created = res.data.data;
      if (created.setupInstructions && created.server?.credential?.publicKey) {
        setProvisionedKey({
          publicKey: created.server.credential.publicKey,
          fingerprint: created.server.credential.fingerprint ?? null,
          instructions: created.setupInstructions,
        });
      }

      setShowAddModal(false);
      setName("");
      setHostname("");
      setIpAddress("");
      setSshHostFingerprint("");
      setAdvancedSecret("");
      setAdvancedPassphrase("");
      await fetchServers();
      await fetchSshKeys();
      setSelectedDetail(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register server");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerDiscovery = async (assetId: string) => {
    setDiscoveringId(assetId);
    setJobProgressMsg("Queueing discovery job...");
    setError(null);

    try {
      const res = await apiFetch<{ message?: string; data?: { jobId: string } }>(
        `/servers/${assetId}/discover`,
        {
          method: "POST",
          body: JSON.stringify({ discoveryType: "FULL_INVENTORY" }),
        }
      );
      if (!res.ok || !res.data?.data) {
        throw new Error(res.data?.message || "Failed to queue discovery");
      }

      const jobId = res.data.data.jobId;
      setJobProgressMsg(`Queued (${jobId})...`);

      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((r) => setTimeout(r, 1000));
        const statusRes = await apiFetch<{
          data?: { status: string; progress?: number; errorMessage?: string | null };
        }>(`/discovery/jobs/${jobId}`);
        const job = statusRes.data?.data;

        if (!job) continue;
        setJobProgressMsg(`Status: ${job.status} (${job.progress ?? 0}%)`);

        if (job.status === "completed") {
          setJobProgressMsg("Discovery completed");
          await fetchServers();
          await fetchServerDetail(assetId);
          break;
        }
        if (job.status === "failed") {
          setError(job.errorMessage || "Discovery job failed");
          await fetchServerDetail(assetId);
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Discovery failed");
    } finally {
      setDiscoveringId(null);
    }
  };

  const handleDeleteServer = async (assetId: string) => {
    try {
      const res = await apiFetch<{ message?: string }>(`/servers/${assetId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(res.data?.message || "Failed to delete server");
      }
      if (selectedDetail?.id === assetId) {
        setSelectedDetail(null);
      }
      await fetchServers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />

      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />

        <main className="flex-1 p-6 space-y-6">
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Servers Inventory
              </h1>
              <p className="text-sm text-muted-foreground">
                Register Linux hosts with InfraOps-managed Ed25519 keys, strict host verification, and read-only SSH discovery.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowKeysPanel(!showKeysPanel)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                SSH Key Management ({activeAnyKeys.length})
              </button>
              <button
                onClick={() => void fetchServers()}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
              {canWriteServers && (
                <button
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-sm transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Server
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {jobProgressMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs text-primary">
              <Clock className="h-4 w-4 shrink-0" />
              <span>{jobProgressMsg}</span>
            </div>
          )}

          {/* Provisioned Public Key & Setup Instructions Banner */}
          {provisionedKey && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-500 font-semibold text-sm">
                  <ShieldCheck className="h-4 w-4" />
                  Managed Ed25519 SSH Public Key Provisioned
                </div>
                <button
                  onClick={() => setProvisionedKey(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                The private key is encrypted with AES-256-GCM and stored outside frontend reach. Install this public key for the dedicated least-privilege Linux account (no root SSH login required):
              </p>

              <div className="flex items-center gap-2">
                <code className="flex-1 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[11px] break-all">
                  {provisionedKey.publicKey}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyPublicKey(provisionedKey.publicKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 shrink-0"
                >
                  {copiedPubKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPubKey ? "Copied" : "Copy Public Key"}
                </button>
              </div>

              {provisionedKey.fingerprint && (
                <p className="text-[11px] font-mono text-muted-foreground">
                  Fingerprint: {provisionedKey.fingerprint}
                </p>
              )}

              <pre className="rounded-lg border border-border bg-card p-3 font-mono text-[11px] overflow-x-auto text-foreground">
                {provisionedKey.instructions.join("\n")}
              </pre>
            </div>
          )}

          {/* SSH Key Management Panel */}
          {showKeysPanel && (
            <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-primary" />
                    SSH Key Management
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Generate, rotate, and revoke InfraOps-managed Ed25519 SSH keypairs. Private keys are never exposed.
                  </p>
                </div>

                {canWriteServers && (
                  <form onSubmit={handleGenerateStandaloneKey} className="flex items-center gap-2">
                    <input
                      required
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="Key name (e.g. prod-fleet)"
                      className="rounded-lg border border-input bg-background px-3 py-1.5 text-xs"
                    />
                    <input
                      required
                      value={newKeyUser}
                      onChange={(e) => setNewKeyUser(e.target.value)}
                      placeholder="infraops"
                      className="w-28 rounded-lg border border-input bg-background px-3 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={generatingKey}
                      className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
                    >
                      {generatingKey ? "Generating..." : "Generate New SSH Key"}
                    </button>
                  </form>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground text-[11px] uppercase">
                    <tr>
                      <th className="py-2 pr-4">Name</th>
                      <th className="py-2 pr-4">User / Alg</th>
                      <th className="py-2 pr-4">Fingerprint</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Servers</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sshKeys.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-muted-foreground">
                          No SSH keys generated yet.
                        </td>
                      </tr>
                    ) : (
                      sshKeys.map((k) => (
                        <tr key={k.id}>
                          <td className="py-2.5 pr-4 font-semibold">{k.name}</td>
                          <td className="py-2.5 pr-4 font-mono text-[11px]">
                            {k.username} · {k.keyAlgorithm ?? k.authType}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[11px]">
                            {k.fingerprint ?? "—"}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                k.status === "ACTIVE"
                                  ? "bg-emerald-500/10 text-emerald-500"
                                  : k.status === "ROTATED"
                                  ? "bg-amber-500/10 text-amber-500"
                                  : "bg-destructive/10 text-destructive"
                              }`}
                            >
                              {k.status ?? "ACTIVE"}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4">{k._count?.servers ?? 0}</td>
                          <td className="py-2.5 text-right space-x-2">
                            {k.publicKey && (
                              <button
                                onClick={() => void handleCopyPublicKey(k.publicKey!)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-[11px]"
                                title="Copy public key"
                              >
                                <Copy className="h-3 w-3" />
                                Copy Pub
                              </button>
                            )}
                            {canWriteServers && k.status === "ACTIVE" && (
                              <button
                                onClick={() => void handleRotateKey(k.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-[11px]"
                              >
                                <RotateCw className="h-3 w-3" />
                                Rotate
                              </button>
                            )}
                            {canDeleteServers && k.status !== "REVOKED" && (
                              <button
                                onClick={() => void handleRevokeKey(k.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-destructive/40 text-destructive hover:bg-destructive/10 text-[11px]"
                              >
                                <Ban className="h-3 w-3" />
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Servers Table */}
          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Server</th>
                    <th className="px-4 py-3 font-semibold">IP / Port / Env</th>
                    <th className="px-4 py-3 font-semibold">OS / Kernel</th>
                    <th className="px-4 py-3 font-semibold">CPU / RAM</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        Loading servers...
                      </td>
                    </tr>
                  ) : servers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                        No servers registered yet. Click &quot;Add Server&quot; to register a Linux host for SSH discovery.
                      </td>
                    </tr>
                  ) : (
                    servers.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => void fetchServerDetail(item.id)}
                        className="cursor-pointer hover:bg-muted/30 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-foreground">{item.name}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {item.server?.hostname ?? "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px]">
                          <div>
                            {item.ipAddress ?? "—"}:{item.server?.sshPort ?? 22}
                          </div>
                          <div className="text-[10px] text-muted-foreground uppercase">
                            {item.server?.environment ?? "production"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div>
                            {item.server?.osType ?? "Linux"} {item.server?.osVersion ?? ""}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {item.server?.kernelVersion ?? "Not discovered"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{item.server?.cpuCores ?? "—"} cores</div>
                          <div className="text-[11px] text-muted-foreground">
                            {item.server?.ramTotalMb
                              ? `${Math.round(item.server.ramTotalMb / 1024)} GB RAM`
                              : "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              item.status === "ONLINE"
                                ? "bg-emerald-500/10 text-emerald-500"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {item.status}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3 text-right space-x-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canRunDiscovery && (
                            <button
                              disabled={discoveringId === item.id}
                              onClick={() => void handleTriggerDiscovery(item.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-primary/90 disabled:opacity-50"
                            >
                              <Play className="h-3 w-3" />
                              {discoveringId === item.id ? "Scanning..." : "Discover"}
                            </button>
                          )}
                          {canDeleteServers && (
                            <button
                              onClick={() => void handleDeleteServer(item.id)}
                              className="inline-flex items-center p-1.5 rounded-md border border-border hover:bg-destructive/10 hover:text-destructive text-muted-foreground"
                              title="Delete server"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selected Server Detail Panel */}
          {selectedDetail && selectedDetail.server && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Server className="h-5 w-5 text-primary" />
                  {selectedDetail.name} ({selectedDetail.server.hostname})
                </h2>
                <button
                  onClick={() => setSelectedDetail(null)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Close Details
                </button>
              </div>

              {/* Hardware Card */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-primary" />
                  Hardware Specifications
                </h3>
                {selectedDetail.server.hardware ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <p className="text-muted-foreground">CPU Model</p>
                      <p className="font-semibold">
                        {selectedDetail.server.hardware.cpuModel ?? "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Cores / Threads</p>
                      <p className="font-semibold">
                        {selectedDetail.server.hardware.totalCores ?? "—"}C /{" "}
                        {selectedDetail.server.hardware.totalThreads ?? "—"}T (
                        {selectedDetail.server.hardware.architecture ?? "—"})
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Memory (Used / Total)</p>
                      <p className="font-semibold">
                        {formatBytes(selectedDetail.server.hardware.ramUsedBytes)} /{" "}
                        {formatBytes(selectedDetail.server.hardware.ramTotalBytes)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Swap (Used / Total)</p>
                      <p className="font-semibold">
                        {formatBytes(selectedDetail.server.hardware.swapUsedBytes)} /{" "}
                        {formatBytes(selectedDetail.server.hardware.swapTotalBytes)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No hardware telemetry collected yet. Run discovery to populate.
                  </p>
                )}
              </div>

              {/* Storage Card */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-primary" />
                  Storage & Filesystems ({selectedDetail.server.disks.length})
                </h3>
                {selectedDetail.server.disks.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground text-[11px]">
                        <tr>
                          <th className="py-2 pr-4">Mount</th>
                          <th className="py-2 pr-4">Device</th>
                          <th className="py-2 pr-4">FS</th>
                          <th className="py-2 pr-4">Used / Total</th>
                          <th className="py-2 pr-4">Usage</th>
                          <th className="py-2">Inodes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {selectedDetail.server.disks.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 pr-4 font-mono">
                              {d.mountPoint}{" "}
                              {d.isRoot && (
                                <span className="ml-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-semibold">
                                  ROOT
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-4 font-mono text-[11px]">{d.deviceName}</td>
                            <td className="py-2 pr-4">{d.filesystemType ?? "—"}</td>
                            <td className="py-2 pr-4">
                              {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)}
                            </td>
                            <td className="py-2 pr-4">{d.usagePercent}%</td>
                            <td className="py-2">
                              {d.inodeUsagePercent !== null ? `${d.inodeUsagePercent}%` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No storage data collected yet.</p>
                )}
              </div>

              {/* Network Card */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Network className="h-4 w-4 text-primary" />
                  Network Interfaces ({selectedDetail.server.networkInterfaces.length})
                </h3>
                {selectedDetail.server.networkInterfaces.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground text-[11px]">
                        <tr>
                          <th className="py-2 pr-4">Interface</th>
                          <th className="py-2 pr-4">State</th>
                          <th className="py-2 pr-4">MAC</th>
                          <th className="py-2 pr-4">IPv4</th>
                          <th className="py-2 pr-4">RX / TX</th>
                          <th className="py-2">Errors</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {selectedDetail.server.networkInterfaces.map((n) => (
                          <tr key={n.id}>
                            <td className="py-2 pr-4 font-mono">{n.interfaceName}</td>
                            <td className="py-2 pr-4">{n.state}</td>
                            <td className="py-2 pr-4 font-mono text-[11px]">
                              {n.macAddress ?? "—"}
                            </td>
                            <td className="py-2 pr-4 font-mono text-[11px]">
                              {n.ipv4Address ?? "—"}
                            </td>
                            <td className="py-2 pr-4">
                              {formatBytes(n.rxBytes)} / {formatBytes(n.txBytes)}
                            </td>
                            <td className="py-2">{(n.rxErrors ?? 0) + (n.txErrors ?? 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No network interfaces collected yet.
                  </p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Redesigned Register Linux Server Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-bold text-foreground">Register Linux Server</h2>
                <p className="text-[11px] text-muted-foreground">
                  Uses least-privilege dedicated SSH authentication and strict host key verification.
                </p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateServer} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Display Name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Production Web 01"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Hostname</label>
                  <input
                    required
                    value={hostname}
                    onChange={(e) => setHostname(e.target.value)}
                    placeholder="web-01.internal"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="font-semibold block mb-1">IP Address / Host</label>
                  <input
                    required
                    value={ipAddress}
                    onChange={(e) => setIpAddress(e.target.value)}
                    placeholder="192.168.1.50"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">SSH Port</label>
                  <input
                    type="number"
                    required
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">SSH Username</label>
                  <input
                    required
                    value={sshUsername}
                    onChange={(e) => setSshUsername(e.target.value)}
                    placeholder="infraops"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Location</label>
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="dc-east"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Environment</label>
                  <select
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  >
                    <option value="production">Production</option>
                    <option value="staging">Staging</option>
                    <option value="development">Development</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">
                  Trusted SSH Host Key Fingerprint (Recommended)
                </label>
                <input
                  value={sshHostFingerprint}
                  onChange={(e) => setSshHostFingerprint(e.target.value)}
                  placeholder="SHA256:..."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-[11px]"
                />
              </div>

              {/* Authentication Method */}
              <div className="space-y-2 pt-1">
                <label className="font-semibold block">Authentication Method</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setAuthMode("MANAGED_KEY")}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      authMode === "MANAGED_KEY"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className="font-semibold">InfraOps Managed Key</div>
                    <div className="text-[10px] opacity-80">Ed25519 (Recommended)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("EXISTING_KEY")}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      authMode === "EXISTING_KEY"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className="font-semibold">Existing SSH Key</div>
                    <div className="text-[10px] opacity-80">Advanced / Stored</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("PASSWORD")}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      authMode === "PASSWORD"
                        ? "border-amber-500 bg-amber-500/10 text-amber-500"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className="font-semibold">SSH Password</div>
                    <div className="text-[10px] opacity-80">Restricted</div>
                  </button>
                </div>
              </div>

              {authMode === "MANAGED_KEY" && (
                <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">SSH Key Selection</label>
                    <button
                      type="button"
                      onClick={() => {
                        setGenerateNewKeyOnRegister(true);
                        setSelectedCredentialId("");
                      }}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      + Generate New SSH Key
                    </button>
                  </div>

                  <select
                    value={generateNewKeyOnRegister ? "__NEW__" : selectedCredentialId}
                    onChange={(e) => {
                      if (e.target.value === "__NEW__") {
                        setGenerateNewKeyOnRegister(true);
                        setSelectedCredentialId("");
                      } else {
                        setGenerateNewKeyOnRegister(false);
                        setSelectedCredentialId(e.target.value);
                      }
                    }}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  >
                    <option value="__NEW__">
                      Generate New Ed25519 SSH Keypair on Register
                    </option>
                    {activeManagedKeys.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.username} · {k.fingerprint?.slice(0, 22)}...)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {authMode === "EXISTING_KEY" && (
                <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">Select Stored SSH Key</label>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedKeyPaste(!showAdvancedKeyPaste)}
                      className="text-[11px] text-primary hover:underline"
                    >
                      {showAdvancedKeyPaste ? "Use stored key" : "Import key (advanced)"}
                    </button>
                  </div>

                  {!showAdvancedKeyPaste ? (
                    <select
                      required
                      value={selectedCredentialId}
                      onChange={(e) => setSelectedCredentialId(e.target.value)}
                      className="w-full rounded-lg border border-input bg-background px-3 py-2"
                    >
                      <option value="">Select an active SSH key...</option>
                      {activeAnyKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} ({k.username} · {k.fingerprint?.slice(0, 22) ?? k.authType})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-2">
                      <textarea
                        required
                        rows={3}
                        value={advancedSecret}
                        onChange={(e) => setAdvancedSecret(e.target.value)}
                        placeholder="Paste private key (encrypted immediately on save, never shown again)"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-[11px]"
                      />
                      <input
                        type="password"
                        value={advancedPassphrase}
                        onChange={(e) => setAdvancedPassphrase(e.target.value)}
                        placeholder="Key passphrase (optional)"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2"
                      />
                    </div>
                  )}
                </div>
              )}

              {authMode === "PASSWORD" && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
                  <div className="flex items-center gap-2 text-amber-500 text-[11px] font-semibold">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      Restricted: Password authentication is discouraged in production. Prefer Managed Ed25519 keys.
                    </span>
                  </div>
                  <input
                    type="password"
                    required
                    value={advancedSecret}
                    onChange={(e) => setAdvancedSecret(e.target.value)}
                    placeholder="SSH password (encrypted immediately with AES-256-GCM)"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg border border-border hover:bg-muted font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                >
                  {submitting ? "Provisioning..." : "Register Server"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
