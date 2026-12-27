"use client";

import { useState, useEffect, useCallback } from "react";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  BarChart3,
  Download,
  RefreshCw,
  AlertCircle,
  Plus,
  X,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import {
  dashboardApi,
  expenseApi,
  type Expense,
  type ExpenseCategory,
} from "@/services/api";

function fmt(amount: number): string {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(1)}Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}K`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

const PM_LABELS: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  credit_card: "Credit Card",
  debit_card: "Debit Card",
  bank_transfer: "Bank Transfer",
  other: "Other",
};

export default function FinancePage() {
  const [financeWidget, setFinanceWidget] = useState<any>(null);
  const [monthlyRevenue, setMonthlyRevenue] = useState<any[]>([]);
  const [cashFlow, setCashFlow] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add Expense Modal
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const todayStr = new Date().toISOString().slice(0, 10);
  const [expForm, setExpForm] = useState({
    description: "",
    amount: "",
    tax_amount: "0",
    expense_date: todayStr,
    payment_method: "cash",
    category_id: "",
    vendor_name: "",
  });
  const [newCatName, setNewCatName] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [finRes, expRes, overviewRes, catRes] = await Promise.all([
        dashboardApi.getFinanceWidget(),
        expenseApi.list({ size: 25 }),
        dashboardApi.getOverview(),
        expenseApi.listCategories().catch(() => ({ data: [] })),
      ]);
      setFinanceWidget(finRes.data);
      setExpenses(expRes.items);
      setExpenseTotal(expRes.total);
      setCashFlow(overviewRes.data.charts.cash_flow_trend ?? []);
      setMonthlyRevenue(overviewRes.data.charts.monthly_revenue ?? []);
      setCategories(catRes.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load finance data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      let catId = expForm.category_id ? Number(expForm.category_id) : undefined;
      if (newCatName.trim()) {
        const catCreated = await expenseApi.createCategory({ name: newCatName.trim() });
        catId = catCreated.data.id;
      }
      await expenseApi.create({
        description: expForm.description.trim(),
        amount: Number(expForm.amount),
        tax_amount: Number(expForm.tax_amount) || 0,
        expense_date: expForm.expense_date,
        payment_method: expForm.payment_method,
        category_id: catId,
        vendor_name: expForm.vendor_name.trim() || undefined,
      });
      setShowAdd(false);
      setExpForm({
        description: "",
        amount: "",
        tax_amount: "0",
        expense_date: todayStr,
        payment_method: "cash",
        category_id: "",
        vendor_name: "",
      });
      setNewCatName("");
      await fetchData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to record expense");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ["Date", "Description", "Category", "Vendor", "Mode", "Amount", "Tax", "Total"];
    const rows = expenses.map((e) => [
      e.expense_date,
      e.description,
      e.category?.name ?? "",
      e.vendor_name ?? "",
      e.payment_method ?? "",
      e.amount,
      e.tax_amount,
      e.total_amount,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expenses-${todayStr}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const kpis = financeWidget?.kpi;
  const monthlyRev = kpis?.monthly_revenue ?? 0;
  const netProfit = kpis?.net_profit_est ?? 0;
  const pending = kpis?.pending_payments ?? 0;

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="ndl-page-title">Finance</h1>
          <p className="text-text-secondary text-sm mt-1">
            Revenue, expenses and profit from real billing data
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchData} className="ndl-btn-secondary gap-2" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={handleExportCsv}
            disabled={expenses.length === 0}
            className="ndl-btn-secondary gap-2 text-sm"
          >
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700">
          <AlertCircle size={16} />
          <span className="text-sm">{error}</span>
          <button onClick={fetchData} className="ml-auto text-xs underline">
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Monthly Revenue", value: fmt(monthlyRev), icon: TrendingUp, color: "#155E4B" },
          { label: "Net Profit (Est.)", value: fmt(netProfit), icon: DollarSign, color: "#D4AF37" },
          { label: "Pending Payments", value: fmt(pending), icon: TrendingDown, color: "#DC2626" },
          {
            label: "Profit Margin",
            value: monthlyRev > 0 ? `${((netProfit / monthlyRev) * 100).toFixed(1)}%` : "—",
            icon: BarChart3,
            color: "#49617A",
          },
        ].map((kpi) => (
          <div key={kpi.label} className="ndl-card p-5">
            {loading ? (
              <div className="animate-pulse space-y-2">
                <div className="h-4 bg-gray-100 rounded w-24" />
                <div className="h-8 bg-gray-100 rounded w-20" />
              </div>
            ) : (
              <>
                <div
                  className="flex items-center justify-center rounded-xl mb-4"
                  style={{ width: 40, height: 40, background: `${kpi.color}18` }}
                >
                  <kpi.icon size={18} style={{ color: kpi.color }} />
                </div>
                <p className="text-text-secondary text-xs font-medium mb-1">{kpi.label}</p>
                <p className="text-2xl font-bold text-text-primary">{kpi.value}</p>
              </>
            )}
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="ndl-card p-5">
          <div className="mb-4">
            <h3 className="font-semibold text-text-primary text-sm">Monthly Revenue</h3>
            <p className="text-xs text-text-secondary">Last 6 months (Hotel + Restaurant)</p>
          </div>
          {monthlyRevenue.some((m) => m.total > 0) ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={monthlyRevenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(v) => fmt(v)} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => [fmt(Number(v)), ""]} />
                <Bar dataKey="hotel" fill="#155E4B" name="Hotel" radius={[3, 3, 0, 0]} />
                <Bar dataKey="restaurant" fill="#A7D3C5" name="Restaurant" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex flex-col items-center justify-center h-[200px] text-text-secondary">
              <BarChart3 size={32} className="mb-2 opacity-20" />
              <p className="text-sm">No billing data yet</p>
              <p className="text-xs opacity-60 mt-1">Create bills to see revenue here</p>
            </div>
          )}
        </div>

        <div className="ndl-card p-5">
          <div className="mb-4">
            <h3 className="font-semibold text-text-primary text-sm">Cash Flow (30 days)</h3>
            <p className="text-xs text-text-secondary">Revenue vs Expenses</p>
          </div>
          {cashFlow.some((d) => d.inflow > 0 || d.outflow > 0) ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={cashFlow.slice(-14)}>
                <defs>
                  <linearGradient id="inGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#155E4B" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#155E4B" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="outGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#DC2626" stopOpacity={0.15} />
                    <stop offset="95%" stopColor="#DC2626" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v) =>
                    new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })
                  }
                  tick={{ fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis tickFormatter={(v) => fmt(v)} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => [fmt(Number(v)), ""]} />
                <Area type="monotone" dataKey="inflow" stroke="#155E4B" fill="url(#inGrad)" strokeWidth={2} name="Revenue" />
                <Area type="monotone" dataKey="outflow" stroke="#DC2626" fill="url(#outGrad)" strokeWidth={1.5} strokeDasharray="4 3" name="Expenses" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex flex-col items-center justify-center h-[200px] text-text-secondary">
              <TrendingUp size={32} className="mb-2 opacity-20" />
              <p className="text-sm">No cash flow data yet</p>
              <p className="text-xs opacity-60 mt-1">Record bills and expenses to see trends</p>
            </div>
          )}
        </div>
      </div>

      {/* Recent Expenses */}
      <div className="ndl-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h3 className="font-semibold text-text-primary text-sm">Recent Expenses</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-secondary">{expenseTotal} total</span>
            <button
              onClick={() => {
                setFormError(null);
                setShowAdd(true);
              }}
              className="ndl-btn-primary text-xs gap-1.5 px-3 py-1.5"
            >
              <Plus size={12} /> Add Expense
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-5 space-y-3 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 bg-gray-50 rounded-lg" />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-text-secondary">
            <DollarSign size={36} className="mb-2 opacity-20" />
            <p className="text-sm font-medium">No expenses recorded yet</p>
            <p className="text-xs mt-1 opacity-60">Add your first expense to track spending</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {expenses.map((exp) => (
              <div key={exp.id} className="px-5 py-3 flex items-center gap-4 hover:bg-background/60 transition-colors">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-text-primary truncate">{exp.description}</p>
                  <p className="text-xs text-text-secondary">
                    {exp.category?.name ?? "Uncategorised"} ·{" "}
                    {new Date(exp.expense_date).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                    {exp.vendor_name ? ` · ${exp.vendor_name}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-danger">−{fmt(exp.total_amount)}</p>
                  <p className="text-xs text-text-tertiary">
                    {PM_LABELS[exp.payment_method ?? ""] ?? exp.payment_method ?? "—"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateExpense}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Record Expense</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Description</label>
                <input
                  type="text"
                  required
                  placeholder="Electricity Bill / Kitchen Supplies"
                  className="ndl-input text-sm"
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ndl-label block mb-1 text-xs">Amount (₹)</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    className="ndl-input text-sm"
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">Tax (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="ndl-input text-sm"
                    value={expForm.tax_amount}
                    onChange={(e) => setExpForm({ ...expForm, tax_amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">Date</label>
                  <input
                    type="date"
                    required
                    className="ndl-input text-sm"
                    value={expForm.expense_date}
                    onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">Payment Mode</label>
                  <select
                    className="ndl-input text-sm"
                    value={expForm.payment_method}
                    onChange={(e) => setExpForm({ ...expForm, payment_method: e.target.value })}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="credit_card">Credit Card</option>
                    <option value="debit_card">Debit Card</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Category</label>
                <select
                  className="ndl-input text-sm"
                  value={expForm.category_id}
                  onChange={(e) => setExpForm({ ...expForm, category_id: e.target.value })}
                >
                  <option value="">Uncategorized (or type new below)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ndl-label block mb-1 text-xs">Or New Category</label>
                  <input
                    type="text"
                    placeholder="Utilities"
                    className="ndl-input text-sm"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">Vendor (optional)</label>
                  <input
                    type="text"
                    placeholder="Vendor name"
                    className="ndl-input text-sm"
                    value={expForm.vendor_name}
                    onChange={(e) => setExpForm({ ...expForm, vendor_name: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Record Expense"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
