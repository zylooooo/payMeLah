from fastapi import APIRouter

from api.deps import CurrentUser, DbSession, Member
from api.schemas.groups import GroupDetail, GroupList, GroupSummary
from services import BalanceService, ExpenseService, GroupService, PaymentService

router = APIRouter(prefix="/api", tags=["groups"])


@router.get("/groups", response_model=GroupList)
async def list_groups(user: CurrentUser, db: DbSession, archived: bool = False) -> GroupList:
    cards, archived_count = await GroupService.get_group_cards(db, user["id"], archived)
    return GroupList(groups=[GroupSummary(**card) for card in cards], archived_count=archived_count)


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
    )
