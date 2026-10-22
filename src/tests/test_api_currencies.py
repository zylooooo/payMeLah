from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pycountry

from models import GroupMemberRole
from tests.api_helpers import api_client, as_member, group_row

RECENT = "api.routers.currencies.ExpenseService.get_recent_currencies"
RATE = "api.routers.currencies.CurrencyService.get_rate"
ALL = sorted(c.alpha_3 for c in pycountry.currencies)


async def test_list_currencies_for_a_group():
    rate = AsyncMock(
        side_effect=lambda base, code: {"IDR": Decimal("11765.12"), "JPY": Decimal("109.53")}[code]
    )
    with (
        as_member(GroupMemberRole.MEMBER, group_row(default_currency="SGD")),
        patch(RECENT, AsyncMock(return_value=["IDR", "JPY"])) as recent,
        patch(RATE, rate),
    ):
        async with api_client() as c:
            r = await c.get("/api/currencies", params={"group_id": 12})

    assert r.status_code == 200
    assert r.json() == {
        "default": "SGD",
        "recent": [{"code": "IDR", "rate": "11765.12"}, {"code": "JPY", "rate": "109.53"}],
        "all": ALL,
    }
    recent.assert_awaited_once()
    assert recent.await_args.args[1:] == (12,) and recent.await_args.kwargs == {"exclude": "SGD"}
    assert "SGD" in ALL and "IDR" in ALL


async def test_rate_provider_down_still_lists_and_stops_after_first_failure():
    rate = AsyncMock(side_effect=ValueError("Network error while fetching exchange rates"))
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(RECENT, AsyncMock(return_value=["IDR", "JPY", "MYR"])),
        patch(RATE, rate),
    ):
        async with api_client() as c:
            r = await c.get("/api/currencies", params={"group_id": 12})

    assert r.status_code == 200
    assert [x["rate"] for x in r.json()["recent"]] == [None, None, None]
    assert rate.await_count == 1  # one slow failure per request, not three


async def test_list_currencies_without_group_uses_my_preferred_currency():
    with patch(RECENT, AsyncMock()) as recent:
        async with api_client() as c:  # USER's preferred_currency is "SGD" (user_row)
            r = await c.get("/api/currencies")

    assert r.status_code == 200
    assert r.json()["default"] == "SGD" and r.json()["recent"] == []
    recent.assert_not_awaited()


async def test_list_currencies_non_member_404():
    with as_member(None), patch(RECENT, AsyncMock()) as recent:
        async with api_client() as c:
            r = await c.get("/api/currencies", params={"group_id": 12})

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    recent.assert_not_awaited()


async def test_list_currencies_bad_group_id_422():
    async with api_client() as c:
        r = await c.get("/api/currencies", params={"group_id": "abc"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
