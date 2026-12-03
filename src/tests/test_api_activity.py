from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest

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


@pytest.fixture(autouse=True)
def payments():
    """Plan 4: /activity also reads payments; empty unless a test says otherwise."""
    with patch("api.routers.me.PaymentService.list_payments", AsyncMock(return_value=[])) as m:
        yield m


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_merges_payments_newest_first(svc, payments):
    svc.return_value = [ROW]  # created 2026-09-26 08:00 UTC
    payments.return_value = [
        {
            "id": 55,
            "group_id": 14,
            "group_name": "Friday Makan",
            "from_user_id": 1002,
            "to_user_id": 1001,
            "from_user": {"id": 1002, "first_name": "Jun", "last_name": None, "username": None},
            "to_user": {"id": 1001, "first_name": "Ash", "last_name": None, "username": "ash"},
            "amount": Decimal("24"),
            "currency": "SGD",
            "payment_date": "2026-09-26",
            "created_at": datetime(2026, 9, 26, 9, tzinfo=timezone.utc),
        }
    ]
    async with api_client(USER) as c:
        r = await c.get("/api/activity", params={"limit": 5})
    first, second = r.json()
    assert (first["kind"], first["id"], first["amount"]) == ("payment", 55, "24.00")
    assert first["from_user"]["display_name"] == "Jun"
    assert first["can_delete"] is True
    assert second["kind"] == "expense"
    assert payments.await_args.kwargs == {
        "limit": 5, "member_id": 1001, "before": None, "group_id": None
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
    assert svc.await_args.args[1:] == (1001, 20, None, None)


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_limit_bounds(svc):
    svc.return_value = []
    async with api_client(USER) as c:
        assert (await c.get("/api/activity", params={"limit": 5})).status_code == 200
        assert (await c.get("/api/activity", params={"limit": 0})).status_code == 422
        assert (await c.get("/api/activity", params={"limit": 101})).status_code == 422


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_pages_with_before_and_filters_by_group(svc, payments):
    svc.return_value = []
    cursor = "2026-09-26T08:00:00+00:00"
    async with api_client(USER) as c:
        r = await c.get("/api/activity", params={"before": cursor, "group_id": 12, "limit": 10})
    assert r.status_code == 200
    when = datetime(2026, 9, 26, 8, tzinfo=timezone.utc)
    assert svc.await_args.args[1:] == (1001, 10, when, 12)
    assert payments.await_args.kwargs == {
        "limit": 10, "member_id": 1001, "before": when, "group_id": 12
    }


@patch("api.routers.me.ExpenseService.get_user_activity", new_callable=AsyncMock)
async def test_activity_rejects_bad_cursor_and_group(svc):
    svc.return_value = []
    async with api_client(USER) as c:
        # A cursor without an offset is ambiguous against timestamptz: refused, never guessed.
        assert (await c.get("/api/activity", params={"before": "2026-09-26T08:00:00"})).status_code == 422
        assert (await c.get("/api/activity", params={"before": "yesterday"})).status_code == 422
        assert (await c.get("/api/activity", params={"group_id": 0})).status_code == 422
        assert (await c.get("/api/activity", params={"group_id": 2**31})).status_code == 422
