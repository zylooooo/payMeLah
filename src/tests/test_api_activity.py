from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

from tests.api_helpers import USER, api_client

ROW = {
    "id": 1,
    "group_id": 12,
    "group_name": "Bali Trip",
    "description": "Grab to airport",
    "category": "transport",
    "amount": Decimal("40.5"),
    "currency": "SGD",
    "payer": {"id": 1002, "first_name": "Mei", "last_name": None, "username": "mei"},
    "my_net": Decimal("-8.1"),
    "created_at": datetime(2026, 9, 26, 8, tzinfo=timezone.utc),
}


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_items(svc):
    svc.return_value = [ROW, {**ROW, "id": 2, "payer": None}]
    async with api_client(USER) as c:
        r = await c.get("/api/activity")
    assert r.status_code == 200
    first, second = r.json()
    assert first["kind"] == "expense"
    assert first["amount"] == "40.50"
    assert first["my_net"] == "-8.10"
    assert first["payer"] == {"id": 1002, "display_name": "Mei", "username": "mei"}
    assert second["payer"] is None
    assert svc.await_args.args[1:] == (1001, 20)


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_limit_bounds(svc):
    svc.return_value = []
    async with api_client(USER) as c:
        assert (await c.get("/api/activity", params={"limit": 5})).status_code == 200
        assert (await c.get("/api/activity", params={"limit": 0})).status_code == 422
        assert (await c.get("/api/activity", params={"limit": 101})).status_code == 422
