from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest

import bot.utils.nudge_limiter as nl
from bot.utils.nudge import NotOwed, NudgeCooldown, NudgeUndeliverable
from models import GroupMemberRole
from tests.api_helpers import USER, api_client, as_member, group_row

GET_BALANCES = "api.routers.balances.BalanceService.get_group_balances"
SEND = "api.routers.balances.send_nudge"


@pytest.fixture(autouse=True)
def reset():
    nl.clear_all()


def balances_data(**overrides) -> dict:
    """BalanceService.get_group_balances-shaped dict: Mei owes Ash 30, ex-member 1009 owes Mei 5."""
    data = {
        "group": group_row(),
        "members": [
            {
                "user_id": 1001,
                "username": "ash",
                "first_name": "Ash",
                "last_name": None,
                "balance": Decimal("30.00"),
            },
            {
                "user_id": 1002,
                "username": "mei",
                "first_name": "Mei",
                "last_name": None,
                "balance": Decimal("-25.00"),
            },
        ],
        "debts": [
            {"from_user_id": 1002, "to_user_id": 1001, "amount": Decimal("30.00")},
            {"from_user_id": 1009, "to_user_id": 1002, "amount": Decimal("5.00")},
        ],
        "currency": "SGD",
        "conversion_warnings": [],
        "total_spend": Decimal("60.00"),
        "per_currency_totals": {"SGD": Decimal("60.00")},
        "requesting_user_stats": {
            "total_paid": Decimal("60.00"),
            "total_share": Decimal("30.00"),
            "net_balance": Decimal("30.00"),
            "payments_sent": Decimal("10.00"),
            "payments_received": Decimal("4.50"),
        },
        "simplified_count": 2,
        "categories": [
            {"category": "food_and_drink", "total": Decimal("60.00"), "my_share": Decimal("20.00")}
        ],
    }
    return {**data, **overrides}


# ---------- GET /api/groups/{group_id}/balances ----------


async def test_get_balances_shape():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(GET_BALANCES, AsyncMock(return_value=balances_data())) as svc,
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances")
    assert r.status_code == 200
    body = r.json()
    assert svc.await_args.args[1:] == (12, 1001)
    assert svc.await_args.kwargs == {"simplify": True}
    assert body["group_name"] == "Bali Trip"
    assert body["simplified"] is True
    assert body["default_simplified"] is True
    assert body["group_simplifies"] is True
    assert body["simplified_count"] == 2
    assert body["members"][1] == {
        "user": {"id": 1002, "display_name": "Mei", "username": "mei"},
        "balance": "-25.00",
    }
    assert body["debts"][0] == {
        "from_user": {"id": 1002, "display_name": "Mei", "username": "mei"},
        "to_user": {"id": 1001, "display_name": "Ash", "username": "ash"},
        "amount": "30.00",
        "nudge_retry_after_seconds": None,
    }
    assert body["my"] == {
        "total_paid": "60.00",
        "total_share": "30.00",
        "net_balance": "30.00",
        "payments_sent": "10.00",
        "payments_received": "4.50",
    }
    assert body["categories"][0] == {
        "category": "food_and_drink",
        "total": "60.00",
        "my_share": "20.00",
    }


async def test_get_balances_ex_member_in_raw_view_gets_placeholder_name():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(GET_BALANCES, AsyncMock(return_value=balances_data())),
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances", params={"simplified": "false"})
    assert r.json()["debts"][1]["from_user"] == {
        "id": 1009,
        "display_name": "User 1009",
        "username": None,
    }


async def test_get_balances_explicit_toggle_overrides_default():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(GET_BALANCES, AsyncMock(return_value=balances_data())) as svc,
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances", params={"simplified": "false"})
    assert svc.await_args.kwargs == {"simplify": False}
    assert r.json()["simplified"] is False
    assert r.json()["default_simplified"] is True


async def test_get_balances_default_falls_back_to_user_preference():
    group = group_row(simplify_debts=False)  # user_row(USER) prefers simplified
    with (
        as_member(GroupMemberRole.MEMBER, group),
        patch(GET_BALANCES, AsyncMock(return_value=balances_data(group=group))) as svc,
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances")
    assert svc.await_args.kwargs == {"simplify": True}
    assert r.json()["group_simplifies"] is False
    assert r.json()["default_simplified"] is True


async def test_get_balances_exposes_nudge_cooldown_on_debts_owed_to_me():
    nl.claim_nudge(1001, 1002, 12)
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(GET_BALANCES, AsyncMock(return_value=balances_data())),
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances")
    to_me, between_others = r.json()["debts"]
    assert 86000 < to_me["nudge_retry_after_seconds"] <= 86400
    assert between_others["nudge_retry_after_seconds"] is None


async def test_get_balances_non_member_404():
    with as_member(None), patch(GET_BALANCES, AsyncMock()) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    svc.assert_not_awaited()


# ---------- GET /api/groups/{group_id}/balances/with/{user_id} ----------

PAIR = "api.routers.balances.BalanceService.get_pair_breakdown"


async def test_pair_breakdown_shape():
    data = {
        "currency": "SGD",
        "total": Decimal("5.00"),
        "items": [
            {
                "kind": "expense",
                "id": 7,
                "description": "Dinner",
                "category": "food_and_drink",
                "date": date(2026, 12, 3),
                "amount": Decimal("15.00"),
            },
            {
                "kind": "payment",
                "id": 3,
                "description": None,
                "category": None,
                "date": date(2026, 12, 1),
                "amount": Decimal("-10.00"),
            },
        ],
    }
    with as_member(GroupMemberRole.MEMBER), patch(PAIR, AsyncMock(return_value=data)) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances/with/1002")
    assert r.status_code == 200
    assert svc.await_args.args[1:] == (12, 1001, 1002)
    body = r.json()
    assert body["currency"] == "SGD" and body["total"] == "5.00"
    assert body["items"][0] == {
        "kind": "expense",
        "id": 7,
        "description": "Dinner",
        "category": "food_and_drink",
        "date": "2026-12-03",
        "amount": "15.00",
    }
    assert body["items"][1]["amount"] == "-10.00" and body["items"][1]["category"] is None


async def test_pair_breakdown_self_422():
    with as_member(GroupMemberRole.MEMBER), patch(PAIR, AsyncMock()) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances/with/1001")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    svc.assert_not_awaited()


async def test_pair_breakdown_oversized_user_id_422():
    with as_member(GroupMemberRole.MEMBER), patch(PAIR, AsyncMock()) as svc:
        async with api_client(USER) as c:
            r = await c.get(f"/api/groups/12/balances/with/{2**63}")
    assert r.status_code == 422
    svc.assert_not_awaited()


async def test_pair_breakdown_non_member_404():
    with as_member(None), patch(PAIR, AsyncMock()) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances/with/1002")
    assert r.status_code == 404
    svc.assert_not_awaited()


# ---------- POST /api/groups/{group_id}/nudges ----------


async def test_create_nudge_204():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(SEND, AsyncMock(return_value={"id": 1002})) as send,
    ):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002, "simplified": False})
    assert r.status_code == 204
    kwargs = send.await_args.kwargs
    assert (kwargs["nudgee_id"], kwargs["simplify"]) == (1002, False)
    assert kwargs["group"]["id"] == 12 and kwargs["nudger"]["id"] == 1001
    assert send.await_args.args[1] is None  # app.state.bot is None in tests


async def test_create_nudge_uses_default_view_when_not_given():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(SEND, AsyncMock(return_value={"id": 1002})) as send,
    ):
        async with api_client(USER) as c:
            await c.post("/api/groups/12/nudges", json={"user_id": 1002})
    assert send.await_args.kwargs["simplify"] is True


async def test_create_nudge_cooldown_429():
    left = timedelta(hours=17, minutes=59, seconds=30)
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(SEND, AsyncMock(side_effect=NudgeCooldown(left))),
    ):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002})
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "rate_limited"
    assert r.json()["error"]["details"] == {"retry_after_seconds": 64770}


async def test_create_nudge_not_owed_422():
    with as_member(GroupMemberRole.MEMBER), patch(SEND, AsyncMock(side_effect=NotOwed())):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002})
    assert r.status_code == 422
    assert r.json()["error"] == {
        "code": "validation",
        "message": "They don't owe you anything in this group right now.",
        "details": None,
    }


async def test_create_nudge_undeliverable_409():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(SEND, AsyncMock(side_effect=NudgeUndeliverable("Mei"))),
    ):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002})
    assert r.status_code == 409
    assert (
        r.json()["error"]["message"] == "Couldn't reach Mei. They may need to start the bot first."
    )


async def test_create_nudge_rejects_unknown_fields():
    with as_member(GroupMemberRole.MEMBER), patch(SEND, AsyncMock()) as send:
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002, "amount": "5"})
    assert r.status_code == 422
    send.assert_not_awaited()


async def test_create_nudge_non_member_404():
    with as_member(None), patch(SEND, AsyncMock()) as send:
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 1002})
    assert r.status_code == 404
    send.assert_not_awaited()


async def test_giant_user_id_is_422():
    with as_member(GroupMemberRole.MEMBER), patch(SEND, AsyncMock()) as send:
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/nudges", json={"user_id": 10**30})
    assert r.status_code == 422
    send.assert_not_awaited()


# ---------- GET /api/groups/{group_id}/balances/bills ----------

BILLS = "api.routers.balances.BalanceService.get_category_bills"


async def test_category_bills_shape():
    data = {
        "currency": "SGD",
        "categories": [
            {"category": "food_and_drink", "total": Decimal("22"), "my_share": Decimal("5.5")}
        ],
        "items": [
            {
                "id": 7,
                "description": "Satay",
                "category": "food_and_drink",
                "date": date(2026, 9, 26),
                "payer": {"id": 1002, "first_name": "Mei", "last_name": None, "username": "mei"},
                "amount": Decimal("22"),
                "my_share": Decimal("5.5"),
                "original": {"currency": "MYR", "amount": Decimal("74.8")},
            },
            {
                "id": 8,
                "description": None,
                "category": "other",
                "date": date(2026, 9, 25),
                "payer": None,
                "amount": Decimal("4"),
                "my_share": Decimal("0"),
                "original": None,
            },
        ],
    }
    with as_member(GroupMemberRole.MEMBER), patch(BILLS, AsyncMock(return_value=data)) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances/bills")
    assert r.status_code == 200
    assert svc.await_args.args[1:] == (12, 1001)
    body = r.json()
    assert body["currency"] == "SGD"
    assert body["categories"] == [
        {"category": "food_and_drink", "total": "22.00", "my_share": "5.50"}
    ]
    assert body["items"][0] == {
        "id": 7,
        "description": "Satay",
        "category": "food_and_drink",
        "date": "2026-09-26",
        "payer": {"id": 1002, "display_name": "Mei", "username": "mei"},
        "amount": "22.00",
        "my_share": "5.50",
        "original": {"currency": "MYR", "amount": "74.80"},
    }
    assert body["items"][1]["payer"] is None
    assert body["items"][1]["original"] is None


async def test_category_bills_non_member_404():
    with as_member(None), patch(BILLS, AsyncMock()) as svc:
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/balances/bills")
    assert r.status_code == 404
    svc.assert_not_awaited()
