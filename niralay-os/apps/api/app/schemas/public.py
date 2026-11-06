"""
Public-facing schemas for the NiralayOS public booking API.

SECURITY NOTICE:
  These schemas are intentionally minimal and must NEVER expose:
    - room internal notes
    - housekeeping_status / maintenance_status
    - internal financial data (base_amount, tax_amount, advance_paid)
    - employee or user information
    - private guest identity documents

All request and response shapes for /api/v1/public/* live here.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional, List

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# ===========================================================================
# Outbound: Room Types
# ===========================================================================

class PublicAmenityOut(BaseModel):
    """Amenity — public view (no internal or admin-only fields)."""
    id: int
    name: str
    icon: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class PublicRoomTypeImageOut(BaseModel):
    """Room type photo — public view."""
    image_url: str
    caption: Optional[str] = None
    display_order: int = 0

    model_config = ConfigDict(from_attributes=True)


class PublicRoomTypeOut(BaseModel):
    """
    Room type listing for website / guest-facing surfaces.

    Intentionally excludes:
      - `status` (internal)
      - `extra_bed_charge` raw cost (shown as flag only)
      - `is_active`, `created_at`, `updated_at` (admin fields)
    """
    id: int
    name: str
    description: Optional[str] = None
    max_occupancy: int
    base_price: Decimal
    weekend_price: Optional[Decimal] = None
    extra_bed_allowed: bool
    amenities: List[PublicAmenityOut] = Field(default_factory=list)
    images: List[PublicRoomTypeImageOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# ===========================================================================
# Outbound: Availability
# ===========================================================================

class PublicAvailabilityResponse(BaseModel):
    """
    Availability result for a single room type over a date range.

    `available` is True when at least one room is lockable for the period.
    `available_units` is the count of physically-available, un-booked rooms.
    `price_per_night` is the estimated nightly rate (base or weekend mix).
    `estimated_total` is price_per_night x nights -- no taxes applied at this milestone.
    """
    room_type_id: int
    room_type_name: str
    available: bool
    available_units: int
    nights: int
    price_per_night: Decimal
    estimated_total: Decimal


# ===========================================================================
# Inbound: Public Reservation
# ===========================================================================

class PublicReservationRequest(BaseModel):
    """
    Guest-submitted booking request from the website.

    Guest identity:
      `email` is used for guest deduplication -- if a guest with this email
      already exists in NiralayOS, their profile is reused, not duplicated.
      At least one of `email` or `phone` should be provided so the resort
      can contact the guest.

    Pricing:
      `total_amount` is NOT accepted from the client. It is always calculated
      server-side from RoomType.base_price / weekend_price x nights.
    """
    # Guest identity -- only public-safe fields
    full_name: str = Field(..., min_length=1, max_length=255)
    email: Optional[EmailStr] = Field(None)
    phone: Optional[str] = Field(None, max_length=50)
    nationality: Optional[str] = Field("Indian", max_length=100)

    # Booking details
    room_type_id: int
    check_in_date: date
    check_out_date: date
    adults: int = Field(1, ge=1, le=10)
    children: int = Field(0, ge=0, le=10)
    special_requests: Optional[str] = Field(None, max_length=1000)

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{
                "full_name": "Arjun Mehta",
                "email": "arjun.mehta@example.com",
                "phone": "9123456789",
                "room_type_id": 1,
                "check_in_date": "2026-09-01",
                "check_out_date": "2026-09-04",
                "adults": 2,
                "children": 0,
                "special_requests": "Early check-in if possible",
            }]
        }
    )


# ===========================================================================
# Outbound: Public Reservation Confirmation
# ===========================================================================

class PublicReservationResponse(BaseModel):
    """
    Booking confirmation returned after a successful public reservation.

    Intentionally excludes:
      - room_id, room_number (internal assignment)
      - base_amount, tax_amount, advance_paid (internal financials)
      - notes (internal staff note field)
      - guest.id_type, id_number, date_of_birth (private PII)
    """
    reservation_number: str
    room_type_name: str
    check_in_date: date
    check_out_date: date
    nights: int
    adults: int
    children: int
    status: str
    source: str
    special_requests: Optional[str] = None
    estimated_total: Decimal

    # Echoed guest info (public fields only)
    guest_name: str
    guest_email: Optional[str] = None
    guest_phone: Optional[str] = None
