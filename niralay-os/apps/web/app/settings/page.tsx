"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Building2,
  Receipt,
  HardDrive,
  Lock,
  Save,
  Plus,
  Download,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Moon,
  Wifi,
  Copy,
  Smartphone,
  ArrowRight,
} from "lucide-react";
import {
  propertyApi,
  settingsApi,
  backupApi,
  authApi,
  nightSummaryApi,
  type PropertyProfile,
  type BusinessSettings,
  type Tax,
  type PaymentMethod,
  type BackupInfo,
  type NetworkInfo,
} from "@/services/api";
import { useAuth } from "@/providers/AuthProvider";

type Tab = "property" | "billing" | "backup" | "security";

const GST_FIELDS = [
  ["gst_room_exempt_limit", "Room: lower slab up to (₹/night)"],
  ["gst_room_standard_limit", "Room: middle slab up to (₹/night)"],
  ["gst_room_exempt_rate", "Room: lower slab GST %"],
  ["gst_room_standard_rate", "Room: middle slab GST %"],
  ["gst_room_premium_rate", "Room: top slab GST %"],
  ["gst_restaurant_rate", "Restaurant GST %"],
  ["gst_restaurant_specified_rate", "Restaurant GST % (specified premises)"],
] as const;

function formatBytes(bytes?: number | null): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SettingsPage() {
  const { authMode, updatePassword } = useAuth();
  const [tab, setTab] = useState<Tab>("property");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Property state
  const [profile, setProfile] = useState<Partial<PropertyProfile>>({
    hotel_name: "",
    address_line1: "",
    city: "",
    state: "",
    country: "India",
    phone: "",
    email: "",
    gst_number: "",
    pan_number: "",
    invoice_prefix: "INV",
    currency_code: "INR",
  });

  // Billing & Tax state
  const [biz, setBiz] = useState<Partial<BusinessSettings>>({});
  const [taxes, setTaxes] = useState<Tax[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [newTax, setNewTax] = useState({ name: "", code: "", rate: "5", applies_to: "all" });
  const [newPm, setNewPm] = useState({ name: "", code: "", payment_type: "upi" });

  // Backup state
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  // Mobile Wi-Fi / LAN state
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, bizRes, taxRes, pmRes, bkpRes, netRes] = await Promise.all([
        propertyApi.getProfile().catch(() => null),
        settingsApi.get().catch(() => null),
        propertyApi.listTaxes({ size: 50 }).catch(() => null),
        propertyApi.listPaymentMethods().catch(() => null),
        backupApi.info().catch(() => null),
        nightSummaryApi.networkInfo().catch(() => null),
      ]);
      if (profRes?.data) setProfile(profRes.data);
      if (bizRes?.data) setBiz(bizRes.data);
      if (taxRes?.items) setTaxes(taxRes.items);
      if (pmRes?.items) setPaymentMethods(pmRes.items);
      if (bkpRes?.data) setBackupInfo(bkpRes.data);
      if (netRes?.data) setNetworkInfo(netRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await propertyApi.updateProfile({
        hotel_name: profile.hotel_name,
        address_line1: profile.address_line1,
        city: profile.city,
        state: profile.state,
        country: profile.country,
        phone: profile.phone,
        email: profile.email,
        gst_number: profile.gst_number || undefined,
        pan_number: profile.pan_number || undefined,
        invoice_prefix: profile.invoice_prefix,
        currency_code: profile.currency_code,
      });
      setProfile(res.data);
      showNotice("Property & GST profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save property profile");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await settingsApi.update({
        invoice_number_format: biz.invoice_number_format,
        reservation_number_format: biz.reservation_number_format,
        invoice_sequence_start: Number(biz.invoice_sequence_start) || 1,
        date_format: biz.date_format,
        time_format: biz.time_format,
        allow_partial_payment: biz.allow_partial_payment,
        tax_inclusive_by_default: biz.tax_inclusive_by_default,
      });
      setBiz(res.data);
      showNotice("Billing settings updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save billing settings");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGst = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await settingsApi.update({
        ...Object.fromEntries(GST_FIELDS.map(([field]) => [field, biz[field]])),
        specified_premises: Boolean(biz.specified_premises),
      });
      setBiz(res.data);
      showNotice("GST rates saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save GST rates");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNightReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await settingsApi.update({
        owner_report_email: biz.owner_report_email?.trim() || null,
        night_audit_time: biz.night_audit_time || "22:00",
        night_audit_enabled: Boolean(biz.night_audit_enabled),
      });
      setBiz(res.data);
      showNotice("Nightly owner report settings saved.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save nightly report settings"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        showNotice(`Copied ${url}`);
        return;
      }
    } catch {
      // fallback below
    }
    const ta = document.createElement("textarea");
    ta.value = url;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showNotice(`Copied ${url}`);
  };

  const handleAddTax = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTax.name.trim() || !newTax.code.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await propertyApi.createTax({
        name: newTax.name.trim(),
        code: newTax.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
        rate: Number(newTax.rate) || 0,
        applies_to: newTax.applies_to,
      });
      setNewTax({ name: "", code: "", rate: "5", applies_to: "all" });
      await loadAll();
      showNotice("Tax rate added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add tax");
    } finally {
      setSaving(false);
    }
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPm.name.trim() || !newPm.code.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await propertyApi.createPaymentMethod({
        name: newPm.name.trim(),
        code: newPm.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
        payment_type: newPm.payment_type,
      });
      setNewPm({ name: "", code: "", payment_type: "upi" });
      await loadAll();
      showNotice("Payment method added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add payment method");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await backupApi.create();
      await loadAll();
      showNotice(`Backup created: ${res.data.filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create backup");
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    setSaving(true);
    setError(null);
    try {
      const { blob, filename } = await backupApi.downloadFile();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice(`Downloaded ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download backup");
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreFile) return;
    if (
      !window.confirm(
        "Restoring will replace current data with the selected backup (a safety backup will be created automatically first). Continue?"
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await backupApi.restore(restoreFile);
      setRestoreFile(null);
      await loadAll();
      showNotice(res.message || "Database restored successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let message = "Password updated successfully.";
      if (authMode === "supabase") {
        await updatePassword(newPassword);
      } else {
        const res = await authApi.changePassword({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        });
        message = res.data?.message || message;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showNotice(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update password");
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: Tab; label: string; icon: React.ElementType }> = [
    { id: "property", label: "Property & GST", icon: Building2 },
    { id: "billing", label: "Billing & Taxes", icon: Receipt },
    { id: "backup", label: "Backup & Restore", icon: HardDrive },
    { id: "security", label: "Security & Password", icon: Lock },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in">
      <div>
        <h1 className="ndl-page-title text-xl sm:text-2xl">Settings</h1>
        <p className="text-text-secondary text-xs sm:text-sm mt-1">
          Configure property details, GST invoices, nightly owner brief, backups, and security
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-green-50 border border-green-200 text-green-700 text-sm">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                active
                  ? "bg-primary text-white shadow-sm"
                  : "bg-surface border border-border text-text-secondary hover:text-text-primary"
              }`}
            >
              <t.icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="ndl-card p-8 text-center text-sm text-text-secondary">
          Loading configuration...
        </div>
      ) : (
        <>
          {/* Property & GST */}
          {tab === "property" && (
            <div className="space-y-6 max-w-3xl">
              <form onSubmit={handleSaveProperty} className="ndl-card p-4 sm:p-6 space-y-5">
                <div>
                  <h2 className="ndl-section-title">Property & Invoice Header</h2>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Printed at the top of every customer GST invoice and receipt
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="ndl-label block mb-1">Business / Hotel Name</label>
                    <input
                      type="text"
                      required
                      className="ndl-input"
                      value={profile.hotel_name ?? ""}
                      onChange={(e) => setProfile({ ...profile, hotel_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">Phone</label>
                    <input
                      type="text"
                      className="ndl-input"
                      placeholder="+91 98765 43210"
                      value={profile.phone ?? ""}
                      onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">Email</label>
                    <input
                      type="email"
                      className="ndl-input"
                      value={profile.email ?? ""}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">GSTIN</label>
                    <input
                      type="text"
                      maxLength={15}
                      placeholder="27AAPCS1751H1ZN"
                      className="ndl-input uppercase"
                      value={profile.gst_number ?? ""}
                      onChange={(e) => setProfile({ ...profile, gst_number: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">PAN Number</label>
                    <input
                      type="text"
                      maxLength={10}
                      className="ndl-input uppercase"
                      value={profile.pan_number ?? ""}
                      onChange={(e) => setProfile({ ...profile, pan_number: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">Invoice Prefix</label>
                    <input
                      type="text"
                      maxLength={10}
                      className="ndl-input"
                      value={profile.invoice_prefix ?? "INV"}
                      onChange={(e) => setProfile({ ...profile, invoice_prefix: e.target.value })}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="ndl-label block mb-1">Street Address</label>
                    <input
                      type="text"
                      className="ndl-input"
                      value={profile.address_line1 ?? ""}
                      onChange={(e) => setProfile({ ...profile, address_line1: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">City</label>
                    <input
                      type="text"
                      className="ndl-input"
                      value={profile.city ?? ""}
                      onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">State</label>
                    <input
                      type="text"
                      className="ndl-input"
                      value={profile.state ?? ""}
                      onChange={(e) => setProfile({ ...profile, state: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={saving} className="ndl-btn-primary">
                    <Save size={15} /> {saving ? "Saving..." : "Save Property Profile"}
                  </button>
                </div>
              </form>

              {/* Nightly Owner Report & Mobile Access */}
              <div className="ndl-card p-4 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary-50 text-primary flex items-center justify-center shrink-0">
                      <Moon size={18} />
                    </div>
                    <div>
                      <h2 className="ndl-section-title">
                        Nightly Owner Report &amp; Mobile Access
                      </h2>
                      <p className="text-xs text-text-secondary mt-0.5">
                        Configure automated End-of-Day Night Brief delivery and connect phones on resort Wi-Fi
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/night-report"
                    className="ndl-btn-secondary text-xs py-2 px-3 shrink-0"
                  >
                    Open Night Brief <ArrowRight size={13} />
                  </Link>
                </div>

                <form onSubmit={handleSaveNightReport} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="ndl-label block mb-1">
                        Owner Report Email
                      </label>
                      <input
                        type="email"
                        placeholder="owner@niralayresort.com"
                        className="ndl-input"
                        value={biz.owner_report_email ?? ""}
                        onChange={(e) =>
                          setBiz({ ...biz, owner_report_email: e.target.value })
                        }
                      />
                      <p className="text-[11px] text-text-secondary mt-1">
                        Receives the nightly digest when SMTP is configured
                      </p>
                    </div>
                    <div>
                      <label className="ndl-label block mb-1">
                        Night Report Time (24h)
                      </label>
                      <input
                        type="time"
                        className="ndl-input"
                        value={biz.night_audit_time ?? "22:00"}
                        onChange={(e) =>
                          setBiz({ ...biz, night_audit_time: e.target.value })
                        }
                      />
                      <p className="text-[11px] text-text-secondary mt-1">
                        Recommended: 22:00 (10:00 PM) after dinner service
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-sm text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(biz.night_audit_enabled)}
                      onChange={(e) =>
                        setBiz({ ...biz, night_audit_enabled: e.target.checked })
                      }
                    />
                    Auto-Generate Nightly Brief at scheduled time
                  </label>

                  <div className="flex justify-end">
                    <button type="submit" disabled={saving} className="ndl-btn-primary text-xs sm:text-sm">
                      <Save size={15} /> {saving ? "Saving..." : "Save Night Report Settings"}
                    </button>
                  </div>
                </form>

                {/* Live Mobile Wi-Fi URLs */}
                {networkInfo && !networkInfo.cloud && (
                  <div className="pt-4 border-t border-border space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Wifi size={15} className="text-primary" />
                        <h3 className="text-sm font-semibold text-text-primary">
                          Mobile Wi-Fi URLs (Resort LAN)
                        </h3>
                      </div>
                      <span
                        className={`ndl-badge text-[10px] ${
                          networkInfo?.lan_enabled
                            ? "ndl-badge-success"
                            : "ndl-badge-secondary"
                        }`}
                      >
                        {networkInfo?.lan_enabled
                          ? "LAN Active"
                          : "Localhost Only"}
                      </span>
                    </div>

                    {networkInfo && networkInfo.local_urls.length > 0 ? (
                      <div className="space-y-2">
                        {networkInfo.local_urls.map((url) => (
                          <div
                            key={url}
                            className="flex items-center justify-between gap-2 p-3 rounded-xl bg-background border border-border"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Smartphone size={15} className="text-primary shrink-0" />
                              <span className="font-mono text-xs sm:text-sm text-text-primary truncate">
                                {url}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyUrl(url)}
                              className="ndl-btn-secondary text-xs py-1.5 px-3 shrink-0"
                            >
                              <Copy size={12} /> Copy
                            </button>
                          </div>
                        ))}
                        <p className="text-[11px] text-text-secondary">
                          {networkInfo.lan_enabled
                            ? "Open this URL on phones or tablets connected to the resort Wi-Fi, then choose Add to Home Screen."
                            : "To allow phones on Wi-Fi to connect, launch with start-niralay-lan.bat (sets NIRALAY_LAN=1)."}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-text-secondary">
                        Run <code className="font-mono bg-background px-1.5 py-0.5 rounded">start-niralay-lan.bat</code> on the resort PC to enable mobile Wi-Fi URLs on port 8000.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Billing & Taxes */}
          {tab === "billing" && (
            <div className="space-y-6 max-w-4xl">
              <form onSubmit={handleSaveGst} className="ndl-card p-6 space-y-4">
                <h2 className="ndl-section-title">GST Rates</h2>
                <p className="text-xs text-text-secondary">
                  Applied to new reservations and new bill lines. Saved bills do not change.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {GST_FIELDS.map(([field, label]) => (
                    <div key={field}>
                      <label className="ndl-label block mb-1">{label}</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        className="ndl-input"
                        value={biz[field] ?? ""}
                        onChange={(e) =>
                          setBiz({
                            ...biz,
                            [field]: e.target.value === "" ? undefined : Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(biz.specified_premises)}
                    onChange={(e) => setBiz({ ...biz, specified_premises: e.target.checked })}
                  />
                  Specified premises (restaurant GST uses the specified-premises rate)
                </label>
                <div className="flex justify-end">
                  <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                    <Save size={14} /> Save GST Rates
                  </button>
                </div>
              </form>

              <form onSubmit={handleSaveBilling} className="ndl-card p-6 space-y-4">
                <h2 className="ndl-section-title">Numbering & Billing Preferences</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="ndl-label block mb-1">Invoice Format</label>
                    <input
                      type="text"
                      className="ndl-input font-mono text-xs"
                      value={biz.invoice_number_format ?? "INV-{YYYY}-{MM}-{SEQ}"}
                      onChange={(e) => setBiz({ ...biz, invoice_number_format: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">Next Invoice Sequence</label>
                    <input
                      type="number"
                      min={1}
                      className="ndl-input"
                      value={biz.invoice_sequence_start ?? 1}
                      onChange={(e) => setBiz({ ...biz, invoice_sequence_start: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className="ndl-label block mb-1">Reservation Format</label>
                    <input
                      type="text"
                      className="ndl-input font-mono text-xs"
                      value={biz.reservation_number_format ?? "RES-{YYYY}-{SEQ}"}
                      onChange={(e) => setBiz({ ...biz, reservation_number_format: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-6 pt-2">
                  <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(biz.allow_partial_payment)}
                      onChange={(e) => setBiz({ ...biz, allow_partial_payment: e.target.checked })}
                    />
                    Allow partial payments on invoices
                  </label>
                  <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(biz.tax_inclusive_by_default)}
                      onChange={(e) => setBiz({ ...biz, tax_inclusive_by_default: e.target.checked })}
                    />
                    Prices tax-inclusive by default
                  </label>
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                    <Save size={14} /> Save Billing Rules
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Taxes */}
                <div className="ndl-card p-5 space-y-4">
                  <h3 className="font-semibold text-text-primary text-sm">Tax / GST Rates</h3>
                  <div className="space-y-2">
                    {taxes.length === 0 ? (
                      <p className="text-xs text-text-secondary">No custom taxes configured yet.</p>
                    ) : (
                      taxes.map((t) => (
                        <div key={t.id} className="flex items-center justify-between p-2.5 rounded-lg bg-background">
                          <div>
                            <p className="text-sm font-medium text-text-primary">{t.name}</p>
                            <p className="text-xs text-text-secondary">{t.code} · {t.applies_to}</p>
                          </div>
                          <span className="font-bold text-sm text-primary">{Number(t.rate)}%</span>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleAddTax} className="space-y-2 pt-3 border-t border-border">
                    <p className="text-xs font-semibold text-text-secondary">Add Tax Rate</p>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Name (GST 5%)"
                        className="ndl-input text-xs py-2"
                        value={newTax.name}
                        onChange={(e) => setNewTax({ ...newTax, name: e.target.value })}
                      />
                      <input
                        type="text"
                        required
                        placeholder="Code (GST5)"
                        className="ndl-input text-xs py-2 uppercase"
                        value={newTax.code}
                        onChange={(e) => setNewTax({ ...newTax, code: e.target.value })}
                      />
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        required
                        placeholder="Rate %"
                        className="ndl-input text-xs py-2"
                        value={newTax.rate}
                        onChange={(e) => setNewTax({ ...newTax, rate: e.target.value })}
                      />
                    </div>
                    <button type="submit" disabled={saving} className="ndl-btn-secondary w-full text-xs py-2">
                      <Plus size={13} /> Add Tax
                    </button>
                  </form>
                </div>

                {/* Payment Methods */}
                <div className="ndl-card p-5 space-y-4">
                  <h3 className="font-semibold text-text-primary text-sm">Payment Modes</h3>
                  <div className="space-y-2">
                    {paymentMethods.length === 0 ? (
                      <p className="text-xs text-text-secondary">Default modes (Cash, UPI, Card) active.</p>
                    ) : (
                      paymentMethods.map((pm) => (
                        <div key={pm.id} className="flex items-center justify-between p-2.5 rounded-lg bg-background">
                          <div>
                            <p className="text-sm font-medium text-text-primary">{pm.name}</p>
                            <p className="text-xs text-text-secondary capitalize">{pm.payment_type.replace(/_/g, " ")}</p>
                          </div>
                          <span className="ndl-badge ndl-badge-success">Active</span>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleAddPaymentMethod} className="space-y-2 pt-3 border-t border-border">
                    <p className="text-xs font-semibold text-text-secondary">Add Payment Mode</p>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Name (GPay UPI)"
                        className="ndl-input text-xs py-2"
                        value={newPm.name}
                        onChange={(e) => setNewPm({ ...newPm, name: e.target.value })}
                      />
                      <input
                        type="text"
                        required
                        placeholder="Code (GPAY)"
                        className="ndl-input text-xs py-2 uppercase"
                        value={newPm.code}
                        onChange={(e) => setNewPm({ ...newPm, code: e.target.value })}
                      />
                      <select
                        className="ndl-input text-xs py-2"
                        value={newPm.payment_type}
                        onChange={(e) => setNewPm({ ...newPm, payment_type: e.target.value })}
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="credit_card">Credit Card</option>
                        <option value="debit_card">Debit Card</option>
                        <option value="bank_transfer">Bank Transfer</option>
                      </select>
                    </div>
                    <button type="submit" disabled={saving} className="ndl-btn-secondary w-full text-xs py-2">
                      <Plus size={13} /> Add Payment Mode
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* Backup & Restore */}
          {tab === "backup" && (
            <div className="space-y-5 max-w-3xl">
              <div className="ndl-card p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="ndl-section-title">{backupInfo?.cloud ? "Database Backup" : "Database Backup & Restore"}</h2>
                    <p className="text-xs text-text-secondary mt-1">
                      Save a copy of all bills, reservations, rooms, and inventory to your computer or USB drive.
                    </p>
                  </div>
                  <button onClick={loadAll} className="ndl-btn-secondary text-xs px-3 py-2">
                    <RefreshCw size={13} /> Refresh
                  </button>
                </div>

                {backupInfo && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 rounded-xl bg-background border border-border text-xs">
                    <div>
                      <p className="text-text-secondary">Database Engine</p>
                      <p className="font-semibold text-text-primary uppercase mt-0.5">{backupInfo.dialect}</p>
                    </div>
                    <div>
                      <p className="text-text-secondary">Database Size</p>
                      <p className="font-semibold text-text-primary mt-0.5">{formatBytes(backupInfo.database_size_bytes)}</p>
                    </div>
                    {backupInfo.backup_directory && (
                      <div>
                        <p className="text-text-secondary">Backup Folder</p>
                        <p className="font-mono text-[11px] text-text-primary truncate mt-0.5" title={backupInfo.backup_directory}>
                          {backupInfo.backup_directory}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  {backupInfo && !backupInfo.cloud && (
                    <button onClick={handleCreateBackup} disabled={saving} className="ndl-btn-primary text-sm">
                      <HardDrive size={15} /> Create Backup
                    </button>
                  )}
                  <button onClick={handleDownloadBackup} disabled={saving} className="ndl-btn-secondary text-sm">
                    <Download size={15} /> Download Backup Copy
                  </button>
                </div>

                {backupInfo?.restore_supported && (
                  <form onSubmit={handleRestoreBackup} className="pt-4 border-t border-border space-y-3">
                    <p className="text-xs font-semibold text-text-primary">
                      Restore from `.db` Backup File
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="file"
                        accept=".db,.sqlite,.sqlite3"
                        onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)}
                        className="text-xs text-text-secondary"
                      />
                      <button
                        type="submit"
                        disabled={!restoreFile || saving}
                        className="ndl-btn-danger text-xs py-2"
                      >
                        <Upload size={14} /> Restore Database
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Recent Backups */}
              {backupInfo && !backupInfo.cloud && (
                <div className="ndl-card p-5 space-y-3">
                  <h3 className="font-semibold text-sm text-text-primary">Recent Snapshots</h3>
                  {!backupInfo?.backups?.length ? (
                    <p className="text-xs text-text-secondary">No snapshots created yet.</p>
                  ) : (
                    <div className="divide-y divide-border">
                      {backupInfo.backups.map((b) => (
                        <div key={b.filename} className="py-2.5 flex items-center justify-between text-xs">
                          <span className="font-mono font-medium text-text-primary">{b.filename}</span>
                          <span className="text-text-secondary">
                            {formatBytes(b.size_bytes)} · {new Date(b.created_at).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Security & Password */}
          {tab === "security" && (
            <form onSubmit={handleChangePassword} className="ndl-card p-6 space-y-4 max-w-xl">
              <div className="flex items-center gap-2">
                <ShieldCheck size={20} className="text-primary" />
                <div>
                  <h2 className="ndl-section-title">Change Admin / Staff Password</h2>
                  <p className="text-xs text-text-secondary">
                    Use at least 12 characters with uppercase, lowercase, number, and symbol.
                  </p>
                </div>
              </div>
              {authMode !== "supabase" && (
                <div>
                  <label className="ndl-label block mb-1">Current Password</label>
                  <input
                    type="password"
                    required
                    className="ndl-input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className="ndl-label block mb-1">New Password</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  className="ndl-input"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  className="ndl-input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="ndl-btn-primary">
                  <Lock size={15} /> {saving ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
