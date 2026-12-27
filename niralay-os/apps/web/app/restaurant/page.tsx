"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { usePolling } from "@/hooks/usePolling";
import {
  UtensilsCrossed,
  Users,
  CheckCircle2,
  Plus,
  RefreshCw,
  AlertCircle,
  Search,
  X,
  Receipt,
} from "lucide-react";
import { restaurantApi, type RestaurantTable } from "@/services/api";

const statusConfig: Record<
  string,
  { label: string; bg: string; border: string; textColor: string }
> = {
  available: { label: "Available", bg: "#EDF7F3", border: "#A2DBCB", textColor: "#155E4B" },
  occupied: { label: "Occupied", bg: "#EEF1F5", border: "#ABB9CF", textColor: "#49617A" },
  reserved: { label: "Reserved", bg: "#F5F3FF", border: "#C4B5FD", textColor: "#7C3AED" },
  cleaning: { label: "Cleaning", bg: "#FEF2F2", border: "#FCA5A5", textColor: "#DC2626" },
  blocked: { label: "Blocked", bg: "#FEF9EC", border: "#F5E391", textColor: "#D97706" },
};

export default function RestaurantPage() {
  const router = useRouter();
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [statusSummary, setStatusSummary] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Add table modal
  const [showAddTable, setShowAddTable] = useState(false);
  const [tableForm, setTableForm] = useState({
    table_number: "",
    capacity: "4",
    section: "Main Hall",
    location_type: "indoor",
  });

  // Add menu item modal
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [menuForm, setMenuForm] = useState({
    item_code: "",
    name: "",
    price: "",
    menu_category_id: "",
    food_type: "veg",
  });
  const [newCatName, setNewCatName] = useState("");

  // Selected table modal
  const [selectedTable, setSelectedTable] = useState<RestaurantTable | null>(null);
  const [editTableStatus, setEditTableStatus] = useState("available");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchTables = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError(null);
    try {
      const [tablesResult, summaryResult, catsResult] = await Promise.all([
        restaurantApi.listTables({
          search: search || undefined,
          status: statusFilter !== "all" ? statusFilter : undefined,
          size: 200,
        }),
        restaurantApi.getTableStatusSummary(),
        restaurantApi.listMenuCategories().catch(() => ({ data: [] })),
      ]);
      setTables(tablesResult.items);
      setTotal(tablesResult.total);
      setStatusSummary(summaryResult.data);
      setCategories(catsResult.data ?? []);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Failed to load tables");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => fetchTables(), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchTables, search]);

  usePolling(() => fetchTables(true), 8000);

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await restaurantApi.createTable({
        table_number: tableForm.table_number.trim(),
        capacity: Number(tableForm.capacity) || 4,
        section: tableForm.section.trim() || undefined,
        location_type: tableForm.location_type,
      });
      setShowAddTable(false);
      setTableForm({ table_number: "", capacity: "4", section: "Main Hall", location_type: "indoor" });
      await fetchTables();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create table");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      let catId = menuForm.menu_category_id ? Number(menuForm.menu_category_id) : undefined;
      if (newCatName.trim()) {
        const catRes = await restaurantApi.createMenuCategory({ name: newCatName.trim() });
        catId = catRes.data.id;
      }
      await restaurantApi.createMenuItem({
        item_code:
          menuForm.item_code.trim() ||
          `ITEM-${Date.now().toString().slice(-5)}`,
        name: menuForm.name.trim(),
        price: Number(menuForm.price) || 0,
        menu_category_id: catId,
        food_type: menuForm.food_type,
        is_available: true,
      });
      setShowAddMenu(false);
      setMenuForm({ item_code: "", name: "", price: "", menu_category_id: "", food_type: "veg" });
      setNewCatName("");
      await fetchTables();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to add menu item");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable) return;
    setSaving(true);
    try {
      await restaurantApi.updateTable(selectedTable.id, { status: editTableStatus });
      setSelectedTable(null);
      await fetchTables();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update table");
    } finally {
      setSaving(false);
    }
  };

  const occupied = statusSummary["occupied"] ?? 0;
  const available = statusSummary["available"] ?? 0;
  const totalCount = Object.values(statusSummary).reduce((a, b) => a + b, 0);

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="ndl-page-title">Restaurant</h1>
          <p className="text-text-secondary text-sm mt-1">
            Table floor plan, menu items, and quick table billing
            {totalCount > 0 && (
              <span className="ml-2 text-text-tertiary">({totalCount} tables)</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fetchTables()}
            className="ndl-btn-secondary gap-2"
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={() => {
              setFormError(null);
              setShowAddMenu(true);
            }}
            className="ndl-btn-secondary gap-2 text-xs"
          >
            <Plus size={14} /> Add Menu Item
          </button>
          <button
            onClick={() => {
              setFormError(null);
              setShowAddTable(true);
            }}
            className="ndl-btn-secondary gap-2 text-xs"
          >
            <Plus size={14} /> Add Table
          </button>
          <button
            onClick={() => router.push("/billing?new=1")}
            className="ndl-btn-primary gap-2"
          >
            <Receipt size={16} /> New Order / Bill
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700">
          <AlertCircle size={16} />
          <span className="text-sm font-medium">{error}</span>
          <button onClick={() => fetchTables()} className="ml-auto text-xs underline">
            Retry
          </button>
        </div>
      )}

      {totalCount > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            {
              label: "Tables Occupied",
              value: `${occupied}/${totalCount}`,
              icon: UtensilsCrossed,
              color: "#155E4B",
            },
            {
              label: "Available",
              value: available,
              icon: CheckCircle2,
              color: "#16A34A",
            },
            ...Object.entries(statusSummary)
              .filter(([s]) => !["occupied", "available"].includes(s))
              .map(([s, c]) => ({
                label: statusConfig[s]?.label ?? s,
                value: c,
                icon: UtensilsCrossed,
                color: statusConfig[s]?.textColor ?? "#9CA3AF",
              })),
          ]
            .slice(0, 4)
            .map((s) => (
              <div key={s.label} className="ndl-card p-4 flex items-center gap-3">
                <div
                  className="flex items-center justify-center rounded-xl"
                  style={{ width: 40, height: 40, background: `${s.color}18` }}
                >
                  <s.icon size={18} style={{ color: s.color }} />
                </div>
                <div>
                  <p className="text-xl font-bold text-text-primary">{s.value}</p>
                  <p className="text-xs text-text-secondary">{s.label}</p>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
          />
          <input
            id="restaurant-search"
            type="text"
            placeholder="Search tables…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {["all", "available", "occupied", "reserved", "cleaning", "blocked"].map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all capitalize ${
                statusFilter === s
                  ? "bg-primary text-white"
                  : "bg-surface border border-border text-text-secondary hover:bg-background"
              }`}
            >
              {s}
              {s !== "all" && (statusSummary[s] ?? 0) > 0 && (
                <span className="ml-1 opacity-70">({statusSummary[s]})</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Table Grid */}
      {loading && tables.length === 0 ? (
        <div className="ndl-card p-5">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="rounded-xl p-4 border-2 border-gray-200 bg-gray-50 animate-pulse h-24" />
            ))}
          </div>
        </div>
      ) : tables.length > 0 ? (
        <div className="ndl-card p-5">
          <h2 className="ndl-section-title mb-4">
            Floor Plan
            {total > tables.length && (
              <span className="ml-2 text-xs font-normal text-text-secondary">
                (showing {tables.length} of {total})
              </span>
            )}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {tables.map((table) => {
              const cfg = statusConfig[table.status] ?? {
                label: table.status,
                bg: "#F5F5F5",
                border: "#E5E7EB",
                textColor: "#6B7280",
              };
              return (
                <div
                  key={table.uuid}
                  onClick={() => {
                    setSelectedTable(table);
                    setEditTableStatus(table.status);
                    setFormError(null);
                  }}
                  className="rounded-xl p-4 border-2 cursor-pointer hover:shadow-md transition-all duration-150"
                  style={{ background: cfg.bg, borderColor: cfg.border }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-base text-text-primary">
                      {table.table_number}
                    </span>
                    <div className="flex items-center gap-1">
                      <Users size={12} className="text-text-secondary" />
                      <span className="text-xs text-text-secondary">{table.capacity}</span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold" style={{ color: cfg.textColor }}>
                    {cfg.label}
                  </span>
                  {table.section && (
                    <p className="text-[11px] text-text-secondary mt-1 truncate">
                      {table.section}
                    </p>
                  )}
                  <p className="text-[10px] text-text-tertiary mt-1 capitalize">
                    {table.location_type}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="ndl-card flex flex-col items-center justify-center py-16 text-text-secondary">
          <UtensilsCrossed size={40} className="mb-3 opacity-20" />
          <p className="text-sm font-medium">No tables found</p>
          <p className="text-xs mt-1 opacity-60">
            Click &quot;Add Table&quot; above to set up your restaurant floor plan
          </p>
        </div>
      )}

      {/* Add Table Modal */}
      {showAddTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateTable}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Add Restaurant Table</h2>
              <button type="button" onClick={() => setShowAddTable(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Table Number</label>
                <input
                  type="text"
                  required
                  placeholder="T-01"
                  className="ndl-input text-sm"
                  value={tableForm.table_number}
                  onChange={(e) => setTableForm({ ...tableForm, table_number: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Seats</label>
                <input
                  type="number"
                  min="1"
                  required
                  className="ndl-input text-sm"
                  value={tableForm.capacity}
                  onChange={(e) => setTableForm({ ...tableForm, capacity: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Section</label>
                <input
                  type="text"
                  className="ndl-input text-sm"
                  value={tableForm.section}
                  onChange={(e) => setTableForm({ ...tableForm, section: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Location</label>
                <select
                  className="ndl-input text-sm"
                  value={tableForm.location_type}
                  onChange={(e) => setTableForm({ ...tableForm, location_type: e.target.value })}
                >
                  <option value="indoor">Indoor</option>
                  <option value="outdoor">Outdoor</option>
                  <option value="rooftop">Rooftop</option>
                  <option value="poolside">Poolside</option>
                  <option value="private">Private</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddTable(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Create Table"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Menu Item Modal */}
      {showAddMenu && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateMenuItem}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Add Menu Item</h2>
              <button type="button" onClick={() => setShowAddMenu(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Dish / Item Name</label>
                <input
                  type="text"
                  required
                  placeholder="Paneer Butter Masala"
                  className="ndl-input text-sm"
                  value={menuForm.name}
                  onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ndl-label block mb-1 text-xs">Price (₹)</label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    placeholder="320"
                    className="ndl-input text-sm"
                    value={menuForm.price}
                    onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">Type</label>
                  <select
                    className="ndl-input text-sm"
                    value={menuForm.food_type}
                    onChange={(e) => setMenuForm({ ...menuForm, food_type: e.target.value })}
                  >
                    <option value="veg">Veg</option>
                    <option value="non_veg">Non-Veg</option>
                    <option value="vegan">Vegan</option>
                    <option value="egg">Egg</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Category</label>
                <select
                  className="ndl-input text-sm"
                  value={menuForm.menu_category_id}
                  onChange={(e) => setMenuForm({ ...menuForm, menu_category_id: e.target.value })}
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
                <label className="ndl-label block mb-1 text-xs">Or New Category Name</label>
                <input
                  type="text"
                  placeholder="e.g. Main Course"
                  className="ndl-input text-sm"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddMenu(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Save Menu Item"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Table Action Modal */}
      {selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleUpdateTable}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-sm p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">
                Table {selectedTable.table_number}
              </h2>
              <button type="button" onClick={() => setSelectedTable(null)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                router.push(`/billing?table=${encodeURIComponent(selectedTable.table_number)}`)
              }
              className="ndl-btn-primary w-full text-xs py-2.5"
            >
              <Receipt size={14} /> Create Bill for Table {selectedTable.table_number}
            </button>
            <div>
              <label className="ndl-label block mb-1 text-xs">Update Table Status</label>
              <select
                className="ndl-input text-sm"
                value={editTableStatus}
                onChange={(e) => setEditTableStatus(e.target.value)}
              >
                <option value="available">Available</option>
                <option value="occupied">Occupied</option>
                <option value="reserved">Reserved</option>
                <option value="cleaning">Cleaning</option>
                <option value="blocked">Blocked</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedTable(null)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-secondary text-xs">
                {saving ? "Saving..." : "Update Status"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
