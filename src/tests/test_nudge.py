"""One nudge path for the bot button and POST /api/groups/{id}/nudges (Figma 33)."""

import asyncio
from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest
from telegram.error import ChatMigrated

import api.notify as notify
import bot.utils.nudge_limiter as nl
from bot.utils.nudge import (
    NotOwed,
    NudgeCooldown,
    NudgeUndeliverable,
    nudge_dm_text,
    send_nudge,
)
from tests.api_helpers import USER, group_row, user_row

GROUP = group_row()  # id 12, "Bali Trip", telegram_chat_id -100123
ASH = user_row(USER)  # id 1001, first_name "Ash"
MEI_OWES = {
    "user_id": 1002,
    "username": "mei",
    "first_name": "Mei",
    "last_name": None,
    "amount": Decimal("30.00"),
}


@pytest.fixture(autouse=True)
def reset(monkeypatch):
    nl.clear_all()
    monkeypatch.setattr(notify, "BOT_NAME", "payMeLahzDevBot")
    monkeypatch.setattr(notify, "MINIAPP_SHORT_NAME", "app")


def owed_by(*rows):
    return patch(
        "bot.utils.nudge.BalanceService.get_user_balance_in_group",
        AsyncMock(return_value={"owed_by": list(rows), "currency": "SGD"}),
    )


def urls(markup) -> list[str]:
    return [b.url for row in markup.inline_keyboard for b in row]


async def test_dm_first_with_figma_33_copy_and_buttons():
    bot = AsyncMock()
    with owed_by(MEI_OWES):
        nudgee = await send_nudge(
            AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True
        )

    assert nudgee["id"] == 1002
    kwargs = bot.send_message.await_args.kwargs
    assert kwargs["chat_id"] == 1002
    assert kwargs["parse_mode"] == "HTML"
    assert kwargs["text"] == (
        "<b>Friendly nudge from Ash</b>\n"
        "You owe Ash SGD 30.00 in Bali Trip.\n"
        "Settle when you can, no stress."
    )
    assert urls(kwargs["reply_markup"]) == [
        "https://t.me/payMeLahzDevBot/app?startapp=g12_bal",
        "https://t.me/payMeLahzDevBot/app?startapp=g12",
    ]
    assert nl.can_nudge(1001, 1002, 12) is False


async def test_group_fallback_when_dm_fails():
    bot = AsyncMock()
    bot.send_message.side_effect = [Exception("Forbidden: bot can't initiate conversation"), None]
    with owed_by(MEI_OWES):
        await send_nudge(AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True)

    kwargs = bot.send_message.await_args_list[1].kwargs
    assert kwargs["chat_id"] == -100123
    assert kwargs["text"].startswith("@mei Hey! Just a reminder")
    assert "30.00" not in kwargs["text"]  # amounts stay out of the group chat
    assert urls(kwargs["reply_markup"]) == ["https://t.me/payMeLahzDevBot/app?startapp=g12_bal"]
    assert nl.can_nudge(1001, 1002, 12) is False


async def test_group_fallback_follows_a_migrated_chat():
    bot = AsyncMock()
    bot.send_message.side_effect = [Exception("dm"), ChatMigrated(-1009), None]
    with (
        owed_by(MEI_OWES),
        patch("bot.utils.telegram_chat.GroupService.migrate_chat", AsyncMock()) as migrate,
    ):
        await send_nudge(AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True)
    assert migrate.await_args.args[1:] == (-100123, -1009)
    assert bot.send_message.await_args.kwargs["chat_id"] == -1009


async def test_undeliverable_raises_and_keeps_no_cooldown():
    bot = AsyncMock()
    bot.send_message.side_effect = [Exception("dm"), Exception("group")]
    with owed_by(MEI_OWES), pytest.raises(NudgeUndeliverable) as exc:
        await send_nudge(AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True)
    assert exc.value.name == "Mei"
    assert nl.can_nudge(1001, 1002, 12) is True


async def test_not_owed_sends_nothing():
    bot = AsyncMock()
    with owed_by(), pytest.raises(NotOwed):
        await send_nudge(AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True)
    bot.send_message.assert_not_awaited()


async def test_not_owed_releases_the_cooldown():
    with owed_by(), pytest.raises(NotOwed):
        await send_nudge(
            AsyncMock(), AsyncMock(), group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True
        )
    assert nl.can_nudge(1001, 1002, 12) is True


async def test_concurrent_nudges_deliver_exactly_once():
    bot = AsyncMock()
    with owed_by(MEI_OWES):
        results = await asyncio.gather(
            *(
                send_nudge(AsyncMock(), bot, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True)
                for _ in range(2)
            ),
            return_exceptions=True,
        )
    assert sum(isinstance(r, NudgeCooldown) for r in results) == 1
    assert sum(isinstance(r, dict) for r in results) == 1
    bot.send_message.assert_awaited_once()


async def test_cooldown_is_checked_before_any_query():
    nl.claim_nudge(1001, 1002, 12)
    with owed_by(MEI_OWES) as balance, pytest.raises(NudgeCooldown) as exc:
        await send_nudge(
            AsyncMock(), AsyncMock(), group=GROUP, nudger=ASH, nudgee_id=1002, simplify=True
        )
    assert exc.value.remaining.total_seconds() > 23 * 3600
    balance.assert_not_awaited()


async def test_bot_disabled_logs_and_records():
    with owed_by(MEI_OWES):
        await send_nudge(AsyncMock(), None, group=GROUP, nudger=ASH, nudgee_id=1002, simplify=False)
    assert nl.can_nudge(1001, 1002, 12) is False


def test_dm_text_escapes_names():
    text = nudge_dm_text("<i>Ash</i>", "SGD 1.00", "A & B")
    assert "&lt;i&gt;Ash&lt;/i&gt;" in text
    assert "A &amp; B" in text
