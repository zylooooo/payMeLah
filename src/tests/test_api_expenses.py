from decimal import Decimal
from unittest.mock import ANY, AsyncMock, patch

from models import GroupMemberRole
from shared import ExpenseNotFoundException, UnauthorizedActionException
from tests.api_helpers import OTHER, USER, api_client, as_member, user_row

SVC = "api.routers.expenses.ExpenseService"
USERS = "api.routers.expenses.UserService.get_user_by_id"
CURRENCY = "api.routers.expenses.CurrencyService.describe_conversion"


def expense_row(id: int = 1, **overrides) -> dict:
    """ExpenseService.get_expense_by_id / get_expenses_by_group_id-shaped dict."""
    row = {
        "id": id,
        "group_id": 12,
        "description": "Grab to airport",
        "amount": Decimal("32.40"),
        "currency": "SGD",
        "payer_id": OTHER["id"],
        "expense_date": "2026-09-26",
        "category": "transport",
        "split_type": "equal",
        "created_by": OTHER["id"],
        "created_at": "2026-09-26T06:40:00+00:00",
        "updated_at": "2026-09-26T06:40:00+00:00",
        "is_settled": False,
    }
    return {**row, **overrides}


# ---------- GET /api/groups/{group_id}/expenses ----------


async def test_list_group_expenses_shapes_items():
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{SVC}.get_expenses_by_group_id", AsyncMock(return_value=[expense_row()])) as listed,
        patch(f"{SVC}.get_expense_count_by_group_id", AsyncMock(return_value=21)) as counted,
        patch(f"{SVC}.get_user_nets", AsyncMock(return_value={1: Decimal("-8.1")})),
        patch(USERS, AsyncMock(return_value=user_row(OTHER))),
    ):
        async with api_client(USER) as client:
            r = await client.get(
                "/api/groups/12/expenses", params={"category": "transport", "limit": 5, "offset": 5}
            )

    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 21
    [item] = body["items"]
    assert item["id"] == 1
    assert item["description"] == "Grab to airport"
    assert item["amount"] == "32.40"
    assert item["currency"] == "SGD"
    assert item["category"] == "transport"
    assert item["split_type"] == "equal"
    assert item["expense_date"] == "2026-09-26"
    assert item["created_at"].startswith("2026-09-26T06:40:00")
    assert item["payer"] == {"id": OTHER["id"], "display_name": "Mei", "username": "mei"}
    assert item["my_net"] == "-8.10"
    assert listed.await_args.kwargs == {"limit": 5, "offset": 5, "category": "transport"}
    assert counted.await_args.kwargs == {"category": "transport"}


async def test_list_group_expenses_handles_legacy_rows():
    """Bot-era rows: no category, no description, payer's user row gone, caller not involved."""
    legacy = expense_row(category=None, description=None, payer_id=4242)
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{SVC}.get_expenses_by_group_id", AsyncMock(return_value=[legacy])),
        patch(f"{SVC}.get_expense_count_by_group_id", AsyncMock(return_value=1)),
        patch(f"{SVC}.get_user_nets", AsyncMock(return_value={})),
        patch(USERS, AsyncMock(return_value=None)),
    ):
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12/expenses")

    assert r.status_code == 200
    [item] = r.json()["items"]
    assert item["category"] is None
    assert item["description"] is None
    assert item["payer"] is None
    assert item["my_net"] is None


async def test_list_group_expenses_rejects_unknown_category():
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12/expenses", params={"category": "bribes"})

    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"


async def test_list_group_expenses_rejects_limit_over_100():
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12/expenses", params={"limit": 101})

    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"


async def test_list_group_expenses_non_member_404():
    with as_member(None), patch(f"{SVC}.get_expenses_by_group_id", AsyncMock()) as listed:
        async with api_client(USER) as client:
            r = await client.get("/api/groups/12/expenses")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    listed.assert_not_awaited()


# ---------- GET /api/expenses/{expense_id} ----------


def participant_row(user: dict, share: str, settled: bool = False) -> dict:
    """ExpenseService.get_expense_participants-shaped dict ('id' is the participant row)."""
    return {
        "id": 500 + user["id"],
        "expense_id": 1,
        "user_id": user["id"],
        "share_amount": Decimal(share),
        "split_percentage": None,
        "is_settled": settled,
        "settled_at": None,
        "username": user["username"],
        "first_name": user["first_name"],
        "last_name": user["last_name"],
    }


def detail_patches(
    expense: dict, can_edit=True, can_delete=True, settlements=False, conversion=None
):
    return (
        patch(f"{SVC}.get_expense_by_id", AsyncMock(return_value=expense)),
        patch(
            f"{SVC}.get_expense_participants",
            AsyncMock(
                return_value=[participant_row(USER, "16.20"), participant_row(OTHER, "16.20")]
            ),
        ),
        patch(f"{SVC}.can_modify_expense", AsyncMock(return_value=(can_edit, ""))),
        patch(f"{SVC}.can_delete_expense", AsyncMock(return_value=(can_delete, ""))),
        patch(f"{SVC}.has_related_settlements", AsyncMock(return_value=settlements)),
        patch(CURRENCY, AsyncMock(return_value=conversion)),
    )


async def test_get_expense_returns_detail_with_permissions():
    p = detail_patches(expense_row())
    with as_member(GroupMemberRole.MEMBER), p[0], p[1], p[2], p[3], p[4], p[5]:
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/1")

    assert r.status_code == 200
    body = r.json()
    assert body["group_id"] == 12
    assert body["group_name"] == "Bali Trip"
    assert body["amount"] == "32.40"
    assert body["payer"] == {"id": OTHER["id"], "display_name": "Mei", "username": "mei"}
    assert body["created_by"]["id"] == OTHER["id"]
    assert body["participants"][0] == {
        "user": {"id": USER["id"], "display_name": "Ash", "username": "ash"},
        "share": "16.20",
        "percentage": None,
        "is_settled": False,
    }
    assert body["can_edit"] is True
    assert body["can_delete"] is True
    assert body["may_be_settled"] is False
    assert body["conversion"] is None


async def test_get_expense_foreign_currency_and_settlement_warning():
    conversion = {"currency": "SGD", "amount": Decimal("612.00"), "rate": Decimal("11764.71")}
    expense = expense_row(amount=Decimal("7200000.00"), currency="IDR")
    p = detail_patches(expense, can_edit=False, settlements=True, conversion=conversion)
    with as_member(GroupMemberRole.MEMBER), p[0], p[1], p[2], p[3], p[4], p[5] as conv:
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/1")

    body = r.json()
    assert body["conversion"] == {"currency": "SGD", "amount": "612.00", "rate": "11764.71"}
    assert body["can_edit"] is False
    assert body["may_be_settled"] is True
    conv.assert_awaited_once_with(Decimal("7200000.00"), "IDR", "SGD")


async def test_get_expense_read_only_skips_settlement_query():
    p = detail_patches(expense_row(), can_edit=False, can_delete=False)
    with as_member(GroupMemberRole.MEMBER), p[0], p[1], p[2], p[3], p[4] as settled, p[5]:
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/1")

    assert r.json()["can_delete"] is False
    assert r.json()["may_be_settled"] is False
    settled.assert_not_awaited()


async def test_get_expense_looks_up_payer_outside_participants():
    """Payer 1003 isn't a participant; creator 4242's user row is gone."""
    raj = {"id": 1003, "first_name": "Raj", "last_name": None, "username": None}
    p = detail_patches(expense_row(payer_id=1003, created_by=4242))
    lookup = AsyncMock(side_effect=lambda db, uid: user_row(raj) if uid == 1003 else None)
    with (
        as_member(GroupMemberRole.MEMBER),
        p[0],
        p[1],
        p[2],
        p[3],
        p[4],
        p[5],
        patch(USERS, lookup),
    ):
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/1")

    assert r.status_code == 200
    assert r.json()["payer"] == {"id": 1003, "display_name": "Raj", "username": None}
    assert r.json()["created_by"] is None


async def test_get_expense_non_member_404():
    with as_member(None), patch(f"{SVC}.get_expense_by_id", AsyncMock(return_value=expense_row())):
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/1")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    assert r.json()["error"]["message"] == "Expense not found"  # same text either way: no id probing


async def test_get_expense_missing_404():
    missing = AsyncMock(side_effect=ExpenseNotFoundException("Expense with ID 999 not found"))
    with as_member(GroupMemberRole.MEMBER), patch(f"{SVC}.get_expense_by_id", missing):
        async with api_client(USER) as client:
            r = await client.get("/api/expenses/999")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    assert r.json()["error"]["message"] == "Expense not found"  # same text either way: no id probing


async def test_get_expense_out_of_range_id_is_422():
    async with api_client(USER) as client:
        r = await client.get("/api/expenses/0")

    assert r.status_code == 422


# ---------- DELETE /api/expenses/{expense_id} ----------


def capture_notifications():
    """A real async function (not AsyncMock), so Starlette's BackgroundTasks awaits it."""
    sent: list[tuple] = []

    async def fake_notify(*args):
        sent.append(args)

    return sent, patch("api.routers.expenses.notify_group", fake_notify)


async def test_delete_expense_schedules_group_notification():
    sent, notify_patch = capture_notifications()
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{SVC}.get_expense_by_id", AsyncMock(return_value=expense_row())),
        patch(f"{SVC}.delete_expense", AsyncMock(return_value=True)) as deleted,
        notify_patch,
    ):
        async with api_client(USER) as client:
            r = await client.delete("/api/expenses/1")

    assert r.status_code == 204
    assert r.content == b""
    deleted.assert_awaited_once_with(ANY, 1, USER["id"])
    [(bot, chat_id, text, buttons)] = sent
    assert bot is None  # app.state.bot defaults to None in tests
    assert chat_id == -100123
    assert text.startswith("<b>Ash deleted Grab to airport</b>")
    assert [label for label, _ in buttons] == ["Open Bali Trip", "Balances"]


async def test_delete_expense_forbidden_sends_nothing():
    sent, notify_patch = capture_notifications()
    refuse = AsyncMock(
        side_effect=UnauthorizedActionException(
            "You can only modify expenses you created or paid for."
        )
    )
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{SVC}.get_expense_by_id", AsyncMock(return_value=expense_row())),
        patch(f"{SVC}.delete_expense", refuse),
        notify_patch,
    ):
        async with api_client(USER) as client:
            r = await client.delete("/api/expenses/1")

    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"
    assert sent == []


async def test_delete_expense_non_member_404():
    sent, notify_patch = capture_notifications()
    with (
        as_member(None),
        patch(f"{SVC}.get_expense_by_id", AsyncMock(return_value=expense_row())),
        patch(f"{SVC}.delete_expense", AsyncMock()) as deleted,
        notify_patch,
    ):
        async with api_client(USER) as client:
            r = await client.delete("/api/expenses/1")

    assert r.status_code == 404
    deleted.assert_not_awaited()
    assert sent == []


async def test_delete_expense_missing_404():
    sent, notify_patch = capture_notifications()
    missing = AsyncMock(side_effect=ExpenseNotFoundException("Expense with ID 1 not found"))
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{SVC}.get_expense_by_id", missing),
        notify_patch,
    ):
        async with api_client(USER) as client:
            r = await client.delete("/api/expenses/1")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    assert sent == []
