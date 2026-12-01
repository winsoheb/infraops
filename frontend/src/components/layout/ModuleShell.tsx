"use client";

import React from "react";
import Link from "next/link";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { ArrowLeft, Layers } from "lucide-react";

interface ModuleShellProps {
  title: string;
  description: string;
  phaseNote?: string;
}

export function ModuleShell({
  title,
  description,
  phaseNote = "Module initialized in Phase 1 skeleton. Ready for API & worker integration.",
}: ModuleShellProps) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Sidebar />

      <div className="flex flex-1 flex-col overflow-y-auto">
        <Header />

        <main className="flex-1 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {title}
              </h1>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>

            <Link
              href="/"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors self-start sm:self-auto"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </Link>
          </div>

          <div className="rounded-xl border border-border bg-card p-10 text-center shadow-sm space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Layers className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-foreground">
              {title} Workspace Ready
            </h2>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {phaseNote}
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
