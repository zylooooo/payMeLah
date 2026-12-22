"""Settle flow: who may record what, and which menu a press belongs to."""

from contextlib import asynccontextmanager
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.ext import ConversationHandler

from bot.conversations import settle_conversation as sc
from bot.conversations.states import SettleStates

ME, OTHER, THIRD = 1, 2, 3


def _debt(from_id, to_id, amount="10.00"):
    return {"from_user_id": from_id, "to_user_id": to_id, "amount": Decimal(amount)}


@pytest.fixture
def record(monkeypatch):
    @asynccontextmanager
    async def fake_db():
        yield MagicMock()

    balances = {
        "currency": "SGD",
        "members": [{"user_id": u, "first_name": f"U{u}"} for u in (ME, OTHER, THIRD)],
        "debts": [_debt(ME, OTHER), _debt(THIRD, ME), _debt(THIRD, OTHER)],
    }
    record = AsyncMock()
    monkeypatch.setattr(sc, "get_db", fake_db)
    monkeypatch.setattr(sc, "_get_effective_simplify", AsyncMock(return_value=True))
    monkeypatch.setattr(sc.BalanceService, "get_group_balances", AsyncMock(return_value=balances))
    monkeypatch.setattr(sc.PaymentService, "record_payment", record)
    return record


def _context():
    return SimpleNamespace(user_data={}, chat_data={})


def _press(data, message_id):
    query = AsyncMock(data=data)
    query.message.message_id = message_id
    return SimpleNamespace(
        callback_query=query,
        effective_user=SimpleNamespace(id=ME),
        effective_chat=SimpleNamespace(type="group"),
    )


async def _start(context, message_id):
    sc.remember_owner(context, message_id, ME)
    return await sc.start_settle(_press("balance_settle_up:group:5", message_id), context)


async def _to_confirm(context, message_id):
    await _start(context, message_id)
    await sc.handle_recipient(_press(f"settle_select:{ME}:{OTHER}", message_id), context)
    await sc.handle_amount_callback(_press("settle_pay_full", message_id), context)


async def test_group_mode_lists_only_own_debts(record):
    context = _context()
    assert await _start(context, 100) == SettleStates.SELECT_RECIPIENT
    assert context.user_data["settle_debts"] == [_debt(ME, OTHER), _debt(THIRD, ME)]

    # a forged pair that exists in the group, but not for the presser
    await sc.handle_recipient(_press(f"settle_select:{THIRD}:{OTHER}", 100), context)
    assert "settle_amount" not in context.user_data


async def test_confirm_passes_presser_as_recorder(record):
    context = _context()
    await _to_confirm(context, 100)
    await sc.handle_confirmation(_press("settle_confirm", 100), context)
    assert record.await_args.args[1:] == (5, ME, OTHER, Decimal("10.00"), "SGD")
    assert record.await_args.kwargs == {"recorded_by": ME}


@pytest.mark.parametrize(
    "handler, data",
    [
        (sc.handle_confirmation, "settle_confirm"),
        (sc.handle_confirmation, "settle_cancel"),
        (sc.handle_amount_callback, "settle_pay_full"),
        (sc.handle_amount_callback, "settle_back"),
        (sc.handle_amount_callback, "settle_cancel"),
        (sc.handle_recipient, f"settle_select:{ME}:{OTHER}"),
        (sc.handle_recipient, "settle_cancel"),
    ],
)
async def test_confirm_on_old_message_records_nothing(record, handler, data):
    context = _context()
    await _to_confirm(context, 100)
    await _to_confirm(context, 200)
    before = dict(context.user_data)

    old = _press(data, 100)
    sc.remember_owner(context, 100, ME)
    assert await handler(old, context) is None  # the newer menu keeps its state
    old.callback_query.edit_message_text.assert_awaited_once_with(sc.EXPIRED_MSG)
    assert context.user_data == before
    record.assert_not_awaited()


async def test_someone_elses_menu_is_left_alone(record):
    context = _context()
    await _to_confirm(context, 100)
    sc.remember_owner(context, 300, OTHER)
    press = _press("settle_confirm", 300)

    assert await sc.handle_confirmation(press, context) is None
    press.callback_query.edit_message_text.assert_not_awaited()
    record.assert_not_awaited()


async def test_lost_state_ends_the_conversation(record):
    context = _context()
    sc.remember_owner(context, 100, ME)
    result = await sc.handle_confirmation(_press("settle_confirm", 100), context)
    assert result == ConversationHandler.END
    record.assert_not_awaited()


async def test_typed_amount_confirm_message_works(record):
    context = _context()
    await _start(context, 100)
    await sc.handle_recipient(_press(f"settle_select:{ME}:{OTHER}", 100), context)

    reply = AsyncMock(return_value=SimpleNamespace(message_id=101))
    typed = SimpleNamespace(
        message=SimpleNamespace(text="4", reply_text=reply),
        effective_user=SimpleNamespace(id=ME),
    )
    assert await sc.handle_amount_text(typed, context) == SettleStates.CONFIRM

    # the amount keyboard it replaced is now stale; the new message is owned and live
    assert await sc.handle_amount_callback(_press("settle_pay_full", 100), context) is None
    result = await sc.handle_confirmation(_press("settle_confirm", 101), context)
    assert result == ConversationHandler.END
    assert record.await_args.args[4] == Decimal("4.00")
    assert not await sc.reject_non_owner(_press("x", 101), context)


async def test_refused_settle_up_keeps_the_open_menu(record):
    context = _context()
    await _to_confirm(context, 100)
    before = dict(context.user_data)
    sc.remember_owner(context, 300, OTHER)

    # None = no state change; END would leave the open menu's buttons dead
    assert await sc.start_settle(_press("balance_settle_up:group:5", 300), context) is None
    assert context.user_data == before


async def test_timeout_edits_own_menu_not_the_last_pressed(record):
    context = _context()
    context.bot = AsyncMock()
    await _to_confirm(context, 100)
    last_press = _press("settle_confirm", 300)  # someone else's menu
    last_press.effective_chat.id = -5

    assert await sc.handle_timeout(last_press, context) == ConversationHandler.END
    sent = context.bot.edit_message_text.await_args.kwargs
    assert (sent["chat_id"], sent["message_id"]) == (-5, 100)
    assert context.user_data == {}
