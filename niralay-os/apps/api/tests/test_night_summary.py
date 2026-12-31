"""
Integration and unit tests for NiralayOS Night Summary, LAN Deploy, and Nightly Scheduler.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.constants import ReservationSource, ReservationStatus
from app.core.lifespan import check_and_run_nightly_audit
from app.core.settings import get_settings
from app.middleware.cors import build_cors_kwargs
from app.models.expense import Expense
from app.models.guest import Guest
from app.models.inventory import InventoryItem
from app.models.property import Room, RoomType
from app.models.reservation import Reservation
from app.models.settings import BusinessSettings
from tests.conftest import _TestingSessionLocal


class TestNightSummaryAuth:
    def test_endpoints_require_auth(self, client: TestClient) -> None:
        orig = client.headers.pop("Authorization", None)
        try:
            for method, path in [
                ("GET", "/api/v1/night-summary"),
                ("POST", "/api/v1/night-summary/generate"),
                ("GET", "/api/v1/night-summary/history"),
                ("POST", "/api/v1/night-summary/send-email"),
                ("GET", "/api/v1/night-summary/whatsapp-text"),
                ("GET", "/api/v1/night-summary/network-info"),
            ]:
                resp = client.request(method, path)
                assert resp.status_code == 401, f"{method} {path} expected 401, got {resp.status_code}"
        finally:
            if orig is not None:
                client.headers["Authorization"] = orig


class TestNightSummaryAggregationAndSnapshot:
    def test_full_aggregation_generate_and_history(self, superuser_client: TestClient) -> None:
        target_date = date(2026, 12, 20)
        date_str = target_date.isoformat()

        # Seed property rooms, guest, reservation, expenses, and low-stock item directly
        with _TestingSessionLocal() as session:
            rt = RoomType(name="NightTest Villa", base_price=Decimal("4000.00"))
            session.add(rt)
            session.flush()

            r1 = Room(room_number="NT-101", room_type_id=rt.id, status="occupied")
            r2 = Room(room_number="NT-102", room_type_id=rt.id, status="available")
            session.add_all([r1, r2])

            guest = Guest(full_name="Aarav Mehta", phone="+919999900001")
            session.add(guest)
            session.flush()

            res_in = Reservation(
                reservation_number="RES-NT-001",
                guest_id=guest.id,
                room_id=r1.id,
                room_type_id=rt.id,
                check_in_date=target_date,
                check_out_date=date(2026, 12, 22),
                nights=2,
                status=ReservationStatus.CHECKED_IN,
                source=ReservationSource.DIRECT,
                total_amount=8000,
            )
            res_out = Reservation(
                reservation_number="RES-NT-002",
                guest_id=guest.id,
                room_id=r2.id,
                room_type_id=rt.id,
                check_in_date=date(2026, 12, 18),
                check_out_date=target_date,
                nights=2,
                status=ReservationStatus.CHECKED_OUT,
                source=ReservationSource.WALK_IN,
                total_amount=8000,
            )
            session.add_all([res_in, res_out])

            exp_cash = Expense(
                description="Fresh Milk & Dairy",
                amount=Decimal("500.00"),
                tax_amount=Decimal("0.00"),
                total_amount=Decimal("500.00"),
                expense_date=target_date,
                payment_method="cash",
            )
            exp_upi = Expense(
                description="Laundry Vendor",
                amount=Decimal("300.00"),
                tax_amount=Decimal("0.00"),
                total_amount=Decimal("300.00"),
                expense_date=target_date,
                payment_method="upi",
            )
            session.add_all([exp_cash, exp_upi])

            low_item = InventoryItem(
                sku="NT-LOW-001",
                name="Coffee Beans 1kg",
                current_stock=Decimal("2"),
                minimum_stock=Decimal("5"),
            )
            session.add(low_item)
            session.commit()
            guest_id = guest.id

        # 1) Restaurant bill — paid via cash (total = 1050.00)
        b1_resp = superuser_client.post(
            "/api/v1/billing/bills",
            json={
                "bill_type": "restaurant",
                "bill_date": date_str,
                "table_number": "T-4",
                "items": [
                    {
                        "item_type": "menu_item",
                        "description": "Masala Dosa",
                        "quantity": 5,
                        "unit_price": 200.0,
                        "tax_rate": 5.0,
                    }
                ],
            },
        )
        assert b1_resp.status_code == 201, b1_resp.text
        b1 = b1_resp.json()["data"]
        assert superuser_client.post(f"/api/v1/billing/bills/{b1['id']}/issue").status_code == 200
        pay1 = superuser_client.post(
            f"/api/v1/billing/bills/{b1['id']}/payments",
            json={"amount": 1050.0, "payment_type": "cash", "payment_date": date_str},
        )
        assert pay1.status_code == 201, pay1.text

        # 2) Room bill — partially paid via UPI (4000.00 + 5% GST = 4200.00, paid = 1500.00)
        b2_resp = superuser_client.post(
            "/api/v1/billing/bills",
            json={
                "bill_type": "room",
                "bill_date": date_str,
                "guest_id": guest_id,
                "items": [
                    {
                        "item_type": "room",
                        "description": "NightTest Villa - 1 Night",
                        "quantity": 1,
                        "unit_price": 4000.0,
                        "tax_rate": 0.0,
                    }
                ],
            },
        )
        assert b2_resp.status_code == 201, b2_resp.text
        b2 = b2_resp.json()["data"]
        assert superuser_client.post(f"/api/v1/billing/bills/{b2['id']}/issue").status_code == 200
        pay2 = superuser_client.post(
            f"/api/v1/billing/bills/{b2['id']}/payments",
            json={"amount": 1500.0, "payment_type": "upi", "payment_date": date_str},
        )
        assert pay2.status_code == 201, pay2.text

        # 3) Issued unpaid bill (total = 500.00)
        b3_resp = superuser_client.post(
            "/api/v1/billing/bills",
            json={
                "bill_type": "other",
                "bill_date": date_str,
                "items": [
                    {
                        "item_type": "service",
                        "description": "Bonfire Setup",
                        "quantity": 1,
                        "unit_price": 500.0,
                        "tax_rate": 0.0,
                    }
                ],
            },
        )
        assert b3_resp.status_code == 201
        b3 = b3_resp.json()["data"]
        assert superuser_client.post(f"/api/v1/billing/bills/{b3['id']}/issue").status_code == 200

        # 4) Voided bill (should count in void_count, excluded from total_billed)
        b4_resp = superuser_client.post(
            "/api/v1/billing/bills",
            json={
                "bill_type": "restaurant",
                "bill_date": date_str,
                "items": [
                    {
                        "item_type": "menu_item",
                        "description": "Mistake Order",
                        "quantity": 1,
                        "unit_price": 999.0,
                    }
                ],
            },
        )
        assert b4_resp.status_code == 201
        b4 = b4_resp.json()["data"]
        assert superuser_client.post(
            f"/api/v1/billing/bills/{b4['id']}/void?reason=Wrong+table",
        ).status_code == 200

        # Query GET /night-summary
        r = superuser_client.get(f"/api/v1/night-summary?report_date={date_str}")
        assert r.status_code == 200, r.text
        data = r.json()["data"]

        assert data["report_date"] == date_str
        assert data["ai_mode"] == "deterministic"
        assert data["total_bills"] == 4
        assert data["paid_count"] == 1
        assert data["partial_count"] == 1
        assert data["issued_count"] == 1
        assert data["void_count"] == 1
        assert data["draft_count"] == 0

        assert data["total_billed"] == 5750.0  # 1050 + 4200 + 500
        assert data["total_collected"] == 2550.0  # 1050 cash + 1500 upi
        assert data["total_pending"] == 3200.0  # 2700 + 500
        assert data["room_revenue"] == 4200.0
        assert data["restaurant_revenue"] == 1050.0
        assert data["other_revenue"] == 500.0

        assert data["expenses_today"] == 800.0
        assert data["cash_collected"] == 1050.0
        assert data["cash_expenses"] == 500.0
        assert data["net_cash_estimate"] == 550.0

        assert data["check_ins_today"] >= 1
        assert data["check_outs_today"] >= 1
        assert data["total_rooms"] >= 2
        assert data["occupied_rooms"] >= 1
        assert data["occupancy_pct"] > 0
        assert data["low_stock_count"] >= 1

        modes = {p["payment_type"]: p["amount"] for p in data["payment_breakdown"]}
        assert modes["cash"] == 1050.0
        assert modes["upi"] == 1500.0

        assert len(data["recent_bills"]) == 4
        assert any(t["description"] == "NightTest Villa - 1 Night" for t in data["top_items"])
        assert data["headline"]
        assert data["narrative"]
        assert len(data["highlights"]) >= 1
        assert len(data["alerts"]) >= 1
        assert "Night Brief" in data["whatsapp_text"]

        # Generate & persist snapshot (twice to verify upsert idempotency)
        g1 = superuser_client.post(f"/api/v1/night-summary/generate?report_date={date_str}")
        assert g1.status_code == 200
        g2 = superuser_client.post(f"/api/v1/night-summary/generate?report_date={date_str}")
        assert g2.status_code == 200

        # History endpoint
        hist_resp = superuser_client.get("/api/v1/night-summary/history?limit=14")
        assert hist_resp.status_code == 200
        hist = hist_resp.json()["data"]
        matching = [h for h in hist if h["report_date"] == date_str]
        assert len(matching) == 1
        assert matching[0]["total_billed"] == 5750.0
        assert matching[0]["total_collected"] == 2550.0

        # WhatsApp text endpoint
        wa_resp = superuser_client.get(f"/api/v1/night-summary/whatsapp-text?report_date={date_str}")
        assert wa_resp.status_code == 200
        wa = wa_resp.json()["data"]
        assert wa["report_date"] == date_str
        assert "Night Brief" in wa["text"]


class TestNightSummaryAIAndEmail:
    def test_gemini_enhancement_and_offline_fallback(
        self, superuser_client: TestClient, monkeypatch
    ) -> None:
        cfg = get_settings()
        monkeypatch.setattr(cfg, "GEMINI_API_KEY", "fake-gemini-key")

        fake_resp = MagicMock()
        fake_resp.raise_for_status.return_value = None
        fake_resp.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": (
                                    '{"headline": "AI Grounded Brief", '
                                    '"narrative": "Exact grounded summary.", '
                                    '"highlights": ["Verified highlight"], '
                                    '"alerts": ["Verified alert"]}'
                                )
                            }
                        ]
                    }
                }
            ]
        }
        fake_client = MagicMock()
        fake_client.__enter__.return_value.post.return_value = fake_resp

        with patch("app.services.night_summary.httpx.Client", return_value=fake_client):
            r = superuser_client.post("/api/v1/night-summary/generate?report_date=2026-12-21")
        assert r.status_code == 200
        data = r.json()["data"]
        assert data["ai_mode"] == "gemini"
        assert data["headline"] == "AI Grounded Brief"

        # Offline / network error falls back cleanly to deterministic
        err_client = MagicMock()
        err_client.__enter__.return_value.post.side_effect = httpx.ConnectError("offline")
        with patch("app.services.night_summary.httpx.Client", return_value=err_client):
            r2 = superuser_client.post("/api/v1/night-summary/generate?report_date=2026-12-21")
        assert r2.status_code == 200
        assert r2.json()["data"]["ai_mode"] == "deterministic"

    def test_send_email_without_smtp_and_with_smtp(
        self, superuser_client: TestClient, monkeypatch
    ) -> None:
        # Configure owner email in BusinessSettings
        patch_resp = superuser_client.patch(
            "/api/v1/settings/business",
            json={
                "owner_report_email": "owner@niralayresort.com",
                "night_audit_time": "22:30",
                "night_audit_enabled": True,
            },
        )
        assert patch_resp.status_code == 200
        bs = patch_resp.json()["data"]
        assert bs["owner_report_email"] == "owner@niralayresort.com"
        assert bs["night_audit_time"] == "22:30"
        assert bs["night_audit_enabled"] is True

        # Without SMTP_HOST -> sent=False, never crashes
        cfg = get_settings()
        monkeypatch.setattr(cfg, "SMTP_HOST", "")
        r_no_smtp = superuser_client.post("/api/v1/night-summary/send-email?report_date=2026-12-22")
        assert r_no_smtp.status_code == 200
        body_no_smtp = r_no_smtp.json()["data"]
        assert body_no_smtp["sent"] is False
        assert "SMTP_HOST" in body_no_smtp["message"]

        # With SMTP_HOST and mocked smtplib.SMTP -> sent=True & emailed_at updated
        monkeypatch.setattr(cfg, "SMTP_HOST", "smtp.example.com")
        monkeypatch.setattr(cfg, "SMTP_PORT", 587)
        monkeypatch.setattr(cfg, "SMTP_USERNAME", "user@example.com")
        monkeypatch.setattr(cfg, "SMTP_PASSWORD", "secret")

        smtp_instance = MagicMock()
        smtp_cm = MagicMock()
        smtp_cm.__enter__.return_value = smtp_instance

        with patch("app.services.night_summary.smtplib.SMTP", return_value=smtp_cm):
            r_sent = superuser_client.post("/api/v1/night-summary/send-email?report_date=2026-12-22")
        assert r_sent.status_code == 200
        body_sent = r_sent.json()["data"]
        assert body_sent["sent"] is True
        assert body_sent["recipient"] == "owner@niralayresort.com"
        smtp_instance.starttls.assert_called_once()
        smtp_instance.login.assert_called_once_with("user@example.com", "secret")
        smtp_instance.send_message.assert_called_once()

        # Verify emailed_at is now stored in summary & history
        summary_after = superuser_client.get("/api/v1/night-summary?report_date=2026-12-22").json()["data"]
        assert summary_after["emailed_to"] == "owner@niralayresort.com"
        assert summary_after["emailed_at"] is not None


class TestBusinessSettingsNightAuditValidation:
    def test_invalid_night_audit_time_rejected(self, superuser_client: TestClient) -> None:
        r = superuser_client.patch(
            "/api/v1/settings/business",
            json={"night_audit_time": "25:99"},
        )
        assert r.status_code == 422


class TestNetworkCorsAndScheduler:
    def test_network_info_endpoint(self, superuser_client: TestClient, monkeypatch) -> None:
        monkeypatch.setenv("NIRALAY_LOCAL", "1")  # LAN URLs exist only on a resort PC
        r = superuser_client.get("/api/v1/night-summary/network-info")
        assert r.status_code == 200
        data = r.json()["data"]
        assert isinstance(data["local_urls"], list)
        assert len(data["local_urls"]) >= 1
        assert isinstance(data["lan_enabled"], bool)
        assert isinstance(data["port"], int)

    def test_cors_allows_private_lan_origins(self) -> None:
        kwargs = build_cors_kwargs()
        regex = kwargs.get("allow_origin_regex")
        assert regex is not None
        pattern = re.compile(regex)
        assert pattern.match("http://192.168.1.50:3000")
        assert pattern.match("http://10.0.0.15:8000")
        assert pattern.match("http://172.16.5.20:3000")
        assert not pattern.match("https://evil.example.com")

    def test_nightly_scheduler_tick(self, db: Session) -> None:
        settings = db.query(BusinessSettings).filter(BusinessSettings.is_active.is_(True)).first()
        if not settings:
            settings = BusinessSettings()
            db.add(settings)
            db.flush()

        settings.night_audit_enabled = True
        settings.night_audit_time = "22:00"
        settings.owner_report_email = ""
        db.flush()

        # Before target time -> does not run
        ran_early = check_and_run_nightly_audit(db, now=datetime(2026, 12, 23, 21, 30))
        assert ran_early is False

        # At/after target time -> generates report
        ran_due = check_and_run_nightly_audit(db, now=datetime(2026, 12, 23, 22, 5))
        assert ran_due is True

        # Second check same day -> already generated, does not duplicate
        ran_dup = check_and_run_nightly_audit(db, now=datetime(2026, 12, 23, 22, 10))
        assert ran_dup is False
