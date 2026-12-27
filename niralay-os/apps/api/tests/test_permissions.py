from fastapi.testclient import TestClient

from app.core.security import create_access_token


def test_permission_denied(client: TestClient):
    token = create_access_token(
        subject="00000000-0000-0000-0000-000000000000",
        role="viewer",
        permissions=[],
    )
    response = client.post(
        "/api/v1/roles",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name": "Should Fail",
            "slug": "should_fail",
            "permission_ids": [],
        },
    )
    assert response.status_code in (401, 403)


def test_rbac_cashier_property_and_menu_access(
    superuser_client: TestClient,
    client: TestClient,
):
    roles_resp = superuser_client.get("/api/v1/roles")
    assert roles_resp.status_code == 200
    cashier_role_id = next(
        r["id"] for r in roles_resp.json()["data"] if r["slug"] == "cashier"
    )

    create_resp = superuser_client.post(
        "/api/v1/users",
        json={
            "username": "rbac_cashier_test",
            "email": "rbac.cashier@niralayos.com",
            "password": "CashierPassword@2026!",
            "full_name": "RBAC Cashier",
            "role_ids": [cashier_role_id],
        },
    )
    assert create_resp.status_code == 201
    user_id = create_resp.json()["data"]["id"]

    try:
        login_resp = client.post(
            "/api/v1/auth/login",
            json={"email": "rbac.cashier@niralayos.com", "password": "CashierPassword@2026!"},
        )
        assert login_resp.status_code == 200
        headers = {"Authorization": f"Bearer {login_resp.json()['data']['access_token']}"}

        # Cashier CAN view property rooms, menu items, and bills
        assert client.get("/api/v1/property/rooms", headers=headers).status_code == 200
        assert client.get("/api/v1/restaurant/menu-items", headers=headers).status_code == 200
        assert client.get("/api/v1/billing/bills", headers=headers).status_code == 200

        # Cashier CANNOT manage settings, backups, roles, users, or void bills
        assert client.get("/api/v1/backup/info", headers=headers).status_code == 403
        assert (
            client.patch("/api/v1/settings/business", headers=headers, json={"date_format": "DD/MM/YYYY"}).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/users",
                headers=headers,
                json={
                    "username": "blocked_user",
                    "email": "blocked@niralayos.com",
                    "password": "ValidPassword@2026!",
                    "full_name": "Blocked",
                },
            ).status_code
            == 403
        )
        assert (
            client.delete(
                "/api/v1/restaurant/menu-items/999999",
                headers=headers,
            ).status_code
            == 403
        )
    finally:
        superuser_client.delete(f"/api/v1/users/{user_id}")
