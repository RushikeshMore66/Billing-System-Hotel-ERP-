"""GST is calculated on the server from the configurable rates."""

from __future__ import annotations

from datetime import date, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def room_type_id(superuser_client: TestClient) -> int:
    r = superuser_client.post(
        "/api/v1/property/room-types",
        json={"name": f"GST {uuid4().hex[:8]}", "base_price": "2000.00"},
    )
    assert r.status_code == 201, r.text
    return r.json()["data"]["id"]


@pytest.fixture()
def guest_id(superuser_client: TestClient) -> int:
    r = superuser_client.post("/api/v1/guests", json={"full_name": "GST Guest"})
    assert r.status_code == 201, r.text
    return r.json()["data"]["id"]


@pytest.fixture()
def specified_premises(superuser_client: TestClient):
    r = superuser_client.patch("/api/v1/settings/business", json={"specified_premises": True})
    assert r.status_code == 200, r.text
    yield
    superuser_client.patch("/api/v1/settings/business", json={"specified_premises": False})


def _book(client: TestClient, guest_id: int, room_type_id: int, base: float, nights: int = 1, **extra) -> dict:
    start = date.today() + timedelta(days=30)
    r = client.post(
        "/api/v1/reservations",
        json={
            "guest_id": guest_id,
            "room_type_id": room_type_id,
            "check_in_date": start.isoformat(),
            "check_out_date": (start + timedelta(days=nights)).isoformat(),
            "base_amount": base,
            **extra,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["data"]


@pytest.mark.parametrize(
    "base,nights,tax",
    [
        (1000, 1, 0),
        (1001, 1, 50.05),
        (2000, 1, 100),
        (7500, 1, 375),
        (7501, 1, 1350.18),
        (9000, 3, 450),  # 3000 a night: the slab is per night, not per stay
    ],
)
def test_reservation_tax_follows_nightly_slab(superuser_client, guest_id, room_type_id, base, nights, tax):
    res = _book(superuser_client, guest_id, room_type_id, base, nights)
    assert res["tax_amount"] == pytest.approx(tax)
    assert res["total_amount"] == pytest.approx(base + tax)


def test_client_supplied_tax_is_ignored(superuser_client, guest_id, room_type_id):
    res = _book(superuser_client, guest_id, room_type_id, 2000, tax_amount=240, total_amount=2240)
    assert (res["tax_amount"], res["total_amount"]) == (100, 2100)


def test_status_change_keeps_saved_tax_and_base_change_recalculates(superuser_client, guest_id, room_type_id):
    res = _book(superuser_client, guest_id, room_type_id, 2000)
    url = f"/api/v1/reservations/{res['id']}"
    superuser_client.patch("/api/v1/settings/business", json={"gst_room_standard_rate": 12})
    try:
        after = superuser_client.patch(url, json={"status": "confirmed"}).json()["data"]
        assert (after["tax_amount"], after["total_amount"]) == (100, 2100)
        after = superuser_client.patch(url, json={"base_amount": 3000}).json()["data"]
        assert (after["tax_amount"], after["total_amount"]) == (360, 3360)
    finally:
        superuser_client.patch("/api/v1/settings/business", json={"gst_room_standard_rate": 5})


def _bill(client: TestClient, items: list[dict], bill_type: str = "mixed") -> dict:
    r = client.post("/api/v1/billing/bills", json={"bill_type": bill_type, "items": items})
    assert r.status_code == 201, r.text
    return r.json()["data"]


def _line(item_type: str, price: float, qty: float = 1, tax_rate: float = 28) -> dict:
    return {"item_type": item_type, "description": item_type, "unit_price": price,
            "quantity": qty, "tax_rate": tax_rate}


def test_bill_lines_use_configured_rates(superuser_client):
    bill = _bill(superuser_client, [
        _line("room_charge", 900, qty=2),
        _line("room_charge", 2000, qty=4),
        _line("room_charge", 8000),
        _line("menu_item", 100),
        _line("laundry", 100, tax_rate=18),  # other services keep the entered rate
    ])
    assert [float(i["tax_rate"]) for i in bill["items"]] == [0, 5, 18, 5, 18]
    assert float(bill["tax_amount"]) == pytest.approx(400 + 1440 + 5 + 18)
    assert float(bill["total_amount"]) == pytest.approx(sum(float(i["total"]) for i in bill["items"]))


def test_specified_premises_restaurant_rate(superuser_client, specified_premises):
    bill = _bill(superuser_client, [_line("menu_item", 100)], "restaurant")
    assert float(bill["items"][0]["tax_rate"]) == 18


def test_saved_lines_keep_their_rate(superuser_client):
    bill = _bill(superuser_client, [_line("menu_item", 100)], "restaurant")
    superuser_client.patch("/api/v1/settings/business", json={"specified_premises": True})
    try:
        r = superuser_client.post(
            f"/api/v1/billing/bills/{bill['id']}/items", json=[_line("menu_item", 200)]
        )
        assert r.status_code == 200, r.text
        assert [float(i["tax_rate"]) for i in r.json()["data"]["items"]] == [5, 18]
    finally:
        superuser_client.patch("/api/v1/settings/business", json={"specified_premises": False})


def test_preview_matches_created_bill(superuser_client):
    items = [_line("room_charge", 2000), _line("menu_item", 333.33, qty=3)]
    preview = superuser_client.post("/api/v1/billing/preview", json=items)
    assert preview.status_code == 200, preview.text
    preview = preview.json()["data"]
    bill = _bill(superuser_client, items)
    for key in ("subtotal", "tax_amount", "total_amount"):
        assert float(preview[key]) == float(bill[key])
    assert [float(i["tax_rate"]) for i in preview["items"]] == [float(i["tax_rate"]) for i in bill["items"]]


def test_gst_rates_endpoint(superuser_client):
    data = superuser_client.get("/api/v1/billing/gst-rates").json()["data"]
    assert data["restaurant_rate"] == 5
    assert data["rates"] == [0, 5, 18]
