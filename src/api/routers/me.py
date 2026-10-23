from typing import Annotated

from fastapi import APIRouter
from pydantic import Field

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
    user: CurrentUser, db: DbSession, limit: Limit = 20
) -> list[ActivityItem | PaymentOut]:
    rows = await ExpenseService.get_user_activity(db, user["id"], limit)
    expenses = [
        ActivityItem(
            kind="expense", **{**row, "payer": UserRef.of(row["payer"]) if row["payer"] else None}
        )
        for row in rows
    ]
    payments = await PaymentService.list_payments(db, limit=limit, member_id=user["id"])
    return merge_newest_first(
        expenses, [to_payment_out(p, me_id=user["id"]) for p in payments], limit=limit
    )
