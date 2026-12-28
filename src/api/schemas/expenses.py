from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, field_validator, model_validator

from api.schemas.common import (
    MAX_AMOUNT,
    AmountIn,
    CurrencyCode,
    Description,
    Money,
    StrictModel,
    UserId,
    UserRef,
)
from models import ExpenseCategory, ExpenseSplitType


class ExpenseListItem(BaseModel):
    """One row of the Group home feed (Figma 02)."""

    id: int
    description: str | None
    amount: Money
    currency: str
    category: ExpenseCategory | None
    split_type: ExpenseSplitType
    expense_date: date
    created_at: datetime
    payer: UserRef | None
    my_net: Money | None  # + you lent, - you borrowed, None = not involved


class ExpensePage(BaseModel):
    items: list[ExpenseListItem]
    total: int


class ParticipantOut(BaseModel):
    user: UserRef
    share: Money  # in the expense's currency
    percentage: Money | None
    is_settled: bool


class Conversion(BaseModel):
    currency: str  # the group's currency
    amount: Money  # the expense amount in that currency
    rate: Money  # 1 <currency> = rate <expense currency>


class ExpenseDetail(BaseModel):
    """Expense detail (Figma 08 / 09)."""

    id: int
    group_id: int
    group_name: str
    description: str | None
    amount: Money
    currency: str
    category: ExpenseCategory | None
    split_type: ExpenseSplitType
    expense_date: date
    created_at: datetime
    is_settled: bool
    payer: UserRef | None
    created_by: UserRef | None
    participants: list[ParticipantOut]
    conversion: Conversion | None
    can_edit: bool
    can_delete: bool
    may_be_settled: bool  # delete warning: a payment may already cover this debt


SplitValue = Annotated[Decimal, Field(gt=0, le=MAX_AMOUNT, decimal_places=2)]
_SPLIT_KEYS = {
    ExpenseSplitType.EXACT: "amounts",
    ExpenseSplitType.PERCENTAGE: "percentages",
    ExpenseSplitType.CUSTOM: "shares",
}


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


class SplitParticipantIn(StrictModel):
    user_id: UserId
    # exact: amount owed · percentage: percent · custom: whole shares · equal: omitted
    value: SplitValue | None = None


class ExpenseIn(StrictModel):
    """Body of POST /groups/{id}/expenses and PATCH /expenses/{id} (edit sends the whole expense)."""

    description: Description = ""
    amount: AmountIn
    currency: CurrencyCode
    category: ExpenseCategory
    expense_date: date = Field(default_factory=_utc_today)
    payer_id: UserId
    split_type: ExpenseSplitType
    # ponytail: 100-person cap per expense; raise it if a group ever outgrows it.
    participants: list[SplitParticipantIn] = Field(min_length=1, max_length=100)

    @field_validator("expense_date")
    @classmethod
    def _not_in_future(cls, v: date) -> date:
        # +1 day: the user's local date can run ahead of UTC (Singapore is UTC+8).
        if v > _utc_today() + timedelta(days=1):
            raise ValueError("expense_date can't be in the future")
        return v

    @model_validator(mode="after")
    def _check_split(self) -> "ExpenseIn":
        ids = [p.user_id for p in self.participants]
        if len(set(ids)) != len(ids):
            raise ValueError("each participant can only appear once")
        values = [p.value for p in self.participants]
        if self.split_type is ExpenseSplitType.EQUAL:
            if any(v is not None for v in values):
                raise ValueError("an equal split takes no per-person values")
            return self
        if any(v is None for v in values):
            raise ValueError(f"every participant needs a value for a {self.split_type.value} split")
        total = sum(values, Decimal(0))
        # Exact match, stricter than SplitCalculator's 1-cent tolerance: stored shares must add up.
        if self.split_type is ExpenseSplitType.EXACT and total != self.amount:
            raise ValueError("exact amounts must add up to the total")
        if self.split_type is ExpenseSplitType.PERCENTAGE and total != 100:
            raise ValueError("percentages must add up to 100")
        if self.split_type is ExpenseSplitType.CUSTOM and any(
            v != v.to_integral_value() or v > 100 for v in values
        ):
            raise ValueError("shares must be whole numbers from 1 to 100")
        return self

    def to_service(self) -> dict:
        """The dict ExpenseService.create_expense / update_expense take (the bot's split_data shape)."""
        key = _SPLIT_KEYS.get(self.split_type)
        custom = self.split_type is ExpenseSplitType.CUSTOM
        values = [int(p.value) if custom else p.value for p in self.participants]
        return {
            "description": self.description or None,
            "amount": self.amount,
            "currency": self.currency,
            "category": self.category.value,
            "expense_date": self.expense_date,
            "payer_id": self.payer_id,
            "split_type": self.split_type,
            "participant_ids": [p.user_id for p in self.participants],
            "split_data": {key: values} if key else None,
        }


class ExpenseSavedOut(BaseModel):
    id: int
    group_id: int
