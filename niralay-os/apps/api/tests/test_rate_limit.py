"""Rate limiting on the unauthenticated public booking API."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.settings import get_settings


def test_public_reads_are_rate_limited(client: TestClient, monkeypatch):
    monkeypatch.setattr(get_settings(), "PUBLIC_READ_RATE_LIMIT_PER_MINUTE", 3)
    codes = [client.get("/api/v1/public/room-types").status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200]
    assert codes[3:] == [429, 429]


def test_429_has_retry_after(client: TestClient, monkeypatch):
    monkeypatch.setattr(get_settings(), "PUBLIC_READ_RATE_LIMIT_PER_MINUTE", 1)
    client.get("/api/v1/public/room-types")
    r = client.get("/api/v1/public/room-types")
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) >= 1


def test_limit_zero_disables(client: TestClient, monkeypatch):
    monkeypatch.setattr(get_settings(), "PUBLIC_READ_RATE_LIMIT_PER_MINUTE", 0)
    assert all(client.get("/api/v1/public/room-types").status_code == 200 for _ in range(10))


def test_spoofed_forwarded_header_ignored_by_default(client: TestClient, monkeypatch):
    monkeypatch.setattr(get_settings(), "PUBLIC_READ_RATE_LIMIT_PER_MINUTE", 1)
    client.get("/api/v1/public/room-types", headers={"X-Forwarded-For": "1.1.1.1"})
    r = client.get("/api/v1/public/room-types", headers={"X-Forwarded-For": "2.2.2.2"})
    assert r.status_code == 429


def test_management_api_not_rate_limited(client: TestClient, monkeypatch):
    monkeypatch.setattr(get_settings(), "PUBLIC_READ_RATE_LIMIT_PER_MINUTE", 1)
    codes = {client.get("/api/v1/health").status_code for _ in range(5)}
    assert codes == {200}
