"use client";

import React from "react";
import Link from "next/link";
import { Activity, Container, Globe, HardDrive, Server } from "lucide-react";

export type MonitoringTab = "overview" | "servers" | "storage" | "docker" | "websites";
export type TimeRangeOption = "1h" | "6h" | "24h" | "7d" | "30d";

const TABS: Array<{ key: MonitoringTab; label: string; href: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: "overview", label: "Overview", href: "/monitoring", icon: Activity },
  { key: "servers", label: "Servers (CPU / RAM)", href: "/monitoring/servers", icon: Server },
  { key: "storage", label: "Storage", href: "/monitoring/storage", icon: HardDrive },
  { key: "docker", label: "Docker", href: "/monitoring/docker", icon: Container },
  { key: "websites", label: "Websites & SSL", href: "/monitoring/websites", icon: Globe },
];

const RANGES: Array<{ value: TimeRangeOption; label: string }> = [
  { value: "1h", label: "1 Hour" },
  { value: "6h", label: "6 Hours" },
  { value: "24h", label: "24 Hours" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
];

export function MonitoringNav({
  activeTab,
  range,
  onRangeChange,
}: {
  activeTab: MonitoringTab;
  range?: TimeRangeOption;
  onRangeChange?: (r: TimeRangeOption) => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = t.key === activeTab;
          return (
            <Link
              key={t.key}
              href={t.href}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </Link>
          );
        })}
      </div>

      {range && onRangeChange && (
        <div className="flex items-center gap-1 bg-card border border-border rounded-lg p-1 self-start">
          {RANGES.map((r) => (
            <button
              key={r.value}
              onClick={() => onRangeChange(r.value)}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                range === r.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
