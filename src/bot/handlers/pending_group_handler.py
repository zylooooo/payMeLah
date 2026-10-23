"""/start cg_<token> in a group chat: finish a group created in the Mini App (spec 3.5)."""

import logging

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import ContextTypes

# Module import, not `from … import`: api.notify imports bot.utils, which loads the bot
# handlers (this module). Names are resolved at call time to avoid the cycle.
import api.notify as notify
from api import pending
from bot.utils import ERROR_MSG, h
from infrastructure import get_db
from services import GroupService

logger = logging.getLogger(__name__)

EXPIRED_MSG = (
    "This link has expired or was started by someone else.\n\n"
    "Open PayMeLah and tap <b>Create group</b> again."
)


def created_message(group: dict) -> tuple[str, InlineKeyboardMarkup]:
    """The message pinned in the chat (Figma 32): Open for members, Join for everyone else."""
    text = (
        "Tap <b>Open</b> to see this group's tab.\n\n"
        f"<b>{h(group['name'])}</b> is now linked to this chat. Not in it yet? Tap <b>Join</b>."
    )
    markup = InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton("Open", url=notify.startapp_url(f"g{group['id']}")),
                InlineKeyboardButton("Join", url=notify.startapp_url(f"j{group['id']}")),
            ]
        ]
    )
    return text, markup


async def handle_pending_group_create(
    update: Update, context: ContextTypes.DEFAULT_TYPE, token: str
) -> None:
    """Pop the creator's token, create the group linked to this chat, post + pin the Open message."""
    chat, user, message = update.effective_chat, update.effective_user, update.message
    if chat.type not in ("group", "supergroup"):
        await message.reply_text("Open this link from a Telegram group chat.", parse_mode="HTML")
        return

    payload = pending.pop(token, user.id)
    if payload is None:
        logger.info(f"Rejected a group-create link from user {user.id} in chat {chat.id}")
        await message.reply_text(EXPIRED_MSG, parse_mode="HTML")
        return

    try:
        async with get_db() as db:
            group = await GroupService.create_group(
                db, telegram_chat_id=chat.id, created_by=user.id, **payload
            )
    except Exception as e:
        logger.error(
            f"Could not create group from the Mini App in chat {chat.id}: {e}", exc_info=True
        )
        pending.restore(token, user.id, payload)
        await message.reply_text(ERROR_MSG, parse_mode="HTML")
        return

    text, markup = created_message(group)
    sent = await message.reply_text(text, parse_mode="HTML", reply_markup=markup)
    try:
        await context.bot.pin_chat_message(chat.id, sent.message_id, disable_notification=True)
    except Exception as e:
        logger.warning(
            f"Could not pin the Open message for group {group['id']} in chat {chat.id}: {e}"
        )
    logger.info(
        f"Group {group['id']} created from the Mini App by user {user.id} in chat {chat.id}"
    )
