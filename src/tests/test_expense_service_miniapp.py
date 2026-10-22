"""ExpenseService pieces the Mini App needs: category edits and recent currencies."""

from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

from models import ExpenseSplitType
from services.expense_service import ExpenseService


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


def _db_for_update(expense):
    db = AsyncMock()
    db.add = MagicMock()
    db.execute.side_effect = [
        _result(expense),  # _assert_authorized: load the expense
        _result(MagicMock(to_dict=MagicMock(return_value={"is_archived": False}))),  # group
        _result(None),  # _assert_modifiable: no settled non-payer participant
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
