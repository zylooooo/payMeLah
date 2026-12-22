"""Group-chat menus answer only to the person who opened them."""

from unittest.mock import AsyncMock, MagicMock

from bot.utils.keyboard_owner import reject_non_owner, remember_owner

OWNER, OTHER, MSG = 1, 2, 50


def _update(user_id: int, chat_type: str = "group") -> MagicMock:
    update = MagicMock()
    update.effective_chat.type = chat_type
    update.effective_user.id = user_id
    update.callback_query.message.message_id = MSG
    update.callback_query.answer = AsyncMock()
    return update


def _context() -> MagicMock:
    return MagicMock(chat_data={})


async def test_unknown_owner_is_rejected():
    update = _update(OWNER)
    assert await reject_non_owner(update, _context()) is True
    update.callback_query.answer.assert_awaited_once_with(
        "This menu has expired. Please run the command again.", show_alert=True
    )


async def test_owner_allowed():
    update, context = _update(OWNER), _context()
    remember_owner(context, MSG, OWNER)
    assert await reject_non_owner(update, context) is False
    update.callback_query.answer.assert_not_awaited()


async def test_other_user_rejected():
    update, context = _update(OTHER), _context()
    remember_owner(context, MSG, OWNER)
    assert await reject_non_owner(update, context) is True
    update.callback_query.answer.assert_awaited_once_with(
        "This is not your interaction.", show_alert=True
    )


async def test_private_chat_allowed():
    assert await reject_non_owner(_update(OWNER, "private"), _context()) is False


def test_owner_list_is_capped():
    context = _context()
    for message_id in range(250):
        remember_owner(context, message_id, OWNER)
    owners = context.chat_data["kbd_owners"]
    assert len(owners) == 200
    assert min(owners) == 50 and max(owners) == 249
