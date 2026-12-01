"use client";

import React, { useState, useEffect } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import {
  Server,
  Activity,
  AlertTriangle,
  Play,
  CheckCircle2,
  Clock,
  Shield,
  HardDrive,
  Cpu,
  RefreshCw,
  ExternalLink,
} from "lucide-react";

interface ApiHealthResponse {
  status: string;
  application: string;
}

export default function DashboardPage() {
  const [apiHealth, setApiHealth] = useState<ApiHealthResponse | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  useEffect(() => {
    // Attempt fetching live API health endpoint
    const checkHealth = async () => {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
        const res = await fetch(`${apiUrl}/health`);
        if (res.ok) {
          const data = await res.json();
          setApiHealth(data);
        } else {
          setApiHealth({ status: "degraded", application: "InfraOps API" });
        }
      } catch {
        setApiHealth({ status: "offline", application: "InfraOps API" });
      } finally {
        setLoadingHealth(false);
      }
    };

    checkHealth();
  }, []);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {/* Collapsible Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />

        <main className="flex-1 p-6 space-y-6">
          {/* Welcome Banner & Status */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-border">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Infrastructure Overview
              </h1>
              <p className="text-sm text-muted-foreground">
                Centralized monitoring, server discovery, and automated configuration across your environment.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => window.location.reload()}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh State
              </button>
              <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-sm transition-colors">
                <Play className="h-3.5 w-3.5" />
                Launch Discovery Scan
              </button>
            </div>
          </div>

          {/* Operational Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Metric 1 */}
            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Total Assets
                </span>
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  <HardDrive className="h-4 w-4" />
                </div>
              </div>
              <div>
                <p className="text-2xl font-bold tracking-tight">0</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                  Initialized in database
                </p>
              </div>
            </div>

            {/* Metric 2 */}
            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Discovered Servers
                </span>
                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-500">
                  <Server className="h-4 w-4" />
                </div>
              </div>
              <div>
                <p className="text-2xl font-bold tracking-tight">0</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <span>Linux & Windows nodes</span>
                </p>
              </div>
            </div>

            {/* Metric 3 */}
            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Active Alerts
                </span>
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </div>
              <div>
                <p className="text-2xl font-bold tracking-tight">0</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <span>No critical warnings</span>
                </p>
              </div>
            </div>

            {/* Metric 4 */}
            <div className="p-5 rounded-xl border border-border bg-card shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Core Backend API
                </span>
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-500">
                  <Activity className="h-4 w-4" />
                </div>
              </div>
              <div>
                <p className="text-2xl font-bold tracking-tight capitalize">
                  {loadingHealth ? "Checking..." : apiHealth?.status || "Ready"}
                </p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                  {apiHealth?.application || "Express 4.21.2 API"}
                </p>
              </div>
            </div>
          </div>

          {/* Core Operations Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Cols: Discovery Jobs & Inventory */}
            <div className="lg:col-span-2 space-y-6">
              <div className="rounded-xl border border-border bg-card shadow-sm">
                <div className="p-5 border-b border-border flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Network Discovery & Asset Scanning
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Automated network sweeps via background workers.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 text-[11px] font-medium rounded-full bg-secondary text-secondary-foreground">
                    BullMQ Ready
                  </span>
                </div>

                <div className="p-6 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Clock className="h-6 w-6" />
                  </div>
                  <div className="max-w-md mx-auto space-y-1">
                    <h3 className="text-sm font-medium text-foreground">
                      No discovery jobs executed yet
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Configure your network CIDR range or server IP address to run automated SSH credential discovery.
                    </p>
                  </div>
                  <div className="pt-2">
                    <button className="px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-colors">
                      Configure Target Range
                    </button>
                  </div>
                </div>
              </div>

              {/* Architecture Blueprint Card */}
              <div className="rounded-xl border border-border bg-card shadow-sm p-5 space-y-4">
                <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" />
                  InfraOps Modular Monolith Architecture
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-border bg-muted/30">
                    <p className="font-semibold text-foreground">Storage Layer</p>
                    <p className="text-muted-foreground mt-1">PostgreSQL 16 + Prisma ORM with UUID keys and audit trail.</p>
                  </div>
                  <div className="p-3 rounded-lg border border-border bg-muted/30">
                    <p className="font-semibold text-foreground">Job Queue</p>
                    <p className="text-muted-foreground mt-1">Redis 7 Alpine + BullMQ asynchronous job orchestration.</p>
                  </div>
                  <div className="p-3 rounded-lg border border-border bg-muted/30">
                    <p className="font-semibold text-foreground">Target Systems</p>
                    <p className="text-muted-foreground mt-1">Ubuntu Server 24.04, Debian, RHEL, Proxmox, and Docker hosts.</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 1 Col: System Specifications & Quick Actions */}
            <div className="space-y-6">
              {/* Stack Details */}
              <div className="rounded-xl border border-border bg-card shadow-sm p-5 space-y-4">
                <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-primary" />
                  Service Health Check
                </h2>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">Frontend</span>
                    <span className="font-medium text-emerald-500 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                      Next.js 15 App Router
                    </span>
                  </div>

                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">API Backend</span>
                    <span className="font-medium text-emerald-500 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                      Express.js on :4000
                    </span>
                  </div>

                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">Database</span>
                    <span className="font-medium text-blue-500 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500"></span>
                      PostgreSQL (internal)
                    </span>
                  </div>

                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">Job Queue</span>
                    <span className="font-medium text-purple-500 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-purple-500"></span>
                      Redis 7 + BullMQ
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Deploy Target</span>
                    <span className="font-medium text-amber-500">
                      Ubuntu 24.04 LTS Ready
                    </span>
                  </div>
                </div>
              </div>

              {/* Navigation Quick Links */}
              <div className="rounded-xl border border-border bg-card shadow-sm p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">
                  Quick Access
                </h2>
                <div className="space-y-1.5">
                  <a
                    href="/login"
                    className="flex items-center justify-between p-2.5 rounded-lg hover:bg-muted text-xs font-medium text-foreground transition-colors"
                  >
                    <span>Enterprise Login Portal</span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                  <a
                    href="http://localhost:4000/api/health"
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between p-2.5 rounded-lg hover:bg-muted text-xs font-medium text-foreground transition-colors"
                  >
                    <span>Inspect Raw API Health (`/api/health`)</span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
