from fastapi import APIRouter

from api.deps import CurrentUser, DbSession
from api.schemas.activity import ActivityItem
from api.schemas.common import Limit, MeOut, UserRef, display_name
from services import ExpenseService

router = APIRouter(prefix="/api", tags=["me"])


@router.get("/me", response_model=MeOut)
async def get_me(user: CurrentUser) -> MeOut:
    return MeOut.model_validate({**user, "display_name": display_name(user)})


@router.get("/activity", response_model=list[ActivityItem])
async def list_activity(user: CurrentUser, db: DbSession, limit: Limit = 20) -> list[ActivityItem]:
    rows = await ExpenseService.get_user_activity(db, user["id"], limit)
    return [
        ActivityItem(
            kind="expense", **{**row, "payer": UserRef.of(row["payer"]) if row["payer"] else None}
        )
        for row in rows
    ]
