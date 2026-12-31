"""Unhandled errors must still reach the browser as a readable JSON response."""

from __future__ import annotations

from unittest.mock import patch

from fastapi.testclient import TestClient

from app.core.settings import get_settings
from app.services.billing import BillingService


def test_unhandled_500_has_error_envelope_and_cors_headers(superuser_client: TestClient) -> None:
    origin = get_settings().ALLOWED_ORIGINS[0]
    with patch.object(BillingService, "search", side_effect=RuntimeError("boom")):
        r = superuser_client.get("/api/v1/billing/bills", headers={"Origin": origin})

    assert r.status_code == 500
    assert r.headers["access-control-allow-origin"] == origin
    body = r.json()
    assert body["success"] is False
    assert body["error_code"] == "INTERNAL_SERVER_ERROR"
    assert body["meta"]["request_id"] == r.headers["x-request-id"]
