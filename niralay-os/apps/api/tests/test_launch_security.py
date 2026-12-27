"""Launch-readiness security regression tests (headers, RBAC, auth mode, Gemini header)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.security import create_access_token, hash_password
from app.core.settings import get_settings
from app.models.user import User
from tests.conftest import _TestingSessionLocal


def test_security_headers_present_on_responses(client: TestClient) -> None:
    resp = client.get("/ping")
    assert resp.status_code == 200
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in resp.headers.get("permissions-policy", "")


def test_rbac_blocks_unprivileged_user_from_sensitive_endpoints(client: TestClient) -> None:
    user_uuid = uuid4()
    unique = user_uuid.hex[:8]
    with _TestingSessionLocal() as session:
        user = User(
            uuid=user_uuid,
            username=f"noperm_{unique}",
            email=f"noperm_{unique}@example.com",
            full_name="No Permission Staff",
            password_hash=hash_password("TestStrongPass!123"),
            status="active",
            is_active=True,
            is_superuser=False,
        )
        session.add(user)
        session.commit()
        user_id = user.id

    try:
        token = create_access_token(
            subject=str(user_uuid),
            role="none",
            permissions=[],
        )
        headers = {"Authorization": f"Bearer {token}"}
        protected = [
            ("GET", "/api/v1/night-summary"),
            ("POST", "/api/v1/night-summary/generate"),
            ("POST", "/api/v1/night-summary/send-email"),
            ("GET", "/api/v1/night-summary/network-info"),
            ("GET", "/api/v1/billing/bills"),
            ("GET", "/api/v1/expenses"),
            ("GET", "/api/v1/guests"),
            ("GET", "/api/v1/reservations"),
            ("GET", "/api/v1/inventory/items"),
        ]
        for method, path in protected:
            resp = client.request(method, path, headers=headers)
            assert resp.status_code == 403, f"{method} {path} expected 403, got {resp.status_code}"
    finally:
        with _TestingSessionLocal() as session:
            existing = session.get(User, user_id)
            if existing is not None:
                session.delete(existing)
                session.commit()


def test_strict_supabase_mode_blocks_local_password_routes(
    client: TestClient, superuser: User, monkeypatch
) -> None:
    monkeypatch.setenv("SUPABASE_AUTH_ENABLED", "true")
    monkeypatch.setenv("SUPABASE_URL", "https://example-project.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "supabase_test_hs256_secret_at_least_32_bytes_long!")
    monkeypatch.setenv("SUPABASE_ALLOW_LOCAL_LOGIN", "false")
    get_settings.cache_clear()
    try:
        r_forgot = client.post("/api/v1/auth/forgot-password", json={"email": superuser.email})
        assert r_forgot.status_code == 403

        r_reset = client.post(
            "/api/v1/auth/reset-password",
            json={
                "token": "x" * 20,
                "new_password": "NewStrongPassword!123",
                "confirm_password": "NewStrongPassword!123",
            },
        )
        assert r_reset.status_code == 403
    finally:
        get_settings.cache_clear()


def test_gemini_api_key_sent_via_header_not_query_string(
    superuser_client: TestClient, monkeypatch
) -> None:
    cfg = get_settings()
    monkeypatch.setattr(cfg, "GEMINI_API_KEY", "super-secret-gemini-key")

    fake_resp = MagicMock()
    fake_resp.raise_for_status.return_value = None
    fake_resp.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": '{"headline":"OK","narrative":"OK.","highlights":[],"alerts":[]}'
                        }
                    ]
                }
            }
        ]
    }
    fake_client = MagicMock()
    mock_post = fake_client.__enter__.return_value.post
    mock_post.return_value = fake_resp

    with patch("app.services.night_summary.httpx.Client", return_value=fake_client):
        r = superuser_client.post("/api/v1/night-summary/generate?report_date=2026-12-25")

    assert r.status_code == 200
    call_args, call_kwargs = mock_post.call_args
    assert "key=" not in call_args[0]
    assert call_kwargs["headers"]["x-goog-api-key"] == "super-secret-gemini-key"
