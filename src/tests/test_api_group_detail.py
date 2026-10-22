from decimal import Decimal
from unittest.mock import AsyncMock, patch

from models import GroupMemberRole
from tests.api_helpers import USER, api_client, as_member, group_row

ROUTER = "api.routers.groups"


def _patches(balance: dict, members: int = 5, expenses: int = 7, payments: int = 2):
    return (
        patch(
            f"{ROUTER}.BalanceService.get_user_balance_in_group", AsyncMock(return_value=balance)
        ),
        patch(f"{ROUTER}.GroupService.get_group_members", AsyncMock(return_value=[{}] * members)),
        patch(
            f"{ROUTER}.ExpenseService.get_expense_count_by_group_id",
            AsyncMock(return_value=expenses),
        ),
        patch(f"{ROUTER}.PaymentService.count_payments", AsyncMock(return_value=payments)),
    )


async def test_get_group_returns_header_fields():
    balance = {
        "net_balance": Decimal("126.4"),
        "owed_by": [{}, {}, {}],
        "owes_to": [],
        "currency": "SGD",
    }
    bal, members, count, payments = _patches(balance)
    with (
        as_member(GroupMemberRole.OWNER, group_row(simplify_debts=True)),
        bal as bal_mock,
        members,
        count,
        payments,
    ):
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12")

    assert r.status_code == 200
    body = r.json()
    assert body["id"] == 12
    assert body["name"] == "Bali Trip"
    assert body["currency"] == "SGD"
    assert body["role"] == "owner"
    assert body["member_count"] == 5
    assert body["expense_count"] == 7
    assert body["payment_count"] == 2
    assert body["my_net"] == "126.40"
    assert body["owed_by_count"] == 3
    assert body["owes_to_count"] == 0
    assert body["is_archived"] is False
    assert bal_mock.await_args.kwargs == {"simplify": True}


async def test_get_group_when_i_owe():
    balance = {"net_balance": Decimal("-8.1"), "owed_by": [], "owes_to": [{}], "currency": "SGD"}
    bal, members, count, payments = _patches(balance, members=3, expenses=1)
    with as_member(GroupMemberRole.MEMBER), bal, members, count, payments:
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12")

    assert r.status_code == 200
    assert r.json()["my_net"] == "-8.10"
    assert r.json()["owes_to_count"] == 1
    assert r.json()["role"] == "member"


async def test_get_group_non_member_404():
    with as_member(None):
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
