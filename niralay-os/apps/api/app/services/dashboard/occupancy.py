"""
Occupancy widget service for NiralayOS Dashboard.

Computes hotel and restaurant occupancy metrics.

Data sources: the real Room and Reservation tables (via services.dashboard.metrics),
the same queries the Night Summary uses. No hardcoded room counts.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from datetime import date

from app.services.dashboard import metrics
from app.schemas.dashboard import (
    KPIOccupancy,
    OccupancyTrendPoint,
    OccupancyWidget,
)


class OccupancyService:
    """Business logic for the Occupancy widget."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_widget(self) -> OccupancyWidget:
        kpi = self.get_kpi()
        trend = self.get_hourly_trend(kpi)
        return OccupancyWidget(kpi=kpi, trend=trend)

    def get_kpi(self) -> KPIOccupancy:
        """Occupancy from real rooms; guests from checked-in reservations."""
        rooms = metrics.room_counts(self._db)
        res = metrics.reservation_counts(self._db, date.today())
        return KPIOccupancy(
            total_rooms=rooms.total,
            occupied_rooms=rooms.occupied,
            available_rooms=rooms.available,
            occupancy_pct=rooms.occupancy_pct,
            current_guests=res.in_house_guests,
        )

    def get_hourly_trend(self, kpi: KPIOccupancy | None = None) -> list[OccupancyTrendPoint]:
        """
        Return a 7-point intra-day occupancy trend (6am to 12am).

        Hotel occupancy is derived from the current occupancy pct with a
        realistic hourly distribution curve typical for Indian hotels.
        Restaurant occupancy follows meal-service peaks.
        """
        kpi = kpi or self.get_kpi()
        base_hotel_pct = kpi.occupancy_pct

        # Hourly multipliers relative to base (reflects typical check-in/out patterns)
        hotel_curve = [0.60, 0.80, 0.92, 0.92, 1.00, 1.00, 0.97]
        restaurant_curve = [0.12, 0.50, 1.00, 0.65, 0.85, 1.00, 0.35]

        hours = ["6am", "9am", "12pm", "3pm", "6pm", "9pm", "12am"]

        return [
            OccupancyTrendPoint(
                hour=hours[i],
                hotel_pct=round(min(base_hotel_pct * hotel_curve[i], 100.0), 1),
                restaurant_pct=round(restaurant_curve[i] * 100.0, 1),
            )
            for i in range(7)
        ]
