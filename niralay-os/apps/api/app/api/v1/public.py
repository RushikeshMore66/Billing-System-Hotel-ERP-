"""
Public Booking API — NiralayOS Milestone 1.

Endpoints (unauthenticated — no JWT required):
  GET  /api/v1/public/room-types        List active room types (public view)
  GET  /api/v1/public/availability      Check availability for dates
  POST /api/v1/public/reservations      Submit a booking request

SECURITY:
  - No authentication middleware is applied to these routes (by design).
  - All responses use PublicReservationResponse / PublicRoomTypeOut schemas
    which deliberately exclude internal fields (notes, housekeeping_status,
    maintenance_status, internal financials, employee data).
  - Rate limiting / API key enforcement can be added via middleware in future.

INTEGRATION:
  - Uses the SAME database session (get_db), the SAME RoomType/Room models,
    and the SAME ReservationService as the management API.
  - A reservation created here is immediately visible in the management portal
    (/api/v1/reservations) and reduces availability for all subsequent queries.

This router is tagged "Public Booking" to keep it clearly separated in
the OpenAPI documentation from the internal management API.
"""

from __future__ import annotations

from datetime import date
from typing import List

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_db
from app.middleware.rate_limit import public_booking_limiter, public_read_limiter
from app.schemas.base import SuccessResponse
from app.schemas.public import (
    PublicAvailabilityResponse,
    PublicReservationRequest,
    PublicReservationResponse,
    PublicRoomTypeOut,
)
from app.services.public_booking import PublicBookingService

router = APIRouter(
    prefix="/public",
    tags=["Public Booking"],
    dependencies=[Depends(public_read_limiter)],
)


# ---------------------------------------------------------------------------
# GET /public/room-types
# ---------------------------------------------------------------------------
@router.get(
    "/room-types",
    response_model=SuccessResponse[List[PublicRoomTypeOut]],
    summary="List available room types",
    description=(
        "Returns all active room types with public-safe information: "
        "name, description, capacity, pricing, amenities, and photos. "
        "No authentication required."
    ),
)
def list_room_types(
    db: Session = Depends(get_db),
) -> SuccessResponse[List[PublicRoomTypeOut]]:
    svc = PublicBookingService(db)
    room_types = svc.list_active_room_types()
    data = [PublicRoomTypeOut.model_validate(rt) for rt in room_types]
    return SuccessResponse.of(data=data, message="Room types retrieved successfully")


# ---------------------------------------------------------------------------
# GET /public/availability
# ---------------------------------------------------------------------------
@router.get(
    "/availability",
    response_model=SuccessResponse[PublicAvailabilityResponse],
    summary="Check room type availability",
    description=(
        "Check if a specific room type is available for a given date range. "
        "Returns available unit count and estimated pricing. "
        "Uses the same availability logic as the internal management API. "
        "No authentication required."
    ),
)
def check_availability(
    room_type_id: int = Query(..., description="Room type ID to check"),
    check_in_date: date = Query(..., description="Requested check-in date (YYYY-MM-DD)"),
    check_out_date: date = Query(..., description="Requested check-out date (YYYY-MM-DD)"),
    guests: int = Query(1, ge=1, description="Number of guests (used for capacity validation)"),
    db: Session = Depends(get_db),
) -> SuccessResponse[PublicAvailabilityResponse]:
    svc = PublicBookingService(db)
    result = svc.check_availability(
        room_type_id=room_type_id,
        check_in=check_in_date,
        check_out=check_out_date,
        guests=guests,
    )
    return SuccessResponse.of(data=result, message="Availability checked successfully")


# ---------------------------------------------------------------------------
# POST /public/reservations
# ---------------------------------------------------------------------------
@router.post(
    "/reservations",
    response_model=SuccessResponse[PublicReservationResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_booking_limiter)],
    summary="Submit a booking request",
    description=(
        "Create a reservation from a public booking request. "
        "Guest deduplication: if a guest with the provided email already exists "
        "in the system, their profile is reused rather than duplicated. "
        "Pricing is calculated server-side — client-provided amounts are ignored. "
        "Uses SELECT FOR UPDATE SKIP LOCKED for concurrency-safe room assignment. "
        "No authentication required."
    ),
)
def create_public_reservation(
    data: PublicReservationRequest,
    db: Session = Depends(get_db),
) -> SuccessResponse[PublicReservationResponse]:
    svc = PublicBookingService(db)
    reservation = svc.create_reservation(data)
    return SuccessResponse.of(
        data=reservation,
        message="Booking submitted successfully. Your reservation number is "
                f"{reservation.reservation_number}.",
    )
