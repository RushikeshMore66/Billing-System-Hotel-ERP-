"""
Single source of truth for room / reservation / revenue figures.

The dashboard widgets and the Night Summary both call these helpers, so the
numbers shown on every screen are computed by the same queries and filters
(active rows only, same status exclusions, same revenue rules).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload, selectinload

from app.core.business_day import business_date
from app.core.constants import ReservationStatus
from app.models.billing import Bill
from app.models.property import Room
from app.models.reservation import Reservation, ReservationStatusHistory

_NON_REVENUE_BILL_STATUSES = ("void", "refunded")
_INACTIVE_RESERVATION = (ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW)
_ACTIVE_ORDER_STATUSES = ("draft", "issued", "partially_paid")


# ---------------------------------------------------------------------------
# Rooms
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class RoomCounts:
    total: int
    occupied: int

    @property
    def available(self) -> int:
        return max(self.total - self.occupied, 0)

    @property
    def occupancy_pct(self) -> float:
        return round(self.occupied / self.total * 100, 1) if self.total > 0 else 0.0


def room_counts(db: Session) -> RoomCounts:
    rooms = db.scalars(select(Room).where(Room.is_active.is_(True))).all()
    return RoomCounts(
        total=len(rooms),
        occupied=sum(1 for r in rooms if r.status == "occupied"),
    )


# ---------------------------------------------------------------------------
# Reservations
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ReservationCounts:
    check_ins: int
    check_outs: int
    new_today: int
    pending_arrivals: int
    in_house_guests: int


def _active_reservations(db: Session) -> list[Reservation]:
    # Counting needs columns only; relationships load if a row is actually shown.
    return list(
        db.scalars(
            select(Reservation).options(lazyload("*")).where(Reservation.is_active.is_(True))
        ).all()
    )


def checkout_days(db: Session, reservations: list[Reservation]) -> list[date]:
    """The day each guest left, or is due to leave if still here."""
    left_at = {
        row.reservation_id: row.changed_at
        for row in db.scalars(
            select(ReservationStatusHistory)
            .where(ReservationStatusHistory.to_status == ReservationStatus.CHECKED_OUT.value)
            .order_by(ReservationStatusHistory.changed_at)
        )
    }
    return [
        business_date(left_at[r.id])
        if r.status == ReservationStatus.CHECKED_OUT and r.id in left_at
        else r.check_out_date
        for r in reservations
    ]


def reservation_counts(db: Session, day: date) -> ReservationCounts:
    all_res = _active_reservations(db)
    live = [r for r in all_res if r.status not in _INACTIVE_RESERVATION]
    arrivals = [r for r in live if r.check_in_date == day]
    return ReservationCounts(
        check_ins=len(arrivals),
        check_outs=checkout_days(db, live).count(day),
        new_today=sum(1 for r in all_res if r.created_at is not None and r.created_at.date() == day),
        pending_arrivals=sum(
            1 for r in arrivals
            if r.status in (ReservationStatus.PENDING, ReservationStatus.CONFIRMED)
        ),
        in_house_guests=sum(
            (r.adults or 0) + (r.children or 0)
            for r in live if r.status == ReservationStatus.CHECKED_IN
        ),
    )


def todays_reservations(db: Session, day: date, limit: int = 5) -> list[Reservation]:
    """In-house guests plus arrivals/departures for `day`, newest first."""
    rows = [
        r for r in _active_reservations(db)
        if r.status not in _INACTIVE_RESERVATION
        and (
            r.status == ReservationStatus.CHECKED_IN
            or r.check_in_date == day
            or r.check_out_date == day
        )
    ]
    rows.sort(key=lambda r: (r.created_at is not None, r.created_at), reverse=True)
    return rows[:limit]


# ---------------------------------------------------------------------------
# Revenue
# ---------------------------------------------------------------------------
def bills_between(db: Session, start: date, end: date) -> list[Bill]:
    return list(
        db.scalars(
            select(Bill)
            .options(selectinload(Bill.items), lazyload(Bill.payments))
            .where(Bill.deleted_at.is_(None), Bill.bill_date.between(start, end))
            .order_by(Bill.id.desc())
        ).all()
    )


def bills_for_day(db: Session, day: date) -> list[Bill]:
    return bills_between(db, day, day)


def revenue_bills(bills: Iterable[Bill]) -> list[Bill]:
    return [b for b in bills if b.status not in _NON_REVENUE_BILL_STATUSES]


def outstanding_bills(db: Session, up_to: date | None = None) -> list[Bill]:
    """Issued or part-paid bills still owed; shared by the dashboard and Night Brief."""
    query = select(Bill).options(lazyload("*")).where(
        Bill.is_active.is_(True),
        Bill.status.in_(["issued", "partially_paid"]),
        Bill.amount_due > 0,
    )
    if up_to is not None:
        query = query.where(Bill.bill_date <= up_to)
    return list(db.scalars(query).all())


def split_revenue_by_category(bills: list[Bill]) -> tuple[float, float, float]:
    """Return (room, restaurant, other) billed revenue for the given bills."""
    room_rev = rest_rev = other_rev = 0.0
    for bill in bills:
        total = float(bill.total_amount)
        if bill.bill_type == "room":
            room_rev += total
        elif bill.bill_type == "restaurant":
            rest_rev += total
        elif bill.bill_type == "mixed" and bill.items:
            items_sum = sum(float(i.total) for i in bill.items)
            scale = (total / items_sum) if items_sum > 0 else 1.0
            for item in bill.items:
                val = float(item.total) * scale
                if item.item_type in ("room", "room_charge"):
                    room_rev += val
                elif item.item_type in ("menu_item", "restaurant", "food", "beverage"):
                    rest_rev += val
                else:
                    other_rev += val
        else:
            other_rev += total
    return round(room_rev, 2), round(rest_rev, 2), round(other_rev, 2)


@dataclass(frozen=True)
class DayRevenue:
    room: float
    restaurant: float
    other: float
    collected: float  # amount_paid across revenue bills
    active_restaurant_orders: int
    dine_in_orders: int
    takeaway_orders: int


def day_revenue(db: Session, day: date) -> DayRevenue:
    valid = revenue_bills(bills_for_day(db, day))
    room, rest, other = split_revenue_by_category(valid)
    rest_bills = [b for b in valid if b.bill_type == "restaurant"]
    return DayRevenue(
        room=room,
        restaurant=rest,
        other=other,
        collected=round(sum(float(b.amount_paid) for b in valid), 2),
        active_restaurant_orders=sum(1 for b in rest_bills if b.status in _ACTIVE_ORDER_STATUSES),
        dine_in_orders=sum(1 for b in rest_bills if b.table_number),
        takeaway_orders=sum(1 for b in rest_bills if not b.table_number),
    )
