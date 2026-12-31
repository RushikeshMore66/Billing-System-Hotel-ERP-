"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Users,
  Plus,
  Search,
  Phone,
  Mail,
  Clock,
  CheckCircle2,
  UserX,
  RefreshCw,
  AlertCircle,
  X,
  Shield,
  Eye,
  EyeOff,
  KeyRound,
  Copy,
  Check,
} from "lucide-react";
import {
  usersApi,
  rolesApi,
  type StaffUser,
  type StaffRole,
} from "@/services/api";
import { useAuth } from "@/providers/AuthProvider";

const statusConfig: Record<
  string,
  { label: string; className: string; icon: React.ElementType }
> = {
  active: { label: "Active", className: "ndl-badge-success", icon: CheckCircle2 },
  inactive: { label: "Inactive", className: "ndl-badge-secondary", icon: Clock },
  suspended: { label: "Suspended", className: "ndl-badge-danger", icon: UserX },
};

const deptColors: Record<string, string> = {
  Restaurant: "#155E4B",
  "Front Desk": "#49617A",
  Kitchen: "#D4AF37",
  Housekeeping: "#7C3AED",
  Finance: "#0EA5E9",
  Management: "#155E4B",
};

/** Same rules as the API. Returns the problem, or null when the password is fine. */
function passwordProblem(password: string): string | null {
  const missing = [
    password.length < 12 && "at least 12 characters",
    !/[A-Z]/.test(password) && "an uppercase letter",
    !/[a-z]/.test(password) && "a lowercase letter",
    !/\d/.test(password) && "a digit",
    !/[^a-zA-Z0-9]/.test(password) && "a symbol",
  ].filter(Boolean);
  return missing.length ? `Password needs ${missing.join(", ")}.` : null;
}

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return pool[buf[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 14) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j =
      typeof crypto !== "undefined" && crypto.getRandomValues
        ? (() => {
          const buf = new Uint32Array(1);
          crypto.getRandomValues(buf);
          return buf[0] % (i + 1);
        })()
        : Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export default function EmployeesPage() {
  const { user: currentUser } = useAuth();
  const isOwner = Boolean(
    currentUser?.is_superuser || currentUser?.roles?.includes("super_admin")
  );
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [roles, setRoles] = useState<StaffRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");

  // Create modal
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    username: "",
    email: "",
    phone: "",
    department: "Front Desk",
    designation: "Staff",
    password: "",
    role_id: "",
  });

  // Edit modal
  const [editing, setEditing] = useState<StaffUser | null>(null);
  const [editStatus, setEditStatus] = useState("active");
  const [editRoleId, setEditRoleId] = useState("");
  const [editDept, setEditDept] = useState("");
  const [editDesig, setEditDesig] = useState("");
  const [editNewPassword, setEditNewPassword] = useState("");
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [sharedCreds, setSharedCreds] = useState<{
    fullName: string;
    email: string;
    roleName: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const fetchStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, rolesRes] = await Promise.all([
        usersApi.list({ search: search || undefined, size: 100 }),
        rolesApi.list().catch(() => ({ items: [] })),
      ]);
      setUsers(usersRes.items ?? []);
      setRoles(rolesRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff");
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = setTimeout(fetchStaff, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [fetchStaff, search]);

  const depts = [
    "all",
    ...Array.from(new Set(users.map((u) => u.department).filter(Boolean) as string[])),
  ];

  const filtered = users.filter((u) => {
    if (deptFilter !== "all" && u.department !== deptFilter) return false;
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(form.password);
    if (problem) {
      setFormError(problem);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const createdEmail = form.email.trim();
      const createdName = form.full_name.trim();
      const createdPassword = form.password;
      const roleName =
        roles.find((r) => String(r.id) === form.role_id)?.name ?? "Unassigned";

      await usersApi.create({
        full_name: createdName,
        username: form.username.trim(),
        email: createdEmail,
        phone: form.phone.trim() || undefined,
        department: form.department.trim() || undefined,
        designation: form.designation.trim() || undefined,
        password: createdPassword,
        role_ids: form.role_id ? [Number(form.role_id)] : [],
      });
      setSharedCreds({
        fullName: createdName,
        email: createdEmail,
        roleName,
        password: createdPassword,
      });
      setCopiedCreds(false);
      setShowAddPassword(false);
      setShowAdd(false);
      setForm({
        full_name: "",
        username: "",
        email: "",
        phone: "",
        department: "Front Desk",
        designation: "Staff",
        password: "",
        role_id: "",
      });
      await fetchStaff();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create staff member");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (u: StaffUser) => {
    setEditing(u);
    setEditStatus(u.status);
    setEditDept(u.department ?? "");
    setEditDesig(u.designation ?? "");
    setEditRoleId(u.roles?.[0]?.id ? String(u.roles[0].id) : "");
    setEditNewPassword("");
    setShowEditPassword(false);
    setFormError(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    // Check before saving anything, so a bad password doesn't half-apply the edit.
    const problem = editNewPassword.trim() ? passwordProblem(editNewPassword.trim()) : null;
    if (problem) {
      setFormError(problem);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await usersApi.update(editing.id, {
        status: editStatus,
        department: editDept || undefined,
        designation: editDesig || undefined,
        role_ids: editRoleId ? [Number(editRoleId)] : undefined,
      });
      const trimmedNewPassword = editNewPassword.trim();
      if (trimmedNewPassword) {
        await usersApi.resetPassword(editing.id, trimmedNewPassword);
        const roleName =
          roles.find((r) => String(r.id) === editRoleId)?.name ??
          editing.roles?.[0]?.name ??
          "Unassigned";
        setSharedCreds({
          fullName: editing.full_name,
          email: editing.email,
          roleName,
          password: trimmedNewPassword,
        });
        setCopiedCreds(false);
      }
      setEditing(null);
      setEditNewPassword("");
      await fetchStaff();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update staff");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!sharedCreds) return;
    const text = [
      "Niralay Billing Staff Login",
      `Name: ${sharedCreds.fullName}`,
      `Role: ${sharedCreds.roleName}`,
      `Email: ${sharedCreds.email}`,
      `Password: ${sharedCreds.password}`,
    ].join("\n");
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedCreds(true);
        return;
      }
    } catch {
      // fallback below
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    setCopiedCreds(true);
  };

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase() || "U";

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="ndl-page-title">Staff &amp; Employees</h1>
          <p className="text-text-secondary text-sm mt-1">
            Manage staff accounts, roles, and access permissions
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchStaff} className="ndl-btn-secondary gap-2" disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          {isOwner && (
            <button
              onClick={() => {
                setFormError(null);
                setShowAdd(true);
              }}
              className="ndl-btn-primary gap-2"
            >
              <Plus size={16} /> Add Staff
            </button>
          )}
        </div>
      </div>

      {!isOwner && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          <Shield size={15} className="shrink-0" />
          <span>
            Read-only view. Only the <strong>Owner</strong> account can create staff accounts, assign roles, or reset passwords.
          </span>
        </div>
      )}

      {sharedCreds && (
        <div className="ndl-card p-4 border-primary/30 bg-primary-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2 font-semibold text-primary">
              <KeyRound size={15} />
              <span>Login Details Ready for {sharedCreds.fullName}</span>
            </div>
            <p className="text-text-primary">
              <span className="font-medium">Role:</span> {sharedCreds.roleName} ·{" "}
              <span className="font-medium">Email:</span> {sharedCreds.email} ·{" "}
              <span className="font-medium">Password:</span>{" "}
              <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-border">
                {sharedCreds.password}
              </code>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="ndl-btn-primary text-xs px-3 py-1.5 gap-1.5"
            >
              {copiedCreds ? <Check size={13} /> : <Copy size={13} />}
              {copiedCreds ? "Copied" : "Copy Login"}
            </button>
            <button
              type="button"
              onClick={() => setSharedCreds(null)}
              className="p-1.5 text-text-secondary hover:text-text-primary"
              aria-label="Dismiss login details"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button onClick={fetchStaff} className="ml-auto underline text-xs">
            Retry
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total Staff", value: users.length, icon: Users, color: "#49617A" },
          {
            label: "Active",
            value: users.filter((u) => u.status === "active").length,
            icon: CheckCircle2,
            color: "#155E4B",
          },
          {
            label: "Inactive",
            value: users.filter((u) => u.status === "inactive").length,
            icon: Clock,
            color: "#6B7280",
          },
          {
            label: "Roles Configured",
            value: roles.length,
            icon: Shield,
            color: "#D4AF37",
          },
        ].map((s) => (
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

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
          />
          <input
            type="text"
            placeholder="Search staff…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {depts.map((d) => (
            <button
              key={d}
              onClick={() => setDeptFilter(d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${deptFilter === d
                ? "bg-primary text-white"
                : "bg-surface border border-border text-text-secondary hover:bg-background"
                }`}
            >
              {d === "all" ? "All Departments" : d}
            </button>
          ))}
        </div>
      </div>

      {/* Staff Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="ndl-card p-5 animate-pulse h-44" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="ndl-card flex flex-col items-center justify-center py-16 text-text-secondary">
          <Users size={40} className="mb-3 opacity-20" />
          <p className="text-sm font-medium">No staff accounts found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((emp) => {
            const cfg = statusConfig[emp.status] ?? statusConfig.active;
            const deptColor = deptColors[emp.department ?? ""] ?? "#49617A";
            return (
              <div key={emp.id} className="ndl-card p-5 flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className="flex items-center justify-center rounded-2xl font-bold text-white text-sm shrink-0"
                    style={{
                      width: 46,
                      height: 46,
                      background: `linear-gradient(135deg, ${deptColor}, ${deptColor}cc)`,
                    }}
                  >
                    {getInitials(emp.full_name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-text-primary truncate">{emp.full_name}</p>
                    <p className="text-xs text-text-secondary truncate mt-0.5">
                      {emp.roles?.[0]?.name || emp.designation || "Staff"}
                    </p>
                    <span className={`ndl-badge text-xs mt-1.5 inline-flex ${cfg.className}`}>
                      <cfg.icon size={10} />
                      {cfg.label}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center gap-2 text-text-secondary">
                    <Shield size={12} className="shrink-0" />
                    <span className="text-xs truncate">
                      {emp.department || "General"} · @{emp.username}
                    </span>
                  </div>
                  {emp.phone && (
                    <div className="flex items-center gap-2 text-text-secondary">
                      <Phone size={12} className="shrink-0" />
                      <span className="text-xs truncate">{emp.phone}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-text-secondary">
                    <Mail size={12} className="shrink-0" />
                    <span className="text-xs truncate">{emp.email}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border flex items-center justify-between">
                  <span className="text-xs text-text-secondary">
                    Joined {new Date(emp.created_at).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                  </span>
                  {isOwner ? (
                    <button
                      onClick={() => openEdit(emp)}
                      className="text-xs text-primary font-semibold hover:underline"
                    >
                      Manage
                    </button>
                  ) : (
                    <span className="text-[11px] text-text-secondary">Owner only</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Staff Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreate}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Add Staff Account</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && (
              <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Full Name</label>
                <input
                  type="text"
                  required
                  className="ndl-input text-sm"
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  pattern="^[a-zA-Z0-9_.\-]+$"
                  placeholder="cashier1"
                  className="ndl-input text-sm"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Email</label>
                <input
                  type="email"
                  required
                  className="ndl-input text-sm"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Phone</label>
                <input
                  type="text"
                  className="ndl-input text-sm"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Department</label>
                <input
                  type="text"
                  className="ndl-input text-sm"
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Role</label>
                <select
                  className="ndl-input text-sm"
                  value={form.role_id}
                  onChange={(e) => setForm({ ...form, role_id: e.target.value })}
                >
                  <option value="">Select Role</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="ndl-label text-xs">
                    Password (min 12 chars, upper, lower, number &amp; symbol)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ ...form, password: generateStrongPassword() });
                      setShowAddPassword(true);
                    }}
                    className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
                  >
                    <KeyRound size={12} /> Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showAddPassword ? "text" : "password"}
                    required
                    minLength={12}
                    className="ndl-input text-sm pr-10"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-text-secondary hover:text-text-primary"
                    aria-label={showAddPassword ? "Hide password" : "Show password"}
                  >
                    {showAddPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Creating..." : "Create Staff"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Staff Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleUpdate}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">
                Manage {editing.full_name}
              </h2>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && (
              <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>
            )}
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Status</label>
                <select
                  className="ndl-input text-sm"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Role</label>
                <select
                  className="ndl-input text-sm"
                  value={editRoleId}
                  onChange={(e) => setEditRoleId(e.target.value)}
                >
                  <option value="">Keep Current</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Department</label>
                <input
                  type="text"
                  className="ndl-input text-sm"
                  value={editDept}
                  onChange={(e) => setEditDept(e.target.value)}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Designation</label>
                <input
                  type="text"
                  className="ndl-input text-sm"
                  value={editDesig}
                  onChange={(e) => setEditDesig(e.target.value)}
                />
              </div>
              <div className="pt-2 border-t border-border">
                <div className="flex items-center justify-between mb-1">
                  <label className="ndl-label text-xs">
                    Set New Password (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setEditNewPassword(generateStrongPassword());
                      setShowEditPassword(true);
                    }}
                    className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
                  >
                    <KeyRound size={12} /> Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showEditPassword ? "text" : "password"}
                    minLength={12}
                    placeholder="Leave blank to keep current password"
                    className="ndl-input text-sm pr-10"
                    value={editNewPassword}
                    onChange={(e) => setEditNewPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-text-secondary hover:text-text-primary"
                    aria-label={showEditPassword ? "Hide password" : "Show password"}
                  >
                    {showEditPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="text-[11px] text-text-secondary mt-1">
                  Min 12 chars with uppercase, lowercase, number, and symbol. Logs out old sessions.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
