from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, Field

from api.deps import CurrentUser, DbSession
from api.schemas.activity import ActivityItem
from api.schemas.common import Limit, MeOut, MeUpdate, UserRef, display_name
from api.schemas.payments import PaymentOut, merge_newest_first, to_payment_out
from services import ExpenseService, UserService
from services.payment_service import PaymentService

router = APIRouter(prefix="/api", tags=["me"])

ActivityEntry = Annotated[ActivityItem | PaymentOut, Field(discriminator="kind")]


@router.get("/me", response_model=MeOut)
async def get_me(user: CurrentUser) -> MeOut:
    return MeOut.model_validate({**user, "display_name": display_name(user)})


@router.patch("/me", response_model=MeOut)
async def update_me(body: MeUpdate, user: CurrentUser, db: DbSession) -> MeOut:
    """Screen 26 preferences. The user is always the initData user."""
    updated = await UserService.update_user(db, user["id"], body.model_dump(exclude_none=True))
    return MeOut.model_validate({**updated, "display_name": display_name(updated)})


@router.get("/activity", response_model=list[ActivityEntry])
async def list_activity(
    user: CurrentUser,
    db: DbSession,
    limit: Limit = 20,
    before: AwareDatetime | None = None,
    group_id: Annotated[int | None, Query(ge=1, le=2_147_483_647)] = None,
) -> list[ActivityItem | PaymentOut]:
    """
    Newest-first feed of my expenses and payments. Page on by passing the last item's created_at
    as `before`; a page shorter than `limit` is the end. group_id: one group (not a member → empty).
    """
    # ponytail: a timestamp cursor drops an item that shares the exact microsecond of a page's last
    # item; a (created_at, kind, id) cursor fixes that if it ever matters.
    rows = await ExpenseService.get_user_activity(db, user["id"], limit, before, group_id)
    expenses = [
        ActivityItem(
            kind="expense", **{**row, "payer": UserRef.of(row["payer"]) if row["payer"] else None}
        )
        for row in rows
    ]
    payments = await PaymentService.list_payments(
        db, limit=limit, member_id=user["id"], before=before, group_id=group_id
    )
    return merge_newest_first(
        expenses, [to_payment_out(p, me_id=user["id"]) for p in payments], limit=limit
    )
