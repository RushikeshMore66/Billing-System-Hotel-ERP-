"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Sparkles,
  TrendingUp,
  BedDouble,
  AlertTriangle,
  Lightbulb,
  ArrowRight,
  Receipt,
  RefreshCw,
  Moon,
} from "lucide-react";
import {
  dashboardApi,
  inventoryApi,
  billingApi,
  propertyApi,
  type DashboardOverview,
  type InventoryItem,
  type Bill,
} from "@/services/api";

interface InsightCard {
  category: string;
  icon: React.ElementType;
  color: string;
  bg: string;
  border: string;
  impact: "Urgent" | "High" | "Medium" | "Low";
  title: string;
  summary: string;
  recommendation: string;
  href: string;
  metrics: Array<{ label: string; value: string }>;
}

const impactBadgeStyle: Record<string, string> = {
  High: "bg-danger-50 text-danger",
  Medium: "bg-warning-50 text-warning",
  Urgent: "bg-danger-50 text-danger",
  Low: "bg-success-50 text-success",
};

export default function AIInsightsPage() {
  const [insights, setInsights] = useState<InsightCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [propertyName, setPropertyName] = useState<string>("");

  useEffect(() => {
    propertyApi
      .getProfile()
      .then((res) => setPropertyName(res.data?.hotel_name ?? ""))
      .catch(() => {});
  }, []);

  const buildInsights = useCallback(async () => {
    setLoading(true);
    try {
      const [overviewRes, lowStockRes, issuedRes] = await Promise.all([
        dashboardApi.getOverview().catch(() => null),
        inventoryApi.getLowStockAlerts(10).catch(() => null),
        billingApi.listBills({ status: "issued", size: 50 }).catch(() => null),
      ]);

      const ov: DashboardOverview | null = overviewRes?.data ?? null;
      const lowItems: InventoryItem[] = lowStockRes?.data ?? [];
      const unpaidBills: Bill[] = issuedRes?.items ?? [];

      const generated: InsightCard[] = [];

      if (lowItems.length > 0) {
        const critical = lowItems.filter((i) => i.stock_level === "critical");
        generated.push({
          category: "Inventory Alert",
          icon: AlertTriangle,
          color: "#DC2626",
          bg: "#FEF2F2",
          border: "#FEE2E2",
          impact: critical.length > 0 ? "Urgent" : "High",
          title: `${lowItems.length} Inventory Item${lowItems.length > 1 ? "s" : ""} Below Minimum Stock`,
          summary: `${lowItems
            .slice(0, 3)
            .map((i) => `${i.name} (${Number(i.current_stock)} ${i.unit})`)
            .join(", ")} need restocking soon.`,
          recommendation: "Open Inventory to record a restock movement or review supplier contacts.",
          href: "/inventory",
          metrics: [
            { label: "Critical Items", value: String(critical.length) },
            { label: "Total Alerts", value: String(lowItems.length) },
          ],
        });
      }

      if (unpaidBills.length > 0) {
        const dueSum = unpaidBills.reduce((s, b) => s + Number(b.amount_due || 0), 0);
        generated.push({
          category: "Receivables",
          icon: Receipt,
          color: "#F59E0B",
          bg: "#FFFBEB",
          border: "#FEF3C7",
          impact: dueSum > 10000 ? "High" : "Medium",
          title: `${unpaidBills.length} Issued Invoice${unpaidBills.length > 1 ? "s" : ""} Awaiting Payment`,
          summary: `Total pending receivable across open issued bills is ₹${dueSum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}.`,
          recommendation: "Collect Cash, UPI, or Card settlement and print paid receipts from Billing.",
          href: "/billing",
          metrics: [
            { label: "Open Bills", value: String(unpaidBills.length) },
            { label: "Total Due", value: `₹${dueSum.toLocaleString("en-IN")}` },
          ],
        });
      }

      if (ov) {
        const occ = ov.kpis.occupancy;
        generated.push({
          category: "Occupancy",
          icon: BedDouble,
          color: "#49617A",
          bg: "#EEF1F5",
          border: "#D5DCE7",
          impact: occ.total_rooms > 0 && occ.occupancy_pct < 40 ? "Medium" : "Low",
          title:
            occ.total_rooms === 0
              ? "No Rooms Configured Yet"
              : `Current Room Occupancy: ${occ.occupancy_pct.toFixed(0)}%`,
          summary:
            occ.total_rooms === 0
              ? "Add your rooms and room types to start tracking live check-ins and occupancy."
              : `${occ.occupied_rooms} of ${occ.total_rooms} rooms are occupied right now with ${occ.available_rooms} available for walk-ins.`,
          recommendation:
            occ.total_rooms === 0
              ? "Go to Rooms to configure your room inventory."
              : "Review upcoming arrivals in Reservations and update room readiness.",
          href: occ.total_rooms === 0 ? "/rooms" : "/reservations",
          metrics: [
            { label: "Occupied", value: String(occ.occupied_rooms) },
            { label: "Available", value: String(occ.available_rooms) },
            { label: "In-House Guests", value: String(occ.current_guests) },
          ],
        });

        const rev = ov.kpis.revenue;
        generated.push({
          category: "Revenue Pulse",
          icon: TrendingUp,
          color: "#155E4B",
          bg: "#EDF7F3",
          border: "#D0EDE5",
          impact: "Low",
          title: `Today's Revenue: ₹${Number(rev.today).toLocaleString("en-IN")}`,
          summary: `Hotel revenue: ₹${Number(rev.hotel_revenue).toLocaleString("en-IN")} · Restaurant revenue: ₹${Number(rev.restaurant_revenue).toLocaleString("en-IN")}. Yesterday: ₹${Number(rev.yesterday).toLocaleString("en-IN")}.`,
          recommendation: "Open Finance for 6-month revenue charts and expense tracking.",
          href: "/finance",
          metrics: [
            { label: "Today", value: `₹${Number(rev.today).toLocaleString("en-IN")}` },
            { label: "Monthly Est.", value: `₹${Number(ov.kpis.finance.monthly_revenue).toLocaleString("en-IN")}` },
          ],
        });
      }

      if (generated.length === 0) {
        generated.push({
          category: "Getting Started",
          icon: Lightbulb,
          color: "#0EA5E9",
          bg: "#F0F9FF",
          border: "#BAE6FD",
          impact: "Low",
          title: "Ready for Live Operations",
          summary: "Your local NiralayOS installation is active. Insights update automatically as you create bills, reservations, and stock entries.",
          recommendation: "Visit Settings to configure your GSTIN and create a local backup.",
          href: "/settings",
          metrics: [],
        });
      }

      setInsights(generated);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    buildInsights();
  }, [buildInsights]);

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="flex items-center justify-center rounded-2xl shrink-0"
            style={{
              width: 48,
              height: 48,
              background: "linear-gradient(135deg, #7C3AED, #9d5bf7)",
              boxShadow: "0 4px 12px rgba(124,58,237,0.25)",
            }}
          >
            <Sparkles size={22} className="text-white" />
          </div>
          <div>
            <h1 className="ndl-page-title text-xl sm:text-2xl">Operational Insights</h1>
            <p className="text-text-secondary text-xs sm:text-sm mt-0.5">
              Live recommendations computed directly from your local billing, occupancy, and stock data
            </p>
          </div>
        </div>
        <button onClick={buildInsights} disabled={loading} className="ndl-btn-secondary text-xs">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {/* Night Brief CTA Card */}
      <Link
        href="/night-report"
        className="ndl-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-primary/25 bg-primary-50/60 hover:border-primary/50 transition-all"
      >
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
            <Moon size={20} />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Nightly Owner AI Digest
            </p>
            <h2 className="text-base font-bold text-text-primary mt-0.5">
              {propertyName ? `${propertyName} ` : ""}Night Brief &amp; EOD Counter Audit
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Generate tonight&apos;s executive narrative, payment mode breakdown, WhatsApp summary, and owner email report.
            </p>
          </div>
        </div>
        <span className="ndl-btn-primary text-xs shrink-0 self-start sm:self-center">
          Open Night Brief <ArrowRight size={14} />
        </span>
      </Link>

      {/* Summary bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: "Urgent Actions",
            value: insights.filter((i) => i.impact === "Urgent").length,
            color: "#DC2626",
            bg: "#FEF2F2",
          },
          {
            label: "High Impact",
            value: insights.filter((i) => i.impact === "High").length,
            color: "#F59E0B",
            bg: "#FFFBEB",
          },
          {
            label: "Medium Priority",
            value: insights.filter((i) => i.impact === "Medium").length,
            color: "#155E4B",
            bg: "#EDF7F3",
          },
          {
            label: "Live Signals",
            value: insights.length,
            color: "#7C3AED",
            bg: "#F5F3FF",
          },
        ].map((s) => (
          <div key={s.label} className="ndl-card p-4" style={{ background: s.bg }}>
            <p className="text-2xl font-bold" style={{ color: s.color }}>
              {s.value}
            </p>
            <p className="text-xs text-text-secondary mt-1">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Insights */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="ndl-card p-6 animate-pulse h-48" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {insights.map((insight, i) => (
            <div
              key={i}
              className="ndl-card p-5 flex flex-col gap-4"
              style={{ background: insight.bg, borderColor: insight.border }}
            >
              <div className="flex items-start gap-3">
                <div
                  className="flex items-center justify-center rounded-xl shrink-0"
                  style={{ width: 40, height: 40, background: `${insight.color}20` }}
                >
                  <insight.icon size={18} style={{ color: insight.color }} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: insight.color }}
                    >
                      {insight.category}
                    </span>
                    <span
                      className={`ndl-badge text-[10px] font-bold ${impactBadgeStyle[insight.impact]}`}
                    >
                      {insight.impact}
                    </span>
                  </div>
                  <h3 className="font-bold text-text-primary mt-1">{insight.title}</h3>
                </div>
              </div>

              <p className="text-sm text-text-secondary leading-relaxed">{insight.summary}</p>

              {insight.metrics.length > 0 && (
                <div className="flex items-center gap-3 flex-wrap">
                  {insight.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="flex flex-col bg-white rounded-lg px-3 py-2 border border-border/50"
                    >
                      <span className="text-[10px] text-text-secondary">{m.label}</span>
                      <span className="text-sm font-bold text-text-primary">{m.value}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-white/80 rounded-xl p-3 border border-border/40 flex items-center justify-between gap-3">
                <p className="text-xs text-text-primary font-medium leading-relaxed">
                  {insight.recommendation}
                </p>
                <Link
                  href={insight.href}
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Open <ArrowRight size={12} />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
