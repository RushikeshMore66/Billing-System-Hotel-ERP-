"""
Reservation widget service for NiralayOS Dashboard.

Data source: the real Reservation table (via services.dashboard.metrics),
the same queries the Reservations screen and Night Summary use.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from sqlalchemy import select

from app.core.constants import ReservationStatus
from app.models.reservation import Reservation
from app.services.dashboard import metrics
from app.schemas.dashboard import (
    DashboardReservation,
    KPIReservation,
    ReservationTrendPoint,
    ReservationWidget,
)

_WEEKDAY_ABBR = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


class ReservationService:
    """Business logic for the Reservation widget."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_widget(self) -> ReservationWidget:
        kpi = self.get_kpi()
        today_res = self.get_today_reservations()
        trend = self.get_weekly_trend()
        return ReservationWidget(kpi=kpi, today_reservations=today_res, trend=trend)

    def get_kpi(self) -> KPIReservation:
        c = metrics.reservation_counts(self._db, date.today())
        return KPIReservation(
            today_total=c.check_ins,
            today_checkins=c.check_ins,
            today_checkouts=c.check_outs,
            pending_arrivals=c.pending_arrivals,
        )

    def get_today_reservations(self) -> list[DashboardReservation]:
        """In-house guests plus today's arrivals/departures, from real reservations."""
        out: list[DashboardReservation] = []
        for r in metrics.todays_reservations(self._db, date.today(), limit=5):
            created = r.created_at or datetime.now(timezone.utc)
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            out.append(
                DashboardReservation(
                    id=r.id,
                    reservation_number=r.reservation_number,
                    guest_name=r.guest.full_name if r.guest else "Guest",
                    room_number=r.room.room_number if r.room else None,
                    room_type=r.room_type.name if r.room_type else None,
                    check_in=r.check_in_date,
                    check_out=r.check_out_date,
                    nights=r.nights,
                    amount=float(r.total_amount),
                    status=r.status.value if hasattr(r.status, "value") else str(r.status),
                    source=r.source.value if hasattr(r.source, "value") else str(r.source),
                    created_at=created,
                )
            )
        return out

    def get_weekly_trend(self) -> list[ReservationTrendPoint]:
        """Real 7-day trend: bookings created, arrivals and departures per day."""
        today = date.today()
        week_start = today - timedelta(days=today.weekday())
        rows = self._db.scalars(
            select(Reservation).where(Reservation.is_active.is_(True))
        ).all()
        live = [r for r in rows if r.status not in (ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW)]
        departures = metrics.checkout_days(self._db, live)
        trend: list[ReservationTrendPoint] = []
        for i in range(7):
            day = week_start + timedelta(days=i)
            trend.append(
                ReservationTrendPoint(
                    date=day,
                    new_reservations=sum(1 for r in rows if r.created_at is not None and r.created_at.date() == day),
                    check_ins=sum(1 for r in live if r.check_in_date == day),
                    check_outs=departures.count(day),
                )
            )
        return trend
