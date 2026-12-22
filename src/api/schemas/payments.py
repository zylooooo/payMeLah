from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from api.schemas.common import AmountIn, CurrencyCode, Money, StrictModel, UserId, UserRef
from services.payment_service import PaymentService


class PaymentIn(StrictModel):
    """Figma 13. The caller must be one of the two (enforced by PaymentService)."""

    from_user_id: UserId
    to_user_id: UserId
    amount: AmountIn
    currency: CurrencyCode


class PaymentOut(BaseModel):
    """Figma 14/15, and the payment rows in Home activity and the group feed."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["payment"] = "payment"
    id: int
    group_id: int
    group_name: str
    from_user: UserRef
    to_user: UserRef
    amount: Money
    currency: str
    payment_date: date
    created_at: datetime
    can_delete: bool


def to_payment_out(p: dict, *, me_id: int) -> PaymentOut:
    """p: a PaymentService.get_payment / list_payments dict."""
    # ponytail: users are never deleted today; a NULL from/to (ON DELETE SET NULL) shows "User None".
    return PaymentOut(
        id=p["id"],
        group_id=p["group_id"],
        group_name=p["group_name"] or "",
        from_user=UserRef.of(p["from_user"] or {"id": p["from_user_id"]}),
        to_user=UserRef.of(p["to_user"] or {"id": p["to_user_id"]}),
        amount=p["amount"],
        currency=p["currency"],
        payment_date=p["payment_date"],
        created_at=p["created_at"],
        can_delete=PaymentService.can_delete(p["from_user_id"], p["to_user_id"], me_id),
    )


class PaymentPage(BaseModel):
    items: list[PaymentOut]
    total: int


def merge_newest_first(*lists: list, limit: int) -> list:
    """Merge feeds that are each already newest-first (items with .created_at)."""
    # ponytail: each source is fetched with the same limit (and the same `before` cursor when
    # paging) and merged here; a SQL UNION is only worth it if pages get deep or large.
    merged = sorted(
        (item for items in lists for item in items), key=lambda i: i.created_at, reverse=True
    )
    return merged[:limit]
