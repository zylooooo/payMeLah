from fastapi import APIRouter, BackgroundTasks

from api import pending
from api.deps import CurrentUser, DbSession, Member, TgBot
from api.errors import not_found
from api.notify import notify_group, startapp_url
from api.schemas.common import PathId, UserRef, display_name
from api.schemas.groups import (
    GroupDetail,
    GroupList,
    GroupPatchIn,
    GroupSummary,
    InvitePreviewOut,
    PendingGroupIn,
    PendingGroupOut,
)
from bot.utils import get_display_name, h
from bot.utils.telegram_chat import get_telegram_group_member_ids, joined_text
from config import BOT_NAME
from services import BalanceService, ExpenseService, GroupService, PaymentService

router = APIRouter(prefix="/api", tags=["groups"])


@router.get("/groups", response_model=GroupList)
async def list_groups(user: CurrentUser, db: DbSession, archived: bool = False) -> GroupList:
    cards, archived_count = await GroupService.get_group_cards(db, user["id"], archived)
    return GroupList(
        groups=[
            GroupSummary(**card, owner_name=display_name(card["owner"]) if card["owner"] else None)
            for card in cards
        ],
        archived_count=archived_count,
    )


@router.post("/groups/pending", response_model=PendingGroupOut)
async def create_pending_group(body: PendingGroupIn, user: CurrentUser) -> PendingGroupOut:
    """Spec 3.5 step 1. The bot creates the group when /start cg_<token> arrives in the picked chat."""
    token = pending.create(user["id"], body.model_dump())
    return PendingGroupOut(startgroup_url=f"https://t.me/{BOT_NAME}?startgroup=cg_{token}")


@router.get("/groups/{group_id}", response_model=GroupDetail)
async def get_group(member: Member, db: DbSession) -> GroupDetail:
    group, user = member.group, member.user
    # ponytail: recomputes the group's balances on every header load (same cost as /balances); cache if Group home gets slow
    balance = await BalanceService.get_user_balance_in_group(
        db, group["id"], user["id"], simplify=BalanceService.effective_simplify(group, user)
    )
    members = await GroupService.get_group_members(db, group["id"])
    expense_count = await ExpenseService.get_expense_count_by_group_id(db, group["id"], user["id"])
    payment_count = await PaymentService.count_payments(db, group["id"])
    return GroupDetail(
        id=group["id"],
        name=group["name"],
        description=group["description"],
        currency=group["default_currency"],
        role=member.role,
        is_archived=group["is_archived"],
        member_count=len(members),
        expense_count=expense_count,
        payment_count=payment_count,
        my_net=balance["net_balance"],
        owed_by_count=len(balance["owed_by"]),
        owes_to_count=len(balance["owes_to"]),
        simplify_debts=group["simplify_debts"],
        created_at=group["created_at"],
    )


@router.patch("/groups/{group_id}", status_code=204)
async def update_group(body: GroupPatchIn, m: Member, db: DbSession) -> None:
    await GroupService.update_group(
        db, m.group["id"], m.user["id"], **body.model_dump(exclude_none=True)
    )


@router.delete("/groups/{group_id}", status_code=204)
async def delete_group(m: Member, db: DbSession) -> None:
    await GroupService.delete_group(db, m.group["id"], m.user["id"])


@router.post("/groups/{group_id}/archive", status_code=204)
async def archive_group(m: Member, db: DbSession) -> None:
    await GroupService.archive_group(db, m.group["id"], m.user["id"])


@router.post("/groups/{group_id}/unarchive", status_code=204)
async def unarchive_group(m: Member, db: DbSession) -> None:
    await GroupService.unarchive_group(db, m.group["id"], m.user["id"])


@router.post("/groups/{group_id}/leave", status_code=204)
async def leave_group(m: Member, db: DbSession) -> None:
    await GroupService.leave_group(db, m.group["id"], m.user["id"])


@router.get("/groups/{group_id}/invite", response_model=InvitePreviewOut)
async def get_invite(
    group_id: PathId, user: CurrentUser, db: DbSession, bot: TgBot
) -> InvitePreviewOut:
    """Join-screen preview. A non-member only sees it if they're in the linked Telegram chat."""
    group = await GroupService.get_group_by_id(db, group_id)
    if not group:
        raise not_found()
    is_member = await GroupService.is_member(db, group_id, user["id"])
    if not is_member and not await get_telegram_group_member_ids(
        bot, group["telegram_chat_id"], user["id"]
    ):
        raise not_found()
    rows = await GroupService.get_group_members_with_details(db, group_id)
    owner = next((UserRef.of(r) for r in rows if r["role"] == "owner"), None)
    return InvitePreviewOut(
        id=group["id"],
        name=group["name"],
        currency=group["default_currency"],
        member_count=len(rows),
        owner_name=owner.display_name if owner else None,
        members=[UserRef.of(r) for r in rows[:5]],
        already_member=is_member,
    )


@router.post("/groups/{group_id}/join", status_code=204)
async def join_group(
    group_id: PathId,
    user: CurrentUser,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> None:
    """Join via invite (spec 3.4 j<id>). Still requires membership of the linked Telegram chat."""
    group = await GroupService.get_group_by_id(db, group_id)
    if not group:
        raise not_found()
    chat_ids = await get_telegram_group_member_ids(bot, group["telegram_chat_id"], user["id"])
    await GroupService.join_group(db, group_id, user, chat_ids or [])
    text = joined_text(get_display_name(user), h(group["name"]))
    buttons = [(f"Open {group['name']}", startapp_url(f"g{group_id}"))]
    background_tasks.add_task(notify_group, bot, group["telegram_chat_id"], text, buttons)
