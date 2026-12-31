"""Night Brief: collections from payments, early check-outs, and dashboard-matching pending bills."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient


def _today() -> date:
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def _post(client: TestClient, url: str, body: dict) -> dict:
    r = client.post(url, json=body)
    assert r.status_code in (200, 201), r.text
    return r.json()["data"]


def _brief(client: TestClient, day: date) -> dict:
    return client.get("/api/v1/night-summary", params={"report_date": day.isoformat()}).json()["data"]


def _bill(client: TestClient, day: date, price: float) -> dict:
    return _post(client, "/api/v1/billing/bills", {
        "bill_type": "restaurant", "bill_date": day.isoformat(),
        "items": [{"item_type": "menu_item", "description": "Thali", "quantity": 1,
                   "unit_price": price, "tax_rate": 5.0}],
    })


def test_collected_today_is_payments_not_bills(superuser_client: TestClient) -> None:
    before = _brief(superuser_client, _today())["total_collected"]
    old = _bill(superuser_client, _today() - timedelta(days=3), 1000)
    _bill(superuser_client, _today(), 5000)  # billed today, nothing paid
    superuser_client.post(f"/api/v1/billing/bills/{old['id']}/issue")
    _post(superuser_client, f"/api/v1/billing/bills/{old['id']}/payments",
          {"amount": 400, "payment_type": "cash"})
    assert _brief(superuser_client, _today())["total_collected"] == before + 400


def test_pending_matches_dashboard(superuser_client: TestClient) -> None:
    old = _bill(superuser_client, _today() - timedelta(days=5), 200)
    superuser_client.post(f"/api/v1/billing/bills/{old['id']}/issue")
    finance = superuser_client.get("/api/v1/dashboard/overview").json()["data"]["kpis"]["finance"]
    brief = _brief(superuser_client, _today())
    assert finance["pending_count"] > 0
    assert brief["pending_count"] == finance["pending_count"]
    assert brief["total_pending"] == finance["pending_payments"]


def test_early_check_out_counts_on_the_day_it_happens(superuser_client: TestClient) -> None:
    c = superuser_client
    scheduled = _today() + timedelta(days=4)
    before_today = _brief(c, _today())["check_outs_today"]
    before_scheduled = _brief(c, scheduled)["check_outs_today"]

    room_type = _post(c, "/api/v1/property/room-types",
                      {"name": f"NB {uuid4().hex[:8]}", "base_price": "2000.00"})
    guest = _post(c, "/api/v1/guests", {"full_name": "Early Leaver"})
    res = _post(c, "/api/v1/reservations", {
        "guest_id": guest["id"], "room_type_id": room_type["id"],
        "check_in_date": _today().isoformat(), "check_out_date": scheduled.isoformat(),
        "base_amount": 8000,
    })
    for new_status in ("checked_in", "checked_out"):
        r = c.patch(f"/api/v1/reservations/{res['id']}", json={"status": new_status})
        assert r.status_code == 200, r.text

    assert _brief(c, _today())["check_outs_today"] == before_today + 1
    assert _brief(c, scheduled)["check_outs_today"] == before_scheduled
