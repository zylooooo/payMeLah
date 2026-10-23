"""Members of a group: list with balances, change role, remove, transfer ownership."""

from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks

from api.deps import DbSession, Member, TgBot
from api.notify import startapp_url
from api.schemas.common import UserIdPath, UserRef
from api.schemas.members import MemberOut, MembersOut, RoleIn, TransferOwnershipIn
from bot.utils import get_display_name, h
from bot.utils.telegram_chat import dm_or_group, new_owner_dm, removed_dm
from models import GroupMemberRole
from services import BalanceService, GroupService

router = APIRouter(prefix="/api", tags=["members"])

_ROLE_ORDER = ["owner", "admin", "member"]


async def _details(db, group_id: int, user_id: int) -> dict | None:
    """The member-with-details row for user_id (for the DM text), or None."""
    rows = await GroupService.get_group_members_with_details(db, group_id)
    return next((r for r in rows if r["user_id"] == user_id), None)


# ponytail: recomputes balances on every members load (split if the add-expense form gets slow).
@router.get("/groups/{group_id}/members", response_model=MembersOut)
async def list_members(m: Member, db: DbSession) -> MembersOut:
    group_id, me = m.group["id"], m.user["id"]
    rows = await GroupService.get_group_members_with_details(db, group_id)
    balances = await BalanceService.get_group_balances(db, group_id, me)
    balance_by_id = {b["user_id"]: b["balance"] for b in balances["members"]}
    rows.sort(key=lambda r: _ROLE_ORDER.index(r["role"]))  # stable: join order within a role
    return MembersOut(
        currency=balances["currency"],
        invite_link=startapp_url(f"j{group_id}"),
        members=[
            MemberOut(
                **UserRef.of(r).model_dump(),
                role=r["role"],
                balance=balance_by_id.get(r["user_id"], Decimal("0")),
                is_me=r["user_id"] == me,
                actions=[]
                if r["user_id"] == me
                else GroupService.member_actions(m.role, r["role"]),
            )
            for r in rows
        ],
    )


@router.patch("/groups/{group_id}/members/{user_id}", status_code=204)
async def update_member_role(user_id: UserIdPath, body: RoleIn, m: Member, db: DbSession) -> None:
    await GroupService.update_member_role(
        db, m.group["id"], user_id, GroupMemberRole(body.role), m.user["id"]
    )


@router.delete("/groups/{group_id}/members/{user_id}", status_code=204)
async def remove_member(
    user_id: UserIdPath, m: Member, db: DbSession, bot: TgBot, background_tasks: BackgroundTasks
) -> None:
    target = await _details(db, m.group["id"], user_id)
    await GroupService.remove_member(db, m.group["id"], user_id, m.user["id"])  # raises if None
    text = removed_dm(get_display_name(target), h(m.group["name"]), get_display_name(m.user))
    background_tasks.add_task(dm_or_group, bot, user_id, m.group["telegram_chat_id"], text)


@router.post("/groups/{group_id}/transfer-ownership", status_code=204)
async def transfer_ownership(
    body: TransferOwnershipIn,
    m: Member,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> None:
    target = await _details(db, m.group["id"], body.user_id)
    await GroupService.transfer_ownership(db, m.group["id"], body.user_id, m.user["id"])
    text = new_owner_dm(get_display_name(target), h(m.group["name"]), get_display_name(m.user))
    background_tasks.add_task(dm_or_group, bot, body.user_id, m.group["telegram_chat_id"], text)
