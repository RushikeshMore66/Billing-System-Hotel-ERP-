"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  Bell,
  ChevronDown,
  Command,
  Building2,
  LogOut,
  AlertTriangle,
  Settings,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import {
  propertyApi,
  inventoryApi,
  type InventoryItem,
} from "@/services/api";

// ─── Live Clock ───────────────────────────────────────────────

function LiveClock() {
  const [time, setTime] = useState<string>("");
  const [date, setDate] = useState<string>("");

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTime(
        now.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      );
      setDate(
        now.toLocaleDateString("en-IN", {
          weekday: "short",
          day: "numeric",
          month: "short",
        })
      );
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="hidden sm:flex items-center gap-2 text-right">
      <div>
        <p className="text-sm font-semibold text-text-primary leading-none">
          {time}
        </p>
        <p className="text-xs text-text-secondary mt-0.5">{date}</p>
      </div>
    </div>
  );
}

const QUICK_ROUTES = [
  { label: "Dashboard", href: "/dashboard", keywords: "home overview kpi" },
  { label: "Billing & POS", href: "/billing", keywords: "invoice bill pos payment receipt" },
  { label: "New Bill", href: "/billing?new=1", keywords: "create bill order pos" },
  { label: "Night Brief", href: "/night-report", keywords: "night report eod owner digest summary brief" },
  { label: "Reservations", href: "/reservations", keywords: "booking guest checkin checkout" },
  { label: "Rooms", href: "/rooms", keywords: "room housekeeping occupancy" },
  { label: "Restaurant", href: "/restaurant", keywords: "table menu dining" },
  { label: "Menu & Rates", href: "/menu", keywords: "dish dishes price rate food menu item" },
  { label: "Inventory", href: "/inventory", keywords: "stock alert supplier" },
  { label: "Employees", href: "/employees", keywords: "staff user role" },
  { label: "Finance", href: "/finance", keywords: "expense revenue cashflow" },
  { label: "AI Insights", href: "/ai-insights", keywords: "insights analytics" },
  { label: "Settings & Backup", href: "/settings", keywords: "gst backup restore password tax" },
  { label: "Help & Status", href: "/help", keywords: "support health diagnostics" },
];

// ─── Topbar ───────────────────────────────────────────────────

interface TopbarProps {
  title?: string;
  onMenuToggle?: () => void;
}

export function Topbar({ title, onMenuToggle }: TopbarProps) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [propertyLabel, setPropertyLabel] = useState<string | null>(null); // null = loading
  const [alerts, setAlerts] = useState<InventoryItem[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [query, setQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    propertyApi
      .getProfile()
      .then((res) => {
        if (res.data?.hotel_name) {
          setPropertyLabel(
            res.data.city
              ? `${res.data.hotel_name} · ${res.data.city}`
              : res.data.hotel_name
          );
        } else {
          setPropertyLabel("My Property");
        }
      })
      .catch(() => setPropertyLabel("My Property"));

    inventoryApi
      .getLowStockAlerts(10)
      .then((res) => setAlerts(res.data ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifs(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredRoutes = QUICK_ROUTES.filter(
    (r) =>
      !query.trim() ||
      r.label.toLowerCase().includes(query.toLowerCase()) ||
      r.keywords.toLowerCase().includes(query.toLowerCase())
  ).slice(0, 6);

  const getInitials = (name: string) => {
    if (!name) return "U";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();
  };

  return (
    <header
      className="relative flex items-center justify-between gap-2 px-3 sm:px-6 bg-surface shrink-0"
      style={{
        height: "var(--topbar-height, 64px)",
        borderBottom: "1px solid var(--color-border)",
        zIndex: 20,
      }}
    >
      {/* Left — Mobile Menu Trigger + Page Title */}
      <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1 md:flex-initial">
        {onMenuToggle && (
          <button
            type="button"
            onClick={onMenuToggle}
            className="lg:hidden flex items-center justify-center w-10 h-10 -ml-1 rounded-lg text-text-secondary hover:text-text-primary hover:bg-background transition-colors shrink-0"
            aria-label="Open navigation menu"
            title="Menu"
          >
            <Menu size={20} />
          </button>
        )}
        {title && (
          <h1 className="text-base sm:text-lg font-semibold text-text-primary truncate">
            {title}
          </h1>
        )}
      </div>

      {/* Center — Quick Jump Search (Desktop / Tablet md+) */}
      <div className="hidden md:block flex-1 max-w-md mx-4 lg:mx-8 relative">
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setShowSearch(true)}
            onBlur={() => setTimeout(() => setShowSearch(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowSearch(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filteredRoutes.length > 0) {
                router.push(filteredRoutes[0].href);
                setQuery("");
                setShowSearch(false);
              }
            }}
            placeholder="Jump to Billing, Rooms, Night Brief…"
            className="w-full pl-10 pr-12 py-2 bg-background border border-border rounded-lg text-sm text-text-primary placeholder-text-secondary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all duration-200"
          />
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-0.5 pointer-events-none">
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium text-text-secondary bg-border/60 border border-border">
              <Command size={9} />K
            </kbd>
          </div>
        </div>
        {showSearch && filteredRoutes.length > 0 && (
          <div className="absolute left-0 right-0 mt-1.5 bg-surface border border-border rounded-xl shadow-lg py-1.5 z-50">
            {filteredRoutes.map((r) => (
              <button
                key={r.href}
                type="button"
                onMouseDown={() => {
                  router.push(r.href);
                  setQuery("");
                  setShowSearch(false);
                }}
                className="w-full text-left px-4 py-2 text-sm text-text-primary hover:bg-background flex items-center justify-between"
              >
                <span>{r.label}</span>
                <span className="text-[11px] text-text-secondary font-mono">{r.href}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Right — Actions */}
      <div className="flex items-center gap-1 sm:gap-3 shrink-0">
        {/* Mobile Quick-Jump Search Toggle */}
        <button
          type="button"
          onClick={() => setMobileSearchOpen((s) => !s)}
          className="md:hidden p-2 rounded-lg text-text-secondary hover:bg-background hover:text-text-primary transition-colors duration-150"
          aria-label="Quick jump search"
          title="Quick jump"
        >
          <Search size={18} />
        </button>

        {/* Active Property */}
        <div className="hidden lg:flex items-center gap-1.5 text-text-secondary text-xs max-w-[200px]">
          <Building2 size={15} className="text-primary shrink-0" />
          {propertyLabel === null ? (
            <span
              role="status"
              aria-label="Loading property name"
              className="inline-block h-3 w-28 rounded bg-border animate-pulse"
            />
          ) : (
            <span className="font-medium truncate" title={propertyLabel}>
              {propertyLabel}
            </span>
          )}
        </div>

        <div className="w-px h-5 bg-border mx-1 hidden lg:block" />

        {/* Live Clock */}
        <LiveClock />

        <div className="hidden sm:block w-px h-5 bg-border mx-1" />

        {/* Low Stock Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setShowNotifs((s) => !s)}
            className="relative p-2 rounded-lg text-text-secondary hover:bg-background hover:text-text-primary transition-colors duration-150"
            title="Alerts"
            aria-label="Alerts"
          >
            <Bell size={18} />
            {alerts.length > 0 && (
              <span
                className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full text-white font-semibold"
                style={{
                  width: 16,
                  height: 16,
                  fontSize: "9px",
                  background: "#DC2626",
                }}
              >
                {alerts.length}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="absolute right-0 mt-2 w-[min(18rem,calc(100vw-1.5rem))] bg-surface rounded-xl shadow-lg border border-border py-2 z-50">
              <div className="px-4 py-2 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">
                  System Alerts
                </span>
                <Link
                  href="/inventory"
                  onClick={() => setShowNotifs(false)}
                  className="text-[11px] text-primary hover:underline"
                >
                  View Inventory
                </Link>
              </div>
              {alerts.length === 0 ? (
                <p className="px-4 py-4 text-xs text-text-secondary text-center">
                  All stock levels look healthy.
                </p>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-border">
                  {alerts.map((item) => (
                    <Link
                      key={item.id}
                      href="/inventory"
                      onClick={() => setShowNotifs(false)}
                      className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-background"
                    >
                      <AlertTriangle size={14} className="text-warning shrink-0 mt-0.5" />
                      <div className="text-xs">
                        <p className="font-medium text-text-primary">{item.name}</p>
                        <p className="text-text-secondary">
                          {Number(item.current_stock)} {item.unit} left (min {Number(item.minimum_stock)})
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Profile */}
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setShowDropdown(!showDropdown)}
            className="flex items-center gap-1.5 sm:gap-2.5 pl-1.5 pr-1 sm:pl-3 sm:pr-2.5 py-1.5 rounded-lg hover:bg-background transition-colors duration-150 border border-transparent hover:border-border"
            aria-label="User menu"
          >
            <div
              className="flex items-center justify-center rounded-full font-semibold text-xs text-white shrink-0"
              style={{
                width: 30,
                height: 30,
                background: "linear-gradient(135deg, #49617A, #5d7a99)",
              }}
            >
              {getInitials(user?.full_name || "")}
            </div>
            <div className="hidden md:block text-left">
              <p className="text-sm font-medium text-text-primary leading-none">
                {user?.full_name || "User"}
              </p>
              <p className="text-[11px] text-text-secondary mt-0.5 capitalize">
                {user?.roles?.[0]?.replace("_", " ") || "Staff"}
              </p>
            </div>
            <ChevronDown size={14} className="text-text-secondary" />
          </button>

          {showDropdown && (
            <div className="absolute right-0 mt-2 w-48 bg-surface rounded-lg shadow-lg border border-border py-1 z-50">
              <div className="px-4 py-2 border-b border-border">
                <p className="text-sm font-medium text-text-primary truncate">{user?.full_name}</p>
                <p className="text-xs text-text-secondary truncate">{user?.email}</p>
              </div>
              <Link
                href="/settings"
                onClick={() => setShowDropdown(false)}
                className="w-full text-left px-4 py-2 text-sm text-text-primary hover:bg-background flex items-center gap-2"
              >
                <Settings size={15} />
                Settings &amp; Backup
              </Link>
              <button
                type="button"
                onClick={() => logout()}
                className="w-full text-left px-4 py-2 text-sm text-danger hover:bg-danger-50 flex items-center gap-2"
              >
                <LogOut size={16} />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Search Overlay Bar */}
      {mobileSearchOpen && (
        <div className="md:hidden absolute inset-x-0 top-0 z-40 bg-surface border-b border-border px-3 py-2.5 shadow-lg">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
              />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filteredRoutes.length > 0) {
                    router.push(filteredRoutes[0].href);
                    setQuery("");
                    setMobileSearchOpen(false);
                  } else if (e.key === "Escape") {
                    setMobileSearchOpen(false);
                  }
                }}
                placeholder="Jump to Billing, Rooms, Night Brief…"
                className="w-full pl-9 pr-3 py-2 bg-background border border-border rounded-lg text-sm text-text-primary placeholder-text-secondary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileSearchOpen(false);
                setQuery("");
              }}
              className="p-2 rounded-lg text-text-secondary hover:bg-background hover:text-text-primary shrink-0"
              aria-label="Close search"
            >
              <X size={18} />
            </button>
          </div>
          {filteredRoutes.length > 0 && (
            <div className="mt-2 bg-surface border border-border rounded-xl shadow-md py-1 max-h-64 overflow-y-auto">
              {filteredRoutes.map((r) => (
                <button
                  key={r.href}
                  type="button"
                  onClick={() => {
                    router.push(r.href);
                    setQuery("");
                    setMobileSearchOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 text-sm text-text-primary hover:bg-background flex items-center justify-between"
                >
                  <span className="font-medium">{r.label}</span>
                  <span className="text-[11px] text-text-secondary font-mono">{r.href}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
