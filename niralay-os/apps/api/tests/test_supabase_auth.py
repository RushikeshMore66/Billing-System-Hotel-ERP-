"""Tests for hybrid Supabase Auth JWT verification and auth mode controls."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import create_access_token
from app.core.settings import Settings, get_settings
from app.core.supabase_auth import clear_jwks_cache
from app.models.user import User
from app.repositories.user import UserRepository

TEST_SUPABASE_URL = "https://example-project.supabase.co"
TEST_SUPABASE_SECRET = "supabase_test_hs256_secret_at_least_32_bytes_long!"


def _make_hs256_supabase_token(
    *,
    sub: str,
    email: str,
    secret: str = TEST_SUPABASE_SECRET,
    issuer: str = f"{TEST_SUPABASE_URL}/auth/v1",
    audience: str = "authenticated",
    expires_delta: timedelta = timedelta(minutes=15),
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": sub,
        "email": email,
        "aud": audience,
        "iss": issuer,
        "role": "authenticated",
        "session_id": str(uuid4()),
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


@pytest.fixture()
def supabase_env(monkeypatch):
    """Enable hybrid Supabase Auth settings for the duration of a test."""
    monkeypatch.setenv("SUPABASE_AUTH_ENABLED", "true")
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", TEST_SUPABASE_SECRET)
    monkeypatch.setenv("SUPABASE_JWT_AUDIENCE", "authenticated")
    monkeypatch.setenv("SUPABASE_ALLOW_LOCAL_LOGIN", "true")
    get_settings.cache_clear()
    clear_jwks_cache()
    yield
    get_settings.cache_clear()
    clear_jwks_cache()


def test_auth_config_endpoint_exposes_only_public_fields(client: TestClient, supabase_env):
    res = client.get("/api/v1/auth/config")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data == {
        "supabase_auth_enabled": True,
        "allow_local_login": True,
        "supabase_url": TEST_SUPABASE_URL,
    }
    assert "secret" not in str(data).lower()


def test_supabase_hs256_auto_links_user_and_authenticates(
    client: TestClient,
    superuser: User,
    supabase_env,
):
    from tests.conftest import _TestingSessionLocal

    sb_uid = uuid4()
    token = _make_hs256_supabase_token(sub=str(sb_uid), email=superuser.email)

    try:
        res = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200
        assert res.json()["data"]["email"] == superuser.email

        # Confirm supabase_user_id was persisted on the local user record.
        with _TestingSessionLocal() as check_db:
            reloaded = UserRepository(check_db).get_by_email(superuser.email)
            assert reloaded is not None
            assert reloaded.supabase_user_id == sb_uid

        # Logout via Supabase token should succeed cleanly without local session row.
        logout_res = client.post(
            "/api/v1/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert logout_res.status_code == 200

        # Mismatched identity claiming the same email must be rejected.
        other_token = _make_hs256_supabase_token(sub=str(uuid4()), email=superuser.email)
        mismatch_res = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {other_token}"},
        )
        assert mismatch_res.status_code == 401
    finally:
        # Reset link so other tests remain completely clean.
        with _TestingSessionLocal() as cleanup_db:
            u = UserRepository(cleanup_db).get_by_email(superuser.email)
            if u is not None:
                u.supabase_user_id = None
                cleanup_db.commit()


def test_supabase_rejects_unregistered_email(client: TestClient, supabase_env):
    token = _make_hs256_supabase_token(
        sub=str(uuid4()),
        email="stranger@example.com",
    )
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 403


def test_supabase_rejects_expired_and_bad_audience(client: TestClient, superuser: User, supabase_env):
    expired = _make_hs256_supabase_token(
        sub=str(uuid4()),
        email=superuser.email,
        expires_delta=timedelta(minutes=-5),
    )
    assert (
        client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code
        == 401
    )

    wrong_aud = _make_hs256_supabase_token(
        sub=str(uuid4()),
        email=superuser.email,
        audience="wrong-audience",
    )
    assert (
        client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {wrong_aud}"}).status_code
        == 401
    )


def test_supabase_rs256_jwks_verification(client: TestClient, superuser: User, supabase_env):
    from tests.conftest import _TestingSessionLocal

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    sb_uid = uuid4()
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(sb_uid),
            "email": superuser.email,
            "aud": "authenticated",
            "iss": f"{TEST_SUPABASE_URL}/auth/v1",
            "role": "authenticated",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=10)).timestamp()),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "test-key-1"},
    )

    fake_client = SimpleNamespace(
        get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=public_key)
    )

    try:
        with patch("app.core.supabase_auth._get_jwk_client", return_value=fake_client):
            res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
            assert res.status_code == 200
            assert res.json()["data"]["email"] == superuser.email
    finally:
        with _TestingSessionLocal() as cleanup_db:
            u = UserRepository(cleanup_db).get_by_email(superuser.email)
            if u is not None:
                u.supabase_user_id = None
                cleanup_db.commit()


def test_disabling_local_login_blocks_password_routes_and_local_tokens(
    client: TestClient,
    superuser: User,
    supabase_env,
    monkeypatch,
):
    monkeypatch.setenv("SUPABASE_ALLOW_LOCAL_LOGIN", "false")
    get_settings.cache_clear()

    login_res = client.post(
        "/api/v1/auth/login",
        json={"email": superuser.email, "password": "Admin@NiralayOS2024!"},
    )
    assert login_res.status_code == 403

    refresh_res = client.post("/api/v1/auth/refresh", json={"refresh_token": "dummy"})
    assert refresh_res.status_code == 403

    local_token = create_access_token(
        subject=str(superuser.uuid),
        role="super_admin",
        permissions=["*"],
    )
    me_res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {local_token}"})
    assert me_res.status_code == 401


def test_production_config_requires_supabase_endpoint_when_enabled():
    with pytest.raises(ValueError, match="SUPABASE_URL"):
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            SECRET_KEY="x" * 40,
            ADMIN_PASSWORD="StrongProdPassword!987",
            DATABASE_URL="postgresql://postgres:realpass@db.example.com:5432/postgres?sslmode=require",
            ALLOWED_ORIGINS=["https://app.example.com"],
            SUPABASE_AUTH_ENABLED=True,
            SUPABASE_URL="",
            SUPABASE_JWKS_URL="",
            SUPABASE_JWT_SECRET="",
        )


def test_auth_config_includes_publishable_key_when_set(client: TestClient, supabase_env, monkeypatch):
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key_123")
    get_settings.cache_clear()

    res = client.get("/api/v1/auth/config")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["supabase_auth_enabled"] is True
    assert data["allow_local_login"] is True
    assert data["supabase_url"] == TEST_SUPABASE_URL
    assert data["supabase_publishable_key"] == "sb_publishable_test_key_123"


def test_local_server_auto_detects_supabase_db_url(tmp_path, monkeypatch):
    import local_server

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("NIRALAY_USE_ENV_DB", raising=False)

    # Placeholder URLs are ignored
    env_file = tmp_path / ".env"
    env_file.write_text(
        "DATABASE_URL=postgresql://postgres.ref:<YOUR_DB_PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require\n",
        encoding="utf-8",
    )
    assert local_server._resolve_env_database_url(tmp_path) == ""

    # Real Supabase / postgres:// URLs are normalized and picked up automatically
    env_file.write_text(
        "DATABASE_URL=postgres://postgres.ref:realpass@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require\n",
        encoding="utf-8",
    )
    assert (
        local_server._resolve_env_database_url(tmp_path)
        == "postgresql://postgres.ref:realpass@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )
