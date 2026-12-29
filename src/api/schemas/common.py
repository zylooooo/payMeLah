"""Shared request/response types. Money leaves as a 2-dp string; request bodies forbid extras."""

from decimal import Decimal
from typing import Annotated

import pycountry
from fastapi import Path, Query
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StrictBool,
    StringConstraints,
)


class StrictModel(BaseModel):
    """Base for every request body: unknown fields are a 422."""

    model_config = ConfigDict(extra="forbid")


def check_currency(code: str) -> str:
    if pycountry.currencies.get(alpha_3=code) is None:
        raise ValueError(f"{code} is not a supported currency code")
    return code


def reject_nul(text: str) -> str:
    if "\x00" in text:  # Postgres text can't store it: a 500 otherwise
        raise ValueError("text can't contain a NUL byte")
    return text


Money = Annotated[Decimal, PlainSerializer(lambda d: f"{d:.2f}", return_type=str, when_used="json")]
MAX_AMOUNT = Decimal("1000000000")  # largest bill or payment, inclusive, any currency
AmountIn = Annotated[Decimal, Field(gt=0, le=MAX_AMOUNT, decimal_places=2)]
CurrencyCode = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_upper=True, min_length=3, max_length=3),
    AfterValidator(check_currency),
]
Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=255),
    AfterValidator(reject_nul),
]
Description = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=1000), AfterValidator(reject_nul)
]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=1_000_000)]
PathId = Annotated[int, Path(ge=1, le=2_147_483_647)]  # Postgres INTEGER; bigger ids would 500
# users.id is BIGINT: Telegram ids exceed 2^31, so user ids in paths must not use PathId.
UserIdPath = Annotated[int, Path(ge=1, le=2**63 - 1)]
UserId = Annotated[int, Field(ge=1, le=2**63 - 1)]  # same bound for request bodies


def display_name(user: dict) -> str:
    """Plain-text name (React escapes it). Bot messages use bot.utils.get_display_name instead."""
    if user.get("first_name"):
        return " ".join(filter(None, [user["first_name"], user.get("last_name")]))
    uid = user.get("user_id") or user.get("id")
    return user.get("username") or f"User {uid}"


class UserRef(BaseModel):
    id: int
    display_name: str
    username: str | None = None

    @classmethod
    def of(cls, user: dict) -> "UserRef":
        """Accepts User.to_dict() (id) or member dicts (user_id; their 'id' is the membership row)."""
        return cls(
            id=user.get("user_id") or user["id"],
            display_name=display_name(user),
            username=user.get("username"),
        )


class MeOut(BaseModel):
    id: int
    first_name: str | None
    last_name: str | None
    username: str | None
    display_name: str
    preferred_currency: str
    simplify_debts: bool


class MeUpdate(StrictModel):
    """PATCH /api/me body (screen 26). Names and username come from Telegram, so they aren't here."""

    preferred_currency: CurrencyCode | None = None
    simplify_debts: StrictBool | None = None
