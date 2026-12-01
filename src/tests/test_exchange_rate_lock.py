"""Expense writes stamp the exchange rate (group currency per 1 unit of expense currency)."""

from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from models import ExpenseSplitType
from services.currency_service import CurrencyService
from services.expense_service import ExpenseService
from services.group_service import GroupService
from shared import ExchangeRateUnavailableException


def _create_db():
    db = AsyncMock()
    db.add = MagicMock()
    return db


def _data(currency):
    return {
        "group_id": 1,
        "created_by": 5,
        "payer_id": 5,
        "amount": Decimal("10.00"),
        "currency": currency,
        "description": "x",
        "category": None,
        "expense_date": date(2026, 12, 1),
        "split_type": ExpenseSplitType.EQUAL,
        "participant_ids": [5],
    }


def _patch_group(group_currency):
    return (
        patch.object(
            GroupService,
            "get_group_by_id",
            AsyncMock(return_value={"default_currency": group_currency, "is_archived": False}),
        ),
        patch.object(GroupService, "is_member", AsyncMock(return_value=True)),
    )


async def _create(currency, group_currency, db=None):
    db = db or _create_db()
    db.scalar.return_value = group_currency  # the FOR SHARE currency read
    p1, p2 = _patch_group(group_currency)
    with p1, p2:
        await ExpenseService.create_expense(db, _data(currency))
    return db


async def test_create_foreign_expense_locks_rate():
    get_rate = AsyncMock(return_value=Decimal("3.26"))
    with patch.object(CurrencyService, "get_rate", get_rate):
        db = await _create("SGD", "MYR")
    get_rate.assert_awaited_once_with("SGD", "MYR")
    assert db.add.call_args_list[0].args[0].exchange_rate == Decimal("3.26")


async def test_create_group_currency_expense_rate_is_one():
    boom = AsyncMock(side_effect=AssertionError)
    with patch.object(CurrencyService, "_get_rates_for_base", boom):
        db = await _create("SGD", "SGD")
    assert db.add.call_args_list[0].args[0].exchange_rate == Decimal("1")


async def test_create_expense_rate_unavailable_saves_nothing():
    get_rate = AsyncMock(side_effect=ExchangeRateUnavailableException("down"))
    db = _create_db()
    db.scalar.return_value = "MYR"
    p1, p2 = _patch_group("MYR")
    with p1, p2, patch.object(CurrencyService, "get_rate", get_rate):
        with pytest.raises(ExchangeRateUnavailableException):
            await ExpenseService.create_expense(db, _data("SGD"))
    db.add.assert_not_called()
    db.commit.assert_not_awaited()


def _result(scalar=None, scalars=()):
    result = MagicMock()
    result.scalar_one_or_none.return_value = scalar
    result.scalars.return_value.all.return_value = list(scalars)
    return result


def _update_db(expense, group_currency="MYR"):
    db = AsyncMock()
    db.add = MagicMock()
    db.scalar = AsyncMock(return_value=group_currency)
    db.execute.side_effect = [
        _result(expense),
        _result(MagicMock(to_dict=MagicMock(return_value={"is_archived": False}))),
        _result(None),
        _result(scalars=[42]),
        _result(scalars=[42]),
        _result(expense),
        _result(scalars=[]),
    ]
    return db


def _expense():
    e = MagicMock()
    e.id, e.group_id, e.created_by, e.payer_id = 7, 12, 42, 42
    e.amount = Decimal("10.00")
    e.currency = "SGD"
    e.exchange_rate = Decimal("3.26")
    e.split_type = ExpenseSplitType.EQUAL
    e.participants = [MagicMock(user_id=42)]
    return e


async def test_update_currency_refetches_rate():
    expense = _expense()
    get_rate = AsyncMock(return_value=Decimal("4.40"))
    with patch.object(CurrencyService, "get_rate", get_rate):
        await ExpenseService.update_expense(_update_db(expense), 7, {"currency": "USD"}, 42)
    get_rate.assert_awaited_once_with("USD", "MYR")
    assert expense.exchange_rate == Decimal("4.40")


async def test_update_amount_keeps_rate():
    expense = _expense()
    get_rate = AsyncMock()
    with patch.object(CurrencyService, "get_rate", get_rate):
        await ExpenseService.update_expense(
            _update_db(expense), 7, {"amount": Decimal("20.00")}, 42
        )
    get_rate.assert_not_awaited()
    assert expense.exchange_rate == Decimal("3.26")


async def test_update_same_currency_does_not_fetch_rate():
    expense = _expense()
    get_rate = AsyncMock()
    with patch.object(CurrencyService, "get_rate", get_rate):
        await ExpenseService.update_expense(_update_db(expense), 7, {"currency": "SGD"}, 42)
    get_rate.assert_not_awaited()
    assert expense.exchange_rate == Decimal("3.26")


async def test_update_rate_failure_mutates_nothing():
    expense = _expense()
    db = _update_db(expense)
    get_rate = AsyncMock(side_effect=ExchangeRateUnavailableException("down"))
    with patch.object(CurrencyService, "get_rate", get_rate):
        with pytest.raises(ExchangeRateUnavailableException):
            await ExpenseService.update_expense(
                db, 7, {"currency": "USD", "participant_ids": [42]}, 42
            )
    db.flush.assert_not_awaited()
    db.commit.assert_not_awaited()
    assert db.execute.await_count == 6  # only the 5 modifiable reads + expense load, no DELETE
    assert expense.currency == "SGD"
    assert expense.exchange_rate == Decimal("3.26")
