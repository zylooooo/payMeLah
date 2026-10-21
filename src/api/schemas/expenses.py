from datetime import date, datetime

from pydantic import BaseModel

from api.schemas.common import Money, UserRef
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
