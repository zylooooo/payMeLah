from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Response

from api.deps import CurrentUser, DbSession, Member, Membership, TgBot, require_member
from api.errors import not_found
from api.notify import notify_group, payment_recorded_message, payment_undone_message
from api.schemas.common import Limit, Offset, PathId
from api.schemas.payments import PaymentIn, PaymentOut, PaymentPage, to_payment_out
from services import GroupService
from services.payment_service import PaymentService

router = APIRouter(prefix="/api", tags=["payments"])


async def _load(db, payment_id: int, user: dict) -> tuple[dict, Membership]:
    """404 for a missing payment, a deleted group, or a group the caller isn't in."""
    payment = await PaymentService.get_payment(db, payment_id)
    if not payment or payment["group_id"] is None:
        raise not_found("Payment not found")
    return payment, await require_member(db, payment["group_id"], user)


@router.post("/groups/{group_id}/payments", response_model=PaymentOut, status_code=201)
async def create_payment(
    body: PaymentIn, member: Member, db: DbSession, bot: TgBot, background_tasks: BackgroundTasks
) -> PaymentOut:
    group, me = member.group, member.user["id"]
    created = await PaymentService.record_payment(
        db,
        group["id"],
        body.from_user_id,
        body.to_user_id,
        body.amount,
        body.currency,
        recorded_by=me,
    )
    payment = await PaymentService.get_payment(db, created["id"])
    payer_net, _ = await GroupService.get_member_balance(db, group["id"], body.from_user_id)
    text, buttons = payment_recorded_message(
        payment, payer_settled=abs(payer_net) < Decimal("0.01")
    )
    background_tasks.add_task(notify_group, bot, group["telegram_chat_id"], text, buttons)
    return to_payment_out(payment, me_id=me)


@router.get("/groups/{group_id}/payments", response_model=PaymentPage)
async def list_group_payments(
    member: Member, db: DbSession, limit: Limit = 20, offset: Offset = 0
) -> PaymentPage:
    group_id, me = member.group["id"], member.user["id"]
    rows = await PaymentService.list_payments(db, limit=limit, offset=offset, group_id=group_id)
    total = await PaymentService.count_payments(db, group_id)
    return PaymentPage(items=[to_payment_out(p, me_id=me) for p in rows], total=total)


@router.get("/payments/{payment_id}", response_model=PaymentOut)
async def get_payment(payment_id: PathId, user: CurrentUser, db: DbSession) -> PaymentOut:
    payment, _ = await _load(db, payment_id, user)
    return to_payment_out(payment, me_id=user["id"])


@router.delete("/payments/{payment_id}", status_code=204)
async def delete_payment(
    payment_id: PathId,
    user: CurrentUser,
    db: DbSession,
    bot: TgBot,
    background_tasks: BackgroundTasks,
) -> Response:
    payment, member = await _load(db, payment_id, user)
    await PaymentService.delete_payment(db, payment_id, user["id"])
    text, buttons = payment_undone_message(member.group, user, payment)
    background_tasks.add_task(notify_group, bot, member.group["telegram_chat_id"], text, buttons)
    return Response(status_code=204)
