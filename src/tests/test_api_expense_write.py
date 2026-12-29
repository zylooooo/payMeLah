"""POST /api/groups/{group_id}/expenses and PATCH /api/expenses/{expense_id}."""

from contextlib import contextmanager
from decimal import Decimal
from unittest.mock import ANY, AsyncMock, patch

import pytest

from models import GroupMemberRole
from shared import (
    ExpenseNotEditableException,
    ExpenseNotFoundException,
    InvalidSplitException,
    UnauthorizedActionException,
)
from tests.api_helpers import USER, api_client, as_member, expense_row

R = "api.routers.expenses"


def _member(user_id, first_name, role="member"):
    return {
        "id": user_id - 1000,
        "group_id": 12,
        "user_id": user_id,
        "role": role,
        "joined_at": "2026-09-01T00:00:00+00:00",
        "first_name": first_name,
        "last_name": None,
        "username": first_name.lower(),
    }


MEMBERS = [_member(1001, "Ash", "owner"), _member(1002, "Mei"), _member(1003, "Raj")]
SAVED = expense_row(99, created_by=USER["id"])


def body(**over):
    return {
        "description": "Grab to airport",
        "amount": "32.40",
        "currency": "SGD",
        "category": "transport",
        "expense_date": "2026-09-26",
        "payer_id": 1002,
        "split_type": "equal",
        "participants": [{"user_id": 1001}, {"user_id": 1002}, {"user_id": 1003}],
        **over,
    }


@contextmanager
def services(**overrides):
    """Patch the router's service calls and capture notifications (Plan 2's pattern)."""
    sent = []

    async def fake_notify(*args):
        sent.append(args)

    mocks = {
        "create_expense": AsyncMock(return_value=SAVED),
        "update_expense": AsyncMock(return_value=SAVED),
        "get_expense_by_id": AsyncMock(return_value=SAVED),
        **overrides,
    }
    with (
        patch(f"{R}.GroupService.get_group_members_with_details", AsyncMock(return_value=MEMBERS)),
        patch(f"{R}.notify_group", fake_notify),
        patch.multiple(f"{R}.ExpenseService", **mocks),
    ):
        yield mocks, sent


# ---------- POST /api/groups/{group_id}/expenses ----------


async def test_create_expense_201_and_notifies():
    with as_member(GroupMemberRole.MEMBER), services() as (svc, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body())

    assert r.status_code == 201
    assert r.json() == {"id": 99, "group_id": 12}
    data = svc["create_expense"].await_args.args[1]
    assert data["group_id"] == 12
    assert data["created_by"] == USER["id"]  # from initData, never the body
    assert data["participant_ids"] == [1001, 1002, 1003]
    assert data["amount"] == Decimal("32.40")
    assert data["category"] == "transport"
    assert data["split_data"] is None
    [(bot, chat_id, text, buttons)] = sent
    assert bot is None and chat_id == -100123
    assert (
        text
        == "<b>Ash added Grab to airport</b>\nSGD 32.40 · split equally between 3\nEach owes Mei SGD 10.80"
    )
    assert [label for label, _ in buttons] == ["Open Bali Trip", "Balances"]


async def test_create_expense_passes_split_values():
    shares = body(
        split_type="custom",
        participants=[{"user_id": 1001, "value": "2"}, {"user_id": 1002, "value": "1"}],
    )
    with as_member(GroupMemberRole.MEMBER), services() as (svc, _):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=shares)

    assert r.status_code == 201
    assert svc["create_expense"].await_args.args[1]["split_data"] == {"shares": [2, 1]}


async def test_create_expense_accepts_the_limit():
    with as_member(GroupMemberRole.MEMBER), services() as (svc, _):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body(amount="1000000000"))

    assert r.status_code == 201
    assert svc["create_expense"].await_args.args[1]["amount"] == Decimal("1000000000")


async def test_create_expense_exact_share_as_large_as_the_bill():
    whole_bill = body(
        amount="1000000000",
        split_type="exact",
        participants=[{"user_id": 1001, "value": "1000000000"}],
    )
    with as_member(GroupMemberRole.MEMBER), services() as (svc, _):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=whole_bill)

    assert r.status_code == 201
    data = svc["create_expense"].await_args.args[1]
    assert data["split_data"] == {"amounts": [Decimal("1000000000")]}


async def test_create_expense_non_member_404():
    with as_member(None), services() as (svc, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body())

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    svc["create_expense"].assert_not_awaited()
    assert sent == []


@pytest.mark.parametrize(
    "over",
    [
        {"amount": "0"},
        {"amount": "-1"},
        {"amount": "1.234"},
        {"amount": "1000000000.01"},
        {"currency": "ZZZ"},
        {"category": "snacks"},
        {"surprise": True},
        {
            "participants": [{"user_id": 1001, "value": "50"}, {"user_id": 1002, "value": "49.99"}],
            "split_type": "percentage",
        },
    ],
    ids=[
        "zero",
        "negative",
        "3dp",
        "over-cap",
        "bad-currency",
        "bad-category",
        "unknown-field",
        "percent-99.99",
    ],
)
async def test_create_expense_validation_422(over):
    with as_member(GroupMemberRole.MEMBER), services() as (svc, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body(**over))

    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    svc["create_expense"].assert_not_awaited()
    assert sent == []


@pytest.mark.parametrize(
    "over",
    [{"participants": [{"user_id": 1001}, {"user_id": 4242}]}, {"payer_id": 4242}],
    ids=["participant-not-in-group", "payer-not-in-group"],
)
async def test_create_expense_stranger_422(over):
    with as_member(GroupMemberRole.MEMBER), services() as (svc, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body(**over))

    assert r.status_code == 422
    assert r.json()["error"] == {
        "code": "validation",
        "message": "Payer and participants must be members of this group.",
        "details": {"user_ids": [4242]},
    }
    svc["create_expense"].assert_not_awaited()
    assert sent == []


async def test_create_expense_service_error_sends_nothing():
    boom = AsyncMock(side_effect=InvalidSplitException("Split amounts do not match"))
    with as_member(GroupMemberRole.MEMBER), services(create_expense=boom) as (_, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body())

    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    assert sent == []


# ---------- PATCH /api/expenses/{expense_id} ----------


async def test_update_expense_200_and_notifies():
    with as_member(GroupMemberRole.MEMBER), services() as (svc, sent):
        async with api_client() as c:
            r = await c.patch("/api/expenses/99", json=body(category="food_and_drink"))

    assert r.status_code == 200
    assert r.json() == {"id": 99, "group_id": 12}
    svc["update_expense"].assert_awaited_once_with(ANY, 99, ANY, USER["id"])
    data = svc["update_expense"].await_args.args[2]
    assert data["category"] == "food_and_drink"
    assert data["participant_ids"] == [1001, 1002, 1003]
    assert "created_by" not in data and "group_id" not in data
    [(_, chat_id, text, _)] = sent
    assert chat_id == -100123
    assert text.startswith("<b>Ash edited Grab to airport</b>")


async def test_update_expense_non_member_404():
    with as_member(None), services() as (svc, sent):
        async with api_client() as c:
            r = await c.patch("/api/expenses/99", json=body())

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    svc["update_expense"].assert_not_awaited()
    assert sent == []


async def test_update_expense_missing_404_same_as_foreign():
    missing = AsyncMock(side_effect=ExpenseNotFoundException("Expense with ID 5 not found"))
    with as_member(GroupMemberRole.MEMBER), services(get_expense_by_id=missing) as (_, sent):
        async with api_client() as c:
            gone = await c.patch("/api/expenses/5", json=body())
    with as_member(None), services() as (_, sent2):
        async with api_client() as c:
            foreign = await c.patch("/api/expenses/99", json=body())

    assert gone.status_code == foreign.status_code == 404
    assert gone.json() == foreign.json()  # ids can't be probed
    assert sent == [] and sent2 == []


@pytest.mark.parametrize(
    ("exc", "status", "code"),
    [
        (ExpenseNotEditableException("Cannot modify: someone settled"), 409, "conflict"),
        (
            UnauthorizedActionException(
                "Only the person who added or paid for this, or a group admin, can change it."
            ),
            403,
            "forbidden",
        ),
    ],
    ids=["settled-409", "not-creator-or-payer-403"],
)
async def test_update_expense_refused(exc, status, code):
    with (
        as_member(GroupMemberRole.MEMBER),
        services(update_expense=AsyncMock(side_effect=exc)) as (_, sent),
    ):
        async with api_client() as c:
            r = await c.patch("/api/expenses/99", json=body())

    assert r.status_code == status
    assert r.json()["error"]["code"] == code
    assert sent == []


ARCHIVED = ExpenseNotEditableException("This group is archived.")


async def test_create_expense_archived_group_409():
    boom = AsyncMock(side_effect=ARCHIVED)
    with as_member(GroupMemberRole.MEMBER), services(create_expense=boom) as (_, sent):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=body())

    assert r.status_code == 409
    assert r.json()["error"]["code"] == "conflict"
    assert sent == []


async def test_update_expense_archived_group_409():
    boom = AsyncMock(side_effect=ARCHIVED)
    with as_member(GroupMemberRole.MEMBER), services(update_expense=boom) as (_, sent):
        async with api_client() as c:
            r = await c.patch("/api/expenses/99", json=body())

    assert r.status_code == 409
    assert r.json()["error"]["code"] == "conflict"
    assert sent == []


@pytest.mark.parametrize(
    "over",
    [{"amount": "0"}, {"surprise": True}, {"participants": [{"user_id": 4242}]}],
    ids=["zero", "unknown-field", "stranger"],
)
async def test_update_expense_validation_422(over):
    with as_member(GroupMemberRole.MEMBER), services() as (svc, sent):
        async with api_client() as c:
            r = await c.patch("/api/expenses/99", json=body(**over))

    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    svc["update_expense"].assert_not_awaited()
    assert sent == []
