"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  LayoutDashboard,
  Network,
  Server,
  Cloud,
  Boxes,
  Laptop,
  Container,
  Globe,
  Activity,
  AlertTriangle,
  FileText,
  Zap,
  Bot,
  Settings,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  requiredPermission?: string;
}

const navItems: NavItem[] = [
  { title: "Dashboard", href: "/" , icon: LayoutDashboard },
  { title: "Infrastructure", href: "/infrastructure", icon: Network, requiredPermission: "assets:read" },
  { title: "Servers", href: "/servers", icon: Server, requiredPermission: "servers:read" },
  { title: "Cloud Inventory", href: "/cloud", icon: Cloud, requiredPermission: "assets:read" },
  { title: "Proxmox", href: "/proxmox", icon: Boxes, requiredPermission: "assets:read" },
  { title: "Desktops & Laptops", href: "/devices", icon: Laptop, requiredPermission: "assets:read" },
  { title: "Docker Management", href: "/docker", icon: Container, requiredPermission: "docker:read" },
  { title: "Websites", href: "/websites", icon: Globe, requiredPermission: "websites:read" },
  { title: "Monitoring", href: "/monitoring", icon: Activity, requiredPermission: "monitoring:read" },
  { title: "Alerts", href: "/alerts", icon: AlertTriangle, requiredPermission: "alerts:read" },
  { title: "Reports", href: "/reports", icon: FileText, requiredPermission: "reports:read" },
  { title: "Automation", href: "/automation", icon: Zap, requiredPermission: "automation:read" },
  { title: "AI Assistant", href: "/ai-assistant", icon: Bot, badge: "AI" },
  { title: "Settings", href: "/settings", icon: Settings, requiredPermission: "users:read" },
];

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const { hasPermission } = useAuth();
  const visibleNavItems = navItems.filter(
    (item) => !item.requiredPermission || hasPermission(item.requiredPermission)
  );

  return (
    <aside
      className={cn(
        "relative flex flex-col border-r border-border bg-card transition-all duration-300 ease-in-out select-none",
        collapsed ? "w-20" : "w-64"
      )}
    >
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-border">
        {!collapsed && (
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-lg leading-tight tracking-tight text-foreground">
                Infra<span className="text-primary">Ops</span>
              </span>
              <span className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground">
                Enterprise v1.0
              </span>
            </div>
          </Link>
        )}

        {collapsed && (
          <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
        )}

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={cn(
            "p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors",
            collapsed && "absolute -right-3 top-5 bg-card border border-border shadow-sm rounded-full p-1"
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Navigation List */}
      <div className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150",
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              )}
              title={collapsed ? item.title : undefined}
            >
              <Icon
                className={cn(
                  "h-5 w-5 shrink-0 transition-transform group-hover:scale-105",
                  isActive ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground"
                )}
              />

              {!collapsed && (
                <span className="flex-1 truncate">{item.title}</span>
              )}

              {!collapsed && item.badge && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-[10px] font-bold rounded-full",
                    isActive
                      ? "bg-white/20 text-white"
                      : item.badge === "AI"
                      ? "bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300"
                      : "bg-destructive/10 text-destructive"
                  )}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>

      {/* Operational Status Footer */}
      {!collapsed && (
        <div className="p-4 border-t border-border bg-muted/40">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <div className="text-xs">
              <p className="font-medium text-foreground">Worker Node Active</p>
              <p className="text-muted-foreground text-[11px]">Syncing infrastructure...</p>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
