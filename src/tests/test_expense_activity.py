from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

from services.expense_service import ExpenseService

WHEN = datetime(2026, 9, 26, 8, tzinfo=timezone.utc)


def _expense(id, amount, payer_id):
    e = MagicMock()
    e.id, e.group_id, e.description, e.category = id, 12, f"Expense {id}", "transport"
    e.amount, e.currency, e.payer_id, e.created_at = Decimal(amount), "SGD", payer_id, WHEN
    return e


def _user(id, name):
    u = MagicMock()
    u.to_dict.return_value = {"id": id, "first_name": name, "last_name": None, "username": None}
    return u


async def _run(rows):
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=rows))
    return await ExpenseService.get_user_activity(db, 1001, limit=20)


async def test_i_paid_and_share_means_i_lent_the_rest():
    [item] = await _run(
        [(_expense(1, "90.00", 1001), "Bali Trip", _user(1001, "Ash"), Decimal("30.00"))]
    )
    assert item["my_net"] == Decimal("60.00")
    assert item["group_name"] == "Bali Trip"
    assert item["payer"]["id"] == 1001


async def test_someone_else_paid_means_i_borrowed_my_share():
    [item] = await _run(
        [(_expense(2, "40.50", 1002), "Bali Trip", _user(1002, "Mei"), Decimal("8.10"))]
    )
    assert item["my_net"] == Decimal("-8.10")


async def test_i_paid_but_am_not_a_participant_means_i_lent_everything():
    [item] = await _run([(_expense(3, "20.00", 1001), "Bali Trip", _user(1001, "Ash"), None)])
    assert item["my_net"] == Decimal("20.00")


async def test_deleted_payer_is_none():
    [item] = await _run([(_expense(4, "10.00", None), "Bali Trip", None, Decimal("5.00"))])
    assert item["payer"] is None
    assert item["my_net"] == Decimal("-5.00")


async def test_query_scopes_to_my_groups_and_my_expenses():
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=[]))
    await ExpenseService.get_user_activity(db, 1001, limit=20)
    sql = str(db.execute.await_args.args[0])
    assert "group_members.user_id =" in sql  # only groups I still belong to
    assert "expenses.payer_id =" in sql and " OR " in sql  # I paid OR I'm a participant
    assert "ORDER BY expenses.created_at DESC, expenses.id DESC" in sql  # stable pages


async def test_before_and_group_id_narrow_the_query():
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=[]))
    await ExpenseService.get_user_activity(db, 1001, limit=20, before=WHEN, group_id=12)
    sql = str(db.execute.await_args.args[0])
    assert "expenses.created_at <" in sql
    assert "expenses.group_id =" in sql
    # The membership join stays, so a group I'm not in returns nothing.
    assert "group_members.user_id =" in sql
