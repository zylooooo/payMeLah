"""Bot handlers must not show or act on things outside the presser's reach."""

from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

import bot.conversations.create_expense_conversation as create
import bot.conversations.edit_expense_conversation as edit
import bot.handlers.expense_handler as expense_handler
import bot.handlers.group_handler as group_handler
import bot.handlers.migrate_handler as migrate_handler
import bot.utils.nudge_limiter as nudge_limiter
import bot.utils.rate_limiter as rate_limiter
from bot.conversations.states import CreateExpenseStates, EditExpenseStates
from bot.keyboards import ExpenseKeyboard
from services import GroupService


@asynccontextmanager
async def _fake_db():
    yield MagicMock()


@pytest.fixture(autouse=True)
def no_db(monkeypatch):
    for module in (create, group_handler, migrate_handler):
        monkeypatch.setattr(module, "get_db", _fake_db)


def _query(data: str = "") -> MagicMock:
    query = MagicMock()
    query.data = data
    query.answer = AsyncMock()
    query.edit_message_text = AsyncMock()
    return query


GROUP = {"id": 5, "name": "Secret", "default_currency": "SGD", "telegram_chat_id": -100}


@pytest.mark.parametrize("chat_id, shown", [(-100, True), (-999, False)])
async def test_group_details_hidden_in_other_chat(monkeypatch, chat_id, shown):
    monkeypatch.setattr(GroupService, "get_group_by_id", AsyncMock(return_value=GROUP))
    monkeypatch.setattr(GroupService, "is_member", AsyncMock(return_value=True))
    monkeypatch.setattr(GroupService, "get_group_members", AsyncMock(return_value=[]))
    query = _query()
    query.message.chat_id = chat_id

    await group_handler._show_group_details(query, MagicMock(), 5, 1, is_group_chat=True)

    text = query.edit_message_text.await_args.args[0]
    assert ("Secret" in text) is shown
    assert ("Group not found" in text) is not shown


async def test_leave_confirmation_hides_name_from_non_member(monkeypatch):
    monkeypatch.setattr(GroupService, "get_group_by_id", AsyncMock(return_value=GROUP))
    monkeypatch.setattr(GroupService, "is_member", AsyncMock(return_value=False))
    query = _query()

    await group_handler._show_leave_confirmation(query, MagicMock(), 5, 1)

    assert "Secret" not in query.edit_message_text.await_args.args[0]


async def test_select_group_requires_membership(monkeypatch):
    monkeypatch.setattr(GroupService, "get_group_by_id", AsyncMock(return_value=GROUP))
    monkeypatch.setattr(GroupService, "is_member", AsyncMock(return_value=False))
    query = _query("expense_select:5")
    update = MagicMock(callback_query=query)
    context = MagicMock(user_data={"expense_data": {}})

    state = await create.handle_select_group(update, context)

    assert state == create.ConversationHandler.END
    query.edit_message_text.assert_awaited_once_with("Invalid group selection. Please try again.")
    assert "group_id" not in context.user_data.get("expense_data", {})


@pytest.mark.parametrize("value", ["<b>x</b>", "none", None])
async def test_forged_category_ignored(value):
    data = ExpenseKeyboard._build_callback_data(ExpenseKeyboard.ACTION_SELECT_CATEGORY, value)
    update = MagicMock(callback_query=_query(data))
    context = MagicMock(user_data={"expense_data": {}})

    assert await create.handle_category(update, context) == CreateExpenseStates.SELECT_CATEGORY
    assert "category" not in context.user_data["expense_data"]


async def test_forged_edit_category_ignored():
    data = ExpenseKeyboard._build_callback_data(ExpenseKeyboard.ACTION_SELECT_CATEGORY, "<b>")
    update = MagicMock(callback_query=_query(data))
    context = MagicMock(user_data={"edit_changes": {}})

    assert await edit.handle_edit_category(update, context) == EditExpenseStates.EDIT_CATEGORY
    assert context.user_data["edit_changes"] == {}


async def test_forged_filter_category_ignored(monkeypatch):
    show = AsyncMock()
    monkeypatch.setattr(expense_handler, "_show_expense_list", show)
    data = ExpenseKeyboard._build_callback_data(ExpenseKeyboard.ACTION_FILTER_CATEGORY, "<b>")
    update = MagicMock(callback_query=_query(data))
    update.effective_chat.type = "private"
    context = MagicMock(user_data={"expense_view_group_id": 5})

    await expense_handler.handle_expense_view_callback(update, context)

    show.assert_not_awaited()
    assert "expense_view_category_filter" not in context.user_data


def test_fallback_category_labels_are_escaped():
    assert edit._format_category_label("<b>") == "&lt;b&gt;"
    message = expense_handler._format_expense_list_message([], "g", {}, active_filter="<b>")
    assert "&lt;b&gt;" in message


async def test_migrate_updates_chat_id(monkeypatch):
    migrate = AsyncMock(return_value=2)
    monkeypatch.setattr(GroupService, "migrate_chat", migrate, raising=False)
    update = MagicMock()
    update.effective_message.chat.id = -1
    update.effective_message.migrate_to_chat_id = -1001

    await migrate_handler.handle_migrate(update, MagicMock())
    assert migrate.await_args.args[1:] == (-1, -1001)

    update.effective_message.migrate_to_chat_id = None  # the paired "from" message
    await migrate_handler.handle_migrate(update, MagicMock())
    assert migrate.await_count == 1


def test_limiters_prune():
    rate_limiter._request_log.clear()
    nudge_limiter.clear_all()
    old = datetime.now(timezone.utc) - timedelta(days=2)
    for user_id in range(1001):
        rate_limiter._request_log[user_id].append(old.timestamp())
        nudge_limiter._nudge_log[(user_id, 2, 3)] = old

    assert rate_limiter._is_rate_limited(5000) is False
    nudge_limiter.claim_nudge(5000, 2, 3)

    assert list(rate_limiter._request_log) == [5000]
    assert list(nudge_limiter._nudge_log) == [(5000, 2, 3)]
    rate_limiter._request_log.clear()
    nudge_limiter.clear_all()


@pytest.mark.parametrize(
    ("data", "answer"),
    [
        ("noop", ()),  # page number label
        ("settle_confirm", ("This menu has expired. Please run the command again.",)),
        ("expense_comma:x", ("This menu has expired. Please run the command again.",)),
    ],
)
async def test_buttons_without_a_conversation_are_answered(data, answer):
    from telegram import CallbackQuery, Chat, Message, Update, User

    from bot.bot import build_application

    user = User(1, "A", False)
    message = Message(5, datetime.now(timezone.utc), Chat(-1, "group"))
    query = CallbackQuery("q", user, "ci", message=message, data=data)
    update = Update(1, callback_query=query)
    handlers = build_application(use_webhook=True).handlers[0]
    handler = next(h for h in handlers if h.check_update(update) not in (None, False))

    fake = MagicMock()
    fake.callback_query.answer = AsyncMock()
    await handler.callback(fake, MagicMock())
    assert fake.callback_query.answer.await_args.args == answer
