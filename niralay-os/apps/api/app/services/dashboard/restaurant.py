"""
Restaurant widget service for NiralayOS Dashboard.

Restaurant revenue and orders come from real restaurant bills (via
services.dashboard.metrics), the same rules the Night Summary uses.
"""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.services.dashboard import metrics
from app.schemas.dashboard import (
    KPIRestaurant,
    RestaurantWidget,
    RevenueTrendPoint,
)

_WEEKDAY_ABBR = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


class RestaurantService:
    """Business logic for the Restaurant widget."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_widget(self) -> RestaurantWidget:
        kpi = self.get_kpi()
        trend = self.get_weekly_trend()
        return RestaurantWidget(kpi=kpi, trend=trend)

    def get_kpi(self) -> KPIRestaurant:
        d = metrics.day_revenue(self._db, date.today())
        return KPIRestaurant(
            active_orders=d.active_restaurant_orders,
            today_revenue=d.restaurant,
            dine_in_orders=d.dine_in_orders,
            room_service_orders=0,  # no room-service flag on bills yet
            takeaway_orders=d.takeaway_orders,
        )

    def get_weekly_trend(self) -> list[RevenueTrendPoint]:
        today = date.today()
        week_start = today - timedelta(days=today.weekday())
        by_day: dict[date, list] = {}
        for bill in metrics.bills_between(
            self._db, week_start - timedelta(days=7), week_start + timedelta(days=6)
        ):
            by_day.setdefault(bill.bill_date, []).append(bill)

        def restaurant_revenue(day: date) -> float:
            valid = metrics.revenue_bills(by_day.get(day, []))
            return metrics.split_revenue_by_category(valid)[1]

        trend: list[RevenueTrendPoint] = []
        for i in range(7):
            this_day = week_start + timedelta(days=i)
            last_day = this_day - timedelta(days=7)
            trend.append(
                RevenueTrendPoint(
                    day=_WEEKDAY_ABBR[i],
                    date=this_day,
                    revenue=restaurant_revenue(this_day),
                    last_week=restaurant_revenue(last_day),
                )
            )
        return trend
