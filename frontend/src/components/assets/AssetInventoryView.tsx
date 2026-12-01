"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import { FolderPlus, Plus, RefreshCw, Search, Trash2 } from "lucide-react";

export type AssetTypeOption = "CLOUD_INSTANCE" | "PROXMOX_VM" | "DESKTOP";

interface AssetGroupItem {
  id: string;
  name: string;
  color: string | null;
  _count?: { members: number };
}

interface AssetItem {
  id: string;
  name: string;
  type: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  location: string | null;
  tags: string[];
  groupMembers: Array<{ group: { id: string; name: string; color: string | null } }>;
  createdAt: string;
}

export function AssetInventoryView({
  assetType,
  title,
  description,
}: {
  assetType: AssetTypeOption;
  title: string;
  description: string;
}) {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission("assets:write");
  const canDelete = hasPermission("assets:delete");

  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [groups, setGroups] = useState<AssetGroupItem[]>([]);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("ONLINE");
  const [selectedGroupId, setSelectedGroupId] = useState("");

  const [showGroupAdd, setShowGroupAdd] = useState(false);
  const [groupName, setGroupName] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type: assetType });
      if (groupFilter) params.set("groupId", groupFilter);
      if (search.trim()) params.set("search", search.trim());

      const [aRes, gRes] = await Promise.all([
        apiFetch<{ data?: AssetItem[]; message?: string }>(`/assets?${params.toString()}`),
        apiFetch<{ data?: AssetGroupItem[]; message?: string }>("/assets/groups"),
      ]);
      if (!aRes.ok || !aRes.data.data) throw new Error(aRes.data.message || "Failed to load assets");
      if (!gRes.ok || !gRes.data.data) throw new Error(gRes.data.message || "Failed to load groups");
      setAssets(aRes.data.data);
      setGroups(gRes.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load inventory");
    } finally {
      setLoading(false);
    }
  }, [assetType, groupFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch<{ message?: string }>("/assets", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        type: assetType,
        status,
        ipAddress: ipAddress.trim() || null,
        location: location.trim() || null,
        groupIds: selectedGroupId ? [selectedGroupId] : [],
      }),
    });
    if (!res.ok) setError(res.data.message || "Failed to create asset");
    else {
      setShowAdd(false);
      setName("");
      setIpAddress("");
      setLocation("");
      await loadData();
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch<{ message?: string }>("/assets/groups", {
      method: "POST",
      body: JSON.stringify({ name: groupName.trim() }),
    });
    if (!res.ok) setError(res.data.message || "Failed to create group");
    else {
      setShowGroupAdd(false);
      setGroupName("");
      await loadData();
    }
  };

  const handleDeleteAsset = async (id: string) => {
    const res = await apiFetch<{ message?: string }>(`/assets/${id}`, { method: "DELETE" });
    if (!res.ok) setError(res.data.message || "Failed to delete asset");
    else await loadData();
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void loadData()}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {canWrite && (
                <>
                  <button
                    onClick={() => setShowGroupAdd((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted/50 text-sm font-medium"
                  >
                    <FolderPlus className="w-4 h-4" />
                    New Group
                  </button>
                  <button
                    onClick={() => setShowAdd((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
                  >
                    <Plus className="w-4 h-4" />
                    Add Asset
                  </button>
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-sm text-red-400">
              {error}
            </div>
          )}

          {showGroupAdd && canWrite && (
            <form onSubmit={handleCreateGroup} className="p-4 rounded-xl border border-border bg-card flex gap-3">
              <input
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Asset Group Name (e.g. Production EU)"
                className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
                Create Group
              </button>
            </form>
          )}

          {showAdd && canWrite && (
            <form onSubmit={handleCreateAsset} className="p-4 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-5 gap-3">
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Asset Name" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
              <input value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} placeholder="IP Address" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Region / Node / Desk" className="px-3 py-2 rounded-lg border border-border bg-background text-sm" />
              <select value={selectedGroupId} onChange={(e) => setSelectedGroupId(e.target.value)} className="px-3 py-2 rounded-lg border border-border bg-background text-sm">
                <option value="">No Group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
                Save Asset
              </button>
            </form>
          )}

          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, IP, MAC, or location..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            >
              <option value="">All Asset Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g._count?.members ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b border-border text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">IP Address</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Groups</th>
                  {canDelete && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {assets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      {loading ? "Loading inventory..." : "No assets found for this category."}
                    </td>
                  </tr>
                ) : (
                  assets.map((a) => (
                    <tr key={a.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{a.name}</td>
                      <td className="px-4 py-3 text-xs font-mono">{a.status}</td>
                      <td className="px-4 py-3 text-xs font-mono">{a.ipAddress ?? "-"}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{a.location ?? "-"}</td>
                      <td className="px-4 py-3 text-xs">
                        {a.groupMembers.length === 0
                          ? "-"
                          : a.groupMembers.map((m) => m.group.name).join(", ")}
                      </td>
                      {canDelete && (
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => void handleDeleteAsset(a.id)}
                            className="p-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10"
                          >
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
        </main>
      </div>
    </div>
  );
}
