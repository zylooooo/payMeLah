"""Shared Telegram chat helpers used by the bot handlers and the Mini App API."""

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.error import ChatMigrated, Forbidden

import bot.utils.telegram_chat as telegram_chat
from api.notify import notify_group
from bot.utils.telegram_chat import (
    dm_or_group,
    get_telegram_group_member_ids,
    in_group_chat,
    joined_text,
    new_owner_dm,
    removed_dm,
)

CHAT, USER_ID, ADMIN_ID = -100123, 1002, 1001


def _bot(status: str = "member", member_error: Exception | None = None) -> MagicMock:
    bot = MagicMock()
    admin = MagicMock()
    admin.user.id = ADMIN_ID
    bot.get_chat_administrators = AsyncMock(return_value=[admin])
    bot.get_chat_member = AsyncMock(side_effect=member_error, return_value=MagicMock(status=status))
    bot.send_message = AsyncMock()
    return bot


async def test_member_ids_include_admins_and_user():
    assert await get_telegram_group_member_ids(_bot(), CHAT, USER_ID) == [ADMIN_ID, USER_ID]


async def test_member_ids_none_when_user_left():
    assert await get_telegram_group_member_ids(_bot("left"), CHAT, USER_ID) is None


async def test_member_ids_none_when_telegram_errors():
    bot = _bot(member_error=RuntimeError("chat not found"))
    assert await get_telegram_group_member_ids(bot, CHAT, USER_ID) is None


async def test_member_ids_none_without_bot():
    assert await get_telegram_group_member_ids(None, CHAT, USER_ID) is None


async def test_dm_first():
    bot = _bot()
    await dm_or_group(bot, USER_ID, CHAT, "hi")
    bot.send_message.assert_awaited_once_with(chat_id=USER_ID, text="hi", parse_mode="HTML")


async def test_dm_falls_back_to_group_chat():
    bot = _bot()
    bot.send_message.side_effect = [RuntimeError("bot can't initiate"), None]
    await dm_or_group(bot, USER_ID, CHAT, "hi")
    assert bot.send_message.await_args.kwargs["chat_id"] == CHAT


async def test_dm_never_raises():
    bot = _bot()
    bot.send_message.side_effect = RuntimeError("down")
    await dm_or_group(bot, USER_ID, CHAT, "hi")  # no exception
    assert bot.send_message.await_count == 2  # DM tried, then the group chat


async def test_dm_without_bot_is_a_no_op():
    await dm_or_group(None, USER_ID, CHAT, "hi")  # no exception


def test_texts_match_the_bot_wording():
    assert joined_text("Mei", "Bali") == "<b>Mei</b> has joined the expense group <b>Bali</b>!"
    assert removed_dm("Mei", "Bali", "Ash") == (
        "Mei, you were removed from the expense group <b>Bali</b> by Ash."
    )
    assert new_owner_dm("Mei", "Bali", "Ash") == (
        "Mei, Ash made you the owner of the expense group <b>Bali</b>."
    )


async def test_restricted_non_member_rejected():
    bot = _bot("restricted")
    bot.get_chat_member.return_value.is_member = False
    assert await get_telegram_group_member_ids(bot, CHAT, USER_ID) is None


async def test_restricted_member_allowed():
    bot = _bot("restricted")
    bot.get_chat_member.return_value.is_member = True
    assert await get_telegram_group_member_ids(bot, CHAT, USER_ID) == [ADMIN_ID, USER_ID]


# --- Supergroup upgrades the bot missed: the stored chat id is stale ---

NEW_CHAT = -1001234


@pytest.fixture
def migrate(monkeypatch):
    @asynccontextmanager
    async def fake_db():
        yield AsyncMock()

    mock = AsyncMock(return_value=1)
    monkeypatch.setattr(telegram_chat, "get_db", fake_db)
    monkeypatch.setattr(telegram_chat.GroupService, "migrate_chat", mock)
    return mock


def _migrated(result=None) -> AsyncMock:
    """A Telegram method that rejects the old chat id and works with any other."""

    async def call(*args, **kwargs):
        if CHAT in (*args, kwargs.get("chat_id")):
            raise ChatMigrated(NEW_CHAT)
        return result

    return AsyncMock(side_effect=call)


async def test_notification_follows_a_migrated_chat_and_saves_the_new_id(migrate):
    bot = _bot()
    bot.send_message = _migrated()
    await notify_group(bot, CHAT, "hi", [])
    assert [c.kwargs["chat_id"] for c in bot.send_message.await_args_list] == [CHAT, NEW_CHAT]
    migrate.assert_awaited_once()
    assert migrate.await_args.args[1:] == (CHAT, NEW_CHAT)


async def test_notification_is_sent_even_if_the_new_id_cannot_be_saved(migrate, caplog):
    migrate.side_effect = RuntimeError("db down")
    bot = _bot()
    bot.send_message = _migrated()
    await notify_group(bot, CHAT, "hi", [])
    assert bot.send_message.await_args.kwargs["chat_id"] == NEW_CHAT
    assert "Could not save the new id" in caplog.text


async def test_membership_check_follows_a_migrated_chat(migrate):
    bot = _bot()
    admin = MagicMock()
    admin.user.id = ADMIN_ID
    bot.get_chat_administrators = _migrated([admin])
    bot.get_chat_member = _migrated(MagicMock(status="member"))
    assert await get_telegram_group_member_ids(bot, CHAT, USER_ID) == [ADMIN_ID, USER_ID]


async def test_group_fallback_follows_a_migrated_chat(migrate):
    bot = _bot()
    bot.send_message.side_effect = [Forbidden("no DM"), ChatMigrated(NEW_CHAT), None]
    await dm_or_group(bot, USER_ID, CHAT, "hi")
    assert bot.send_message.await_args.kwargs["chat_id"] == NEW_CHAT


async def test_migration_is_followed_only_once(migrate):
    call = AsyncMock(side_effect=ChatMigrated(NEW_CHAT))
    with pytest.raises(ChatMigrated):
        await in_group_chat(CHAT, call)
    assert call.await_count == 2


async def test_other_errors_are_not_retried(migrate):
    call = AsyncMock(side_effect=Forbidden("kicked"))
    with pytest.raises(Forbidden):
        await in_group_chat(CHAT, call)
    call.assert_awaited_once()
    migrate.assert_not_awaited()
