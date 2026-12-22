"""Yen, won, rupiah…: written and paid in whole units, so shares, payments and debts must be too.

Before: ¥1000 / 3 stored 333.34 and a debt of ¥333.34 showed as "¥333"; paying that left ¥0.34,
shown as an un-payable "¥0" debt forever.
"""

import re
from decimal import Decimal
from pathlib import Path

import pytest

from services.balance_service import BalanceService
from services.bill_calculator import scale_to_total
from services.payment_service import PaymentService
from shared import PaymentValidationException
from shared.currency_units import WHOLE_UNIT, money_unit

D = Decimal
TOL = D("0.005")  # a new group's settle_tolerance


def test_list_matches_the_mini_app():
    ts = (Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "money.ts").read_text(
        encoding="utf-8"
    )
    web = set(
        re.search(r"WHOLE_UNIT = new Set\(\[(.*?)\]\)", ts, re.S)
        .group(1)
        .replace("'", "")
        .replace(",", " ")
        .split()
    )
    assert web == WHOLE_UNIT
    assert (
        money_unit("JPY") == D("1")
        and money_unit("IDR") == D("1")
        and money_unit("SGD") == D("0.01")
    )


def test_paying_the_shown_yen_clears_the_debt():
    debts = {(1, 2): D("333.34")}  # a share stored before whole-unit splitting
    assert BalanceService._combine_debts_and_payments(debts, {}, TOL, D("1")) == {(1, 2): D("333")}
    assert BalanceService._combine_debts_and_payments(debts, {(1, 2): D("333")}, TOL, D("1")) == {}


def test_converted_debt_rounds_to_whole_yen_and_paying_it_does_not_flip():
    debts = {(1, 2): D("10") * D("113.457")}  # S$10 expense in a JPY group: ¥1134.57
    assert BalanceService._combine_debts_and_payments(debts, {}, TOL, D("1")) == {(1, 2): D("1135")}
    assert BalanceService._combine_debts_and_payments(debts, {(1, 2): D("1135")}, TOL, D("1")) == {}


def test_cents_currencies_unchanged():
    assert BalanceService._combine_debts_and_payments({(1, 2): D("0.34")}, {}, TOL, D("0.01")) == {
        (1, 2): D("0.34")
    }


def test_spread_in_whole_units():
    assert scale_to_total([D("40"), D("12.50")], D("5800"), D("1")) == [D("4419"), D("1381")]


@pytest.mark.asyncio
async def test_payment_with_sen_refused():
    with pytest.raises(PaymentValidationException, match="whole"):
        await PaymentService.record_payment(None, 1, 1, 2, D("333.34"), "JPY", recorded_by=1)


def test_rounding_difference_never_makes_a_share_negative():
    from services.split_calculator import SplitCalculator as S

    assert S.calculate_percentage_split(D("3"), [D("0"), D("50"), D("50")], "JPY") == [
        D("0"),
        D("1"),
        D("2"),
    ]
    assert S.calculate_custom_split(D("3"), [0, 1, 1], "JPY") == [D("0"), D("1"), D("2")]


def test_bot_notification_shows_whole_yen():
    from api.notify import money_text

    assert money_text(D("1135"), "JPY") == "JPY 1,135"
    assert money_text(D("12.5"), "SGD") == "SGD 12.50"
