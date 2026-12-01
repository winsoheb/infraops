"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  Search,
  Bell,
  Moon,
  Sun,
  User,
  LogOut,
  Menu,
  FlaskConical,
} from "lucide-react";

export function Header() {
  const { user, logout, exitDemoMode } = useAuth();
  const router = useRouter();
  const [isDark, setIsDark] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const isDarkMode =
      document.documentElement.classList.contains("dark") ||
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
      setIsDark(true);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleTheme = () => {
    if (isDark) {
      document.documentElement.classList.remove("dark");
      setIsDark(false);
    } else {
      document.documentElement.classList.add("dark");
      setIsDark(true);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    router.push(`/alerts?search=${encodeURIComponent(q)}`);
  };

  return (
    <div className="sticky top-0 z-30 w-full">
      {user?.isDemo && (
        <div
          data-testid="demo-mode-banner"
          className="flex flex-wrap items-center justify-between gap-2 bg-amber-500/15 border-b border-amber-500/40 px-4 sm:px-6 py-2 text-xs text-amber-300"
        >
          <div className="flex items-center gap-2 font-medium">
            <FlaskConical className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>DEMO MODE ACTIVE</strong> — Exploring isolated sample infrastructure. Real SSH, credentials, and production data are locked.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void exitDemoMode()}
            data-testid="exit-demo-mode"
            className="px-2.5 py-1 rounded-md border border-amber-400/50 bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-200 transition-colors"
          >
            Exit Demo Mode
          </button>
        </div>
      )}

      <header className="flex h-16 w-full items-center justify-between gap-3 border-b border-border bg-card/80 px-4 sm:px-6 backdrop-blur-md">
        <div className="flex items-center gap-2 flex-1 min-w-0 max-w-md">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("infraops:toggle-sidebar"))}
            className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4 w-4" />
          </button>

          <form onSubmit={handleSearchSubmit} className="relative w-full">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search alerts or resources... (Ctrl + K)"
              className="w-full rounded-lg border border-input bg-background/60 py-2 pl-9 pr-3 text-xs placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring transition-all"
            />
          </form>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          <Link
            href="/alerts"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            aria-label="View alerts"
            title="View Alerts"
          >
            <Bell className="h-4 w-4" />
          </Link>

          <div className="flex items-center gap-2 pl-2 border-l border-border">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary border border-primary/20">
              <User className="h-4 w-4" />
            </div>
            <div className="hidden lg:flex flex-col text-left">
              <span className="text-xs font-semibold text-foreground leading-tight">
                {user ? `${user.firstName} ${user.lastName}` : "Guest"}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {user ? `${user.role} · ${user.email}` : "Not signed in"}
              </span>
            </div>
            {user && (
              <button
                type="button"
                onClick={() => void (user.isDemo ? exitDemoMode() : logout())}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card hover:bg-destructive/10 hover:text-destructive text-muted-foreground transition-colors"
                title={user.isDemo ? "Exit Demo Mode" : "Sign out"}
                aria-label={user.isDemo ? "Exit Demo Mode" : "Sign out"}
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>
    </div>
  );
}
