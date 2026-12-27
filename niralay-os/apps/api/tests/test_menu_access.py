"""Owner and all staff can add dishes and rates; only senior roles can delete."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.constants import ROLE_PERMISSIONS, Role
from app.core.security import create_access_token, hash_password
from app.core.seeder import seed_database
from app.models.audit_log import AuditLog
from app.models.user import User
from app.models.role import Role as RoleModel
from tests.conftest import _TestingSessionLocal


def _staff_headers(role: Role) -> dict[str, str]:
    with _TestingSessionLocal() as db:
        seed_database(db)
        db.commit()
        role_row = db.scalar(select(RoleModel).where(RoleModel.slug == role.value))
        tag = uuid.uuid4().hex[:8]
        user = User(
            username=f"{role.value}_{tag}",
            email=f"{role.value}_{tag}@example.com",
            full_name=f"{role.value} tester",
            password_hash=hash_password("Secure@Pass123!"),
            is_superuser=False,
            status="active",
        )
        user.roles = [role_row]
        db.add(user)
        db.commit()
        token = create_access_token(
            subject=str(user.uuid), role=role.value,
            permissions=[p.value if hasattr(p, "value") else p for p in ROLE_PERMISSIONS[role]],
        )
    return {"Authorization": f"Bearer {token}"}


def _dish(code: str) -> dict:
    return {"item_code": code, "name": f"Dish {code}", "price": 120.0, "food_type": "veg"}


@pytest.mark.parametrize(
    "role",
    [Role.MANAGER, Role.RECEPTIONIST, Role.CASHIER, Role.WAITER, Role.CHEF, Role.HOUSEKEEPING],
)
def test_staff_can_add_dish_and_change_rate(client: TestClient, superuser_client: TestClient, role: Role) -> None:
    h = _staff_headers(role)
    code = f"T-{role.value[:4]}-{uuid.uuid4().hex[:5]}"
    created = client.post("/api/v1/restaurant/menu-items", json=_dish(code), headers=h)
    assert created.status_code == 201, created.text
    item_id = created.json()["data"]["id"]

    listed = client.get("/api/v1/restaurant/menu-items?size=500", headers=h)
    assert listed.status_code == 200
    assert any(i["id"] == item_id for i in listed.json()["data"])

    patched = client.patch(f"/api/v1/restaurant/menu-items/{item_id}", json={"price": 150.0}, headers=h)
    assert patched.status_code == 200, patched.text
    assert float(patched.json()["data"]["price"]) == 150.0

    with _TestingSessionLocal() as db:
        ev = db.scalars(
            select(AuditLog).where(AuditLog.event == "MENU_PRICE_CHANGED", AuditLog.resource_id == str(item_id))
        ).all()
        assert len(ev) == 1 and "120" in ev[0].detail and "150" in ev[0].detail


def test_only_senior_roles_delete_dishes(client: TestClient, superuser_client: TestClient) -> None:
    waiter = _staff_headers(Role.WAITER)
    manager = _staff_headers(Role.MANAGER)
    code = f"DEL-{uuid.uuid4().hex[:6]}"
    item_id = client.post("/api/v1/restaurant/menu-items", json=_dish(code), headers=waiter).json()["data"]["id"]
    assert client.delete(f"/api/v1/restaurant/menu-items/{item_id}", headers=waiter).status_code == 403
    assert client.delete(f"/api/v1/restaurant/menu-items/{item_id}", headers=manager).status_code == 200


def test_viewer_can_read_but_not_edit(client: TestClient, superuser_client: TestClient) -> None:
    h = _staff_headers(Role.VIEWER)
    assert client.get("/api/v1/restaurant/menu-items", headers=h).status_code == 200
    assert client.post("/api/v1/restaurant/menu-items", json=_dish("V-1"), headers=h).status_code == 403
