"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Moon,
  Sparkles,
  RefreshCw,
  Copy,
  Mail,
  Printer,
  Calendar,
  TrendingUp,
  Wallet,
  AlertTriangle,
  CheckCircle2,
  BedDouble,
  CalendarCheck,
  CreditCard,
  Receipt,
  UtensilsCrossed,
  Clock,
  AlertCircle,
  ArrowRight,
  Banknote,
  Smartphone,
  Building2,
} from "lucide-react";
import {
  nightSummaryApi,
  type NightSummaryReport,
  type NightAuditHistoryItem,
} from "@/services/api";

function getLocalToday(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtCurrency(amount: number | string | undefined | null): string {
  const val = Number(amount ?? 0);
  return `₹${val.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDateLabel(dateStr: string): string {
  const parts = dateStr.split("-").map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    return dt.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  return dateStr;
}

const billStatusStyles: Record<string, { label: string; className: string }> = {
  paid: { label: "Paid", className: "ndl-badge-success" },
  issued: { label: "Issued", className: "ndl-badge-warning" },
  partially_paid: { label: "Partial", className: "ndl-badge-warning" },
  draft: { label: "Draft", className: "ndl-badge-secondary" },
  void: { label: "Void", className: "ndl-badge-danger" },
  refunded: { label: "Refunded", className: "ndl-badge-secondary" },
};

function paymentModeMeta(mode: string): {
  label: string;
  icon: React.ElementType;
  color: string;
  bg: string;
} {
  const key = (mode || "other").toLowerCase();
  if (key.includes("cash")) {
    return { label: "Cash", icon: Banknote, color: "#155E4B", bg: "#EDF7F3" };
  }
  if (key.includes("upi")) {
    return { label: "UPI", icon: Smartphone, color: "#7C3AED", bg: "#F5F3FF" };
  }
  if (key.includes("card")) {
    return {
      label: key.includes("debit")
        ? "Debit Card"
        : key.includes("credit")
        ? "Credit Card"
        : "Card",
      icon: CreditCard,
      color: "#0891B2",
      bg: "#ECFEFF",
    };
  }
  if (key.includes("bank") || key.includes("neft") || key.includes("rtgs")) {
    return { label: "Bank Transfer", icon: Building2, color: "#49617A", bg: "#EEF1F5" };
  }
  return {
    label: key.replace(/_/g, " "),
    icon: Wallet,
    color: "#6B7280",
    bg: "#F3F4F6",
  };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for HTTP LAN origins
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

export default function NightReportPage() {
  const [selectedDate, setSelectedDate] = useState<string>(getLocalToday);
  const [report, setReport] = useState<NightSummaryReport | null>(null);
  const [history, setHistory] = useState<NightAuditHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "info"; text: string } | null>(
    null
  );

  const showToast = useCallback((text: string, type: "success" | "info" = "success") => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadData = useCallback(async (dateStr: string) => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, histRes] = await Promise.all([
        nightSummaryApi.getSummary(dateStr),
        nightSummaryApi.history(14).catch(() => ({ data: [] as NightAuditHistoryItem[] })),
      ]);
      setReport(summaryRes.data);
      setHistory(histRes.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load night brief");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(selectedDate);
  }, [selectedDate, loadData]);

  const handleFinalize = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await nightSummaryApi.generate(selectedDate);
      setReport(res.data);
      const histRes = await nightSummaryApi.history(14).catch(() => null);
      if (histRes?.data) setHistory(histRes.data);
      showToast(`Night Brief finalized for ${fmtDateLabel(selectedDate)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to finalize night brief");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyWhatsapp = async () => {
    if (!report?.whatsapp_text) return;
    const copied = await copyTextWithFallback(report.whatsapp_text);
    if (copied) {
      showToast("WhatsApp Night Digest copied to clipboard!");
    } else {
      setError("Could not copy automatically. Please copy from the digest box.");
    }
  };

  const handleSendEmail = async () => {
    setEmailing(true);
    setError(null);
    try {
      const res = await nightSummaryApi.sendEmail(selectedDate);
      const result = res.data;
      if (result.sent) {
        showToast(
          result.message ||
            `Night Brief emailed to ${result.recipient || "owner"}.`
        );
        await loadData(selectedDate);
      } else {
        showToast(
          result.message ||
            "SMTP email is not configured yet — use Copy WhatsApp Digest instead.",
          "info"
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send owner email");
    } finally {
      setEmailing(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const paymentTotal = (report?.payment_breakdown ?? []).reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in max-w-6xl mx-auto">
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-primary-50 text-primary">
              <Moon size={11} /> Owner Night Brief
            </span>
            {report && (
              <span className="text-[11px] text-text-secondary">
                {report.ai_mode === "gemini" || report.ai_mode === "openai"
                  ? `AI Enhanced (${report.ai_mode})`
                  : "Live Local Audit"}
              </span>
            )}
          </div>
          <h1 className="ndl-page-title text-xl sm:text-2xl mt-1">
            {report?.property_name || "Hotel"} — EOD Summary
          </h1>
          <p className="text-text-secondary text-xs sm:text-sm mt-0.5">
            {fmtDateLabel(selectedDate)}
            {report?.generated_at && (
              <span className="ml-2 text-text-tertiary">
                · Updated{" "}
                {new Date(report.generated_at).toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-surface border border-border rounded-lg px-3 py-2">
            <Calendar size={14} className="text-text-secondary shrink-0" />
            <input
              type="date"
              aria-label="Report date"
              max={getLocalToday()}
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="text-xs sm:text-sm font-medium text-text-primary bg-transparent focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleFinalize}
            disabled={generating || loading}
            className="ndl-btn-primary text-xs sm:text-sm flex-1 sm:flex-initial"
          >
            <RefreshCw size={14} className={generating ? "animate-spin" : ""} />
            {generating ? "Finalizing..." : "Refresh / Finalize Night Brief"}
          </button>
        </div>
      </div>

      {/* Toast / Error */}
      {toast && (
        <div
          className={`no-print flex items-center gap-2.5 p-3.5 rounded-xl border text-xs sm:text-sm font-medium ${
            toast.type === "success"
              ? "bg-green-50 border-green-200 text-green-800"
              : "bg-amber-50 border-amber-200 text-amber-800"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertCircle size={16} className="shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="no-print flex items-center gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm">
          <AlertCircle size={16} className="shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            onClick={() => loadData(selectedDate)}
            className="text-xs font-semibold underline shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1-Tap Owner Action Bar */}
      {report && (
        <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={handleCopyWhatsapp}
            className="ndl-btn-primary py-3 text-xs sm:text-sm justify-center"
          >
            <Copy size={15} /> Copy WhatsApp Digest
          </button>
          <button
            type="button"
            onClick={handleSendEmail}
            disabled={emailing}
            className="ndl-btn-secondary py-3 text-xs sm:text-sm justify-center"
          >
            <Mail size={15} />
            {emailing ? "Sending Email..." : "Email Owner Now"}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="ndl-btn-secondary py-3 text-xs sm:text-sm justify-center"
          >
            <Printer size={15} /> Print Night Report
          </button>
        </div>
      )}

      {loading && !report ? (
        <div className="space-y-4">
          <div className="ndl-card p-6 h-40 animate-pulse bg-gray-100/70" />
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="ndl-card p-5 h-28 animate-pulse bg-gray-100/70" />
            ))}
          </div>
        </div>
      ) : report ? (
        <>
          {/* AI Executive Narrative Card */}
          <div
            className="rounded-2xl p-5 sm:p-6 text-white shadow-sm space-y-4"
            style={{
              background:
                "linear-gradient(135deg, #123D33 0%, #155E4B 55%, #1E3A4C 100%)",
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Sparkles size={18} className="text-[#D4AF37]" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                    Executive Night Narrative
                  </p>
                  <h2 className="text-base sm:text-lg font-bold leading-snug mt-0.5">
                    {report.headline}
                  </h2>
                </div>
              </div>
              {report.emailed_to && (
                <span className="text-[11px] px-2.5 py-1 rounded-full bg-white/15 text-white/90">
                  Emailed to {report.emailed_to}
                </span>
              )}
            </div>

            <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
              {report.narrative}
            </p>

            {(report.highlights.length > 0 || report.alerts.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {report.highlights.length > 0 && (
                  <div className="rounded-xl bg-white/10 p-3.5 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#A7D3C5] flex items-center gap-1.5">
                      <CheckCircle2 size={12} /> Key Highlights
                    </p>
                    <ul className="space-y-1 text-xs text-white/90">
                      {report.highlights.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-[#D4AF37] mt-0.5">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {report.alerts.length > 0 && (
                  <div className="rounded-xl bg-amber-500/20 border border-amber-300/30 p-3.5 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle size={12} /> Owner Attention
                    </p>
                    <ul className="space-y-1 text-xs text-white/95">
                      {report.alerts.map((alert, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-amber-300 mt-0.5">!</span>
                          <span>{alert}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Total Billed
                </span>
                <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary flex items-center justify-center">
                  <Receipt size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-text-primary">
                {fmtCurrency(report.total_billed)}
              </p>
              <p className="text-xs text-text-secondary mt-1">
                {report.total_bills} bills · {report.paid_count} paid
              </p>
            </div>

            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Collected Today
                </span>
                <div className="w-8 h-8 rounded-lg bg-success-50 text-success flex items-center justify-center">
                  <TrendingUp size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-success">
                {fmtCurrency(report.total_collected)}
              </p>
              <p className="text-xs text-text-secondary mt-1">
                {report.payment_breakdown.length === 0
                  ? "No payments received"
                  : report.payment_breakdown
                      .map(
                        (p) =>
                          `${p.payment_type.replace(/_/g, " ")} ${fmtCurrency(p.amount)}`
                      )
                      .join(" · ")}
              </p>
            </div>

            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Pending Due
                </span>
                <div className="w-8 h-8 rounded-lg bg-red-50 text-danger flex items-center justify-center">
                  <AlertTriangle size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-danger">
                {fmtCurrency(report.total_pending)}
              </p>
              <p className="text-xs text-text-secondary mt-1">
                {report.pending_count} outstanding bill(s)
              </p>
            </div>

            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Expenses &amp; Net Cash Est.
                </span>
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-warning flex items-center justify-center">
                  <Wallet size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-text-primary">
                {fmtCurrency(report.net_cash_estimate)}
              </p>
              <p className="text-xs text-text-secondary mt-1">
                Cash in {fmtCurrency(report.cash_collected)} − Expenses{" "}
                {fmtCurrency(report.expenses_today)}
              </p>
            </div>

            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Room Occupancy
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#EEF1F5] text-secondary flex items-center justify-center">
                  <BedDouble size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-text-primary">
                {Number(report.occupancy_pct || 0).toFixed(0)}%
              </p>
              <p className="text-xs text-text-secondary mt-1">
                {report.occupied_rooms} of {report.total_rooms} rooms occupied
              </p>
            </div>

            <div className="ndl-card p-4 sm:p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-secondary">
                  Check-ins / Outs
                </span>
                <div className="w-8 h-8 rounded-lg bg-primary-50 text-primary flex items-center justify-center">
                  <CalendarCheck size={15} />
                </div>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-text-primary">
                {report.check_ins_today} in · {report.check_outs_today} out
              </p>
              <p className="text-xs text-text-secondary mt-1">
                {report.new_reservations_today} new bookings ·{" "}
                {report.low_stock_count} low-stock items
              </p>
            </div>
          </div>

          {/* Payment Mode Breakdown + Top Selling Items */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Payment Mode Breakdown */}
            <div className="ndl-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-text-primary text-sm">
                    Payment Mode Breakdown
                  </h3>
                  <p className="text-xs text-text-secondary">
                    Night counter Cash / UPI / Card reconciliation
                  </p>
                </div>
                <span className="text-xs font-bold text-primary bg-primary-50 px-2.5 py-1 rounded-full">
                  {fmtCurrency(paymentTotal)}
                </span>
              </div>

              {report.payment_breakdown.length === 0 ? (
                <div className="py-8 text-center text-xs text-text-secondary bg-background rounded-xl">
                  No payments recorded on {fmtDateLabel(selectedDate)}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.payment_breakdown.map((pb) => {
                    const meta = paymentModeMeta(pb.payment_type);
                    const ModeIcon = meta.icon;
                    const pct =
                      paymentTotal > 0
                        ? Math.round((Number(pb.amount) / paymentTotal) * 100)
                        : 0;
                    return (
                      <div
                        key={pb.payment_type}
                        className="p-3 rounded-xl bg-background/80 border border-border/70 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                              style={{ background: meta.bg, color: meta.color }}
                            >
                              <ModeIcon size={15} />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-text-primary capitalize">
                                {meta.label}
                              </p>
                              <p className="text-[11px] text-text-secondary">
                                {pb.count} {pb.count === 1 ? "payment" : "payments"} ·{" "}
                                {pct}%
                              </p>
                            </div>
                          </div>
                          <span className="text-sm font-bold text-text-primary">
                            {fmtCurrency(pb.amount)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              background: meta.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Selling Items */}
            <div className="ndl-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-text-primary text-sm">
                    Top Selling Items &amp; Charges
                  </h3>
                  <p className="text-xs text-text-secondary">
                    Highest revenue items billed on {fmtDateLabel(selectedDate)}
                  </p>
                </div>
                <UtensilsCrossed size={16} className="text-text-secondary" />
              </div>

              {report.top_items.length === 0 ? (
                <div className="py-8 text-center text-xs text-text-secondary bg-background rounded-xl">
                  No line items billed on {fmtDateLabel(selectedDate)}.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {report.top_items.map((item, idx) => (
                    <div
                      key={`${item.description}-${idx}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-text-primary truncate">
                          {item.description}
                        </p>
                        <p className="text-[11px] text-text-secondary capitalize">
                          {item.item_type.replace(/_/g, " ")} · Qty{" "}
                          {Number(item.quantity)}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-primary shrink-0">
                        {fmtCurrency(item.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Today's Bills List */}
          <div className="ndl-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-text-primary text-sm">
                  Bills &amp; Invoices ({report.recent_bills.length})
                </h3>
                <p className="text-xs text-text-secondary">
                  Activity recorded for {fmtDateLabel(selectedDate)}
                </p>
              </div>
              <Link
                href="/billing"
                className="no-print text-xs font-semibold text-primary inline-flex items-center gap-1 hover:underline"
              >
                Open Billing <ArrowRight size={12} />
              </Link>
            </div>

            {report.recent_bills.length === 0 ? (
              <div className="py-10 text-center text-xs text-text-secondary">
                No bills recorded for this date yet.
              </div>
            ) : (
              <>
                {/* Mobile Cards (< md) */}
                <div className="divide-y divide-border md:hidden">
                  {report.recent_bills.map((b) => {
                    const st = billStatusStyles[b.status] ?? billStatusStyles.draft;
                    return (
                      <div key={b.id} className="p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold text-primary">
                            {b.bill_number}
                          </span>
                          <span className={`ndl-badge ${st.className}`}>{st.label}</span>
                        </div>
                        <p className="text-xs text-text-secondary capitalize">
                          {b.bill_type}
                          {b.guest_name ? ` · ${b.guest_name}` : ""}
                          {b.table_number ? ` · Table ${b.table_number}` : ""}
                        </p>
                        <div className="flex items-center justify-between text-xs pt-1">
                          <span>
                            Total: <strong>{fmtCurrency(b.total_amount)}</strong>
                          </span>
                          <span className="text-success">
                            Paid: {fmtCurrency(b.amount_paid)}
                          </span>
                          {Number(b.amount_due) > 0 && (
                            <span className="text-danger font-bold">
                              Due: {fmtCurrency(b.amount_due)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (md+) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="ndl-table">
                    <thead>
                      <tr>
                        <th>Bill #</th>
                        <th>Type</th>
                        <th>Guest / Table</th>
                        <th className="text-right">Total</th>
                        <th className="text-right">Paid</th>
                        <th className="text-right">Due</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.recent_bills.map((b) => {
                        const st = billStatusStyles[b.status] ?? billStatusStyles.draft;
                        return (
                          <tr key={b.id}>
                            <td className="font-mono font-semibold text-primary">
                              {b.bill_number}
                            </td>
                            <td className="capitalize">{b.bill_type}</td>
                            <td className="text-text-secondary">
                              {b.guest_name || (b.table_number ? `Table ${b.table_number}` : "Walk-in")}
                            </td>
                            <td className="text-right font-semibold">
                              {fmtCurrency(b.total_amount)}
                            </td>
                            <td className="text-right text-success">
                              {fmtCurrency(b.amount_paid)}
                            </td>
                            <td className="text-right font-semibold text-danger">
                              {fmtCurrency(b.amount_due)}
                            </td>
                            <td>
                              <span className={`ndl-badge ${st.className}`}>
                                {st.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* WhatsApp Digest Preview (collapsible/readable) */}
          <div className="no-print ndl-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-text-primary text-sm">
                  WhatsApp Digest Preview
                </h3>
                <p className="text-xs text-text-secondary">
                  Ready to paste directly into the owner&apos;s WhatsApp chat
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyWhatsapp}
                className="ndl-btn-secondary text-xs py-1.5 px-3"
              >
                <Copy size={13} /> Copy Text
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-background border border-border text-xs text-text-primary whitespace-pre-wrap font-sans leading-relaxed">
              {report.whatsapp_text}
            </pre>
          </div>
        </>
      ) : null}

      {/* Past Nights History */}
      <div className="no-print ndl-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-primary" />
            <h3 className="font-semibold text-text-primary text-sm">
              Past Nights History
            </h3>
          </div>
          <span className="text-xs text-text-secondary">
            Tap a night to load its snapshot
          </span>
        </div>

        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-text-secondary">
            No saved night audit snapshots yet. Tap &quot;Refresh / Finalize Night Brief&quot; above to save tonight&apos;s snapshot.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {history.map((item) => {
              const active = item.report_date === selectedDate;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedDate(item.report_date)}
                  className={`w-full text-left px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                    active ? "bg-primary-50/70" : "hover:bg-background"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-text-primary">
                        {fmtDateLabel(item.report_date)}
                      </span>
                      {active && (
                        <span className="ndl-badge ndl-badge-primary text-[10px]">
                          Viewing
                        </span>
                      )}
                      {item.emailed_to && (
                        <span className="ndl-badge ndl-badge-success text-[10px]">
                          Emailed
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-text-secondary truncate mt-0.5">
                      {item.headline}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs shrink-0">
                    <span>
                      Billed: <strong>{fmtCurrency(item.total_billed)}</strong>
                    </span>
                    <span className="text-success font-semibold">
                      Collected: {fmtCurrency(item.total_collected)}
                    </span>
                    <span className="text-text-secondary">
                      Occ: {Number(item.occupancy_pct || 0).toFixed(0)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
