from decimal import Decimal

from pydantic import BaseModel


class CurrencyRate(BaseModel):
    code: str
    rate: Decimal | None  # 1 <default> = rate <code>; None when the rate provider is unavailable


class CurrenciesOut(BaseModel):
    default: str
    recent: list[CurrencyRate]
    all: list[str]
