"""ExpenseService pieces the Mini App needs: category edits and recent currencies."""

from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from models import ExpenseSplitType, GroupMemberRole
from services.expense_service import ExpenseService
from services.group_service import GroupService
from shared import ExpenseValidationException


def _result(scalar=None, scalars=()):
    result = MagicMock()
    result.scalar_one_or_none.return_value = scalar
    result.scalars.return_value.all.return_value = list(scalars)
    return result


def _expense():
    expense = MagicMock()
    expense.id, expense.group_id, expense.created_by, expense.payer_id = 7, 12, 42, 42
    expense.amount = Decimal("10.00")
    expense.split_type = ExpenseSplitType.EQUAL
    expense.category = "food_and_drink"
    expense.participants = []
    return expense


@pytest.fixture(autouse=True)
def lock_group():
    with patch.object(GroupService, "lock_group", AsyncMock()) as mock:
        yield mock


def _db_for_update(expense):
    db = AsyncMock()
    db.add = MagicMock()
    db.execute.side_effect = [
        _result(expense),  # unlocked pre-check: the expense
        _result(GroupMemberRole.MEMBER),  # and the requester's role
        _result(expense),  # locked re-read
        _result(GroupMemberRole.MEMBER),
        _result(MagicMock(to_dict=MagicMock(return_value={"is_archived": False}))),  # group
        MagicMock(  # _assert_modifiable: no settled non-payer participant
            **{"scalars.return_value.first.return_value": None}
        ),
        _result(scalars=[42]),  # participant ids
        _result(scalars=[42]),  # current member ids
        _result(expense),  # update_expense: load with participants
        _result(scalars=[]),  # re-fetch participants for is_settled
    ]
    return db


async def test_update_expense_saves_category():
    expense = _expense()
    await ExpenseService.update_expense(_db_for_update(expense), 7, {"category": "transport"}, 42)
    assert expense.category == "transport"


async def test_update_expense_can_clear_category():
    expense = _expense()
    await ExpenseService.update_expense(_db_for_update(expense), 7, {"category": None}, 42)
    assert expense.category is None


async def test_update_expense_without_category_keeps_it():
    expense = _expense()
    await ExpenseService.update_expense(_db_for_update(expense), 7, {"description": "x"}, 42)
    assert expense.category == "food_and_drink"


async def test_get_recent_currencies_newest_first_without_default():
    db = AsyncMock()
    db.execute.return_value = _result(scalars=["IDR", "JPY"])

    assert await ExpenseService.get_recent_currencies(db, 12, exclude="SGD") == ["IDR", "JPY"]

    sql = str(db.execute.await_args.args[0].compile(compile_kwargs={"literal_binds": True}))
    assert "expenses.group_id = 12" in sql
    assert "expenses.currency != 'SGD'" in sql
    assert "GROUP BY expenses.currency" in sql
    assert "ORDER BY max(expenses.created_at) DESC" in sql
    assert "LIMIT 3" in sql


async def test_unknown_category_rejected():
    db = AsyncMock()
    with pytest.raises(ExpenseValidationException, match="Unknown category."):
        await ExpenseService.update_expense(db, 7, {"category": "<b>x"}, 42)
    with pytest.raises(ExpenseValidationException, match="Unknown category."):
        await ExpenseService.create_expense(
            db, {"group_id": 1, "created_by": 42, "category": "nope"}
        )
    db.execute.assert_not_awaited()
    db.commit.assert_not_awaited()
