"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  PanelLeftClose,
  PanelLeft,
  Loader2,
  X,
  LayoutDashboard,
  Receipt,
  BedDouble,
  Moon,
  Settings,
} from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { useAuth } from "@/providers/AuthProvider";

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
}

const MOBILE_BOTTOM_NAV = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Billing", href: "/billing", icon: Receipt },
  { label: "Rooms", href: "/rooms", icon: BedDouble },
  { label: "Night Brief", href: "/night-report", icon: Moon },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function AppShell({ children, pageTitle }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !user) {
      router.push("/login");
    }
  }, [user, isLoading, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [mobileOpen]);

  const isNavActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard" || pathname === "/";
    return pathname.startsWith(href);
  };

  if (isLoading || !user) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-background">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      {/* ── Desktop Sidebar (lg+) ── */}
      <div
        className="hidden lg:block shrink-0 transition-all duration-200 print:hidden"
        style={{ width: collapsed ? 64 : 256 }}
      >
        <Sidebar collapsed={collapsed} />
      </div>

      {/* ── Mobile Slide-Over Drawer (< lg) ── */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px] animate-fade-in"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-64 max-w-[82vw] bg-surface shadow-2xl animate-slide-in-left">
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg text-text-secondary hover:bg-background hover:text-text-primary transition-colors"
              aria-label="Close navigation menu"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* ── Main Content Area ── */}
      <div className="flex flex-col flex-1 overflow-hidden min-w-0">
        {/* ── Topbar ── */}
        <div className="flex items-center shrink-0 print:hidden">
          {/* Desktop Collapse toggle */}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex items-center justify-center w-14 h-[64px] shrink-0 text-text-secondary hover:text-text-primary hover:bg-background transition-colors duration-150 border-b border-r border-border"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <div className="flex-1 min-w-0 border-b border-border">
            <Topbar
              title={pageTitle}
              onMenuToggle={() => setMobileOpen(true)}
            />
          </div>
        </div>

        {/* ── Scrollable Page Content ── */}
        <main className="flex-1 overflow-y-auto pb-mobile-nav">
          {children}
        </main>
      </div>

      {/* ── Sticky Mobile Bottom Quick-Nav (< lg) ── */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur-md border-t border-border safe-bottom print:hidden"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {MOBILE_BOTTOM_NAV.map((item) => {
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl mx-0.5 my-1 text-[11px] font-medium transition-colors touch-manipulation ${active
                  ? "text-primary bg-primary-50/80 font-semibold"
                  : "text-text-secondary hover:text-text-primary"
                  }`}
              >
                <item.icon
                  size={19}
                  strokeWidth={active ? 2.4 : 1.9}
                  className={active ? "text-primary" : ""}
                />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default AppShell;
