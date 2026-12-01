from fastapi import APIRouter, BackgroundTasks

from api.deps import CurrentUser, DbSession, Member, TgBot, require_member
from api.errors import ApiError, not_found
from api.notify import expense_deleted_message, expense_saved_message, notify_group
from api.schemas.common import Limit, Offset, PathId, UserRef, display_name
from api.schemas.expenses import (
    ExpenseDetail,
    ExpenseIn,
    ExpenseListItem,
    ExpensePage,
    ExpenseSavedOut,
    ParticipantOut,
)
from models import ExpenseCategory
from services import CurrencyService, ExpenseService, GroupService, UserService
from shared import ExpenseNotFoundException

router = APIRouter(prefix="/api", tags=["expenses"])


async def _user_refs(db, user_ids) -> dict[int, UserRef]:
    # ponytail: one lookup per distinct user (bounded by page size); batch into one query if pages grow
    refs: dict[int, UserRef] = {}
    for uid in user_ids:
        user = await UserService.get_user_by_id(db, uid)
        if user:
            refs[uid] = UserRef.of(user)
    return refs


@router.get("/groups/{group_id}/expenses", response_model=ExpensePage)
async def list_group_expenses(
    member: Member,
    db: DbSession,
    category: ExpenseCategory | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ExpensePage:
    group_id, user_id = member.group["id"], member.user["id"]
    cat = category.value if category else None
    expenses = await ExpenseService.get_expenses_by_group_id(
        db, group_id, user_id, limit=limit, offset=offset, category=cat
    )
    total = await ExpenseService.get_expense_count_by_group_id(db, group_id, user_id, category=cat)
    nets = await ExpenseService.get_user_nets(db, expenses, user_id)
    payers = await _user_refs(db, {e["payer_id"] for e in expenses if e["payer_id"]})
    return ExpensePage(
        total=total,
        items=[
            ExpenseListItem.model_validate(
                {**e, "payer": payers.get(e["payer_id"]), "my_net": nets.get(e["id"])}
            )
            for e in expenses
        ],
    )


async def _member_expense(db, expense_id: int, user: dict):
    """One 404 message for 'no such expense' and 'not your group', so expense ids can't be probed."""
    try:
        expense = await ExpenseService.get_expense_by_id(db, expense_id)
        return expense, await require_member(db, expense["group_id"], user)
    except (ExpenseNotFoundException, ApiError):
        raise not_found("Expense not found") from None


@router.get("/expenses/{expense_id}", response_model=ExpenseDetail)
async def get_expense(expense_id: PathId, user: CurrentUser, db: DbSession) -> ExpenseDetail:
    expense, member = await _member_expense(db, expense_id, user)
    participants = await ExpenseService.get_expense_participants(db, expense_id)
    people = {p["user_id"]: UserRef.of(p) for p in participants}
    people |= await _user_refs(
        db, {expense["payer_id"], expense["created_by"]} - people.keys() - {None}
    )
    can_edit, _ = await ExpenseService.can_modify_expense(db, expense_id, user["id"])
    can_delete, _ = await ExpenseService.can_delete_expense(db, expense_id, user["id"])
    return ExpenseDetail(
        id=expense["id"],
        group_id=expense["group_id"],
        group_name=member.group["name"],
        description=expense["description"],
        amount=expense["amount"],
        currency=expense["currency"],
        category=expense["category"],
        split_type=expense["split_type"],
        expense_date=expense["expense_date"],
        created_at=expense["created_at"],
        is_settled=expense["is_settled"],
        payer=people.get(expense["payer_id"]),
        created_by=people.get(expense["created_by"]),
        participants=[
            ParticipantOut(
                user=people[p["user_id"]],
                share=p["share_amount"],
                percentage=p["split_percentage"],
                is_settled=p["is_settled"],
            )
            for p in participants
        ],
        conversion=CurrencyService.describe_conversion(
            expense["amount"],
            expense["exchange_rate"],
            expense["currency"],
            member.group["default_currency"],
        ),
        can_edit=can_edit,
        can_delete=can_delete,
        may_be_settled=can_delete and await ExpenseService.has_related_settlements(db, expense_id),
    )


@router.delete("/expenses/{expense_id}", status_code=204)
async def delete_expense(
    expense_id: PathId,
    user: CurrentUser,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> None:
    expense, member = await _member_expense(db, expense_id, user)
    await ExpenseService.delete_expense(db, expense_id, user["id"])
    text, buttons = expense_deleted_message(member.group, user, expense)
    background_tasks.add_task(notify_group, bot, member.group["telegram_chat_id"], text, buttons)


async def _member_names(db, group_id: int, body: ExpenseIn) -> dict[int, str]:
    """Plain-text names of the group's members; 422 if the payer or a participant isn't one."""
    rows = await GroupService.get_group_members_with_details(db, group_id)
    names = {row["user_id"]: display_name(row) for row in rows}
    strangers = ({body.payer_id} | {p.user_id for p in body.participants}) - names.keys()
    if strangers:
        raise ApiError(
            422,
            "validation",
            "Payer and participants must be members of this group.",
            {"user_ids": sorted(strangers)},
        )
    return names


@router.post("/groups/{group_id}/expenses", response_model=ExpenseSavedOut, status_code=201)
async def create_expense(
    group_id: PathId,
    body: ExpenseIn,
    member: Member,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> dict:
    names = await _member_names(db, group_id, body)
    # ponytail: returns {id, group_id}, not ExpenseDetail; return ExpenseDetail if a screen needs it without a refetch
    expense = await ExpenseService.create_expense(
        db, {**body.to_service(), "group_id": group_id, "created_by": member.user["id"]}
    )
    text, buttons = expense_saved_message(
        "added", member.group, member.user, expense, names, [p.user_id for p in body.participants]
    )
    background_tasks.add_task(notify_group, bot, member.group["telegram_chat_id"], text, buttons)
    return expense


@router.patch("/expenses/{expense_id}", response_model=ExpenseSavedOut)
async def update_expense(
    expense_id: PathId,
    body: ExpenseIn,
    user: CurrentUser,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> dict:
    current, member = await _member_expense(db, expense_id, user)
    names = await _member_names(db, current["group_id"], body)
    expense = await ExpenseService.update_expense(db, expense_id, body.to_service(), user["id"])
    text, buttons = expense_saved_message(
        "edited", member.group, user, expense, names, [p.user_id for p in body.participants]
    )
    background_tasks.add_task(notify_group, bot, member.group["telegram_chat_id"], text, buttons)
    return expense
