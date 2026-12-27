"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertCircle,
  Activity,
  BookOpen,
  Receipt,
  HardDrive,
  Settings,
  BedDouble,
  Users,
  RefreshCw,
} from "lucide-react";
import { getApiBase } from "@/services/api";

interface HealthState {
  status: string;
  version?: string;
  environment?: string;
  platform?: string;
  uptime_seconds?: number;
  db_status?: string;
  db_version?: string;
  db_message?: string;
}

export default function HelpPage() {
  const [health, setHealth] = useState<HealthState | null>(null);
  const [checking, setChecking] = useState(true);

  const checkSystem = async () => {
    setChecking(true);
    try {
      const res = await fetch(`${getApiBase()}/health/ready`);
      const json = await res.json();
      const d = json.data;
      setHealth({
        status: d?.status || (res.ok ? "ok" : "degraded"),
        version: d?.version,
        environment: d?.environment,
        platform: d?.platform,
        uptime_seconds: d?.uptime_seconds,
        db_status: d?.dependencies?.database?.status,
        db_version: d?.dependencies?.database?.server_version,
        db_message: d?.dependencies?.database?.message,
      });
    } catch {
      setHealth({ status: "unreachable" });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    checkSystem();
  }, []);

  const checklist = [
    {
      title: "1. Update Admin Password",
      desc: "Replace the default setup password before opening for daily billing.",
      href: "/settings",
      icon: Settings,
    },
    {
      title: "2. Set Property & GSTIN Details",
      desc: "Add your hotel/restaurant name, address, phone, and GST number for printed invoices.",
      href: "/settings",
      icon: BookOpen,
    },
    {
      title: "3. Add Rooms & Restaurant Tables",
      desc: "Configure room inventory and table floor plan for live occupancy tracking.",
      href: "/rooms",
      icon: BedDouble,
    },
    {
      title: "4. Create Staff Logins",
      desc: "Add cashiers, receptionists, and managers with role-based permissions.",
      href: "/employees",
      icon: Users,
    },
    {
      title: "5. Create Bills & Print Invoices",
      desc: "Generate room or restaurant bills, record Cash/UPI/Card payments, and print GST receipts.",
      href: "/billing",
      icon: Receipt,
    },
    {
      title: "6. Back Up Your Local Database",
      desc: "Download a .db backup regularly to a safe folder or USB drive.",
      href: "/settings",
      icon: HardDrive,
    },
  ];

  return (
    <div className="p-6 space-y-6 animate-fade-in max-w-5xl">
      <div>
        <h1 className="ndl-page-title">Help & Local System Diagnostics</h1>
        <p className="text-text-secondary text-sm mt-1">
          Quick-start launch guide and live health status for your local NiralayOS installation
        </p>
      </div>

      {/* System Diagnostics */}
      <div className="ndl-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Activity size={20} className="text-primary" />
            <h2 className="ndl-section-title">Local System Status</h2>
          </div>
          <button onClick={checkSystem} disabled={checking} className="ndl-btn-secondary text-xs px-3 py-1.5">
            <RefreshCw size={13} className={checking ? "animate-spin" : ""} /> Check Now
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-background border border-border">
            <p className="text-text-secondary">API Service</p>
            <div className="flex items-center gap-1.5 mt-1 font-semibold text-sm">
              {health?.status === "ok" ? (
                <>
                  <CheckCircle2 size={15} className="text-success" />
                  <span className="text-success">Online</span>
                </>
              ) : (
                <>
                  <AlertCircle size={15} className="text-danger" />
                  <span className="text-danger">{health?.status ?? "Checking..."}</span>
                </>
              )}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-background border border-border">
            <p className="text-text-secondary">Database</p>
            <p className="font-semibold text-text-primary mt-1 truncate" title={health?.db_version}>
              {health?.db_version || health?.db_status || "—"}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-background border border-border">
            <p className="text-text-secondary">Platform</p>
            <p className="font-semibold text-text-primary mt-1">
              {health?.platform ?? "Local"} · v{health?.version ?? "1.0.0"}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-background border border-border">
            <p className="text-text-secondary">Server Uptime</p>
            <p className="font-semibold text-text-primary mt-1">
              {health?.uptime_seconds !== undefined ? `${Math.round(health.uptime_seconds)}s` : "—"}
            </p>
          </div>
        </div>
      </div>

      {/* Onboarding Checklist */}
      <div className="space-y-3">
        <h2 className="ndl-section-title">Customer PC Launch Checklist</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {checklist.map((item) => (
            <Link
              key={item.title}
              href={item.href}
              className="ndl-card p-5 flex items-start gap-3.5 hover:border-primary/40 transition-colors"
            >
              <div
                className="flex items-center justify-center rounded-xl shrink-0"
                style={{ width: 40, height: 40, background: "#EDF7F3" }}
              >
                <item.icon size={18} className="text-primary" />
              </div>
              <div>
                <p className="font-semibold text-sm text-text-primary">{item.title}</p>
                <p className="text-xs text-text-secondary mt-1 leading-relaxed">{item.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
