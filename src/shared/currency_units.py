"""Currencies written and paid in whole units (no cents).

CLDR's 0-digit currencies (what the Mini App's Intl formatting shows) plus IDR, which is written
that way in practice. Shares, payments and debts in these move in whole units, so nobody is left
owing a "¥0" that can't be paid. Mirrored in web/src/lib/money.ts WHOLE_UNIT (a test checks).
"""

from decimal import Decimal

WHOLE_UNIT = frozenset(
    "AFN ALL BIF CLP DJF GNF IDR IQD IRR ISK JPY KMF KPW KRW LAK LBP MGA MMK PYG RSD RWF SLL SOS SYP "
    "UGX UYI VND VUV XAF XOF XPF YER".split()
)
CENT = Decimal("0.01")
WHOLE = Decimal("1")


def money_unit(currency: str | None) -> Decimal:
    """Smallest amount a share, payment or debt in `currency` can be."""
    return WHOLE if currency in WHOLE_UNIT else CENT


def sub_unit_error(amount: Decimal, currency: str | None) -> str | None:
    """'JPY amounts are whole numbers…' when `amount` has a fraction the currency doesn't use."""
    if money_unit(currency) == WHOLE and Decimal(amount) % WHOLE:
        return f"{currency} amounts are whole numbers (no decimals)."
    return None
