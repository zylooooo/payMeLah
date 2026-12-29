from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from models import GroupMemberRole
from shared import (
    DuplicatePaymentException,
    GroupMemberNotFoundException,
    PaymentValidationException,
    UnauthorizedActionException,
)
from tests.api_helpers import OTHER, USER, api_client, as_member, group_row, user_row

RAJ = {"id": 1003, "first_name": "Raj", "last_name": None, "username": "raj"}
BODY = {"from_user_id": 1001, "to_user_id": 1002, "amount": "18.20", "currency": "sgd"}
R = "api.routers.payments"


def payment_row(**overrides) -> dict:
    """PaymentService.get_payment-shaped dict: Ash paid Mei 18.20 in group 12."""
    row = {
        "id": 55,
        "group_id": 12,
        "from_user_id": 1001,
        "to_user_id": 1002,
        "amount": Decimal("18.20"),
        "currency": "SGD",
        "description": None,
        "payment_date": "2026-09-26",
        "created_at": "2026-09-26T07:04:00+00:00",
        "expense_ids": None,
        "from_user": user_row(USER),
        "to_user": user_row(OTHER),
        "group_name": "Bali Trip",
    }
    return {**row, **overrides}


@pytest.fixture
def svc():
    with (
        patch(f"{R}.PaymentService.record_payment", AsyncMock(return_value={"id": 55})) as record,
        patch(f"{R}.PaymentService.get_payment", AsyncMock(return_value=payment_row())) as get,
        patch(f"{R}.PaymentService.delete_payment", AsyncMock(return_value=True)) as delete,
        patch(
            f"{R}.GroupService.get_member_balance",
            AsyncMock(return_value=(Decimal("0"), "SGD")),
        ) as balance,
        patch(f"{R}.notify_group", AsyncMock()) as notify,
    ):
        yield SimpleNamespace(record=record, get=get, delete=delete, balance=balance, notify=notify)


# ---------- POST /api/groups/{group_id}/payments ----------


async def test_create_payment_201_and_notifies(svc):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json=BODY)
    assert r.status_code == 201
    body = r.json()
    assert body["kind"] == "payment"
    assert body["id"] == 55
    assert body["group_name"] == "Bali Trip"
    assert body["from_user"] == {"id": 1001, "display_name": "Ash", "username": "ash"}
    assert body["to_user"]["display_name"] == "Mei"
    assert body["amount"] == "18.20"
    assert body["can_delete"] is True
    assert svc.record.await_args.args[1:] == (12, 1001, 1002, Decimal("18.20"), "SGD")
    assert svc.record.await_args.kwargs == {"recorded_by": 1001}
    assert svc.balance.await_args.args[1:] == (12, 1001)  # the payer's net after paying
    bot, chat_id, text, buttons = svc.notify.await_args.args
    assert (bot, chat_id) == (None, -100123)
    assert text == "<b>Ash paid Mei SGD 18.20</b>\nAsh is debt-free now. Shiok."
    assert buttons[0][0] == "View payment" and buttons[0][1].endswith("startapp=p55")


async def test_create_payment_partial_has_no_shiok_line(svc):
    svc.balance.return_value = (Decimal("-5.00"), "SGD")
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            await c.post("/api/groups/12/payments", json=BODY)
    assert svc.notify.await_args.args[2] == "<b>Ash paid Mei SGD 18.20</b>"


async def test_create_payment_someone_paid_me(svc):
    """'Someone paid me': the caller is the recipient; recorded_by is still the caller."""
    svc.get.return_value = payment_row(
        from_user_id=1002, to_user_id=1001, from_user=user_row(OTHER), to_user=user_row(USER)
    )
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post(
                "/api/groups/12/payments", json={**BODY, "from_user_id": 1002, "to_user_id": 1001}
            )
    assert r.status_code == 201
    assert svc.record.await_args.kwargs == {"recorded_by": 1001}
    assert r.json()["can_delete"] is True


async def test_create_payment_for_other_people_403(svc):
    svc.record.side_effect = UnauthorizedActionException(
        "You can only record a payment you made or received."
    )
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post(
                "/api/groups/12/payments", json={**BODY, "from_user_id": 1002, "to_user_id": 1003}
            )
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"
    svc.notify.assert_not_awaited()


async def test_create_payment_duplicate_409(svc):
    svc.record.side_effect = DuplicatePaymentException("An identical payment was just recorded.")
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json=BODY)
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "conflict"
    svc.notify.assert_not_awaited()


async def test_create_payment_to_self_422(svc):
    svc.record.side_effect = PaymentValidationException("Cannot record a payment to yourself.")
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json={**BODY, "to_user_id": 1001})
    assert r.status_code == 422
    svc.notify.assert_not_awaited()


async def test_create_payment_recipient_not_in_group_404(svc):
    svc.record.side_effect = GroupMemberNotFoundException(
        "Recipient 1009 is not a member of group 12."
    )
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json={**BODY, "to_user_id": 1009})
    assert r.status_code == 404
    svc.notify.assert_not_awaited()


@pytest.mark.parametrize(
    "patch_body",
    [
        {"amount": "0"},
        {"amount": "-1"},
        {"amount": "1.234"},
        {"amount": "1000000000.01"},
        {"currency": "ZZZ"},
        {"note": "hi"},
    ],
)
async def test_create_payment_validation_422(svc, patch_body):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json={**BODY, **patch_body})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    svc.record.assert_not_awaited()


async def test_create_payment_non_member_404(svc):
    with as_member(None):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json=BODY)
    assert r.status_code == 404
    svc.record.assert_not_awaited()
    svc.notify.assert_not_awaited()


# ---------- GET /api/payments/{payment_id} ----------


async def test_get_payment_200(svc):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(OTHER) as c:  # the recipient may view and undo it
            r = await c.get("/api/payments/55")
    assert r.status_code == 200
    assert r.json()["payment_date"] == "2026-09-26"
    assert r.json()["can_delete"] is True


async def test_get_payment_third_party_cannot_delete(svc):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(RAJ) as c:
            r = await c.get("/api/payments/55")
    assert r.json()["can_delete"] is False


async def test_get_payment_non_member_404(svc):
    with as_member(None):
        async with api_client(USER) as c:
            r = await c.get("/api/payments/55")
    assert r.status_code == 404


async def test_get_payment_other_group_404(svc):
    """Member of group 12, payment lives in group 99."""
    svc.get.return_value = payment_row(group_id=99)
    role = AsyncMock(side_effect=lambda *a: GroupMemberRole.MEMBER if a[1] == 12 else None)
    with (
        patch("api.deps.GroupService.get_member_role", role),
        patch(
            "api.deps.GroupService.get_group_by_id",
            AsyncMock(side_effect=lambda *a: group_row(a[1])),
        ),
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/payments/55")
    assert r.status_code == 404
    assert role.await_args.args[1] == 99


async def test_get_payment_missing_404(svc):
    svc.get.return_value = None
    async with api_client(USER) as c:
        r = await c.get("/api/payments/55")
    assert r.status_code == 404


async def test_get_payment_of_deleted_group_404(svc):
    svc.get.return_value = payment_row(group_id=None)  # groups FK is ON DELETE SET NULL
    async with api_client(USER) as c:
        r = await c.get("/api/payments/55")
    assert r.status_code == 404


async def test_get_payment_rejects_out_of_range_id(svc):
    async with api_client(USER) as c:
        r = await c.get("/api/payments/99999999999")
    assert r.status_code == 422


# ---------- DELETE /api/payments/{payment_id} ----------


async def test_delete_payment_204_and_notifies(svc):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.delete("/api/payments/55")
    assert r.status_code == 204
    assert svc.delete.await_args.args[1:] == (55, 1001)
    _, chat_id, text, buttons = svc.notify.await_args.args
    assert chat_id == -100123
    assert text == "<b>Ash undid a payment</b>\nAsh → Mei SGD 18.20 is back in the balances."
    assert buttons[0][0] == "Balances" and buttons[0][1].endswith("startapp=g12_bal")


async def test_delete_payment_forbidden_403_no_notification(svc):
    svc.delete.side_effect = UnauthorizedActionException(
        "Only the payer or the recipient can delete this payment."
    )
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(RAJ) as c:
            r = await c.delete("/api/payments/55")
    assert r.status_code == 403
    svc.notify.assert_not_awaited()


async def test_delete_payment_non_member_404(svc):
    with as_member(None):
        async with api_client(USER) as c:
            r = await c.delete("/api/payments/55")
    assert r.status_code == 404
    svc.delete.assert_not_awaited()
    svc.notify.assert_not_awaited()


# ---------- GET /api/groups/{group_id}/payments ----------


async def test_list_group_payments_paged():
    rows = [
        payment_row(),
        payment_row(
            id=54,
            from_user_id=1002,
            to_user_id=1001,
            from_user=user_row(OTHER),
            to_user=user_row(USER),
        ),
    ]
    with (
        as_member(GroupMemberRole.MEMBER),
        patch(f"{R}.PaymentService.list_payments", AsyncMock(return_value=rows)) as listed,
        patch(f"{R}.PaymentService.count_payments", AsyncMock(return_value=41)),
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/payments", params={"limit": 2, "offset": 20})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 41
    assert [p["id"] for p in body["items"]] == [55, 54]
    assert body["items"][1]["from_user"]["display_name"] == "Mei"
    assert listed.await_args.kwargs == {"limit": 2, "offset": 20, "group_id": 12}


async def test_list_group_payments_non_member_404():
    with (
        as_member(None),
        patch(f"{R}.PaymentService.list_payments", AsyncMock()) as listed,
    ):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/payments")
    assert r.status_code == 404
    listed.assert_not_awaited()


def test_merge_newest_first():
    from datetime import datetime, timezone
    from types import SimpleNamespace as NS

    from api.schemas.payments import merge_newest_first

    def at(h):
        return NS(created_at=datetime(2026, 9, 26, h, tzinfo=timezone.utc))

    a, b, c, d = at(9), at(8), at(7), at(6)
    assert merge_newest_first([a, c], [b, d], limit=3) == [a, b, c]


@pytest.mark.parametrize("field", ["from_user_id", "to_user_id"])
async def test_giant_user_id_is_422(svc, field):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client(USER) as c:
            r = await c.post("/api/groups/12/payments", json={**BODY, field: 10**30})
    assert r.status_code == 422
    svc.record.assert_not_awaited()
