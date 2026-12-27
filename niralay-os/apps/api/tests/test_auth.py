from fastapi.testclient import TestClient

from app.core.settings import get_settings


def test_login_success(client: TestClient, superuser):
    cfg = get_settings()
    response = client.post(
        "/api/v1/auth/login",
        json={"email": cfg.ADMIN_EMAIL, "password": cfg.ADMIN_PASSWORD},
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert "access_token" in data
    assert "refresh_token" in data


def test_login_failure(client: TestClient):
    response = client.post(
        "/api/v1/auth/login",
        json={"email": "wrong@niralayos.com", "password": "wrong"},
    )
    assert response.status_code == 401


def test_get_me(superuser_client: TestClient):
    cfg = get_settings()
    response = superuser_client.get("/api/v1/auth/me")
    assert response.status_code == 200
    assert response.json()["data"]["email"] == cfg.ADMIN_EMAIL


def test_logout(client: TestClient, superuser):
    """Use a separate login session so we don't invalidate the shared superuser_client."""
    cfg = get_settings()
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": cfg.ADMIN_EMAIL, "password": cfg.ADMIN_PASSWORD},
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["data"]["access_token"]

    response = client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200


def test_forgot_and_reset_password_via_smtp(client: TestClient, superuser_client: TestClient):
    from unittest.mock import patch
    from urllib.parse import parse_qs, urlparse

    # Create a disposable user so we don't mutate the seeded owner password during tests
    create_resp = superuser_client.post(
        "/api/v1/users",
        json={
            "username": "smtp_reset_user",
            "email": "smtp.reset@niralayos.com",
            "password": "InitialPassword@123!",
            "full_name": "SMTP Reset User",
        },
    )
    assert create_resp.status_code == 201
    user_id = create_resp.json()["data"]["id"]

    try:
        sent_calls = []

        def fake_send(*, to_email: str, full_name: str, reset_url: str) -> bool:
            sent_calls.append((to_email, full_name, reset_url))
            return True

        with patch("app.services.email.send_password_reset_email", side_effect=fake_send):
            # Unknown email still returns 200 without sending email
            unknown_resp = client.post(
                "/api/v1/auth/forgot-password",
                json={"email": "nobody@niralayos.com"},
            )
            assert unknown_resp.status_code == 200
            assert len(sent_calls) == 0

            # Registered email triggers reset email with ?reset_token=...
            forgot_resp = client.post(
                "/api/v1/auth/forgot-password",
                json={"email": "smtp.reset@niralayos.com"},
            )
            assert forgot_resp.status_code == 200
            assert len(sent_calls) == 1
            to_email, full_name, reset_url = sent_calls[0]
            assert to_email == "smtp.reset@niralayos.com"
            assert full_name == "SMTP Reset User"
            token = parse_qs(urlparse(reset_url).query)["reset_token"][0]

        # Complete reset using the emailed token
        reset_resp = client.post(
            "/api/v1/auth/reset-password",
            json={
                "token": token,
                "new_password": "ResetSuccess@2026!",
                "confirm_password": "ResetSuccess@2026!",
            },
        )
        assert reset_resp.status_code == 200

        # Old password fails, new password succeeds
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"email": "smtp.reset@niralayos.com", "password": "InitialPassword@123!"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"email": "smtp.reset@niralayos.com", "password": "ResetSuccess@2026!"},
            ).status_code
            == 200
        )
    finally:
        superuser_client.delete(f"/api/v1/users/{user_id}")
