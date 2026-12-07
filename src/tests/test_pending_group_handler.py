"""/start cg_<token>: create the Mini App group in the chat the creator picked (spec 3.5)."""

import logging
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from api import pending
from bot.handlers.pending_group_handler import (
    EXPIRED_MSG,
    created_message,
    handle_chat_shared,
    handle_pending_group_create,
)
from bot.handlers.start_handler import start_command

PAYLOAD = {
    "name": "Bali <Trip>",
    "description": None,
    "default_currency": "SGD",
    "simplify_debts": True,
}
CHAT = -100555
MODULE = "bot.handlers.pending_group_handler"


@pytest.fixture(autouse=True)
def _empty_store():
    pending._pending.clear()
    yield
    pending._pending.clear()


def _update(chat_type: str = "supergroup", user_id: int = 1001) -> MagicMock:
    update = MagicMock()
    update.effective_chat.type = chat_type
    update.effective_chat.id = CHAT
    update.effective_user.id = user_id
    update.message.text = "/start@payMeLahzDevBot cg_x"
    update.message.is_topic_message = False
    update.message.reply_text = AsyncMock(return_value=MagicMock(message_id=77))
    return update


def _context() -> MagicMock:
    context = MagicMock()
    context.bot.id = 9999
    context.bot.send_message = AsyncMock(return_value=MagicMock(message_id=77))
    context.bot.pin_chat_message = AsyncMock()
    return context


@asynccontextmanager
async def _fake_db():
    yield AsyncMock()


def test_created_message_escapes_name_and_links_open_and_join():
    text, markup = created_message({"id": 12, "name": "Bali <Trip>"})
    assert text.startswith("Tap <b>Open</b> to see this group's tab.")
    assert "Bali &lt;Trip&gt;" in text
    open_btn, join_btn = markup.inline_keyboard[0]
    assert (open_btn.text, join_btn.text) == ("Open", "Join")
    assert open_btn.url.endswith("?startapp=g12")
    assert join_btn.url.endswith("?startapp=j12")


async def test_creator_creates_group_in_this_chat_and_pins(caplog):
    token = pending.create(1001, PAYLOAD)
    update, context = _update(), _context()
    create = AsyncMock(return_value={"id": 12, "name": "Bali <Trip>"})
    with (
        patch(f"{MODULE}.get_db", _fake_db),
        patch(f"{MODULE}.GroupService.create_group", create),
        caplog.at_level(logging.DEBUG),
    ):
        await handle_pending_group_create(update, context, token)

    create.assert_awaited_once()
    assert create.await_args.kwargs == {**PAYLOAD, "telegram_chat_id": CHAT, "created_by": 1001}
    assert context.bot.send_message.await_args.args[0] == CHAT
    assert "Bali &lt;Trip&gt;" in context.bot.send_message.await_args.args[1]
    context.bot.pin_chat_message.assert_awaited_once_with(CHAT, 77, disable_notification=True)
    assert pending.pop(token, 1001) is None  # single use
    assert pending.status(token, 1001) == (pending.CREATED, 12)  # Mini App can poll the outcome
    assert token not in caplog.text  # never log tokens


async def test_someone_else_cannot_use_the_creators_token():
    token = pending.create(1001, PAYLOAD)
    update = _update(user_id=1002)
    create = AsyncMock()
    with patch(f"{MODULE}.get_db", _fake_db), patch(f"{MODULE}.GroupService.create_group", create):
        await handle_pending_group_create(update, _context(), token)

    create.assert_not_awaited()
    update.message.reply_text.assert_awaited_once_with(EXPIRED_MSG, parse_mode="HTML")
    assert pending.pop(token, 1001) == PAYLOAD  # the stranger didn't burn it


async def test_unknown_or_used_token_is_rejected():
    update = _update()
    create = AsyncMock()
    with patch(f"{MODULE}.GroupService.create_group", create):
        await handle_pending_group_create(update, _context(), "no-such-token")
    create.assert_not_awaited()
    update.message.reply_text.assert_awaited_once_with(EXPIRED_MSG, parse_mode="HTML")


async def test_private_chat_is_rejected_without_consuming_the_token():
    token = pending.create(1001, PAYLOAD)
    update = _update(chat_type="private")
    await handle_pending_group_create(update, _context(), token)
    assert "group chat" in update.message.reply_text.await_args.args[0]
    assert pending.pop(token, 1001) == PAYLOAD


async def test_db_failure_gives_the_token_back_so_the_creator_can_retry():
    token = pending.create(1001, PAYLOAD)
    update = _update()
    boom = AsyncMock(side_effect=RuntimeError("db down"))
    with patch(f"{MODULE}.get_db", _fake_db), patch(f"{MODULE}.GroupService.create_group", boom):
        await handle_pending_group_create(update, _context(), token)
    assert update.message.reply_text.await_args.kwargs["parse_mode"] == "HTML"
    assert pending.pop(token, 1001) == PAYLOAD


async def test_pin_failure_is_logged_not_raised(caplog):
    token = pending.create(1001, PAYLOAD)
    context = _context()
    context.bot.pin_chat_message.side_effect = RuntimeError("not enough rights")
    created = AsyncMock(return_value={"id": 12, "name": "B"})
    with patch(f"{MODULE}.get_db", _fake_db), patch(f"{MODULE}.GroupService.create_group", created):
        await handle_pending_group_create(_update(), context, token)
    assert "Could not post/pin" in caplog.text


async def test_start_routes_cg_param_in_a_supergroup():
    update, context = _update("supergroup"), _context()
    context.args = ["cg_abc"]
    with patch(
        "bot.handlers.start_handler.handle_pending_group_create", new_callable=AsyncMock
    ) as route:
        await start_command(update, context)
    route.assert_awaited_once_with(update, context, "abc")


# --- Mini App chat picker: chat_shared (requestChat) -------------------------------------


def _shared(request_id: int, user_id: int = 1001, chat_id: int = CHAT) -> MagicMock:
    update = MagicMock()
    update.effective_user.id = user_id
    update.effective_chat.id = user_id  # lands in the private chat (undocumented; must not matter)
    update.message.chat_shared.request_id = request_id
    update.message.chat_shared.chat_id = chat_id
    return update


def _bot_status(context: MagicMock, status: str = "member", **extra) -> None:
    context.bot.get_chat_member = AsyncMock(return_value=MagicMock(status=status, **extra))


async def _run_shared(update, context, create=None):
    create = create or AsyncMock(return_value={"id": 12, "name": "Bali <Trip>"})
    with (
        patch(f"{MODULE}.get_db", _fake_db),
        patch(f"{MODULE}.GroupService.create_group", create),
        patch(f"{MODULE}.get_telegram_group_member_ids", AsyncMock(return_value=[1001])),
    ):
        await handle_chat_shared(update, context)
    return create


async def test_chat_shared_creates_group_in_the_picked_chat_when_bot_is_in_it():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context, "member")
    create = await _run_shared(_shared(pending.request_id(token)), context)
    assert create.await_args.kwargs == {**PAYLOAD, "telegram_chat_id": CHAT, "created_by": 1001}
    assert context.bot.send_message.await_args.args[0] == CHAT  # posted in the picked chat
    context.bot.get_chat_member.assert_awaited_once_with(CHAT, 9999)
    assert pending.status(token, 1001) == (pending.CREATED, 12)


async def test_chat_shared_redelivered_creates_only_once():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context, "administrator")
    update = _shared(pending.request_id(token))
    create = await _run_shared(update, context)
    await _run_shared(update, context, create)
    create.assert_awaited_once()


async def test_chat_shared_bot_not_in_chat_asks_for_startgroup_and_keeps_token():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    context.bot.get_chat_member = AsyncMock(side_effect=RuntimeError("Chat not found"))
    create = await _run_shared(_shared(pending.request_id(token)), context)
    create.assert_not_awaited()
    assert pending.status(token, 1001) == (pending.NEEDS_BOT, None)
    assert pending.pop(token, 1001) == PAYLOAD  # the startgroup link can still finish it


async def test_chat_shared_bot_muted_in_chat_needs_bot():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context, "restricted", is_member=True, can_send_messages=False)
    create = await _run_shared(_shared(pending.request_id(token)), context)
    create.assert_not_awaited()
    assert pending.status(token, 1001)[0] == pending.NEEDS_BOT


async def test_chat_shared_restricted_bot_that_left_needs_bot():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context, "restricted", is_member=False, can_send_messages=True)
    create = await _run_shared(_shared(pending.request_id(token)), context)
    create.assert_not_awaited()
    assert pending.status(token, 1001)[0] == pending.NEEDS_BOT


async def test_chat_shared_from_another_user_is_ignored():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context)
    create = await _run_shared(_shared(pending.request_id(token), user_id=1002), context)
    create.assert_not_awaited()
    assert pending.status(token, 1001) == (pending.PENDING, None)


async def test_chat_shared_db_failure_reports_failed_and_allows_retry():
    token = pending.create(1001, PAYLOAD)
    context = _context()
    _bot_status(context)
    await _run_shared(
        _shared(pending.request_id(token)), context, AsyncMock(side_effect=RuntimeError("db"))
    )
    assert pending.status(token, 1001)[0] == pending.FAILED
    assert pending.pop(token, 1001) == PAYLOAD
