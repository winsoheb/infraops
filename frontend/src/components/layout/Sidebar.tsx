"use client";

import React, { useEffect, useState } from "react";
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
  Settings,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: string;
}

const navItems: NavItem[] = [
  { title: "Dashboard", href: "/", icon: LayoutDashboard },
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
  { title: "Settings", href: "/settings", icon: Settings, requiredPermission: "users:read" },
];

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const { user, hasPermission } = useAuth();

  useEffect(() => {
    const handler = () => setMobileOpen((v) => !v);
    window.addEventListener("infraops:toggle-sidebar", handler);
    return () => window.removeEventListener("infraops:toggle-sidebar", handler);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const visibleNavItems = navItems.filter(
    (item) => !item.requiredPermission || hasPermission(item.requiredPermission)
  );

  const navContent = (isMobile: boolean) => (
    <aside
      className={cn(
        "relative flex flex-col border-r border-border bg-card transition-all duration-300 ease-in-out select-none h-full",
        !isMobile && (collapsed ? "w-20" : "w-64"),
        isMobile && "w-64"
      )}
    >
      <div className="flex h-16 items-center justify-between px-4 border-b border-border">
        {(!collapsed || isMobile) && (
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-lg leading-tight tracking-tight text-foreground">
                Infra<span className="text-primary">Ops</span>
              </span>
              <span className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground">
                {user?.isDemo ? "Demo Sandbox" : "Enterprise"}
              </span>
            </div>
          </Link>
        )}

        {collapsed && !isMobile && (
          <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
        )}

        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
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
        )}
      </div>

      <div className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href ||
            (item.href !== "/" && pathname.startsWith(`${item.href}/`));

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
              title={collapsed && !isMobile ? item.title : undefined}
            >
              <Icon
                className={cn(
                  "h-5 w-5 shrink-0 transition-transform group-hover:scale-105",
                  isActive ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground"
                )}
              />
              {(!collapsed || isMobile) && (
                <span className="flex-1 truncate">{item.title}</span>
              )}
            </Link>
          );
        })}
      </div>

      {(!collapsed || isMobile) && (
        <div className="p-4 border-t border-border bg-muted/40">
          <div className="text-xs">
            <p className="font-medium text-foreground">
              {user?.isDemo ? "Isolated Demo Dataset" : "InfraOps Platform"}
            </p>
            <p className="text-muted-foreground text-[11px]">
              {user?.isDemo ? "No real SSH or prod writes" : "RBAC & Audit Enforced"}
            </p>
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      <div className="hidden md:flex h-full">{navContent(false)}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full">{navContent(true)}</div>
        </div>
      )}
    </>
  );
}
