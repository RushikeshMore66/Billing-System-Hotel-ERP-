"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, Trash2, RefreshCw, Check } from "lucide-react";
import { usePolling } from "@/hooks/usePolling";
import { restaurantApi, type MenuItem } from "@/services/api";

type Category = { id: number; name: string };

const FOOD_TYPES = [
  { value: "veg", label: "Veg" },
  { value: "non_veg", label: "Non-Veg" },
  { value: "egg", label: "Egg" },
  { value: "vegan", label: "Vegan" },
  { value: "jain", label: "Jain" },
];

const newCode = () => `D${Date.now().toString(36).toUpperCase()}`;

export default function MenuRatesPage() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("all");

  // Price edits typed but not yet saved, keyed by item id. Polling never overwrites these.
  const [priceDraft, setPriceDraft] = useState<Record<number, string>>({});

  const [form, setForm] = useState({ name: "", price: "", category: "", food_type: "veg" });
  const [newCat, setNewCat] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [itemsRes, catsRes] = await Promise.all([
        restaurantApi.listMenuItems({ size: 500 }),
        restaurantApi.listMenuCategories().catch(() => ({ data: [] as Category[] })),
      ]);
      setItems(itemsRes.items ?? []);
      setCategories((catsRes.data ?? []) as Category[]);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Failed to load menu");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  usePolling(() => load(true), 8000);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((m) => (m === msg ? null : m)), 3000);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(form.price);
    if (!form.name.trim() || !(price > 0)) {
      setError("Enter a dish name and a rate above 0.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let catId = form.category ? Number(form.category) : undefined;
      if (newCat.trim()) {
        const created = await restaurantApi.createMenuCategory({ name: newCat.trim() });
        catId = created.data?.id;
      }
      await restaurantApi.createMenuItem({
        item_code: newCode(),
        name: form.name.trim(),
        price,
        menu_category_id: catId,
        food_type: form.food_type,
      });
      setForm({ ...form, name: "", price: "" });
      setNewCat("");
      flash(`Added ${form.name.trim()}`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add dish");
    } finally {
      setSaving(false);
    }
  };

  const savePrice = async (item: MenuItem) => {
    const draft = priceDraft[item.id];
    if (draft === undefined) return;
    const price = Number(draft);
    const clear = () =>
      setPriceDraft((d) => {
        const { [item.id]: _removed, ...rest } = d;
        return rest;
      });
    if (!(price > 0) || price === Number(item.price)) {
      clear();
      return;
    }
    try {
      await restaurantApi.updateMenuItem(item.id, { price });
      clear();
      flash(`${item.name} rate updated to ₹${price}`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update rate");
    }
  };

  const toggleAvailable = async (item: MenuItem) => {
    try {
      await restaurantApi.updateMenuItem(item.id, { is_available: !item.is_available });
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update dish");
    }
  };

  const remove = async (item: MenuItem) => {
    if (!window.confirm(`Delete "${item.name}" from the menu?`)) return;
    try {
      await restaurantApi.deleteMenuItem(item.id);
      flash(`Deleted ${item.name}`);
      await load(true);
    } catch (err) {
      setError(
        err instanceof Error && /permission/i.test(err.message)
          ? "Only owner, admin or manager can delete dishes. You can mark it unavailable instead."
          : err instanceof Error
            ? err.message
            : "Failed to delete dish"
      );
    }
  };

  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const visible = items.filter((i) => {
    const q = search.trim().toLowerCase();
    const okSearch = !q || i.name.toLowerCase().includes(q) || i.item_code.toLowerCase().includes(q);
    const okCat = catFilter === "all" || String(i.menu_category_id ?? "") === catFilter;
    return okSearch && okCat;
  });

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="ndl-page-title">Menu &amp; Rates</h1>
          <p className="text-text-secondary text-sm mt-1">
            Add dishes and set rates here. Billing picks them up automatically, on every device.
            <span className="ml-2 text-text-tertiary">({items.length} dishes)</span>
          </p>
        </div>
        <button onClick={() => load()} className="ndl-btn-secondary gap-2" title="Refresh" disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs flex items-center">
          {error}
          <button className="ml-auto underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-green-50 text-green-700 text-xs flex items-center gap-2">
          <Check size={14} /> {notice}
        </div>
      )}

      <form
        onSubmit={handleAdd}
        className="bg-surface rounded-2xl border border-border p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1.2fr_1fr_1.2fr_auto] items-end"
      >
        <div>
          <label className="ndl-label block mb-1 text-xs">Dish name</label>
          <input
            className="ndl-input text-sm"
            placeholder="Paneer Butter Masala"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div>
          <label className="ndl-label block mb-1 text-xs">Rate (₹)</label>
          <input
            className="ndl-input text-sm"
            type="number"
            min="0"
            step="0.01"
            placeholder="320"
            value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })}
          />
        </div>
        <div>
          <label className="ndl-label block mb-1 text-xs">Category</label>
          <select
            className="ndl-input text-sm"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
          >
            <option value="">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="ndl-label block mb-1 text-xs">Type</label>
          <select
            className="ndl-input text-sm"
            value={form.food_type}
            onChange={(e) => setForm({ ...form, food_type: e.target.value })}
          >
            {FOOD_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="ndl-label block mb-1 text-xs">Or new category</label>
          <input
            className="ndl-input text-sm"
            placeholder="e.g. Main Course"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
          />
        </div>
        <button type="submit" disabled={saving} className="ndl-btn-primary gap-2 text-sm">
          <Plus size={14} /> {saving ? "Adding..." : "Add dish"}
        </button>
      </form>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
          <input
            className="ndl-input text-sm pl-9"
            placeholder="Search dishes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="ndl-input text-sm w-auto" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-surface rounded-2xl border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-text-secondary border-b border-border">
              <th className="p-3">Dish</th>
              <th className="p-3">Category</th>
              <th className="p-3">Type</th>
              <th className="p-3 w-36">Rate (₹)</th>
              <th className="p-3">Available</th>
              <th className="p-3 w-12" />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-text-tertiary">
                  {loading ? "Loading..." : items.length === 0 ? "No dishes yet. Add your first dish above." : "No dishes match."}
                </td>
              </tr>
            )}
            {visible.map((item) => (
              <tr key={item.id} className="border-b border-border last:border-0">
                <td className="p-3 font-medium text-text-primary">
                  {item.name}
                  <span className="ml-2 text-[10px] text-text-tertiary">{item.item_code}</span>
                </td>
                <td className="p-3 text-text-secondary">
                  {(item.menu_category_id && catName.get(item.menu_category_id)) || "—"}
                </td>
                <td className="p-3 text-text-secondary">
                  {FOOD_TYPES.find((t) => t.value === item.food_type)?.label ?? item.food_type}
                </td>
                <td className="p-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="ndl-input text-sm w-28"
                    value={priceDraft[item.id] ?? String(Number(item.price))}
                    onChange={(e) => setPriceDraft((d) => ({ ...d, [item.id]: e.target.value }))}
                    onBlur={() => savePrice(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                  />
                </td>
                <td className="p-3">
                  <input
                    type="checkbox"
                    checked={item.is_available}
                    onChange={() => toggleAvailable(item)}
                    aria-label={`${item.name} available`}
                  />
                </td>
                <td className="p-3">
                  <button
                    onClick={() => remove(item)}
                    className="p-1.5 text-text-tertiary hover:text-red-600"
                    title="Delete dish"
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
