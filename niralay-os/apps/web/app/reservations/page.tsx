"use client";

import { useState, useEffect, useCallback } from "react";
import { usePolling } from "@/hooks/usePolling";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Download,
  CheckCircle2,
  Timer,
  LogOut,
  CalendarCheck,
  Bed,
  X,
  Receipt,
  AlertCircle,
} from "lucide-react";
import {
  reservationApi,
  guestApi,
  propertyApi,
  type Reservation,
  type Guest,
  type RoomType,
  type Room,
} from "@/services/api";
import { format } from "date-fns";

const statusConfig: Record<
  string,
  { label: string; className: string; icon: React.ElementType }
> = {
  checked_in: { label: "Checked In", className: "bg-success-50 text-success", icon: CheckCircle2 },
  confirmed: { label: "Confirmed", className: "bg-primary-50 text-primary", icon: CalendarCheck },
  pending: { label: "Pending", className: "bg-warning-50 text-warning", icon: Timer },
  checked_out: { label: "Checked Out", className: "bg-gray-100 text-gray-500", icon: LogOut },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-danger", icon: X },
};

export default function ReservationsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Lookup lists for New Reservation
  const [guests, setGuests] = useState<Guest[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);

  // New Reservation Modal
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createNewGuest, setCreateNewGuest] = useState(true);
  const [newGuest, setNewGuest] = useState({ full_name: "", phone: "", email: "" });
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const [resForm, setResForm] = useState({
    guest_id: "",
    room_type_id: "",
    room_id: "",
    check_in_date: todayStr,
    check_out_date: tomorrowStr,
    adults: "2",
    children: "0",
    advance_paid: "0",
    source: "direct",
  });

  // View / Action Modal
  const [selectedRes, setSelectedRes] = useState<Reservation | null>(null);

  const fetchReservations = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    if (!silent) setError(null);
    try {
      const res = await reservationApi.list({
        search: search || undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
        page,
        size: 20,
      });
      setReservations(res.items);
      setTotal(res.total);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Failed to load reservations");
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [search, statusFilter, page]);

  useEffect(() => {
    const t = setTimeout(() => fetchReservations(), 250);
    return () => clearTimeout(t);
  }, [fetchReservations]);

  usePolling(() => fetchReservations(true), 8000);

  const loadFormLookups = async () => {
    const [gRes, rtRes, rRes] = await Promise.all([
      guestApi.list({ size: 100 }).catch(() => ({ items: [] })),
      propertyApi.listRoomTypes({ size: 50 }).catch(() => ({ items: [] })),
      propertyApi.listRooms({ size: 200 }).catch(() => ({ items: [] })),
    ]);
    setGuests(gRes.items ?? []);
    setRoomTypes(rtRes.items ?? []);
    setRooms(rRes.items ?? []);
    if (gRes.items?.length) setCreateNewGuest(false);
    if (rtRes.items?.length && !resForm.room_type_id) {
      setResForm((prev) => ({ ...prev, room_type_id: String(rtRes.items[0].id) }));
    }
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      let gId = resForm.guest_id ? Number(resForm.guest_id) : 0;
      if (createNewGuest || !gId) {
        if (!newGuest.full_name.trim()) {
          setFormError("Guest full name is required.");
          setSaving(false);
          return;
        }
        const gCreated = await guestApi.create({
          full_name: newGuest.full_name.trim(),
          phone: newGuest.phone.trim() || undefined,
          email: newGuest.email.trim() || undefined,
        });
        gId = gCreated.data.id;
      }

      const rt = roomTypes.find((t) => String(t.id) === resForm.room_type_id);
      const nights = Math.max(
        1,
        Math.round(
          (new Date(resForm.check_out_date).getTime() -
            new Date(resForm.check_in_date).getTime()) /
            86400000
        )
      );
      const nightly = rt ? Number(rt.base_price) : 0;
      const baseAmount = nightly * nights;
      const taxAmount = Math.round(baseAmount * 0.12 * 100) / 100;

      await reservationApi.create({
        guest_id: gId,
        room_type_id: Number(resForm.room_type_id),
        room_id: resForm.room_id ? Number(resForm.room_id) : undefined,
        check_in_date: resForm.check_in_date,
        check_out_date: resForm.check_out_date,
        nights,
        adults: Number(resForm.adults) || 1,
        children: Number(resForm.children) || 0,
        source: resForm.source,
        base_amount: baseAmount,
        tax_amount: taxAmount,
        total_amount: baseAmount + taxAmount,
        advance_paid: Number(resForm.advance_paid) || 0,
      });

      setShowNew(false);
      setNewGuest({ full_name: "", phone: "", email: "" });
      await fetchReservations();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create reservation");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: number, newStatus: string) => {
    setSaving(true);
    try {
      await reservationApi.update(id, { status: newStatus });
      setSelectedRes(null);
      await fetchReservations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update reservation");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Reservation #",
      "Guest",
      "Room",
      "Check-In",
      "Check-Out",
      "Nights",
      "Source",
      "Total",
      "Status",
    ];
    const rows = reservations.map((r) => [
      r.reservation_number,
      r.guest?.full_name ?? "",
      r.room_id ? `Room ${r.room_id}` : "Unassigned",
      r.check_in_date,
      r.check_out_date,
      r.nights,
      r.source,
      r.total_amount,
      r.status,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reservations-${todayStr}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const stats = {
    total,
    checkedIn: reservations.filter((r) => r.status === "checked_in").length,
    arriving: reservations.filter((r) => r.status === "confirmed").length,
    pending: reservations.filter((r) => r.status === "pending").length,
  };

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="ndl-page-title">Reservations</h1>
          <p className="text-text-secondary text-sm mt-1">
            Manage guest bookings, check-ins, check-outs, and room billing
          </p>
        </div>
        <button
          onClick={() => {
            setFormError(null);
            loadFormLookups();
            setShowNew(true);
          }}
          className="ndl-btn-primary gap-2"
        >
          <Plus size={16} />
          New Reservation
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total Reservations", value: stats.total, icon: CalendarCheck, color: "#49617A" },
          { label: "Currently In-House", value: stats.checkedIn, icon: CheckCircle2, color: "#155E4B" },
          { label: "Confirmed Arrivals", value: stats.arriving, icon: Bed, color: "#D4AF37" },
          { label: "Pending Confirmation", value: stats.pending, icon: Timer, color: "#DC2626" },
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

      {/* Table Card */}
      <div className="ndl-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b border-border">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search by guest or ID…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-4 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {["all", "checked_in", "confirmed", "pending", "checked_out"].map((s) => (
              <button
                key={s}
                onClick={() => {
                  setStatusFilter(s);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  statusFilter === s
                    ? "bg-primary text-white"
                    : "bg-background text-text-secondary hover:bg-border"
                }`}
              >
                {s === "all"
                  ? "All"
                  : s === "checked_in"
                  ? "In-House"
                  : s === "checked_out"
                  ? "Checked Out"
                  : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
          <button
            onClick={handleExportCsv}
            disabled={reservations.length === 0}
            className="ndl-btn-secondary gap-2 text-xs ml-auto"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="ndl-table">
            <thead>
              <tr>
                <th>Guest</th>
                <th>Reservation ID</th>
                <th>Room</th>
                <th>Check-in</th>
                <th>Check-out</th>
                <th>Nights</th>
                <th>Source</th>
                <th>Amount</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {reservations.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={10} className="text-center py-8 text-text-secondary">
                    No reservations found.
                  </td>
                </tr>
              )}
              {reservations.map((r) => {
                const cfg = statusConfig[r.status] || {
                  label: r.status,
                  className: "bg-gray-100 text-gray-500",
                  icon: Timer,
                };
                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedRes(r)}
                    className="cursor-pointer"
                  >
                    <td>
                      <div className="flex items-center gap-2.5">
                        <div
                          className="flex items-center justify-center rounded-full text-xs font-bold text-white shrink-0"
                          style={{
                            width: 32,
                            height: 32,
                            background: "linear-gradient(135deg, #155E4B, #1d7a62)",
                          }}
                        >
                          {r.guest?.full_name ? r.guest.full_name.charAt(0) : "G"}
                        </div>
                        <div>
                          <p className="font-semibold text-text-primary text-sm">
                            {r.guest?.full_name || "Unknown Guest"}
                          </p>
                          <p className="text-xs text-text-secondary">
                            {r.guest?.email || r.guest?.phone || ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="font-mono text-xs font-semibold text-text-secondary">
                        {r.reservation_number}
                      </span>
                    </td>
                    <td>
                      <p className="text-sm font-medium text-text-primary">
                        {r.room_id ? `Room ${r.room_id}` : "Unassigned"}
                      </p>
                      <p className="text-xs text-text-secondary">Type #{r.room_type_id}</p>
                    </td>
                    <td className="text-sm text-text-primary font-medium">
                      {format(new Date(r.check_in_date), "dd MMM")}
                    </td>
                    <td className="text-sm text-text-primary font-medium">
                      {format(new Date(r.check_out_date), "dd MMM")}
                    </td>
                    <td className="text-sm text-text-primary">{r.nights}N</td>
                    <td>
                      <span className="ndl-badge ndl-badge-secondary text-xs uppercase">
                        {r.source.replace("_", " ")}
                      </span>
                    </td>
                    <td className="font-semibold text-text-primary text-sm">
                      ₹{Number(r.total_amount).toLocaleString("en-IN")}
                    </td>
                    <td>
                      <span className={`ndl-badge text-xs ${cfg.className}`}>
                        <cfg.icon size={11} />
                        {cfg.label}
                      </span>
                    </td>
                    <td>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRes(r);
                        }}
                        className="text-xs text-primary font-semibold hover:underline"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-border">
          <p className="text-sm text-text-secondary">
            Showing {reservations.length} of {total} reservations
          </p>
          {total > 20 && (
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
          )}
        </div>
      </div>

      {/* New Reservation Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateReservation}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">New Reservation</h2>
              <button type="button" onClick={() => setShowNew(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}

            {/* Guest selection or creation */}
            <div className="p-3.5 rounded-xl bg-background border border-border space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">Guest</span>
                {guests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCreateNewGuest((v) => !v)}
                    className="text-xs text-primary hover:underline"
                  >
                    {createNewGuest ? "Select Existing Guest" : "+ New Guest"}
                  </button>
                )}
              </div>
              {!createNewGuest && guests.length > 0 ? (
                <select
                  className="ndl-input text-sm"
                  value={resForm.guest_id}
                  onChange={(e) => setResForm({ ...resForm, guest_id: e.target.value })}
                >
                  <option value="">Choose Guest</option>
                  {guests.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name} {g.phone ? `(${g.phone})` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    className="ndl-input text-xs py-2"
                    value={newGuest.full_name}
                    onChange={(e) => setNewGuest({ ...newGuest, full_name: e.target.value })}
                  />
                  <input
                    type="text"
                    placeholder="Phone"
                    className="ndl-input text-xs py-2"
                    value={newGuest.phone}
                    onChange={(e) => setNewGuest({ ...newGuest, phone: e.target.value })}
                  />
                  <input
                    type="email"
                    placeholder="Email (optional)"
                    className="ndl-input text-xs py-2"
                    value={newGuest.email}
                    onChange={(e) => setNewGuest({ ...newGuest, email: e.target.value })}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Room Type</label>
                <select
                  required
                  className="ndl-input text-sm"
                  value={resForm.room_type_id}
                  onChange={(e) => setResForm({ ...resForm, room_type_id: e.target.value })}
                >
                  <option value="">Select Room Type</option>
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name} (₹{Number(rt.base_price).toLocaleString("en-IN")}/night)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Assign Room (optional)</label>
                <select
                  className="ndl-input text-sm"
                  value={resForm.room_id}
                  onChange={(e) => setResForm({ ...resForm, room_id: e.target.value })}
                >
                  <option value="">Auto / Unassigned</option>
                  {rooms
                    .filter((r) => !resForm.room_type_id || String(r.room_type_id) === resForm.room_type_id)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        Room {r.room_number} ({r.status})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Check-In</label>
                <input
                  type="date"
                  required
                  className="ndl-input text-sm"
                  value={resForm.check_in_date}
                  onChange={(e) => setResForm({ ...resForm, check_in_date: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Check-Out</label>
                <input
                  type="date"
                  required
                  className="ndl-input text-sm"
                  value={resForm.check_out_date}
                  onChange={(e) => setResForm({ ...resForm, check_out_date: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Adults</label>
                <input
                  type="number"
                  min="1"
                  className="ndl-input text-sm"
                  value={resForm.adults}
                  onChange={(e) => setResForm({ ...resForm, adults: e.target.value })}
                />
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Advance Paid (₹)</label>
                <input
                  type="number"
                  min="0"
                  className="ndl-input text-sm"
                  value={resForm.advance_paid}
                  onChange={(e) => setResForm({ ...resForm, advance_paid: e.target.value })}
                />
              </div>
            </div>

            {roomTypes.length === 0 && (
              <p className="text-xs text-warning">
                No room types found yet — add a Room &amp; Room Type under Rooms first.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNew(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || roomTypes.length === 0}
                className="ndl-btn-primary text-xs"
              >
                {saving ? "Booking..." : "Create Reservation"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Reservation Modal */}
      {selectedRes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-text-primary">
                  {selectedRes.reservation_number}
                </h2>
                <p className="text-xs text-text-secondary">
                  {selectedRes.guest?.full_name || "Guest"} · {selectedRes.nights} nights · ₹
                  {Number(selectedRes.total_amount).toLocaleString("en-IN")}
                </p>
              </div>
              <button onClick={() => setSelectedRes(null)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {selectedRes.status === "pending" && (
                <button
                  onClick={() => handleStatusChange(selectedRes.id, "confirmed")}
                  disabled={saving}
                  className="ndl-btn-secondary text-xs py-2"
                >
                  Confirm Booking
                </button>
              )}
              {["pending", "confirmed"].includes(selectedRes.status) && (
                <button
                  onClick={() => handleStatusChange(selectedRes.id, "checked_in")}
                  disabled={saving}
                  className="ndl-btn-primary text-xs py-2"
                >
                  Check In Guest
                </button>
              )}
              {selectedRes.status === "checked_in" && (
                <button
                  onClick={() => handleStatusChange(selectedRes.id, "checked_out")}
                  disabled={saving}
                  className="ndl-btn-primary text-xs py-2"
                >
                  Check Out Guest
                </button>
              )}
              {["pending", "confirmed"].includes(selectedRes.status) && (
                <button
                  onClick={() => handleStatusChange(selectedRes.id, "cancelled")}
                  disabled={saving}
                  className="ndl-btn-danger text-xs py-2"
                >
                  Cancel
                </button>
              )}
            </div>

            <button
              onClick={() =>
                router.push(
                  `/billing?reservation_id=${selectedRes.id}&guest_id=${selectedRes.guest_id}&bill_type=room`
                )
              }
              className="ndl-btn-secondary w-full text-xs py-2.5"
            >
              <Receipt size={14} /> Create Room Bill / Invoice
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
