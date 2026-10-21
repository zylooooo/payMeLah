import logging
from decimal import Decimal
from unittest.mock import AsyncMock

import pytest

import api.notify as notify
from api.notify import expense_deleted_message, money_text, notify_group, startapp_url


@pytest.fixture(autouse=True)
def bot_names(monkeypatch):
    monkeypatch.setattr(notify, "BOT_NAME", "payMeLahzDevBot")
    monkeypatch.setattr(notify, "MINIAPP_SHORT_NAME", "app")


GROUP = {"id": 12, "name": "Bali <Trip>", "telegram_chat_id": -100123}
ACTOR = {"id": 1001, "first_name": "<b>Ash</b>", "last_name": None, "username": "ash"}


def test_startapp_url():
    assert startapp_url("g12") == "https://t.me/payMeLahzDevBot/app?startapp=g12"


def test_money_text():
    assert money_text(Decimal("1234.5"), "SGD") == "SGD 1,234.50"


def test_expense_deleted_message_escapes_user_text_and_links_group():
    expense = {"description": "Grab & <go>", "amount": Decimal("32.40"), "currency": "SGD"}

    text, buttons = expense_deleted_message(GROUP, ACTOR, expense)

    assert text == (
        "<b>&lt;b&gt;Ash&lt;/b&gt; deleted Grab &amp; &lt;go&gt;</b>\nSGD 32.40 · balances updated"
    )
    assert buttons == [
        ("Open Bali <Trip>", "https://t.me/payMeLahzDevBot/app?startapp=g12"),
        ("Balances", "https://t.me/payMeLahzDevBot/app?startapp=g12_bal"),
    ]


def test_expense_deleted_message_without_description():
    expense = {"description": None, "amount": Decimal("5"), "currency": "IDR"}

    text, _ = expense_deleted_message(GROUP, ACTOR, expense)

    assert "deleted an expense</b>" in text


async def test_notify_group_sends_html_with_url_buttons():
    bot = AsyncMock()

    await notify_group(bot, -100123, "<b>hi</b>", [("Open", "https://t.me/x")])

    kwargs = bot.send_message.await_args.kwargs
    assert kwargs["chat_id"] == -100123
    assert kwargs["text"] == "<b>hi</b>"
    assert kwargs["parse_mode"] == "HTML"
    [[button]] = kwargs["reply_markup"].inline_keyboard
    assert (button.text, button.url) == ("Open", "https://t.me/x")


async def test_notify_group_without_bot_only_logs(caplog):
    caplog.set_level(logging.INFO)

    await notify_group(None, -100123, "hello", [])

    assert "-100123" in caplog.text


async def test_notify_group_swallows_send_errors(caplog):
    bot = AsyncMock()
    bot.send_message.side_effect = RuntimeError("Forbidden: bot was kicked from the group chat")

    await notify_group(bot, -100123, "hello", [])  # must not raise

    assert "Group notification to -100123 failed" in caplog.text
