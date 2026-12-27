from fastapi.testclient import TestClient

def test_list_users(superuser_client: TestClient):
    response = superuser_client.get("/api/v1/users")
    assert response.status_code == 200
    assert "data" in response.json()
    assert len(response.json()["data"]) >= 1

def test_create_user(superuser_client: TestClient):
    response = superuser_client.post(
        "/api/v1/users",
        json={
            "username": "new_user",
            "email": "new@niralayos.com",
            "password": "StrongPassword123!",
            "full_name": "New User"
        }
    )
    assert response.status_code == 201
    assert response.json()["data"]["username"] == "new_user"

def test_get_user(superuser_client: TestClient):
    # Get the user we just created
    list_resp = superuser_client.get("/api/v1/users?search=new_user")
    user_id = list_resp.json()["data"][0]["id"]
    
    response = superuser_client.get(f"/api/v1/users/{user_id}")
    assert response.status_code == 200
    assert response.json()["data"]["email"] == "new@niralayos.com"

def test_deactivate_user(superuser_client: TestClient):
    # Get the user we just created
    list_resp = superuser_client.get("/api/v1/users?search=new_user")
    user_id = list_resp.json()["data"][0]["id"]
    
    response = superuser_client.delete(f"/api/v1/users/{user_id}")
    assert response.status_code == 200
    
    # Try fetching it
    response = superuser_client.get(f"/api/v1/users/{user_id}")
    assert response.status_code == 404


def test_admin_reset_staff_password_and_role(superuser_client: TestClient, client: TestClient):
    create_resp = superuser_client.post(
        "/api/v1/users",
        json={
            "username": "staff_reset_test",
            "email": "staff.reset@niralayos.com",
            "password": "InitialPassword@123!",
            "full_name": "Staff Reset",
        },
    )
    assert create_resp.status_code == 201
    user_id = create_resp.json()["data"]["id"]

    # Weak password must be rejected
    weak_resp = superuser_client.post(
        f"/api/v1/users/{user_id}/reset-password",
        json={"new_password": "short"},
    )
    assert weak_resp.status_code == 422

    # Strong password succeeds and allows immediate login
    reset_resp = superuser_client.post(
        f"/api/v1/users/{user_id}/reset-password",
        json={"new_password": "OwnerSetPass@2026!"},
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["data"]["message"] == "Password updated successfully"

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "staff.reset@niralayos.com", "password": "OwnerSetPass@2026!"},
    )
    assert login_resp.status_code == 200
    assert "access_token" in login_resp.json()["data"]

    # Cleanup
    superuser_client.delete(f"/api/v1/users/{user_id}")


def test_non_owner_cannot_create_or_manage_staff_accounts(
    superuser_client: TestClient,
    client: TestClient,
):
    # Owner creates an Admin (non-owner) account
    roles_resp = superuser_client.get("/api/v1/roles")
    admin_role_id = next(
        (r["id"] for r in roles_resp.json()["data"] if r["slug"] == "admin"),
        None,
    )
    create_admin_resp = superuser_client.post(
        "/api/v1/users",
        json={
            "username": "non_owner_admin",
            "email": "nonowner.admin@niralayos.com",
            "password": "AdminPassword@2026!",
            "full_name": "Non Owner Admin",
            "role_ids": [admin_role_id] if admin_role_id else [],
        },
    )
    assert create_admin_resp.status_code == 201
    admin_user_id = create_admin_resp.json()["data"]["id"]

    # Log in as the non-owner Admin
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "nonowner.admin@niralayos.com", "password": "AdminPassword@2026!"},
    )
    assert login_resp.status_code == 200
    headers = {"Authorization": f"Bearer {login_resp.json()['data']['access_token']}"}

    # Non-owner must be blocked from creating, editing, resetting password, or deleting users
    assert (
        client.post(
            "/api/v1/users",
            headers=headers,
            json={
                "username": "unauthorized_staff",
                "email": "unauth.staff@niralayos.com",
                "password": "ValidPassword@2026!",
                "full_name": "Unauthorized Staff",
            },
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/users/{admin_user_id}",
            headers=headers,
            json={"designation": "Escalated"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/users/{admin_user_id}/reset-password",
            headers=headers,
            json={"new_password": "AnotherPassword@2026!"},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/api/v1/users/{admin_user_id}", headers=headers).status_code == 403
    )

    # Cleanup as Owner
    superuser_client.delete(f"/api/v1/users/{admin_user_id}")
