"""
Regression tests: Dashboard, Rooms, Reservations and Night Summary must agree.

Bug: the Dashboard showed 30 rooms / 1 occupied / RES-1001 / ₹2.5K revenue from
hardcoded placeholders and audit-log proxies while the real tables were empty,
so Rooms, Reservations and Night Brief all (correctly) showed nothing.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.constants import ReservationSource, ReservationStatus
from app.database.base import Base
from app.models.billing import Bill
from app.models.guest import Guest
from app.models.night_audit import NightAuditReport
from app.models.property import Room, RoomType
from app.models.reservation import Reservation
from app.services.dashboard import (
    OccupancyService,
    ReservationService,
    RestaurantService,
)
from tests.conftest import _TestingSessionLocal

TODAY = date.today()


def _snapshot_count() -> int:
    with _TestingSessionLocal() as s:
        return s.scalar(select(func.count()).select_from(NightAuditReport)) or 0


class TestEmptyDatabaseShowsNothing:
    """With no rooms/reservations/bills the dashboard must show zeros, not fakes."""

    def test_dashboard_services_report_zero_on_empty_db(self) -> None:
        engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        Base.metadata.create_all(bind=engine)
        with sessionmaker(bind=engine)() as db:
            occ = OccupancyService(db).get_kpi()
            assert (occ.total_rooms, occ.occupied_rooms, occ.available_rooms) == (0, 0, 0)
            assert occ.occupancy_pct == 0.0 and occ.current_guests == 0

            assert ReservationService(db).get_today_reservations() == []
            res = ReservationService(db).get_kpi()
            assert (res.today_total, res.today_checkins, res.today_checkouts) == (0, 0, 0)

            rest = RestaurantService(db).get_kpi()
            assert rest.today_revenue == 0.0 and rest.active_orders == 0
        Base.metadata.drop_all(bind=engine)


class TestFourViewsAgree:
    def _seed(self) -> dict:
        # The test DB is shared across the session; seed only once.
        with _TestingSessionLocal() as s:
            if s.scalar(select(RoomType).where(RoomType.name == "Consistency Suite")):
                return {"res": "RES-CONS-1"}
            rt = RoomType(name="Consistency Suite", base_price=Decimal("8000.00"))
            s.add(rt)
            s.flush()
            r1 = Room(room_number="CONS-101", room_type_id=rt.id, status="occupied")
            r2 = Room(room_number="CONS-102", room_type_id=rt.id, status="available")
            s.add_all([r1, r2])
            guest = Guest(full_name="Consistency Guest", phone="+919999911111")
            s.add(guest)
            s.flush()
            s.add(
                Reservation(
                    reservation_number="RES-CONS-1",
                    guest_id=guest.id,
                    room_id=r1.id,
                    room_type_id=rt.id,
                    check_in_date=TODAY,
                    check_out_date=TODAY + timedelta(days=1),
                    nights=1,
                    adults=2,
                    status=ReservationStatus.CHECKED_IN,
                    source=ReservationSource.DIRECT,
                    total_amount=8000,
                )
            )
            s.add_all(
                [
                    Bill(
                        bill_number="CONS-ROOM-1", bill_date=TODAY, bill_type="room",
                        status="paid", subtotal=Decimal("8000"), total_amount=Decimal("8000"),
                        amount_paid=Decimal("8000"), amount_due=Decimal("0"),
                    ),
                    Bill(
                        bill_number="CONS-REST-1", bill_date=TODAY, bill_type="restaurant",
                        status="paid", table_number="T1", subtotal=Decimal("2500"),
                        total_amount=Decimal("2500"), amount_paid=Decimal("2500"),
                        amount_due=Decimal("0"),
                    ),
                ]
            )
            s.commit()
        return {"res": "RES-CONS-1"}

    def test_rooms_reservations_revenue_match_everywhere(
        self, superuser_client: TestClient
    ) -> None:
        seeded = self._seed()
        c = superuser_client

        overview = c.get("/api/v1/dashboard/overview").json()["data"]
        rooms = c.get("/api/v1/property/rooms?size=500").json()
        reservations = c.get("/api/v1/reservations?size=100").json()
        night = c.get(f"/api/v1/night-summary?report_date={TODAY.isoformat()}").json()["data"]

        occ = overview["kpis"]["occupancy"]
        rev = overview["kpis"]["revenue"]
        rest = overview["kpis"]["restaurant"]
        res_kpi = overview["kpis"]["reservation"]

        # Rooms: dashboard == Rooms page == Night Brief
        room_items = rooms["data"]
        assert occ["total_rooms"] == rooms["pagination"]["total"] == night["total_rooms"]
        assert occ["total_rooms"] >= 2
        assert occ["occupied_rooms"] == sum(1 for r in room_items if r["status"] == "occupied")
        assert occ["occupied_rooms"] == night["occupied_rooms"] >= 1
        assert occ["occupancy_pct"] == night["occupancy_pct"]

        # Reservations: the real reservation shows on dashboard AND Reservations page
        listed = {r["reservation_number"] for r in reservations["data"]}
        on_dash = {r["reservation_number"] for r in overview["today_reservations"]}
        assert seeded["res"] in listed
        assert seeded["res"] in on_dash
        assert res_kpi["today_checkins"] == night["check_ins_today"]
        assert res_kpi["today_checkouts"] == night["check_outs_today"]
        assert occ["current_guests"] >= 2

        # Revenue: dashboard == Night Brief, and includes the seeded bills
        assert rest["today_revenue"] == rev["restaurant_revenue"] == night["restaurant_revenue"]
        assert rev["hotel_revenue"] == night["room_revenue"]
        assert rev["other_revenue"] == night["other_revenue"]
        assert night["restaurant_revenue"] >= 2500
        assert night["room_revenue"] >= 8000

    def test_no_placeholder_values_leak(self, superuser_client: TestClient) -> None:
        self._seed()
        overview = superuser_client.get("/api/v1/dashboard/overview").json()["data"]
        for r in overview["today_reservations"]:
            # Old fake rows were RES-(1000+audit id) with a fixed 8000 amount.
            assert not (r["reservation_number"].startswith("RES-1") and r["room_number"] is None
                        and r["guest_name"] == "System Event")


class TestPropertyNameEverywhere:
    def test_night_summary_uses_saved_property_name(self, superuser_client: TestClient) -> None:
        profile = superuser_client.get("/api/v1/property/profile").json()["data"]
        name = profile.get("hotel_name")
        data = superuser_client.get(f"/api/v1/night-summary?report_date={TODAY.isoformat()}").json()["data"]
        if name:
            assert data["property_name"] == name
        else:
            assert data["property_name"] != "Niralay Resort"


class TestNightBriefSnapshotPolicy:
    def test_opening_night_brief_does_not_save_snapshot(self, superuser_client: TestClient) -> None:
        before = _snapshot_count()
        d = date(2026, 1, 5).isoformat()
        for path in (
            f"/api/v1/night-summary?report_date={d}",
            f"/api/v1/night-summary/whatsapp-text?report_date={d}",
            "/api/v1/night-summary/history",
        ):
            assert superuser_client.get(path).status_code == 200
        assert _snapshot_count() == before

    def test_only_finalize_saves_snapshot(self, superuser_client: TestClient) -> None:
        d = date(2026, 1, 6).isoformat()
        before = _snapshot_count()
        assert superuser_client.post(f"/api/v1/night-summary/generate?report_date={d}").status_code == 200
        assert _snapshot_count() == before + 1
        # Finalizing again upserts instead of adding a second row for the date
        assert superuser_client.post(f"/api/v1/night-summary/generate?report_date={d}").status_code == 200
        assert _snapshot_count() == before + 1
