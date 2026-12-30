import math
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

from api.schemas.common import Money, StrictModel, UserId, UserRef
from bot.utils.nudge_limiter import cooldown_remaining
from models import ExpenseCategory


class MemberBalance(BaseModel):
    user: UserRef
    balance: Money  # + they are owed, - they owe


class DebtOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    from_user: UserRef
    to_user: UserRef
    amount: Money
    nudge_retry_after_seconds: int | None = None  # only on debts owed to the caller


class MyBalanceStats(BaseModel):
    total_paid: Money
    total_share: Money
    net_balance: Money
    payments_sent: Money
    payments_received: Money


class CategoryTotal(BaseModel):
    category: ExpenseCategory
    total: Money  # whole group, in the group currency
    my_share: Money  # the viewer's share


class BalancesOut(BaseModel):
    """Figma 11/12/16."""

    group_id: int
    group_name: str
    currency: str
    simplified: bool
    default_simplified: bool  # what the view would be without a toggle (group, then user pref)
    group_simplifies: bool  # banner: "On because this group simplifies debts."
    simplified_count: int  # Figma 12: "Simplifying would cut this to N payments."
    members: list[MemberBalance]
    debts: list[DebtOut]
    my: MyBalanceStats
    conversion_warnings: list[str]
    categories: list[CategoryTotal]


class PairItem(BaseModel):
    kind: Literal["expense", "payment"]
    id: int
    description: str | None
    category: ExpenseCategory | None  # None for payments
    date: date
    amount: Money  # + the other person owes you more, - you owe them more


class PairBreakdownOut(BaseModel):
    currency: str
    total: Money
    items: list[PairItem]


class OriginalAmount(BaseModel):
    currency: str
    amount: Money


class CategoryBill(BaseModel):
    """A bill behind one slice of the category chart; money is in the group's currency."""

    id: int
    description: str | None
    category: ExpenseCategory
    date: date
    payer: UserRef | None
    amount: Money
    my_share: Money  # 0.00 when the viewer isn't in the bill
    original: OriginalAmount | None  # what was paid, when in another currency


class CategoryBillsOut(BaseModel):
    currency: str
    categories: list[CategoryTotal]  # from the same rows as `items`
    items: list[CategoryBill]


class NudgeIn(StrictModel):
    user_id: UserId
    simplified: bool | None = None  # the view the caller is looking at; None = default


def to_category_bills_out(data: dict) -> CategoryBillsOut:
    return CategoryBillsOut.model_validate(
        {
            **data,
            "items": [
                {**i, "payer": UserRef.of(i["payer"]) if i["payer"] else None}
                for i in data["items"]
            ],
        }
    )


def to_balances_out(
    data: dict, *, me_id: int, simplified: bool, default_simplified: bool
) -> BalancesOut:
    group = data["group"]
    people = {m["user_id"]: m for m in data["members"]}

    def ref(uid: int) -> UserRef:
        # Ex-members can still appear in the raw ("All debts") view.
        return UserRef.of(people.get(uid, {"id": uid}))

    def retry_after(debt: dict) -> int | None:
        if debt["to_user_id"] != me_id:
            return None
        left = cooldown_remaining(me_id, debt["from_user_id"], group["id"])
        return math.ceil(left.total_seconds()) if left else None

    return BalancesOut(
        group_id=group["id"],
        group_name=group["name"],
        currency=data["currency"],
        simplified=simplified,
        default_simplified=default_simplified,
        group_simplifies=bool(group.get("simplify_debts", True)),
        simplified_count=data["simplified_count"],
        members=[MemberBalance(user=UserRef.of(m), balance=m["balance"]) for m in data["members"]],
        debts=[
            DebtOut(
                from_user=ref(d["from_user_id"]),
                to_user=ref(d["to_user_id"]),
                amount=d["amount"],
                nudge_retry_after_seconds=retry_after(d),
            )
            for d in data["debts"]
        ],
        my=MyBalanceStats(**data["requesting_user_stats"]),
        conversion_warnings=data["conversion_warnings"],
        categories=[CategoryTotal(**c) for c in data["categories"]],
    )
