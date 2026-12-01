"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  isDemo?: boolean;
  permissions: string[];
  isActive: boolean;
  lastLoginAt: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  hasPermission: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  enterDemoMode: () => Promise<{ ok: boolean; error?: string }>;
  exitDemoMode: () => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const PUBLIC_ROUTES = new Set(["/login"]);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const router = useRouter();

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiFetch<{ success?: boolean; data?: { user?: AuthUser } }>(
        "/auth/me"
      );
      if (res.ok && res.data?.data?.user) {
        setUser(res.data.data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      if (!PUBLIC_ROUTES.has(pathname)) {
        router.replace("/login");
      }
    };

    window.addEventListener("infraops:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("infraops:unauthorized", handleUnauthorized);
  }, [pathname, router]);

  useEffect(() => {
    if (!loading && !user && !PUBLIC_ROUTES.has(pathname)) {
      router.replace("/login");
    }
  }, [loading, user, pathname, router]);

  const hasPermission = useCallback(
    (permission: string): boolean => {
      if (!user) return false;
      if (user.role === "SUPER_ADMIN") return true;
      return user.permissions.includes(permission);
    },
    [user]
  );

  const login = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await apiFetch<{
        success?: boolean;
        message?: string;
        data?: { user?: AuthUser };
      }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });

      if (res.ok && res.data?.data?.user) {
        setUser(res.data.data.user);
        router.replace("/");
        return { ok: true };
      }

      return {
        ok: false,
        error: res.data?.message || "Invalid email or password",
      };
    },
    [router]
  );

  const enterDemoMode = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const res = await apiFetch<{
      success?: boolean;
      message?: string;
      data?: { user?: AuthUser };
    }>("/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({}),
    });

    if (res.ok && res.data?.data?.user) {
      setUser(res.data.data.user);
      router.replace("/");
      return { ok: true };
    }

    return {
      ok: false,
      error: res.data?.message || "Unable to start Demo Mode",
    };
  }, [router]);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  const exitDemoMode = useCallback(async () => {
    try {
      await apiFetch("/auth/demo-exit", { method: "POST" });
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  if (loading && !PUBLIC_ROUTES.has(pathname)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Verifying session...
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasPermission,
        login,
        enterDemoMode,
        exitDemoMode,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
