"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, Bell, History, Sliders } from "lucide-react";

export type AlertsTab = "active" | "rules" | "history" | "notifications";

const TABS: Array<{
  key: AlertsTab;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "active", label: "Active Alerts", href: "/alerts", icon: AlertTriangle },
  { key: "rules", label: "Alert Rules", href: "/alerts/rules", icon: Sliders },
  { key: "notifications", label: "Notifications & Routing", href: "/alerts/notifications", icon: Bell },
  { key: "history", label: "Resolved History", href: "/alerts/history", icon: History },
];

export function AlertsNav({ activeTab }: { activeTab: AlertsTab }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
      {TABS.map((t) => {
        const Icon = t.icon;
        const active = t.key === activeTab;
        return (
          <Link
            key={t.key}
            href={t.href}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              active
                ? "bg-primary text-primary-foreground"
                : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <Icon className="w-4 h-4" />
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const styles =
    severity === "CRITICAL"
      ? "bg-red-500/15 text-red-400 border-red-500/30"
      : severity === "WARNING"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-sky-500/15 text-sky-400 border-sky-500/30";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${styles}`}>
      {severity}
    </span>
  );
}

export function AlertStatusBadge({ status }: { status: string }) {
  const styles =
    status === "OPEN"
      ? "bg-red-500/15 text-red-400 border-red-500/30"
      : status === "ACKNOWLEDGED"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : status === "SUPPRESSED"
          ? "bg-purple-500/15 text-purple-400 border-purple-500/30"
          : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${styles}`}>
      {status}
    </span>
  );
}

export function formatAlertAge(isoDate: string): string {
  const ms = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}
