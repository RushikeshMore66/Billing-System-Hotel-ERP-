"""
Reservation Repository.
"""
from typing import Optional, Sequence
from sqlalchemy import select, or_, func, desc, and_, not_
from sqlalchemy.orm import Session, joinedload
from app.models.reservation import Reservation, ReservationStatusHistory
from app.models.property import Room
from app.models.guest import Guest
from app.repositories.base import BaseRepository
from app.core.constants import ReservationStatus
from datetime import date as _date

class ReservationRepository(BaseRepository[Reservation]):
    def __init__(self, db: Session):
        super().__init__(Reservation, db)

    def get_by_number(self, reservation_number: str) -> Optional[Reservation]:
        stmt = select(self.model).options(joinedload(self.model.guest)).where(self.model.reservation_number == reservation_number)
        return self.db.scalars(stmt).first()

    def add_status_history(self, history: ReservationStatusHistory) -> ReservationStatusHistory:
        self.db.add(history)
        self.db.flush()
        return history

    def search(
        self, 
        query: Optional[str] = None, 
        status: Optional[ReservationStatus] = None, 
        skip: int = 0, 
        limit: int = 20
    ) -> tuple[Sequence[Reservation], int]:
        stmt = select(self.model).join(self.model.guest).options(joinedload(self.model.guest))
        
        if query:
            stmt = stmt.where(
                or_(
                    self.model.reservation_number.ilike(f"%{query}%"),
                    Guest.full_name.ilike(f"%{query}%"),
                    Guest.email.ilike(f"%{query}%"),
                    Guest.phone.ilike(f"%{query}%")
                )
            )
            
        if status:
            stmt = stmt.where(self.model.status == status)
            
        stmt = stmt.order_by(desc(self.model.created_at))
            
        total = self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        
        stmt = stmt.offset(skip).limit(limit)
        items = self.db.scalars(stmt).all()
        return items, total

    # ── Public availability helpers ───────────────────────────────────────────

    def count_available_rooms_by_type(
        self,
        room_type_id: int,
        check_in: _date,
        check_out: _date,
    ) -> int:
        """
        Count rooms of the given type that are:
          (a) physically available (status == 'available', not out_of_order)
          (b) not already reserved for the requested date range

        Uses the same interval-overlap test as ReservationService.check_room_availability:
            existing.check_in_date < requested.check_out
            AND existing.check_out_date > requested.check_in

        Excludes CANCELLED, NO_SHOW, CHECKED_OUT reservations (same as management flow).
        """
        # Rooms that belong to this type and are physically bookable
        bookable_room_ids_stmt = (
            select(Room.id)
            .where(
                Room.room_type_id == room_type_id,
                Room.is_active.is_(True),
                Room.status == "available",  # Reuses existing Room.status semantics
            )
        )
        bookable_ids = [row[0] for row in self.db.execute(bookable_room_ids_stmt).all()]
        if not bookable_ids:
            return 0

        # Rooms with a conflicting active reservation in this period
        blocked_subq = (
            select(Reservation.room_id)
            .where(
                Reservation.room_id.in_(bookable_ids),
                Reservation.status.notin_([
                    ReservationStatus.CANCELLED,
                    ReservationStatus.NO_SHOW,
                    ReservationStatus.CHECKED_OUT,
                ]),
                Reservation.check_in_date < check_out,
                Reservation.check_out_date > check_in,
                Reservation.room_id.is_not(None),
            )
            .distinct()
        )
        blocked_ids = [row[0] for row in self.db.execute(blocked_subq).all()]

        available_count = len([rid for rid in bookable_ids if rid not in blocked_ids])
        return available_count

    def pick_available_room_for_update(
        self,
        room_type_id: int,
        check_in: _date,
        check_out: _date,
    ) -> Optional[Room]:
        """
        Attempt to SELECT a single available room FOR UPDATE SKIP LOCKED.

        This is the concurrency-safe mechanism for the public booking flow:
          - Acquires a row-level lock on the chosen room
          - SKIP LOCKED means a concurrent request won't block, it will simply
            find a different room or get None if none are available
          - Room lock + reservation insert happen in the SAME transaction owned by get_db()

        PostgreSQL: full SKIP LOCKED support.
        SQLite (tests): SKIP LOCKED is not supported; falls back to a plain
            SELECT which provides the same logical result in single-thread tests
            but does not protect against true concurrent SQLite writes.
            Document this limitation in the final report.
        """
        # First find the IDs of rooms with conflicting reservations
        blocked_subq = (
            select(Reservation.room_id)
            .where(
                Reservation.room_type_id == room_type_id,
                Reservation.status.notin_([
                    ReservationStatus.CANCELLED,
                    ReservationStatus.NO_SHOW,
                    ReservationStatus.CHECKED_OUT,
                ]),
                Reservation.check_in_date < check_out,
                Reservation.check_out_date > check_in,
                Reservation.room_id.is_not(None),
            )
            .distinct()
            .scalar_subquery()
        )

        stmt = (
            select(Room)
            .where(
                Room.room_type_id == room_type_id,
                Room.is_active.is_(True),
                Room.status == "available",
                Room.id.not_in(blocked_subq),
            )
            .order_by(Room.room_number)
            .limit(1)
        )

        # Apply FOR UPDATE SKIP LOCKED on PostgreSQL only
        from sqlalchemy import inspect as sa_inspect
        dialect = self.db.get_bind().dialect.name
        if dialect == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)

        return self.db.scalars(stmt).first()
