"use client";

import { useState, useEffect, useCallback } from "react";
import { usePolling } from "@/hooks/usePolling";
import {
  Search,
  Plus,
  BedDouble,
  RefreshCw,
  AlertCircle,
  X,
} from "lucide-react";
import {
  propertyApi,
  type Room,
  type RoomType,
} from "@/services/api";

const statusConfig: Record<string, { label: string; bg: string; dot: string }> = {
  available: { label: "Available", bg: "#EDF7F3", dot: "#16A34A" },
  occupied: { label: "Occupied", bg: "#EEF1F5", dot: "#49617A" },
  out_of_order: { label: "Out of Order", bg: "#FEF2F2", dot: "#DC2626" },
};

export default function RoomsPage() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [statusSummary, setStatusSummary] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const pageSize = 50;

  // Add Room modal
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newRoom, setNewRoom] = useState({
    room_number: "",
    room_type_id: "",
    capacity: "2",
    view: "",
  });
  const [showNewType, setShowNewType] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypePrice, setNewTypePrice] = useState("2500");

  // Edit Room Status modal
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [editStatus, setEditStatus] = useState("available");
  const [editHousekeeping, setEditHousekeeping] = useState("clean");

  const fetchRooms = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError(null);
    try {
      const [roomsResult, summaryResult, typesResult] = await Promise.all([
        propertyApi.listRooms({
          search: search || undefined,
          status: statusFilter !== "all" ? statusFilter : undefined,
          page,
          size: pageSize,
        }),
        propertyApi.getRoomStatusSummary(),
        propertyApi.listRoomTypes({ size: 50 }).catch(() => ({ items: [] })),
      ]);
      setRooms(roomsResult.items);
      setTotal(roomsResult.total);
      setStatusSummary(summaryResult.data);
      setRoomTypes(typesResult.items ?? []);
      if (typesResult.items?.length && !newRoom.room_type_id) {
        setNewRoom((prev) => ({
          ...prev,
          room_type_id: String(typesResult.items[0].id),
        }));
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Failed to load rooms");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, statusFilter, page, newRoom.room_type_id]);

  useEffect(() => {
    const timer = setTimeout(() => fetchRooms(), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchRooms, search]);

  usePolling(() => fetchRooms(true), 8000);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      let typeId = Number(newRoom.room_type_id);
      if (showNewType || !typeId) {
        if (!newTypeName.trim()) {
          setFormError("Please enter a room type name");
          setSaving(false);
          return;
        }
        const createdType = await propertyApi.createRoomType({
          name: newTypeName.trim(),
          base_price: Number(newTypePrice) || 2500,
          max_occupancy: Number(newRoom.capacity) || 2,
        });
        typeId = createdType.data.id;
      }

      await propertyApi.createRoom({
        room_number: newRoom.room_number.trim(),
        room_type_id: typeId,
        capacity: Number(newRoom.capacity) || 2,
        view: newRoom.view.trim() || undefined,
      });

      setShowAdd(false);
      setShowNewType(false);
      setNewRoom({ room_number: "", room_type_id: String(typeId), capacity: "2", view: "" });
      setNewTypeName("");
      await fetchRooms();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create room");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom) return;
    setSaving(true);
    try {
      await propertyApi.updateRoom(selectedRoom.id, {
        status: editStatus,
        housekeeping_status: editHousekeeping,
      });
      setSelectedRoom(null);
      await fetchRooms();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update room");
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="p-6 space-y-5 animate-fade-in">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="ndl-page-title">Rooms</h1>
          <p className="text-text-secondary text-sm mt-1">
            Room inventory and live occupancy status
            {total > 0 && (
              <span className="ml-2 text-text-tertiary">({total} total)</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchRooms()}
            className="ndl-btn-secondary gap-2"
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={() => {
              setFormError(null);
              setShowNewType(roomTypes.length === 0);
              setShowAdd(true);
            }}
            className="ndl-btn-primary gap-2"
          >
            <Plus size={16} /> Add Room
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700">
          <AlertCircle size={16} />
          <span className="text-sm font-medium">{error}</span>
          <button onClick={() => fetchRooms()} className="ml-auto text-xs underline">
            Retry
          </button>
        </div>
      )}

      {/* Status summary */}
      {Object.keys(statusSummary).length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Object.entries(statusSummary).map(([status, count]) => {
            const cfg = statusConfig[status] ?? { label: status, bg: "#F5F5F5", dot: "#9CA3AF" };
            const isActive = statusFilter === status;
            return (
              <div
                key={status}
                className={`ndl-card p-4 flex items-center gap-3 cursor-pointer transition-all ${
                  isActive ? "ring-2 ring-primary/40" : ""
                }`}
                style={{ background: cfg.bg }}
                onClick={() => {
                  setStatusFilter(isActive ? "all" : status);
                  setPage(1);
                }}
              >
                <div
                  className="flex-shrink-0 rounded-full"
                  style={{ width: 12, height: 12, background: cfg.dot }}
                />
                <div>
                  <p className="text-xl font-bold text-text-primary">{count}</p>
                  <p className="text-xs text-text-secondary capitalize">{cfg.label}</p>
                </div>
              </div>
            );
          })}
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
            id="rooms-search"
            type="text"
            placeholder="Search rooms…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
          />
        </div>
        {statusFilter !== "all" && (
          <button
            onClick={() => setStatusFilter("all")}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-white"
          >
            {statusConfig[statusFilter]?.label ?? statusFilter} ×
          </button>
        )}
      </div>

      {/* Room Cards Grid */}
      {loading && rooms.length === 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="ndl-card p-4 animate-pulse h-32" />
          ))}
        </div>
      ) : rooms.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {rooms.map((room) => {
            const cfg = statusConfig[room.status] ?? {
              label: room.status,
              bg: "#F5F5F5",
              dot: "#9CA3AF",
            };
            return (
              <div
                key={room.uuid}
                onClick={() => {
                  setSelectedRoom(room);
                  setEditStatus(room.status);
                  setEditHousekeeping(room.housekeeping_status);
                  setFormError(null);
                }}
                className="ndl-card p-4 cursor-pointer hover:shadow-md transition-shadow"
                style={{ background: cfg.bg }}
              >
                <div className="flex items-start justify-between mb-3">
                  <div
                    className="flex items-center justify-center rounded-xl bg-white"
                    style={{ width: 40, height: 40, boxShadow: "var(--shadow-card)" }}
                  >
                    <BedDouble size={18} className="text-text-secondary" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div
                      className="rounded-full"
                      style={{ width: 8, height: 8, background: cfg.dot }}
                    />
                    <span className="text-[10px] font-semibold" style={{ color: cfg.dot }}>
                      {cfg.label}
                    </span>
                  </div>
                </div>
                <p className="font-bold text-text-primary text-sm">{room.room_number}</p>
                <p className="text-xs text-text-secondary mt-0.5 truncate">
                  {room.room_type?.name ?? "—"}
                </p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs text-text-secondary capitalize">
                    {room.housekeeping_status.replace(/_/g, " ")}
                  </span>
                  <span className="text-xs font-semibold text-primary">
                    {room.room_type?.base_price
                      ? `₹${parseFloat(room.room_type.base_price).toLocaleString("en-IN")}`
                      : "—"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ndl-card flex flex-col items-center justify-center py-16 text-text-secondary">
          <BedDouble size={40} className="mb-3 opacity-20" />
          <p className="text-sm font-medium">No rooms found</p>
          <p className="text-xs mt-1 opacity-60">
            {search || statusFilter !== "all"
              ? "Try adjusting your filters"
              : "Click Add Room to configure your property"}
          </p>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-text-secondary">
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="ndl-btn-secondary text-xs px-3 py-1.5 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs text-text-secondary">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="ndl-btn-secondary text-xs px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Add Room Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateRoom}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">Add Room</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            {formError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{formError}</div>}
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Room Number</label>
                <input
                  type="text"
                  required
                  placeholder="101"
                  className="ndl-input text-sm"
                  value={newRoom.room_number}
                  onChange={(e) => setNewRoom({ ...newRoom, room_number: e.target.value })}
                />
              </div>

              {!showNewType && roomTypes.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="ndl-label text-xs">Room Type</label>
                    <button
                      type="button"
                      onClick={() => setShowNewType(true)}
                      className="text-xs text-primary hover:underline"
                    >
                      + New Room Type
                    </button>
                  </div>
                  <select
                    className="ndl-input text-sm"
                    value={newRoom.room_type_id}
                    onChange={(e) => setNewRoom({ ...newRoom, room_type_id: e.target.value })}
                  >
                    {roomTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} (₹{Number(t.base_price).toLocaleString("en-IN")})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-background border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-primary">New Room Type</p>
                    {roomTypes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowNewType(false)}
                        className="text-xs text-text-secondary hover:underline"
                      >
                        Use existing
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Room Type Name (e.g. Deluxe AC)"
                    className="ndl-input text-xs py-2"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                  />
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="Nightly Rate ₹"
                    className="ndl-input text-xs py-2"
                    value={newTypePrice}
                    onChange={(e) => setNewTypePrice(e.target.value)}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ndl-label block mb-1 text-xs">Capacity (Guests)</label>
                  <input
                    type="number"
                    min="1"
                    className="ndl-input text-sm"
                    value={newRoom.capacity}
                    onChange={(e) => setNewRoom({ ...newRoom, capacity: e.target.value })}
                  />
                </div>
                <div>
                  <label className="ndl-label block mb-1 text-xs">View (optional)</label>
                  <input
                    type="text"
                    placeholder="Garden / Pool"
                    className="ndl-input text-sm"
                    value={newRoom.view}
                    onChange={(e) => setNewRoom({ ...newRoom, view: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Saving..." : "Create Room"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Update Room Status Modal */}
      {selectedRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleUpdateRoom}
            className="bg-surface rounded-2xl border border-border shadow-xl w-full max-w-sm p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text-primary">
                Room {selectedRoom.room_number}
              </h2>
              <button type="button" onClick={() => setSelectedRoom(null)} className="p-1 text-text-secondary">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="ndl-label block mb-1 text-xs">Room Status</label>
                <select
                  className="ndl-input text-sm"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                >
                  <option value="available">Available</option>
                  <option value="occupied">Occupied</option>
                  <option value="out_of_order">Out of Order</option>
                </select>
              </div>
              <div>
                <label className="ndl-label block mb-1 text-xs">Housekeeping</label>
                <select
                  className="ndl-input text-sm"
                  value={editHousekeeping}
                  onChange={(e) => setEditHousekeeping(e.target.value)}
                >
                  <option value="clean">Clean</option>
                  <option value="dirty">Dirty</option>
                  <option value="inspected">Inspected</option>
                  <option value="out_of_service">Out of Service</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedRoom(null)} className="ndl-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ndl-btn-primary text-xs">
                {saving ? "Updating..." : "Update Status"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
