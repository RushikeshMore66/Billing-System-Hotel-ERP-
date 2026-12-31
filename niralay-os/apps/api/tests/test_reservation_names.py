"""Reservation responses carry the room number and room type name."""

from __future__ import annotations

from datetime import date, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient


def _post(client: TestClient, url: str, body: dict) -> dict:
    r = client.post(url, json=body)
    assert r.status_code == 201, r.text
    return r.json()["data"]


def test_reservation_responses_name_the_room(superuser_client: TestClient) -> None:
    c = superuser_client
    type_name = f"Lake View {uuid4().hex[:6]}"
    room_type = _post(c, "/api/v1/property/room-types", {"name": type_name, "base_price": "2000.00"})
    first, second = (
        _post(c, "/api/v1/property/rooms",
              {"room_number": f"LV-{uuid4().hex[:6]}", "room_type_id": room_type["id"]})
        for _ in range(2)
    )
    guest = _post(c, "/api/v1/guests", {"full_name": "Name Check"})
    res = _post(c, "/api/v1/reservations", {
        "guest_id": guest["id"], "room_type_id": room_type["id"], "room_id": first["id"],
        "check_in_date": date.today().isoformat(),
        "check_out_date": (date.today() + timedelta(days=1)).isoformat(),
        "base_amount": 2000,
    })
    assert (res["room_number"], res["room_type_name"]) == (first["room_number"], type_name)

    moved = c.patch(f"/api/v1/reservations/{res['id']}", json={"room_id": second["id"]}).json()["data"]
    assert moved["room_number"] == second["room_number"]

    listed = c.get("/api/v1/reservations", params={"page_size": 100}).json()["data"]
    row = next(r for r in listed if r["id"] == res["id"])
    assert (row["room_number"], row["room_type_name"]) == (second["room_number"], type_name)
