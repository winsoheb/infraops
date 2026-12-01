"use client";

import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { Activity, ArrowRight, Package, Server } from "lucide-react";

export default function InfrastructurePage() {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />
        <main className="flex-1 p-6 space-y-6">
          <div className="border-b border-border pb-4">
            <h1 className="text-2xl font-bold tracking-tight">Infrastructure</h1>
            <p className="text-sm text-muted-foreground">
              Explore discovered servers, software packages, and systemd services.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link
              href="/servers"
              className="rounded-xl border border-border bg-card p-5 hover:border-primary/50 transition-colors space-y-2"
            >
              <Server className="h-5 w-5 text-primary" />
              <div className="font-semibold text-sm flex items-center justify-between">
                <span>Servers Inventory</span>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </div>
              <p className="text-xs text-muted-foreground">
                Managed Linux hosts, hardware specs, disks, and network interfaces.
              </p>
            </Link>

            <Link
              href="/infrastructure/software"
              className="rounded-xl border border-border bg-card p-5 hover:border-primary/50 transition-colors space-y-2"
            >
              <Package className="h-5 w-5 text-primary" />
              <div className="font-semibold text-sm flex items-center justify-between">
                <span>Software & Runtimes</span>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </div>
              <p className="text-xs text-muted-foreground">
                Installed OS packages, language runtimes, and security agents.
              </p>
            </Link>

            <Link
              href="/infrastructure/services"
              className="rounded-xl border border-border bg-card p-5 hover:border-primary/50 transition-colors space-y-2"
            >
              <Activity className="h-5 w-5 text-primary" />
              <div className="font-semibold text-sm flex items-center justify-between">
                <span>Systemd Services</span>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </div>
              <p className="text-xs text-muted-foreground">
                Active, enabled, and failed systemd service units across servers.
              </p>
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
}
