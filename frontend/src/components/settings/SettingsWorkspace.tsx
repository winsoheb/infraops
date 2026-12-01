"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  FileSearch,
  Key,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";

export type SettingsTab = "users" | "roles" | "permissions" | "audit";

interface UserRecord {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  role: string;
  roleId: string;
  lastLoginAt: string | null;
  createdAt: string;
}

interface RoleRecord {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  usersCount: number;
  permissions: string[];
}

interface PermissionRecord {
  id: string;
  name: string;
  description: string | null;
}

interface AuditLogRecord {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  success: boolean;
  ipAddress: string | null;
  details: string | null;
  createdAt: string;
  user: { email: string; firstName: string; lastName: string } | null;
}

export function SettingsWorkspace({ activeTab }: { activeTab: SettingsTab }) {
  const { user: currentUser, hasPermission } = useAuth();
  const canManageUsers = hasPermission("users:manage");
  const canManageRoles = hasPermission("roles:manage");
  const canReadAudit = hasPermission("audit:read");

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User search & filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  // Add/Edit User modal
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uFirstName, setUFirstName] = useState("");
  const [uLastName, setULastName] = useState("");
  const [uRole, setURole] = useState("VIEWER");
  const [uActive, setUActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  // Add/Edit Role modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [rName, setRName] = useState("");
  const [rDesc, setRDesc] = useState("");
  const [rPerms, setRPerms] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, rolesRes, permsRes] = await Promise.all([
        apiFetch<{ data?: UserRecord[]; message?: string }>("/users"),
        apiFetch<{ data?: RoleRecord[]; message?: string }>("/roles"),
        apiFetch<{ data?: PermissionRecord[]; message?: string }>("/permissions"),
      ]);

      if (usersRes.ok && usersRes.data?.data) setUsers(usersRes.data.data);
      if (rolesRes.ok && rolesRes.data?.data) setRoles(rolesRes.data.data);
      if (permsRes.ok && permsRes.data?.data) setPermissions(permsRes.data.data);

      if (canReadAudit) {
        const auditRes = await apiFetch<{ data?: AuditLogRecord[] }>("/audit-logs?limit=100");
        if (auditRes.ok && auditRes.data?.data) setAuditLogs(auditRes.data.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings data");
    } finally {
      setLoading(false);
    }
  }, [canReadAudit]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (statusFilter === "active" && !u.isActive) return false;
      if (statusFilter === "inactive" && u.isActive) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${u.email} ${u.firstName} ${u.lastName} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, roleFilter, statusFilter, searchQuery]);

  const openAddUserModal = () => {
    setEditingUser(null);
    setUEmail("");
    setUPassword("");
    setUFirstName("");
    setULastName("");
    setURole("VIEWER");
    setUActive(true);
    setShowUserModal(true);
  };

  const openEditUserModal = (u: UserRecord) => {
    setEditingUser(u);
    setUEmail(u.email);
    setUPassword("");
    setUFirstName(u.firstName);
    setULastName(u.lastName);
    setURole(u.role);
    setUActive(u.isActive);
    setShowUserModal(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setError(null);
    try {
      if (editingUser) {
        const res = await apiFetch<{ message?: string }>(`/users/${editingUser.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            email: uEmail,
            firstName: uFirstName,
            lastName: uLastName,
            ...(canManageRoles && editingUser.id !== currentUser?.id ? { role: uRole } : {}),
            isActive: uActive,
          }),
        });
        if (!res.ok) throw new Error(res.data?.message || "Failed to update user");
      } else {
        const res = await apiFetch<{ message?: string }>("/users", {
          method: "POST",
          body: JSON.stringify({
            email: uEmail,
            password: uPassword,
            firstName: uFirstName,
            lastName: uLastName,
            role: uRole,
            isActive: uActive,
          }),
        });
        if (!res.ok) throw new Error(res.data?.message || "Failed to create user");
      }

      setShowUserModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save user");
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUserStatus = async (u: UserRecord) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/users/${u.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      if (!res.ok) throw new Error(res.data?.message || "Failed to update user status");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user status");
    }
  };

  const handleDeleteUser = async (u: UserRecord) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/users/${u.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(res.data?.message || "Failed to delete user");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user");
    }
  };

  const openAddRoleModal = () => {
    setEditingRole(null);
    setRName("");
    setRDesc("");
    setRPerms(["assets:read", "servers:read"]);
    setShowRoleModal(true);
  };

  const openEditRoleModal = (r: RoleRecord) => {
    setEditingRole(r);
    setRName(r.name);
    setRDesc(r.description ?? "");
    setRPerms(r.permissions);
    setShowRoleModal(true);
  };

  const toggleRolePermission = (permName: string) => {
    setRPerms((prev) =>
      prev.includes(permName) ? prev.filter((p) => p !== permName) : [...prev, permName]
    );
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    setError(null);
    try {
      if (editingRole) {
        const res = await apiFetch<{ message?: string }>(`/roles/${editingRole.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            description: rDesc,
            ...(editingRole.name !== "SUPER_ADMIN" ? { permissions: rPerms } : {}),
          }),
        });
        if (!res.ok) throw new Error(res.data?.message || "Failed to update role");
      } else {
        const res = await apiFetch<{ message?: string }>("/roles", {
          method: "POST",
          body: JSON.stringify({
            name: rName.toUpperCase(),
            description: rDesc,
            permissions: rPerms,
          }),
        });
        if (!res.ok) throw new Error(res.data?.message || "Failed to create role");
      }

      setShowRoleModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save role");
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (r: RoleRecord) => {
    setError(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/roles/${r.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(res.data?.message || "Failed to delete role");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete role");
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />

      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />

        <main className="flex-1 p-6 space-y-6">
          {/* Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Access Control & Settings
              </h1>
              <p className="text-sm text-muted-foreground">
                Manage InfraOps users, RBAC roles, permission matrices, and security audit logs.
              </p>
            </div>

            <button
              onClick={() => void loadData()}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors self-start"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            <Link
              href="/settings"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === "users"
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              User Management ({users.length})
            </Link>
            <Link
              href="/settings/roles"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === "roles"
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Role Management ({roles.length})
            </Link>
            <Link
              href="/settings/permissions"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === "permissions"
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Key className="h-3.5 w-3.5" />
              Permissions ({permissions.length})
            </Link>
            {canReadAudit && (
              <Link
                href="/settings/audit-logs"
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  activeTab === "audit"
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileSearch className="h-3.5 w-3.5" />
                Audit Logs ({auditLogs.length})
              </Link>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: USER MANAGEMENT */}
          {activeTab === "users" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-64">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search users by name or email..."
                      className="w-full rounded-lg border border-input bg-card py-2 pl-8 pr-3 text-xs"
                    />
                  </div>
                  <select
                    aria-label="Filter by role"
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
                  >
                    <option value="">All Roles</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as "all" | "active" | "inactive")
                    }
                    className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>

                {canManageUsers && (
                  <button
                    onClick={openAddUserModal}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add User
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                      <tr>
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Last Login</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {loading ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                            Loading users...
                          </td>
                        </tr>
                      ) : filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                            No users match the current filters.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-muted/20">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-foreground">
                                {u.firstName} {u.lastName}
                              </div>
                              <div className="text-[11px] text-muted-foreground">{u.email}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-semibold text-[11px]">
                                {u.role}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  u.isActive
                                    ? "bg-emerald-500/10 text-emerald-500"
                                    : "bg-destructive/10 text-destructive"
                                }`}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {u.isActive ? "Active" : "Inactive"}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[11px] text-muted-foreground">
                              {u.lastLoginAt
                                ? new Date(u.lastLoginAt).toLocaleString()
                                : "Never"}
                            </td>
                            <td className="px-4 py-3 text-right space-x-2">
                              {canManageUsers && (
                                <>
                                  <button
                                    onClick={() => openEditUserModal(u)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-[11px]"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => void handleToggleUserStatus(u)}
                                    disabled={u.id === currentUser?.id && u.isActive}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-[11px] disabled:opacity-40"
                                  >
                                    {u.isActive ? (
                                      <>
                                        <UserX className="h-3 w-3 text-amber-500" />
                                        Deactivate
                                      </>
                                    ) : (
                                      <>
                                        <UserCheck className="h-3 w-3 text-emerald-500" />
                                        Activate
                                      </>
                                    )}
                                  </button>
                                  <button
                                    onClick={() => void handleDeleteUser(u)}
                                    disabled={u.id === currentUser?.id}
                                    className="inline-flex items-center p-1.5 rounded border border-border hover:bg-destructive/10 hover:text-destructive text-muted-foreground disabled:opacity-40"
                                    title="Delete user"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ROLE MANAGEMENT */}
          {activeTab === "roles" && (
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <p className="text-xs text-muted-foreground">
                  System roles (`SUPER_ADMIN`, `INFRA_ADMIN`, `OPERATOR`, `VIEWER`) and custom roles.
                </p>
                {canManageRoles && (
                  <button
                    onClick={openAddRoleModal}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create Role
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {roles.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-foreground">{r.name}</h3>
                          <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-semibold">
                            {r.isSystem ? "SYSTEM" : "CUSTOM"}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {r.usersCount} user(s)
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {r.description || "No description"}
                        </p>
                      </div>

                      {canManageRoles && (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openEditRoleModal(r)}
                            className="px-2.5 py-1 rounded border border-border hover:bg-muted text-[11px] font-medium"
                          >
                            Edit
                          </button>
                          {!r.isSystem && r.usersCount === 0 && (
                            <button
                              onClick={() => void handleDeleteRole(r)}
                              className="p-1.5 rounded border border-border hover:bg-destructive/10 hover:text-destructive text-muted-foreground"
                              title="Delete role"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {r.permissions.map((p) => (
                        <span
                          key={p}
                          className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono text-[10px]"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: PERMISSIONS MATRIX */}
          {activeTab === "permissions" && (
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                    <tr>
                      <th className="px-4 py-3">Permission</th>
                      {roles.map((r) => (
                        <th key={r.id} className="px-4 py-3 text-center">
                          {r.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {permissions.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono text-[11px] font-semibold">
                          {p.name}
                        </td>
                        {roles.map((r) => (
                          <td key={r.id} className="px-4 py-2.5 text-center">
                            {r.permissions.includes(p.name) ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500 mx-auto" />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: AUDIT LOGS */}
          {activeTab === "audit" && (
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-muted-foreground uppercase text-[11px]">
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Resource</th>
                      <th className="px-4 py-3">Result</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2.5 text-[11px] text-muted-foreground whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          {log.user?.email ?? "system"}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] font-semibold">
                          {log.action}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          {log.resourceType}
                          {log.resourceId ? ` (${log.resourceId.slice(0, 8)}...)` : ""}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              log.success
                                ? "bg-emerald-500/10 text-emerald-500"
                                : "bg-destructive/10 text-destructive"
                            }`}
                          >
                            {log.success ? "SUCCESS" : "FAILED"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[10px] text-muted-foreground max-w-xs truncate">
                          {log.details ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add/Edit User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-bold">
                {editingUser ? "Edit User" : "Add User"}
              </h2>
              <button onClick={() => setShowUserModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">First Name</label>
                  <input
                    required
                    value={uFirstName}
                    onChange={(e) => setUFirstName(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Last Name</label>
                  <input
                    required
                    value={uLastName}
                    onChange={(e) => setULastName(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </div>

              {!editingUser && (
                <div>
                  <label className="font-semibold block mb-1">Initial Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Role</label>
                  <select
                    value={uRole}
                    disabled={Boolean(editingUser && (!canManageRoles || editingUser.id === currentUser?.id))}
                    onChange={(e) => setURole(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 disabled:opacity-50"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Status</label>
                  <select
                    value={uActive ? "active" : "inactive"}
                    onChange={(e) => setUActive(e.target.value === "active")}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="px-4 py-2 rounded-lg border border-border hover:bg-muted font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                >
                  {savingUser ? "Saving..." : editingUser ? "Save Changes" : "Create User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Role Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-bold">
                {editingRole ? `Edit Role: ${editingRole.name}` : "Create Custom Role"}
              </h2>
              <button onClick={() => setShowRoleModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRole} className="space-y-3 text-xs">
              {!editingRole && (
                <div>
                  <label className="font-semibold block mb-1">Role Name (UPPERCASE_SNAKE)</label>
                  <input
                    required
                    value={rName}
                    onChange={(e) => setRName(e.target.value.toUpperCase())}
                    placeholder="SECURITY_AUDITOR"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono"
                  />
                </div>
              )}

              <div>
                <label className="font-semibold block mb-1">Description</label>
                <input
                  value={rDesc}
                  onChange={(e) => setRDesc(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2"
                />
              </div>

              {editingRole?.name !== "SUPER_ADMIN" && (
                <div>
                  <label className="font-semibold block mb-2">Permissions</label>
                  <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto rounded-lg border border-border p-3 bg-background/40">
                    {permissions.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rPerms.includes(p.name)}
                          onChange={() => toggleRolePermission(p.name)}
                        />
                        <span className="font-mono text-[11px]">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRoleModal(false)}
                  className="px-4 py-2 rounded-lg border border-border hover:bg-muted font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRole}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                >
                  {savingRole ? "Saving..." : editingRole ? "Save Role" : "Create Role"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
