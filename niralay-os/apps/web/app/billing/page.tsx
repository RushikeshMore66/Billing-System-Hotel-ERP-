"use client";

import { useState, useEffect, useCallback } from "react";
import { usePolling } from "@/hooks/usePolling";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  UtensilsCrossed,
  Printer,
  CreditCard,
  CheckCircle2,
  ClipboardList,
  XCircle,
  RefreshCw,
  AlertCircle,
  FileText,
  Receipt,
  X,
  Eye,
  Ban,
} from "lucide-react";
import {
  billingApi,
  restaurantApi,
  propertyApi,
  guestApi,
  reservationApi,
  type Bill,
  type PropertyProfile,
  type PaymentMethod,
  type GstRates,
  type BillPreview,
  type Tax,
  type Guest,
  type Reservation,
  type RestaurantTable,
} from "@/services/api";

// ─── Types ─────────────────────────────────────────────────────

interface PosMenuItem {
  id: number;
  name: string;
  price: number;
  category?: string;
  menu_category_id?: number;
  food_type?: string;
}

interface CartItem {
  key: string;
  item_type: string;
  description: string;
  menu_item_id?: number;
  unit_price: number;
  qty: number;
  discount_pct: number;
  tax_rate: number;
}

// ─── Bill status config ────────────────────────────────────────

const statusConfig: Record<
  string,
  { label: string; className: string; icon: React.ElementType }
> = {
  draft: { label: "Draft", className: "ndl-badge-secondary", icon: ClipboardList },
  issued: { label: "Issued", className: "ndl-badge-warning", icon: ClipboardList },
  paid: { label: "Paid", className: "ndl-badge-success", icon: CheckCircle2 },
  partially_paid: { label: "Partial", className: "ndl-badge-warning", icon: CheckCircle2 },
  void: { label: "Void", className: "ndl-badge-danger", icon: XCircle },
  refunded: { label: "Refunded", className: "ndl-badge-secondary", icon: XCircle },
};

function fmt(amount: number | string): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// ─── Bill Detail / Payment / Print Modal ───────────────────────

function BillDetailModal({
  billId,
  property,
  paymentMethods,
  onClose,
  onUpdated,
}: {
  billId: number;
  property: PropertyProfile | null;
  paymentMethods: PaymentMethod[];
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Payment form
  const [payAmount, setPayAmount] = useState("");
  const [payType, setPayType] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");

  // Add item inline form (for draft bills)
  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemDesc, setNewItemDesc] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [newItemQty, setNewItemQty] = useState("1");
  const [newItemTax, setNewItemTax] = useState("");
  const [gst, setGst] = useState<GstRates | null>(null);

  useEffect(() => {
    billingApi.gstRates().then((res) => setGst(res.data)).catch(() => {});
  }, []);

  // Void form
  const [showVoid, setShowVoid] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  const loadBill = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await billingApi.getBill(billId);
      setBill(res.data);
      setPayAmount(
        Number(res.data.amount_due) > 0 ? String(Number(res.data.amount_due).toFixed(2)) : ""
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load bill details");
    } finally {
      setLoading(false);
    }
  }, [billId]);

  useEffect(() => {
    loadBill();
  }, [loadBill]);

  const handleIssue = async () => {
    if (!bill) return;
    setActionLoading(true);
    setError(null);
    try {
      await billingApi.issueBill(bill.id);
      await loadBill();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to issue bill");
    } finally {
      setActionLoading(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bill) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      setError("Enter a valid payment amount");
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      if (bill.status === "draft") {
        await billingApi.issueBill(bill.id);
      }
      await billingApi.recordPayment(bill.id, {
        amount: amt,
        payment_type: payType,
        reference_number: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
      });
      setPayRef("");
      setPayNotes("");
      await loadBill();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bill || !newItemDesc.trim() || Number(newItemPrice) < 0) return;
    setActionLoading(true);
    setError(null);
    try {
      await billingApi.addItems(bill.id, [
        {
          item_type: "service",
          description: newItemDesc.trim(),
          quantity: Number(newItemQty) || 1,
          unit_price: Number(newItemPrice) || 0,
          tax_rate: Number(newItemTax || gst?.restaurant_rate || 0),
          display_order: bill.items.length,
        },
      ]);
      setNewItemDesc("");
      setNewItemPrice("");
      setNewItemQty("1");
      setShowAddItem(false);
      await loadBill();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add item");
    } finally {
      setActionLoading(false);
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bill || !voidReason.trim()) return;
    setActionLoading(true);
    setError(null);
    try {
      await billingApi.voidBill(bill.id, voidReason.trim());
      setShowVoid(false);
      setVoidReason("");
      await loadBill();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to void bill");
    } finally {
      setActionLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const paymentOptions =
    paymentMethods.length > 0
      ? paymentMethods.map((pm) => ({
          value: pm.payment_type || pm.code.toLowerCase(),
          label: pm.name,
        }))
      : [
          { value: "cash", label: "Cash" },
          { value: "upi", label: "UPI" },
          { value: "credit_card", label: "Credit Card" },
          { value: "debit_card", label: "Debit Card" },
          { value: "bank_transfer", label: "Bank Transfer" },
        ];

  const canPay =
    bill &&
    !["paid", "void", "refunded"].includes(bill.status) &&
    Number(bill.amount_due) > 0;
  const canVoid = bill && !["paid", "void", "refunded"].includes(bill.status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 overflow-y-auto">
      <div className="bg-surface rounded-xl sm:rounded-2xl shadow-2xl border border-border w-full max-w-4xl max-h-[95vh] sm:max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-b border-border bg-background/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt size={20} className="text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="font-bold text-text-primary text-sm sm:text-base truncate">
                {bill ? `Invoice ${bill.bill_number}` : "Loading Bill..."}
              </h2>
              {bill && (
                <p className="text-xs text-text-secondary capitalize truncate">
                  {bill.bill_type} bill
                  {bill.table_number ? ` · Table ${bill.table_number}` : ""}
                  {" · "}
                  {new Date(bill.bill_date).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {bill && (
              <button
                onClick={handlePrint}
                className="ndl-btn-secondary text-xs px-2.5 sm:px-3 py-2"
              >
                <Printer size={14} /> <span className="hidden xs:inline">Print / PDF</span><span className="xs:hidden">Print</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-text-secondary hover:bg-background"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5">
          {error && (
            <div className="no-print flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {loading || !bill ? (
            <div className="py-16 text-center text-text-secondary text-sm">
              Loading invoice details...
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
              {/* Printable GST Invoice Sheet */}
              <div
                id="printable-invoice"
                className="lg:col-span-2 bg-white border border-border rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5"
              >
                {/* Property & Invoice Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between border-b border-border pb-4 gap-3 sm:gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-text-primary">
                      {property?.hotel_name || "NiralayOS Hospitality"}
                    </h3>
                    {(property?.address_line1 || property?.city) && (
                      <p className="text-xs text-text-secondary mt-0.5">
                        {[
                          property.address_line1,
                          property.city,
                          property.state,
                          property.country,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3 text-xs text-text-secondary mt-1">
                      {property?.phone && <span>Ph: {property.phone}</span>}
                      {property?.email && <span>{property.email}</span>}
                      {(bill.gst_number || property?.gst_number) && (
                        <span className="font-semibold text-text-primary">
                          GSTIN: {bill.gst_number || property?.gst_number}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-primary">
                      Tax Invoice
                    </p>
                    <p className="font-mono font-bold text-sm text-text-primary mt-0.5">
                      {bill.bill_number}
                    </p>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {new Date(bill.bill_date).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </p>
                    <div className="mt-1.5 flex sm:justify-end">
                      <span
                        className={`ndl-badge ${
                          (statusConfig[bill.status] ?? statusConfig.draft)
                            .className
                        }`}
                      >
                        {(statusConfig[bill.status] ?? statusConfig.draft).label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Meta */}
                <div className="flex flex-wrap gap-4 text-xs text-text-secondary">
                  <span>
                    Type: <strong className="capitalize text-text-primary">{bill.bill_type}</strong>
                  </span>
                  {bill.table_number && (
                    <span>
                      Table: <strong className="text-text-primary">{bill.table_number}</strong>
                    </span>
                  )}
                  {bill.reservation_id && (
                    <span>
                      Reservation ID: <strong className="text-text-primary">#{bill.reservation_id}</strong>
                    </span>
                  )}
                  {bill.guest_id && (
                    <span>
                      Guest ID: <strong className="text-text-primary">#{bill.guest_id}</strong>
                    </span>
                  )}
                </div>

                {/* Line items */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-y border-border bg-background/70">
                        <th className="text-left py-2 px-2 font-semibold text-text-secondary">
                          Item
                        </th>
                        <th className="text-right py-2 px-2 font-semibold text-text-secondary">
                          Qty
                        </th>
                        <th className="text-right py-2 px-2 font-semibold text-text-secondary">
                          Rate
                        </th>
                        <th className="text-right py-2 px-2 font-semibold text-text-secondary">
                          Tax
                        </th>
                        <th className="text-right py-2 px-2 font-semibold text-text-secondary">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {bill.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-2">
                            <p className="font-medium text-text-primary">
                              {item.description}
                            </p>
                            {Number(item.discount_pct) > 0 && (
                              <p className="text-[11px] text-text-secondary">
                                Discount {Number(item.discount_pct)}%
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {Number(item.quantity)}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {fmt(item.unit_price)}
                          </td>
                          <td className="py-2.5 px-2 text-right text-text-secondary">
                            {Number(item.tax_rate)}% ({fmt(item.tax_amount)})
                          </td>
                          <td className="py-2.5 px-2 text-right font-semibold text-text-primary">
                            {fmt(item.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals */}
                <div className="flex justify-end pt-2 border-t border-border">
                  <div className="w-full sm:w-64 space-y-1.5 text-xs">
                    <div className="flex justify-between text-text-secondary">
                      <span>Subtotal</span>
                      <span>{fmt(bill.subtotal)}</span>
                    </div>
                    {Number(bill.discount_amount) > 0 && (
                      <div className="flex justify-between text-text-secondary">
                        <span>Discount</span>
                        <span>−{fmt(bill.discount_amount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-text-secondary">
                      <span>GST / Tax</span>
                      <span>{fmt(bill.tax_amount)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-text-primary border-t border-border pt-1.5">
                      <span>Grand Total</span>
                      <span>{fmt(bill.total_amount)}</span>
                    </div>
                    <div className="flex justify-between text-success font-medium">
                      <span>Paid</span>
                      <span>{fmt(bill.amount_paid)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-danger">
                      <span>Balance Due</span>
                      <span>{fmt(bill.amount_due)}</span>
                    </div>
                  </div>
                </div>

                {/* Payments history inside invoice */}
                {bill.payments.length > 0 && (
                  <div className="pt-3 border-t border-border">
                    <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider mb-2">
                      Payments Recorded
                    </p>
                    <div className="space-y-1">
                      {bill.payments.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between text-xs text-text-secondary"
                        >
                          <span className="capitalize">
                            {p.payment_date} · {(p.payment_type || "payment").replace(/_/g, " ")}
                            {p.reference_number ? ` (Ref: ${p.reference_number})` : ""}
                          </span>
                          <span className="font-semibold text-success">
                            {fmt(p.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {bill.void_reason && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    <strong>Voided:</strong> {bill.void_reason}
                  </div>
                )}

                <p className="text-[11px] text-center text-text-secondary pt-3 border-t border-dashed border-border">
                  Thank you for visiting {property?.hotel_name || "us"}! Computer-generated invoice.
                </p>
              </div>

              {/* Action Sidebar */}
              <div className="no-print space-y-4">
                {/* Draft Actions */}
                {bill.status === "draft" && (
                  <div className="ndl-card p-4 space-y-3 bg-background/40">
                    <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                      Draft Actions
                    </p>
                    <button
                      onClick={handleIssue}
                      disabled={actionLoading}
                      className="ndl-btn-primary w-full text-xs py-2"
                    >
                      <CheckCircle2 size={14} /> Issue Bill
                    </button>
                    <button
                      onClick={() => setShowAddItem((s) => !s)}
                      className="ndl-btn-secondary w-full text-xs py-2"
                    >
                      <Plus size={14} /> Add Charge / Item
                    </button>

                    {showAddItem && (
                      <form onSubmit={handleAddItem} className="space-y-2 pt-2 border-t border-border">
                        <input
                          type="text"
                          required
                          placeholder="Item description"
                          className="ndl-input text-xs py-2"
                          value={newItemDesc}
                          onChange={(e) => setNewItemDesc(e.target.value)}
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Qty"
                            className="ndl-input text-xs py-2"
                            value={newItemQty}
                            onChange={(e) => setNewItemQty(e.target.value)}
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            required
                            placeholder="Price"
                            className="ndl-input text-xs py-2"
                            value={newItemPrice}
                            onChange={(e) => setNewItemPrice(e.target.value)}
                          />
                          <GstRateSelect
                            className="ndl-input text-xs py-1.5"
                            value={newItemTax}
                            onChange={setNewItemTax}
                            gst={gst}
                            taxes={[]}
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={actionLoading}
                          className="ndl-btn-primary w-full text-xs py-2"
                        >
                          Save Line Item
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Record Payment */}
                {canPay && (
                  <form
                    onSubmit={handleRecordPayment}
                    className="ndl-card p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <CreditCard size={15} className="text-primary" />
                      <h4 className="text-sm font-semibold text-text-primary">
                        Record Payment
                      </h4>
                    </div>
                    <div>
                      <label className="text-xs text-text-secondary block mb-1">
                        Payment Mode
                      </label>
                      <select
                        className="ndl-input text-xs py-2"
                        value={payType}
                        onChange={(e) => setPayType(e.target.value)}
                      >
                        {paymentOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-text-secondary block mb-1">
                        Amount (Due: {fmt(bill.amount_due)})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={Number(bill.amount_due)}
                        required
                        className="ndl-input text-xs py-2"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-text-secondary block mb-1">
                        Reference / UPI ID (optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. UPI-432198"
                        className="ndl-input text-xs py-2"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-text-secondary block mb-1">
                        Notes (optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Payment remark"
                        className="ndl-input text-xs py-2"
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={actionLoading}
                      className="ndl-btn-primary w-full text-xs py-2.5"
                    >
                      {actionLoading ? "Saving..." : "Confirm Payment"}
                    </button>
                  </form>
                )}

                {/* Void Action */}
                {canVoid && (
                  <div className="ndl-card p-4 space-y-2">
                    {!showVoid ? (
                      <button
                        onClick={() => setShowVoid(true)}
                        className="ndl-btn-secondary w-full text-xs py-2 text-danger border-danger/30 hover:bg-red-50"
                      >
                        <Ban size={13} /> Void Bill
                      </button>
                    ) : (
                      <form onSubmit={handleVoid} className="space-y-2">
                        <label className="text-xs font-medium text-danger block">
                          Void Reason (required)
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Duplicate order"
                          className="ndl-input text-xs py-2"
                          value={voidReason}
                          onChange={(e) => setVoidReason(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={actionLoading}
                            className="ndl-btn-danger flex-1 text-xs py-2"
                          >
                            Confirm Void
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowVoid(false)}
                            className="ndl-btn-secondary text-xs py-2 px-3"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Bill list view ────────────────────────────────────────────

function BillListView({
  onNewBill,
  onSelectBill,
  refreshKey,
}: {
  onNewBill: () => void;
  onSelectBill: (id: number) => void;
  refreshKey: number;
}) {
  const [bills, setBills] = useState<Bill[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const fetchBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await billingApi.listBills({
        search: search || undefined,
        status: statusFilter || undefined,
        page,
        size: 20,
      });
      setBills(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load bills");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, page]);

  useEffect(() => {
    fetchBills();
  }, [fetchBills, refreshKey]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
          />
          <input
            type="text"
            placeholder="Search bills by number or table..."
            className="ndl-input pl-9 w-full"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="ndl-input w-full sm:w-auto flex-1 sm:flex-initial"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="issued">Issued</option>
            <option value="paid">Paid</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="void">Void</option>
          </select>
          <button
            onClick={fetchBills}
            className="ndl-btn-secondary gap-2"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button onClick={onNewBill} className="ndl-btn-primary gap-2 flex-1 sm:flex-initial">
            <Plus size={15} /> New Bill
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle size={16} />
          {error}
          <button onClick={fetchBills} className="ml-auto underline text-xs">
            Retry
          </button>
        </div>
      )}

      {/* Mobile card list (< md) */}
      <div className="ndl-card overflow-hidden md:hidden">
        {loading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 bg-gray-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : bills.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="flex flex-col items-center gap-3 text-text-secondary">
              <Receipt size={36} className="opacity-20" />
              <p className="font-semibold text-sm">No bills found</p>
              <p className="text-xs opacity-60">
                {search || statusFilter
                  ? "Try adjusting your filters"
                  : "Create your first bill to get started"}
              </p>
              {!search && !statusFilter && (
                <button
                  onClick={onNewBill}
                  className="ndl-btn-primary text-sm gap-2 mt-1"
                >
                  <Plus size={14} /> Create First Bill
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {bills.map((bill) => {
              const cfg = statusConfig[bill.status] ?? statusConfig.draft;
              const StatusIcon = cfg.icon;
              return (
                <div
                  key={bill.id}
                  onClick={() => onSelectBill(bill.id)}
                  className="p-4 space-y-2.5 active:bg-background/80 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-mono font-semibold text-primary truncate">
                        {bill.bill_number}
                      </p>
                      <p className="text-xs text-text-secondary capitalize mt-0.5">
                        {bill.bill_type}
                        {bill.table_number ? ` · Table ${bill.table_number}` : ""}
                        {" · "}
                        {new Date(bill.bill_date).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                        })}
                      </p>
                    </div>
                    <span className={`ndl-badge shrink-0 flex items-center gap-1 ${cfg.className}`}>
                      <StatusIcon size={10} />
                      {cfg.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/60">
                    <div className="flex items-center gap-3">
                      <span className="text-text-secondary">
                        Total: <strong className="text-text-primary">{fmt(bill.total_amount)}</strong>
                      </span>
                      {Number(bill.amount_due) > 0 && (
                        <span className="text-danger font-bold">
                          Due: {fmt(bill.amount_due)}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 font-semibold text-primary">
                      <Eye size={12} />
                      {Number(bill.amount_due) > 0 && bill.status !== "void" ? "Pay" : "View"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Table (md+) */}
      <div className="ndl-card overflow-hidden hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-background/70">
                <th className="text-left px-5 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Bill #
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Date
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Type / Table
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Total
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Paid
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Due
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Status
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    {Array.from({ length: 8 }).map((_, j) => (
                      <td key={j} className="px-4 py-4">
                        <div className="h-4 bg-gray-100 rounded w-20" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : bills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center">
                    <div className="flex flex-col items-center gap-3 text-text-secondary">
                      <Receipt size={40} className="opacity-20" />
                      <p className="font-semibold text-sm">No bills found</p>
                      <p className="text-xs opacity-60">
                        {search || statusFilter
                          ? "Try adjusting your filters"
                          : "Create your first bill to get started"}
                      </p>
                      {!search && !statusFilter && (
                        <button
                          onClick={onNewBill}
                          className="ndl-btn-primary text-sm gap-2 mt-2"
                        >
                          <Plus size={14} /> Create First Bill
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                bills.map((bill) => {
                  const cfg = statusConfig[bill.status] ?? statusConfig.draft;
                  const StatusIcon = cfg.icon;
                  return (
                    <tr
                      key={bill.id}
                      onClick={() => onSelectBill(bill.id)}
                      className="hover:bg-background/60 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-4">
                        <span className="text-sm font-mono font-semibold text-primary">
                          {bill.bill_number}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-sm text-text-secondary">
                          {new Date(bill.bill_date).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-sm text-text-secondary capitalize">
                          {bill.bill_type}
                        </span>
                        {bill.table_number && (
                          <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-background border border-border">
                            {bill.table_number}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-sm">
                        {fmt(bill.total_amount)}
                      </td>
                      <td className="px-4 py-4 text-right text-sm text-success">
                        {fmt(bill.amount_paid)}
                      </td>
                      <td className="px-4 py-4 text-right text-sm font-bold text-danger">
                        {fmt(bill.amount_due)}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`ndl-badge flex items-center gap-1 w-fit ${cfg.className}`}
                        >
                          <StatusIcon size={10} />
                          {cfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectBill(bill.id);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          <Eye size={13} />
                          {Number(bill.amount_due) > 0 && bill.status !== "void"
                            ? "Pay / Print"
                            : "View / Print"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {total > 20 && (
          <div className="px-4 sm:px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-text-secondary">
              Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of{" "}
              {total} bills
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="ndl-btn-secondary text-xs px-3 py-1.5"
              >
                Previous
              </button>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page * 20 >= total}
                className="ndl-btn-secondary text-xs px-3 py-1.5"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── New Bill / POS view ───────────────────────────────────────

function NewBillView({
  initialTable,
  initialReservationId,
  initialGuestId,
  initialBillType,
  onBack,
  onCreated,
}: {
  initialTable?: string;
  initialReservationId?: number;
  initialGuestId?: number;
  initialBillType?: string;
  onBack: () => void;
  onCreated: (billId: number) => void;
}) {
  const [menuItems, setMenuItems] = useState<PosMenuItem[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [taxes, setTaxes] = useState<Tax[]>([]);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<number | null>(null);
  const [mobileTab, setMobileTab] = useState<"menu" | "bill">("menu");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [billType, setBillType] = useState(initialBillType || "restaurant");
  const [tableNumber, setTableNumber] = useState(initialTable || "");
  const [guestId, setGuestId] = useState<string>(
    initialGuestId ? String(initialGuestId) : ""
  );
  const [reservationId, setReservationId] = useState<string>(
    initialReservationId ? String(initialReservationId) : ""
  );
  const [gst, setGst] = useState<GstRates | null>(null);
  // Server-computed totals for the cart; `key` says which cart they belong to.
  const [preview, setPreview] = useState<{ key: string; data: BillPreview } | null>(null);

  // Custom / Room Charge quick add
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customType, setCustomType] = useState("room_charge");
  const [customDesc, setCustomDesc] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customQty, setCustomQty] = useState("1");
  const [customDiscount, setCustomDiscount] = useState("0");
  // "" = the configured restaurant rate. Room and menu lines are priced by the server.
  const [customTax, setCustomTax] = useState("");

  // Keep dishes and rates live: a rate changed on another device appears here within seconds.
  usePolling(async () => {
    try {
      const [itemsRes, catsRes] = await Promise.all([
        restaurantApi.listMenuItems({ size: 200 }),
        restaurantApi.listMenuCategories(),
      ]);
      setMenuItems(
        itemsRes.items.filter((i: any) => i.is_available !== false).map((i: any) => ({
          id: i.id,
          name: i.name,
          price: Number(i.price),
          category: i.category?.name,
          menu_category_id: i.menu_category_id ?? i.category?.id,
          food_type: i.food_type,
        }))
      );
      setCategories(catsRes.data ?? []);
    } catch {
      /* keep showing the last known menu */
    }
  }, 8000);

  useEffect(() => {
    (async () => {
      try {
        const [itemsRes, catsRes, tablesRes, guestsRes, resRes, taxesRes] =
          await Promise.all([
            restaurantApi.listMenuItems({ size: 200 }),
            restaurantApi.listMenuCategories(),
            restaurantApi.listTables({ size: 200 }).catch(() => ({ items: [] })),
            guestApi.list({ size: 100 }).catch(() => ({ items: [] })),
            reservationApi.list({ size: 50 }).catch(() => ({ items: [] })),
            propertyApi.listTaxes({ size: 50 }).catch(() => ({ items: [] })),
          ]);
        setGst((await billingApi.gstRates()).data);

        setMenuItems(
          itemsRes.items.filter((i: any) => i.is_available !== false).map((i: any) => ({
            id: i.id,
            name: i.name,
            price: Number(i.price),
            category: i.category?.name,
            menu_category_id: i.menu_category_id ?? i.category?.id,
            food_type: i.food_type,
          }))
        );
        setCategories(catsRes.data ?? []);
        setTables(tablesRes.items ?? []);
        setGuests(guestsRes.items ?? []);
        setReservations(resRes.items ?? []);
        const taxItems = (taxesRes.items ?? []).filter((t: Tax) => t.is_active);
        setTaxes(taxItems);

        // If coming from a reservation, pre-populate room charge line item
        if (initialReservationId) {
          const matched = (resRes.items ?? []).find(
            (r: Reservation) => r.id === initialReservationId
          );
          if (matched) {
            // One unit per night, so the server applies the nightly GST slab.
            const base = Number(matched.base_amount || matched.total_amount || 0);
            const nights = Math.max(1, matched.nights);
            const nightly = Math.floor((base * 100) / nights) / 100;
            const lastNight = Math.round((base - nightly * (nights - 1)) * 100) / 100;
            const line = (suffix: string, unitPrice: number, qty: number): CartItem => ({
              key: `res-${matched.id}${suffix}`,
              item_type: "room_charge",
              description: `Room Stay (${matched.reservation_number} · ${nights} nights)`,
              unit_price: unitPrice,
              qty,
              discount_pct: 0,
              tax_rate: 0,
            });
            setCart(
              lastNight === nightly
                ? [line("", nightly, nights)]
                : [line("", nightly, nights - 1), line("-last", lastNight, 1)].filter((c) => c.qty > 0)
            );
          }
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load POS catalogue"
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [initialReservationId]);

  const filtered = menuItems.filter((item) => {
    const matchSearch = item.name.toLowerCase().includes(search.toLowerCase());
    const matchCat =
      catFilter === null || item.menu_category_id === catFilter;
    return matchSearch && matchCat;
  });

  const addMenuToCart = (item: PosMenuItem) => {
    const key = `menu-${item.id}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => (c.key === key ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          key,
          item_type: "menu_item",
          description: item.name,
          menu_item_id: item.id,
          unit_price: item.price,
          qty: 1,
          discount_pct: 0,
          tax_rate: 0,
        },
      ];
    });
  };

  const addCustomCharge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customDesc.trim()) return;
    const price = Number(customPrice);
    const qty = Number(customQty) || 1;
    if (isNaN(price) || price < 0) return;

    setCart((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random()}`,
        item_type: customType,
        description: customDesc.trim(),
        unit_price: price,
        qty,
        discount_pct: Number(customDiscount) || 0,
        tax_rate: Number(customTax || gst?.restaurant_rate || 0),
      },
    ]);
    setCustomDesc("");
    setCustomPrice("");
    setCustomQty("1");
    setCustomDiscount("0");
    setShowCustomForm(false);
  };

  const decrementCart = (key: string) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing && existing.qty > 1) {
        return prev.map((c) => (c.key === key ? { ...c, qty: c.qty - 1 } : c));
      }
      return prev.filter((c) => c.key !== key);
    });
  };

  const incrementCart = (key: string) => {
    setCart((prev) =>
      prev.map((c) => (c.key === key ? { ...c, qty: c.qty + 1 } : c))
    );
  };

  const lineItems = cart.map((c, i) => ({
    item_type: c.item_type,
    description: c.description,
    menu_item_id: c.menu_item_id,
    quantity: c.qty,
    unit_price: c.unit_price,
    discount_pct: c.discount_pct,
    tax_rate: c.tax_rate,
    display_order: i,
  }));
  const cartKey = JSON.stringify(lineItems);

  useEffect(() => {
    if (cartKey === "[]") return;
    let stale = false;
    billingApi
      .preview(JSON.parse(cartKey))
      .then((res) => {
        if (!stale) setPreview({ key: cartKey, data: res.data });
      })
      .catch((err) => {
        if (!stale) setError(err instanceof Error ? err.message : "Failed to calculate GST");
      });
    return () => {
      stale = true;
    };
  }, [cartKey]);

  // Only show figures that belong to the cart on screen.
  const totals = cart.length > 0 && preview?.key === cartKey ? preview.data : null;
  const money = (v: number | undefined) =>
    cart.length === 0 ? fmt(0) : v === undefined ? "…" : fmt(v);

  const handleCreateBill = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await billingApi.createBill({
        bill_type: billType,
        table_number: tableNumber.trim() || undefined,
        guest_id: guestId ? Number(guestId) : undefined,
        reservation_id: reservationId ? Number(reservationId) : undefined,
        items: lineItems,
      });
      setCart([]);
      onCreated(res.data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create bill");
    } finally {
      setSubmitting(false);
    }
  };

  const totalCartQty = cart.reduce((s, c) => s + c.qty, 0);

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:gap-5 min-h-[calc(100vh-170px)]">
      {/* Mobile POS Tab Switcher (< lg) */}
      <div className="lg:hidden grid grid-cols-2 gap-2 p-1 bg-surface border border-border rounded-xl">
        <button
          type="button"
          onClick={() => setMobileTab("menu")}
          className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
            mobileTab === "menu"
              ? "bg-primary text-white shadow-sm"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          Menu &amp; Charges
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("bill")}
          className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
            mobileTab === "bill"
              ? "bg-primary text-white shadow-sm"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          <span>Current Bill ({totalCartQty})</span>
          {cart.length > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                mobileTab === "bill"
                  ? "bg-white/20 text-white"
                  : "bg-primary/10 text-primary"
              }`}
            >
              {money(totals?.total_amount)}
            </span>
          )}
        </button>
      </div>

      {/* Left: Catalogue & Custom Charges */}
      <div
        className={`flex-1 flex-col gap-4 overflow-hidden ${
          mobileTab === "menu" ? "flex" : "hidden lg:flex"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
          <div className="relative flex-1 min-w-0">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
            />
            <input
              type="text"
              placeholder="Search menu items..."
              className="ndl-input pl-9 w-full"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowCustomForm((s) => !s)}
            className="ndl-btn-secondary text-xs py-2.5 shrink-0 w-full sm:w-auto"
          >
            <Plus size={14} /> Room / Custom Charge
          </button>
        </div>

        {/* Custom / Room Charge form */}
        {showCustomForm && (
          <form
            onSubmit={addCustomCharge}
            className="ndl-card p-4 space-y-3 bg-primary-50/40 border-primary/20"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-primary uppercase tracking-wider">
                Add Room Night / Service / Custom Item
              </p>
              <button
                type="button"
                onClick={() => setShowCustomForm(false)}
                className="text-xs text-text-secondary hover:text-text-primary"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
              <select
                className="ndl-input text-xs py-2"
                value={customType}
                onChange={(e) => setCustomType(e.target.value)}
              >
                <option value="room_charge">Room Charge</option>
                <option value="service">Service</option>
                <option value="extra_bed">Extra Bed</option>
                <option value="laundry">Laundry</option>
                <option value="spa">Spa</option>
                <option value="other">Other</option>
              </select>
              <input
                type="text"
                required
                placeholder="Description (e.g. Deluxe Room - 2 Nights)"
                className="ndl-input text-xs py-2 md:col-span-2"
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
              />
              <input
                type="number"
                min="1"
                step="1"
                placeholder={customType === "room_charge" ? "Nights" : "Qty"}
                className="ndl-input text-xs py-2"
                value={customQty}
                onChange={(e) => setCustomQty(e.target.value)}
              />
              <input
                type="number"
                min="0"
                step="0.01"
                required
                placeholder={customType === "room_charge" ? "Price per night ₹" : "Unit Price ₹"}
                className="ndl-input text-xs py-2"
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
              />
              {customType === "room_charge" ? (
                <div className="ndl-input text-xs py-2 text-text-secondary">GST by nightly tariff</div>
              ) : (
                <GstRateSelect
                  className="ndl-input text-xs py-2"
                  value={customTax}
                  onChange={setCustomTax}
                  gst={gst}
                  taxes={taxes}
                />
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="submit" className="ndl-btn-primary text-xs py-2">
                <Plus size={13} /> Add to Bill
              </button>
            </div>
          </form>
        )}

        {/* Category chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            onClick={() => setCatFilter(null)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              catFilter === null
                ? "bg-primary text-white"
                : "bg-white border border-border text-text-secondary hover:bg-background"
            }`}
          >
            All ({menuItems.length})
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setCatFilter(c.id === catFilter ? null : c.id)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                catFilter === c.id
                  ? "bg-primary text-white"
                  : "bg-white border border-border text-text-secondary hover:bg-background"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Menu grid */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="ndl-card p-4 animate-pulse">
                  <div className="h-4 bg-gray-100 rounded w-24 mb-2" />
                  <div className="h-6 bg-gray-100 rounded w-16" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="ndl-card flex flex-col items-center justify-center py-14 text-text-secondary">
              <UtensilsCrossed size={36} className="mb-2 opacity-20" />
              <p className="text-sm font-medium">No menu items found</p>
              <p className="text-xs opacity-70 mt-1">
                Use &quot;Room / Custom Charge&quot; above to add custom or room items
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {filtered.map((item) => {
                const inCart = cart.find((c) => c.key === `menu-${item.id}`);
                const isVeg = item.food_type === "veg";
                return (
                  <button
                    key={item.id}
                    onClick={() => addMenuToCart(item)}
                    className={`ndl-card p-4 text-left transition-all hover:shadow-md hover:border-primary/30 ${
                      inCart ? "border-primary/40 bg-primary-50/40" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0 mt-1"
                        style={{
                          background: isVeg ? "#16A34A" : "#DC2626",
                        }}
                      />
                      {inCart && (
                        <span className="text-xs font-bold text-primary bg-primary/10 rounded-full px-2 py-0.5">
                          ×{inCart.qty}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-text-primary leading-tight mb-1">
                      {item.name}
                    </p>
                    <p className="text-xs text-text-secondary">
                      {item.category ?? "Menu"}
                    </p>
                    <p className="text-sm font-bold text-primary mt-2">
                      ₹{item.price.toLocaleString("en-IN")}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Mobile Quick Checkout Bar */}
        {cart.length > 0 && (
          <div className="lg:hidden pt-1">
            <button
              type="button"
              onClick={() => setMobileTab("bill")}
              className="ndl-btn-primary w-full justify-between px-4 py-3 text-xs font-semibold shadow-sm"
            >
              <span>
                {totalCartQty} {totalCartQty === 1 ? "item" : "items"} in bill
              </span>
              <span>Review &amp; Checkout · {money(totals?.total_amount)} →</span>
            </button>
          </div>
        )}
      </div>

      {/* Right: Cart / Bill summary */}
      <div
        className={`w-full lg:w-96 flex-col gap-4 flex-shrink-0 ${
          mobileTab === "bill" ? "flex" : "hidden lg:flex"
        }`}
      >
        <div className="ndl-card flex flex-col h-full overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h3 className="font-semibold text-text-primary text-sm">
              Current Bill
            </h3>
            {cart.length > 0 && (
              <button
                onClick={() => setCart([])}
                className="text-xs text-danger hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {/* Bill meta */}
          <div className="px-4 py-3 border-b border-border space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <select
                className="ndl-input text-xs py-2"
                value={billType}
                onChange={(e) => setBillType(e.target.value)}
              >
                <option value="restaurant">Restaurant Bill</option>
                <option value="room">Room Bill</option>
                <option value="mixed">Mixed Bill</option>
                <option value="other">Other</option>
              </select>
              <div
                className="ndl-input text-xs py-2 text-text-secondary"
                title="Set under Settings → Billing &amp; Taxes"
              >
                {gst ? `Menu items: GST ${gst.restaurant_rate}%` : "GST …"}
              </div>
            </div>

            {billType !== "room" && (
              <div>
                {tables.length > 0 ? (
                  <select
                    className="ndl-input text-xs py-2"
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                  >
                    <option value="">Select Table (optional)</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.table_number}>
                        Table {t.table_number} ({t.capacity} seats · {t.status})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Table number (optional)"
                    className="ndl-input text-xs py-2"
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <select
                className="ndl-input text-xs py-2"
                value={guestId}
                onChange={(e) => setGuestId(e.target.value)}
              >
                <option value="">Walk-in / No Guest</option>
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
              <select
                className="ndl-input text-xs py-2"
                value={reservationId}
                onChange={(e) => {
                  const val = e.target.value;
                  setReservationId(val);
                  const r = reservations.find((x) => String(x.id) === val);
                  if (r?.guest_id) setGuestId(String(r.guest_id));
                }}
              >
                <option value="">No Reservation</option>
                {reservations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reservation_number}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cart items */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 max-h-[320px]">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-text-secondary py-8">
                <ClipboardList size={32} className="mb-2 opacity-20" />
                <p className="text-sm">No items added</p>
                <p className="text-xs opacity-60 mt-1 text-center">
                  Click menu items or add a room/custom charge
                </p>
              </div>
            ) : (
              cart.map((item, index) => (
                <div
                  key={item.key}
                  className="flex items-center gap-1.5 sm:gap-2 p-2 rounded-lg hover:bg-background"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold truncate">
                      {item.description}
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      ₹{item.unit_price} × {item.qty} · GST{" "}
                      {totals ? `${Number(totals.items[index].tax_rate)}%` : "…"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => decrementCart(item.key)}
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-background border border-border flex items-center justify-center hover:bg-red-50"
                      aria-label="Decrease quantity"
                    >
                      <Minus size={10} className="text-text-secondary" />
                    </button>
                    <span className="text-xs font-bold w-5 sm:w-6 text-center">
                      {item.qty}
                    </span>
                    <button
                      onClick={() => incrementCart(item.key)}
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-background border border-border flex items-center justify-center hover:bg-primary/10"
                      aria-label="Increase quantity"
                    >
                      <Plus size={10} className="text-text-secondary" />
                    </button>
                    <button
                      onClick={() =>
                        setCart((prev) => prev.filter((c) => c.key !== item.key))
                      }
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-full flex items-center justify-center hover:bg-red-50 ml-0.5"
                      aria-label="Remove item"
                    >
                      <Trash2 size={11} className="text-danger" />
                    </button>
                  </div>
                  <p className="text-xs font-bold w-14 sm:w-16 text-right shrink-0">
                    ₹{(item.unit_price * item.qty).toLocaleString("en-IN")}
                  </p>
                </div>
              ))
            )}
          </div>

          {/* Totals */}
          <div className="px-4 py-4 border-t border-border space-y-1.5">
            <div className="flex justify-between text-xs text-text-secondary">
              <span>Subtotal</span>
              <span>{money(totals?.subtotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-text-secondary">
              <span>GST</span>
              <span>{money(totals?.tax_amount)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm pt-1 border-t border-border mt-1">
              <span>Total</span>
              <span className="text-primary">{money(totals?.total_amount)}</span>
            </div>
          </div>

          {error && (
            <div className="mx-4 mb-2 p-2 rounded-lg bg-red-50 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle size={12} /> {error}
            </div>
          )}

          {/* Actions */}
          <div className="px-4 pb-4 space-y-2">
            <button
              onClick={handleCreateBill}
              disabled={!totals || submitting}
              className="ndl-btn-primary w-full gap-2"
            >
              {submitting ? (
                <RefreshCw size={14} className="animate-spin" />
              ) : (
                <FileText size={14} />
              )}
              {submitting ? "Creating..." : "Create Bill & Pay / Print"}
            </button>
            <button
              onClick={onBack}
              className="ndl-btn-secondary w-full text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── GST rate selector (options come from the server) ──────────

function GstRateSelect({
  value,
  onChange,
  gst,
  taxes,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  gst: GstRates | null;
  taxes: Tax[];
  className: string;
}) {
  const rates = Array.from(
    new Set([...(gst?.rates ?? []), ...taxes.map((t) => Number(t.rate))])
  ).sort((a, b) => a - b);
  return (
    <select
      className={className}
      value={value || String(gst?.restaurant_rate ?? "")}
      onChange={(e) => onChange(e.target.value)}
      title="GST rate"
    >
      {rates.map((r) => (
        <option key={r} value={String(r)}>
          GST {r}%
        </option>
      ))}
    </select>
  );
}

// ─── Main Page ─────────────────────────────────────────────────

export default function BillingPage() {
  const [view, setView] = useState<"list" | "new">("list");
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [property, setProperty] = useState<PropertyProfile | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);

  const [initParams, setInitParams] = useState<{
    table?: string;
    reservationId?: number;
    guestId?: number;
    billType?: string;
  }>({});

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      const table = qs.get("table") || undefined;
      const resId = qs.get("reservation_id");
      const gId = qs.get("guest_id");
      const billType = qs.get("bill_type") || undefined;
      if (table || resId || qs.get("new") === "1") {
        setInitParams({
          table,
          reservationId: resId ? Number(resId) : undefined,
          guestId: gId ? Number(gId) : undefined,
          billType: billType || (resId ? "room" : "restaurant"),
        });
        setView("new");
      }
    }

    propertyApi
      .getProfile()
      .then((res) => setProperty(res.data))
      .catch(() => {});
    propertyApi
      .listPaymentMethods()
      .then((res) => setPaymentMethods(res.items ?? []))
      .catch(() => {});
  }, []);

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {view === "new" && (
            <button
              onClick={() => setView("list")}
              className="ndl-btn-secondary gap-1 text-xs sm:text-sm px-2.5 sm:px-3 py-1.5 shrink-0"
            >
              ← Back
            </button>
          )}
          <div className="min-w-0">
            <h1 className="ndl-page-title text-xl sm:text-2xl">
              {view === "new" ? "New Bill & POS" : "Billing & Invoices"}
            </h1>
            <p className="text-text-secondary text-xs sm:text-sm mt-0.5 sm:mt-1">
              {view === "new"
                ? "Add menu items, room charges, or custom services"
                : "Create bills, record payments, and print GST invoices"}
            </p>
          </div>
        </div>
      </div>

      {view === "list" ? (
        <BillListView
          onNewBill={() => setView("new")}
          onSelectBill={(id) => setSelectedBillId(id)}
          refreshKey={refreshKey}
        />
      ) : (
        <NewBillView
          initialTable={initParams.table}
          initialReservationId={initParams.reservationId}
          initialGuestId={initParams.guestId}
          initialBillType={initParams.billType}
          onBack={() => setView("list")}
          onCreated={(billId) => {
            setView("list");
            setRefreshKey((k) => k + 1);
            setSelectedBillId(billId);
          }}
        />
      )}

      {selectedBillId !== null && (
        <BillDetailModal
          billId={selectedBillId}
          property={property}
          paymentMethods={paymentMethods}
          onClose={() => setSelectedBillId(null)}
          onUpdated={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
