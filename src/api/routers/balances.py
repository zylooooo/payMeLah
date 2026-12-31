import math

from fastapi import APIRouter, Response

from api.deps import DbSession, Member, TgBot
from api.errors import ApiError
from api.schemas.balances import (
    BalancesOut,
    CategoryBillsOut,
    NudgeIn,
    PairBreakdownOut,
    to_balances_out,
    to_category_bills_out,
)
from api.schemas.common import UserIdPath
from bot.utils.nudge import NotOwed, NudgeCooldown, NudgeUndeliverable, send_nudge
from services.balance_service import BalanceService

router = APIRouter(prefix="/api", tags=["balances"])


@router.get("/groups/{group_id}/balances", response_model=BalancesOut)
async def get_balances(
    member: Member, db: DbSession, simplified: bool | None = None
) -> BalancesOut:
    default = BalanceService.effective_simplify(member.group, member.user)
    simplify = default if simplified is None else simplified
    data = await BalanceService.get_group_balances(
        db, member.group["id"], member.user["id"], simplify=simplify
    )
    return to_balances_out(
        data, me_id=member.user["id"], simplified=simplify, default_simplified=default
    )


@router.get("/groups/{group_id}/balances/bills", response_model=CategoryBillsOut)
async def get_category_bills(member: Member, db: DbSession) -> CategoryBillsOut:
    data = await BalanceService.get_category_bills(db, member.group["id"], member.user["id"])
    return to_category_bills_out(data)


@router.get("/groups/{group_id}/balances/with/{user_id}", response_model=PairBreakdownOut)
async def get_pair_breakdown(
    user_id: UserIdPath, member: Member, db: DbSession
) -> PairBreakdownOut:
    if user_id == member.user["id"]:
        raise ApiError(422, "validation", "Pick someone other than yourself.")
    data = await BalanceService.get_pair_breakdown(
        db, member.group["id"], member.user["id"], user_id
    )
    return PairBreakdownOut(**data)


@router.post("/groups/{group_id}/nudges", status_code=204)
async def create_nudge(body: NudgeIn, member: Member, db: DbSession, bot: TgBot) -> Response:
    simplify = (
        BalanceService.effective_simplify(member.group, member.user)
        if body.simplified is None
        else body.simplified
    )
    try:
        await send_nudge(
            db,
            bot,
            group=member.group,
            nudger=member.user,
            nudgee_id=body.user_id,
            simplify=simplify,
        )
    except NudgeCooldown as e:
        raise ApiError(
            429,
            "rate_limited",
            "You nudged them recently.",
            {"retry_after_seconds": math.ceil(e.remaining.total_seconds())},
        ) from e
    except NotOwed as e:
        raise ApiError(
            422, "validation", "They don't owe you anything in this group right now."
        ) from e
    except NudgeUndeliverable as e:
        raise ApiError(
            409, "conflict", f"Couldn't reach {e.name}. They may need to start the bot first."
        ) from e
    return Response(status_code=204)
