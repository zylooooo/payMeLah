"""Telegram chat helpers shared by the bot handlers and the Mini App API."""

import logging

from telegram import Bot

logger = logging.getLogger(__name__)


async def get_telegram_group_member_ids(
    bot: Bot | None, telegram_chat_id: int, user_id: int
) -> list[int] | None:
    """
    Verify user_id is in the Telegram chat and return the known member ids (admins + that user).

    Telegram only lists administrators, so regular members are verified one at a time with
    getChatMember. Returns None if verification fails (not in chat, left/kicked, Telegram
    error, or no bot because BOT_DISABLED) - callers treat None as "not in the chat".
    """
    if bot is None:
        logger.warning("Bot disabled; cannot verify Telegram chat membership")
        return None

    try:
        member_ids = [
            admin.user.id for admin in await bot.get_chat_administrators(telegram_chat_id)
        ]
        try:
            member_info = await bot.get_chat_member(chat_id=telegram_chat_id, user_id=user_id)
        except Exception as e:
            logger.warning(f"Could not verify user {user_id} membership: {e}")
            return None
        # "restricted" also covers people who left while restricted.
        if member_info.status in ["left", "kicked"] or (
            member_info.status == "restricted" and not member_info.is_member
        ):
            logger.warning(f"User {user_id} is not a member of Telegram group {telegram_chat_id}")
            return None
        if user_id not in member_ids:
            member_ids.append(user_id)
        return member_ids
    except Exception as e:
        logger.error(f"Error getting Telegram group members: {e}", exc_info=True)
        return None


async def dm_or_group(bot: Bot | None, user_id: int, chat_id: int, text: str) -> None:
    """DM the user; fall back to the group chat if they never started the bot. Never raises."""
    if bot is None:
        logger.info(f"Bot disabled; skipped notifying user {user_id}")
        return
    for target in (user_id, chat_id):
        try:
            await bot.send_message(chat_id=target, text=text, parse_mode="HTML")
            return
        except Exception as e:
            logger.warning(f"Could not notify {target}: {e}")


# Message texts. All *_name arguments must already be HTML-escaped.
def joined_text(user_name: str, group_name: str) -> str:
    return f"<b>{user_name}</b> has joined the expense group <b>{group_name}</b>!"


def removed_dm(target_name: str, group_name: str, remover_name: str) -> str:
    return (
        f"{target_name}, you were removed from the expense group <b>{group_name}</b> "
        f"by {remover_name}."
    )


def new_owner_dm(target_name: str, group_name: str, previous_name: str) -> str:
    return (
        f"{target_name}, {previous_name} made you the owner of the expense group "
        f"<b>{group_name}</b>."
    )
