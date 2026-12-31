"""The dashboard overview stays cheap: each query is a round trip to the database."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import event

from tests.conftest import _test_engine


def test_overview_query_count_and_monthly_revenue(superuser_client: TestClient) -> None:
    c = superuser_client
    bill = c.post("/api/v1/billing/bills", json={
        "bill_type": "restaurant", "bill_date": datetime.now(timezone.utc).date().isoformat(),
        "items": [{"item_type": "menu_item", "description": "Thali", "quantity": 1,
                   "unit_price": 100, "tax_rate": 5}],
    }).json()["data"]
    c.post(f"/api/v1/billing/bills/{bill['id']}/issue")
    before = c.get("/api/v1/dashboard/overview").json()["data"]["charts"]["monthly_revenue"][-1]["total"]
    c.post(f"/api/v1/billing/bills/{bill['id']}/payments", json={"amount": 105, "payment_type": "cash"})

    queries: list[str] = []

    def record(conn, cursor, statement, *args) -> None:
        queries.append(statement)

    event.listen(_test_engine, "before_cursor_execute", record)
    try:
        data = c.get("/api/v1/dashboard/overview").json()["data"]
    finally:
        event.remove(_test_engine, "before_cursor_execute", record)

    assert data["charts"]["monthly_revenue"][-1]["total"] == before + 105
    assert len(data["charts"]["monthly_revenue"]) == 6
    assert len(queries) <= 45, len(queries)
