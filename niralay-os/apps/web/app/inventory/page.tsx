"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Package,
  AlertTriangle,
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  X,
  ArrowUpDown,
} from "lucide-react";
import {
  inventoryApi,
  type InventoryItem,
  type InventoryCategory,
} from "@/services/api";

const statusConfig: Record<string, { label: string; className: string }> = {
  critical: { label: "Critical", className: "ndl-badge-danger" },
  low: { label: "Low", className: "ndl-badge-warning" },
  ok: { label: "In Stock", className: "ndl-badge-success" },
};

export default function InventoryPage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<number | null>(null);
  const [stockFilter, setStockFilter] = useState<string | null>(null);

  // Add item modal
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newItem, setNewItem] = useState({
    sku: "",
    name: "",
    category_id: "",
    unit: "kg",
    current_stock: "0",
    minimum_stock: "5",
    supplier_name: "",
  });
  const [newCatName, setNewCatName] = useState("");

  // Stock movement modal
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState("stock_in");
  const [moveQty, setMoveQty] = useState("1");
  const [moveNotes, setMoveNotes] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemsRes, catsRes] = await Promise.all([
        inventoryApi.listItems({
          search: search || undefined,
          category_id: catFilter ?? undefined,
          stock_level: stockFilter ?? undefined,
          page,
          size: 20,
        }),
        inventoryApi.listCategories(),
      ]);
      setItems(itemsRes.items);
      setTotal(itemsRes.total);
      setCategories(catsRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load inventory");
    } finally {
      setLoading(false);
    }
  }, [search, catFilter, stockFilter, page]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      let catId = newItem.category_id ? Number(newItem.category_id) : undefined;
      if (newCatName.trim()) {
        const catRes = await inventoryApi.createCategory({ name: newCatName.trim() });
        catId = catRes.data.id;
      }
      await inventoryApi.createItem({
        sku: newItem.sku.trim() || `SKU-${Date.now().toString().slice(-5)}`,
        name: newItem.name.trim(),
        category_id: catId,
        unit: newItem.unit,
        current_stock: Number(newItem.current_stock) || 0,
        minimum_stock: Number(newItem.minimum_stock) || 0,
        supplier_name: newItem.supplier_name.trim() || undefined,
      });
      setShowAdd(false);
      setNewItem({
        sku: "",
        name: "",
        category_id: "",
        unit: "kg",
        current_stock: "0",
        minimum_stock: "5",
        supplier_name: "",
      });
      setNewCatName("");
      await fetchData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create item");
    } finally {
      setSaving(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    setSaving(true);
    setFormError(null);
    try {
      await inventoryApi.recordMovement(selectedItem.id, {
        movement_type: moveType,
        quantity: Number(moveQty) || 0,
        notes: moveNotes.trim() || undefined,
      });
      setSelectedItem(null);
      setMoveQty("1");
      setMoveNotes("");
      await fetchData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to record stock movement");
    } finally {
      setSaving(false);
    }
  };

  const alertCount = items.filter((i) => i.stock_level !== "ok").length;
  const criticalCount = items.filter((i) => i.stock_level === "critical").length;

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="ndl-page-title">Inventory</h1>
          <p className="text-text-secondary text-sm mt-1">
            Stock management and procurement alerts · {total} items
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchData} className="ndl-btn-secondary gap-2" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={() => {
              setFormError(null);
              setShowAdd(true);
            }}
            className="ndl-btn-primary text-sm gap-2"
          >
            <Plus size={15} /> Add Item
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

      {!loading && alertCount > 0 && (
        <div
          className="flex items-center gap-3 p-4 rounded-xl border"
          style={{ background: "#FEF2F2", borderColor: "#FCA5A5" }}
        >
          <AlertTriangle size={18} className="text-danger shrink-0" />
          <p className="text-sm font-medium text-danger">
            <span className="font-bold">
              {criticalCount > 0 ? `${criticalCount} critical · ` : ""}
              {alertCount} items
            </span>{" "}
            require immediate attention — stock levels are below minimum threshold.
          </p>
          <button
            onClick={() => setStockFilter("critical")}
            className="ml-auto text-sm font-semibold text-danger hover:underline"
          >
            View Critical
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
          <input
            type="text"
            placeholder="Search items or SKU..."
            className="ndl-input pl-9 w-full"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className="ndl-input w-auto"
          value={catFilter ?? ""}
          onChange={(e) => {
            setCatFilter(e.target.value ? Number(e.target.value) : null);
            setPage(1);
          }}
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          className="ndl-input w-auto"
          value={stockFilter ?? ""}
          onChange={(e) => {
            setStockFilter(e.target.value || null);
            setPage(1);
          }}
        >
          <option value="">All Stock Levels</option>
          <option value="critical">Critical</option>
          <option value="low">Low</option>
          <option value="ok">In Stock</option>
        </select>
      </div>

      {/* Table */}
      <div className="ndl-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-background/70">
                <th className="text-left px-5 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Item</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">SKU</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Category</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Current</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Min</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Supplier</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-text-secondary uppercase tracking-wider">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    {Array.from({ length: 8 }).map((_, j) => (
                      <td key={j} className="px-4 py-4">
                        <div className="h-4 bg-gray-100 rounded w-20" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center">
                    <div className="flex flex-col items-center gap-3 text-text-secondary">
                      <Package size={40} className="opacity-20" />
                      <p className="font-semibold text-sm">No inventory items found</p>
                      <p className="text-xs opacity-60">
                        {search || catFilter || stockFilter
                          ? "Try adjusting your filters"
                          : "Add your first inventory item to get started"}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const cfg = statusConfig[item.stock_level] ?? statusConfig.ok;
                  const pct =
                    item.minimum_stock > 0
                      ? Math.min(100, (item.current_stock / item.minimum_stock) * 100)
                      : 100;

                  return (
                    <tr
                      key={item.id}
                      onClick={() => {
                        setSelectedItem(item);
                        setFormError(null);
                      }}
                      className="hover:bg-background/60 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10">
                            <Package size={14} className="text-primary" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-text-primary">{item.name}</p>
                            <p className="text-xs text-text-secondary">{item.unit}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-xs font-mono text-text-secondary">{item.sku}</span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-sm text-text-secondary">{item.category?.name ?? "—"}</span>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div>
                          <p
                            className="text-sm font-bold"
                            style={{
                              color:
                                item.stock_level === "critical"
                                  ? "#DC2626"
                                  : item.stock_level === "low"
                                  ? "#D97706"
                                  : "#155E4B",
                            }}
                          >
                            {Number(item.current_stock).toFixed(1)}
                          </p>
                          <div className="mt-1 h-1 rounded-full bg-gray-200 w-16 ml-auto overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, pct)}%`,
                                background:
                                  item.stock_level === "critical"
                                    ? "#DC2626"
                                    : item.stock_level === "low"
                                    ? "#F59E0B"
                                    : "#16A34A",
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <span className="text-sm text-text-secondary">
                          {Number(item.minimum_stock).toFixed(1)}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <span className={`ndl-badge ${cfg.className}`}>{cfg.label}</span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-xs text-text-secondary">{item.supplier_name ?? "—"}</span>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedItem(item);
                            setFormError(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          <ArrowUpDown size={12} /> Adjust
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
          <div className="px-5 py-3 border-t border-border flex items-center justify-between">
            <p className="text-xs text-text-secondary">
              Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total} items
            </p>
            <div className="flex items-center gap-2">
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

      {/* Add Item Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateItem}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Add Inventory Item</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="ndl-label block mb-1 text-xs">Item Name</label>
                <input
                  type="text"
                  required
                  placeholder="Basmati Rice"
                  className="ndl-input text-sm"
                  value={newItem.name}
                  onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">SKU (auto if empty)</label>
                <input
                  type="text"
                  placeholder="RICE-001"
                  className="ndl-input text-sm"
                  value={newItem.sku}
                  onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Unit</label>
                <select
                  className="ndl-input text-sm"
                  value={newItem.unit}
                  onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}
                >
                  <option value="kg">kg</option>
                  <option value="liter">liter</option>
                  <option value="piece">piece</option>
                  <option value="bottle">bottle</option>
                  <option value="pack">pack</option>
                  <option value="box">box</option>
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Opening Stock</label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  className="ndl-input text-sm"
                  value={newItem.current_stock}
                  onChange={(e) => setNewItem({ ...newItem, current_stock: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Minimum Alert Level</label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  className="ndl-input text-sm"
                  value={newItem.minimum_stock}
                  onChange={(e) => setNewItem({ ...newItem, minimum_stock: e.target.value })}
                />
              </div>
              <div className="col-span-2">
                <label className="ndl-label block mb-1 text-xs">Category</label>
                <select
                  className="ndl-input text-sm"
                  value={newItem.category_id}
                  onChange={(e) => setNewItem({ ...newItem, category_id: e.target.value })}
                >
                  <option value="">Uncategorized (or type new below)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Or New Category</label>
                <input
                  type="text"
                  placeholder="Kitchen Dry"
                  className="ndl-input text-sm"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Supplier</label>
                <input
                  type="text"
                  placeholder="Supplier name"
                  className="ndl-input text-sm"
                  value={newItem.supplier_name}
                  onChange={(e) => setNewItem({ ...newItem, supplier_name: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Add Item"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Movement Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleRecordMovement}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-sm p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-text-primary">{selectedItem.name}</h2>
                <p className="text-xs text-text-secondary">
                  Current stock: {Number(selectedItem.current_stock)} {selectedItem.unit}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedItem(null)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Movement Type</label>
                <select
                  className="ndl-input text-sm"
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value)}
                >
                  <option value="stock_in">Stock In (Restock)</option>
                  <option value="stock_out">Stock Out (Used / Consumed)</option>
                  <option value="wastage">Wastage / Spoiled</option>
                  <option value="adjustment">Adjustment</option>
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Quantity ({selectedItem.unit})</label>
                <input
                  type="number"
                  required
                  min="0.1"
                  step="0.1"
                  className="ndl-input text-sm"
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Notes (optional)</label>
                <input
                  type="text"
                  placeholder="Purchase bill # or reason"
                  className="ndl-input text-sm"
                  value={moveNotes}
                  onChange={(e) => setMoveNotes(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedItem(null)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Record Movement"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
