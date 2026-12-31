"""
Public Booking Service — NiralayOS Milestone 1.

Orchestrates the three public API operations:
  1. List active room types (public-safe view)
  2. Check availability for a room type over a date range
  3. Create a reservation from a public booking request

TRANSACTION OWNERSHIP:
  This service does NOT commit. The calling router's `get_db()` FastAPI
  dependency owns the transaction lifecycle:
    - commit on success
    - rollback on exception
  All operations here use db.flush() (via BaseRepository) to obtain IDs
  within the same open transaction.

  The full public booking transaction covers (in order):
    1. Lock an available room with SELECT FOR UPDATE SKIP LOCKED
    2. Find-or-create the guest record
    3. Call ReservationService.create_reservation() (flush only)
    4. get_db() commits everything atomically on response return

PRICING (Milestone 1):
  Uses RoomType.base_price and optional RoomType.weekend_price.
  No RatePlan or Season applied yet. GST is added by ReservationService;
  the public estimated_total stays before tax.
  The _price_for_stay() function is isolated so future milestones can
  replace it with full RatePlan/Season/Tax logic without changing the API.

CONCURRENCY:
  pick_available_room_for_update() acquires a PostgreSQL row-level lock
  (SELECT ... FOR UPDATE SKIP LOCKED). Two concurrent requests for the
  last available room: one gets the lock and succeeds, the other gets None
  and receives HTTP 409 — without blocking or deadlocking.

  SQLite (used in tests): SKIP LOCKED is not supported and the code falls
  back to a plain SELECT. This is documented as a known limitation.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.constants import ReservationSource, ReservationStatus
from app.models.guest import Guest
from app.models.property import RoomType
from app.repositories.guest import GuestRepository
from app.repositories.property import RoomTypeRepository
from app.repositories.reservation import ReservationRepository
from app.schemas.public import (
    PublicAvailabilityResponse,
    PublicReservationRequest,
    PublicReservationResponse,
    PublicRoomTypeOut,
)
from app.schemas.reservation import ReservationCreate
from app.services.reservation import ReservationService


# ===========================================================================
# Pricing — isolated helper (Milestone 1)
# ===========================================================================

def _price_for_stay(
    room_type: RoomType,
    check_in: date,
    check_out: date,
) -> tuple[Decimal, Decimal]:
    """
    Calculate estimated price for a stay using existing RoomType pricing fields.

    Returns: (price_per_night, estimated_total)

    Algorithm (Milestone 1):
      - Iterate each night of the stay
      - If RoomType.weekend_price is set and the night falls on Fri or Sat
        (isoweekday 5 or 6), use weekend_price; otherwise use base_price
      - Sum all nightly prices

    This function is intentionally isolated so future milestones can
    replace it with RatePlan/Season/Tax logic without touching the public API.
    """
    base = room_type.base_price if isinstance(room_type.base_price, Decimal) else Decimal(str(room_type.base_price))
    weekend = None
    if room_type.weekend_price is not None:
        weekend = room_type.weekend_price if isinstance(room_type.weekend_price, Decimal) else Decimal(str(room_type.weekend_price))

    nights = (check_out - check_in).days
    if nights <= 0:
        return base, Decimal("0")

    total = Decimal("0")
    cursor = check_in
    while cursor < check_out:
        # isoweekday: Mon=1 ... Fri=5, Sat=6, Sun=7
        is_weekend_night = cursor.isoweekday() in (5, 6) and weekend is not None
        night_price = weekend if is_weekend_night else base
        total += night_price
        cursor += timedelta(days=1)

    price_per_night = (total / Decimal(nights)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total = total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return price_per_night, total


# ===========================================================================
# Public Booking Service
# ===========================================================================

class PublicBookingService:
    """
    Orchestrates the public booking API.

    Reuses existing repositories and ReservationService.
    Does NOT commit — transaction is owned by get_db().
    """

    def __init__(self, db: Session) -> None:
        self.db = db
        self._rt_repo = RoomTypeRepository(db)
        self._res_repo = ReservationRepository(db)
        self._guest_repo = GuestRepository(db)
        self._res_service = ReservationService(db)

    # ── Room Types ────────────────────────────────────────────────────────

    def list_active_room_types(self) -> List[RoomType]:
        """
        Return all active room types with status='active'.

        Only 'active' room types are shown to the public.
        Internally-inactive or disabled room types are filtered out.
        """
        items, _ = self._rt_repo.list_active(limit=500, status="active")
        return items

    # ── Availability ──────────────────────────────────────────────────────

    def check_availability(
        self,
        room_type_id: int,
        check_in: date,
        check_out: date,
        guests: int = 1,
    ) -> PublicAvailabilityResponse:
        """
        Check availability for a given room type and date range.

        Validation:
          - Room type must exist and be active
          - check_out must be after check_in
          - guests must not exceed room type max_occupancy
          - Only rooms with status='available' are counted (out_of_order excluded)

        Availability count uses the SAME overlap logic as the management API.
        """
        room_type = self._rt_repo.get_by_id(room_type_id)
        if not room_type or not room_type.is_active or room_type.status != "active":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Room type not found or not available for booking.",
            )

        if check_out <= check_in:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Check-out date must be after check-in date.",
            )

        nights = (check_out - check_in).days

        if guests > room_type.max_occupancy:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"This room type accommodates a maximum of {room_type.max_occupancy} guests. "
                    f"Requested: {guests}."
                ),
            )

        available_units = self._res_repo.count_available_rooms_by_type(
            room_type_id=room_type_id,
            check_in=check_in,
            check_out=check_out,
        )
        price_per_night, estimated_total = _price_for_stay(room_type, check_in, check_out)

        return PublicAvailabilityResponse(
            room_type_id=room_type_id,
            room_type_name=room_type.name,
            available=available_units > 0,
            available_units=available_units,
            nights=nights,
            price_per_night=price_per_night,
            estimated_total=estimated_total,
        )

    # ── Public Reservation Creation ───────────────────────────────────────

    def create_reservation(self, data: PublicReservationRequest) -> PublicReservationResponse:
        """
        Create a reservation via the public booking flow.

        TRANSACTION FLOW (single transaction, committed by get_db()):
          Step 1: Validate dates and room type
          Step 2: Lock an available room (SELECT FOR UPDATE SKIP LOCKED)
          Step 3: Find-or-create guest (deduplication via email)
          Step 4: Calculate server-side pricing
          Step 5: Call ReservationService.create_reservation() — flush only
          Step 6: Return confirmation (get_db() commits on response)

        If Step 2 finds no lockable room, raises 409 Conflict.
        If two requests race for the last room, one gets the lock and succeeds;
        the other receives 409 without deadlocking.
        """
        # Step 1: Validate dates and room type
        if data.check_out_date <= data.check_in_date:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Check-out date must be after check-in date.",
            )

        room_type = self._rt_repo.get_by_id(data.room_type_id)
        if not room_type or not room_type.is_active or room_type.status != "active":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Room type not found or not available for booking.",
            )

        nights = (data.check_out_date - data.check_in_date).days

        total_guests = data.adults + data.children
        if total_guests > room_type.max_occupancy:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"This room type accommodates a maximum of {room_type.max_occupancy} guests. "
                    f"Requested: {total_guests}."
                ),
            )

        # Step 2: Lock an available room — concurrency-safe
        room = self._res_repo.pick_available_room_for_update(
            room_type_id=data.room_type_id,
            check_in=data.check_in_date,
            check_out=data.check_out_date,
        )
        if room is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "No rooms available for the selected dates. "
                    "Please try different dates or another room type."
                ),
            )

        # Step 3: Find-or-create guest (no duplicate if same email)
        guest: Optional[Guest] = None
        if data.email:
            guest = self._guest_repo.find_by_email(str(data.email))

        if guest is None:
            guest = Guest(
                full_name=data.full_name,
                email=str(data.email).lower().strip() if data.email else None,
                phone=data.phone,
                nationality=data.nationality,
            )
            self.db.add(guest)
            self.db.flush()
            self.db.refresh(guest)

        # Step 4: Calculate server-side pricing
        _, estimated_total = _price_for_stay(room_type, data.check_in_date, data.check_out_date)

        # Step 5: Create reservation using the existing management service
        # (which does flush only — commit is handled by get_db())
        reservation_data = ReservationCreate(
            guest_id=guest.id,
            room_id=room.id,
            room_type_id=data.room_type_id,
            check_in_date=data.check_in_date,
            check_out_date=data.check_out_date,
            adults=data.adults,
            children=data.children,
            source=ReservationSource.WEBSITE,
            total_amount=float(estimated_total),
            base_amount=float(estimated_total),
            special_requests=data.special_requests,
        )
        reservation = self._res_service.create_reservation(
            reservation_data, current_user_name="website"
        )

        # Step 6: Build and return confirmation (no internal fields exposed)
        return PublicReservationResponse(
            reservation_number=reservation.reservation_number,
            room_type_name=room_type.name,
            check_in_date=reservation.check_in_date,
            check_out_date=reservation.check_out_date,
            nights=reservation.nights,
            adults=reservation.adults,
            children=reservation.children,
            status=reservation.status.value if hasattr(reservation.status, "value") else str(reservation.status),
            source=reservation.source.value if hasattr(reservation.source, "value") else str(reservation.source),
            special_requests=reservation.special_requests,
            estimated_total=estimated_total,
            guest_name=guest.full_name,
            guest_email=guest.email,
            guest_phone=guest.phone,
        )
