"""ExpenseService.get_user_nets powers the "you lent / you borrowed" column of the Group home feed."""

from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

from services.expense_service import ExpenseService

ME = 1001


def _db(share_rows):
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=share_rows))
    return db


def _e(id, amount, payer_id):
    return {"id": id, "amount": Decimal(amount), "payer_id": payer_id}


async def test_nets_follow_the_activity_rule():
    expenses = [
        _e(1, "32.40", 1002),  # Mei paid, my share 8.10  -> -8.10
        _e(2, "84.00", ME),  # I paid, my share 21.00   -> +63.00
        _e(3, "20.00", ME),  # I paid, not a participant -> +20.00
        _e(4, "120.00", 1003),  # Jun paid, I'm not in it   -> absent
    ]
    db = _db([(1, Decimal("8.10")), (2, Decimal("21.00"))])

    nets = await ExpenseService.get_user_nets(db, expenses, ME)

    assert nets == {1: Decimal("-8.10"), 2: Decimal("63.00"), 3: Decimal("20.00")}
    sql = str(db.execute.await_args.args[0])
    assert "expense_participants.expense_id IN" in sql
    assert "expense_participants.user_id =" in sql


async def test_empty_page_skips_the_query():
    db = AsyncMock()

    assert await ExpenseService.get_user_nets(db, [], ME) == {}
    db.execute.assert_not_awaited()
