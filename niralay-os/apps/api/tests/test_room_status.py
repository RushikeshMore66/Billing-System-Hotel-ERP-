"""Check-in, check-out and cancel keep the room's status up to date."""

from __future__ import annotations

from datetime import date, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient


def _post(client: TestClient, url: str, body: dict) -> dict:
    r = client.post(url, json=body)
    assert r.status_code == 201, r.text
    return r.json()["data"]


@pytest.fixture()
def stay(superuser_client: TestClient):
    """A confirmed reservation with an assigned, available room."""
    c = superuser_client
    room_type = _post(c, "/api/v1/property/room-types",
                      {"name": f"RS {uuid4().hex[:8]}", "base_price": "2000.00"})

    def room() -> dict:
        return _post(c, "/api/v1/property/rooms",
                     {"room_number": f"RS-{uuid4().hex[:6]}", "room_type_id": room_type["id"]})

    first = room()
    guest = _post(c, "/api/v1/guests", {"full_name": "Room Status Guest"})
    res = _post(c, "/api/v1/reservations", {
        "guest_id": guest["id"], "room_type_id": room_type["id"], "room_id": first["id"],
        "check_in_date": date.today().isoformat(),
        "check_out_date": (date.today() + timedelta(days=3)).isoformat(),
        "base_amount": 6000,
    })
    return {"res": res, "room": first, "new_room": room}


def _set(client: TestClient, res: dict, **changes) -> None:
    r = client.patch(f"/api/v1/reservations/{res['id']}", json=changes)
    assert r.status_code == 200, r.text


def _room(client: TestClient, room: dict) -> tuple[str, str]:
    rooms = client.get("/api/v1/property/rooms", params={"page_size": 100}).json()["data"]
    data = next(r for r in rooms if r["id"] == room["id"])
    return data["status"], data["housekeeping_status"]


def test_check_in_occupies_and_check_out_marks_dirty(superuser_client, stay):
    _set(superuser_client, stay["res"], status="checked_in")
    assert _room(superuser_client, stay["room"]) == ("occupied", "clean")
    _set(superuser_client, stay["res"], status="checked_out")
    assert _room(superuser_client, stay["room"]) == ("available", "dirty")


def test_cancel_frees_a_held_room(superuser_client, stay):
    _set(superuser_client, stay["res"], status="checked_in")
    _set(superuser_client, stay["res"], status="cancelled")
    assert _room(superuser_client, stay["room"]) == ("available", "clean")


def test_cancel_leaves_an_unheld_room_alone(superuser_client, stay):
    superuser_client.patch(f"/api/v1/property/rooms/{stay['room']['id']}", json={"status": "occupied"})
    _set(superuser_client, stay["res"], status="cancelled")  # was only confirmed/pending
    assert _room(superuser_client, stay["room"])[0] == "occupied"


def test_moving_rooms_while_checked_in(superuser_client, stay):
    _set(superuser_client, stay["res"], status="checked_in")
    other = stay["new_room"]()
    _set(superuser_client, stay["res"], room_id=other["id"])
    assert _room(superuser_client, stay["room"]) == ("available", "dirty")
    assert _room(superuser_client, other)[0] == "occupied"
