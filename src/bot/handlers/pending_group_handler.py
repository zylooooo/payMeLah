"""Finish a group created in the Mini App (spec 3.5) in the chat the creator picked.

Two routes into the same finish():
- /start cg_<token> in the group (startgroup link; Telegram only sends it when it ADDS the bot)
- a chat_shared message from the Mini App chat picker (requestChat), matched by request_id
"""

import logging

from telegram import Bot, InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import ContextTypes, MessageHandler, filters

# Module import, not `from … import`: api.notify imports bot.utils, which loads the bot
# handlers (this module). Names are resolved at call time to avoid the cycle.
import api.notify as notify
from api import pending
from bot.utils import ERROR_MSG, h
from bot.utils.telegram_chat import get_telegram_group_member_ids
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


async def finish(
    bot: Bot, token: str, payload: dict, chat_id: int, user_id: int, thread_id: int | None = None
) -> dict | None:
    """Create the claimed token's group linked to chat_id, then post + pin the Open message.

    Returns the group, or None after releasing the token as FAILED. Posting and pinning are
    best effort: the group exists either way."""
    try:
        async with get_db() as db:
            group = await GroupService.create_group(
                db, telegram_chat_id=chat_id, created_by=user_id, **payload
            )
    except Exception as e:
        logger.error(
            f"Could not create group from the Mini App in chat {chat_id}: {e}", exc_info=True
        )
        pending.release(token, pending.FAILED)
        return None
    pending.finish(token, group["id"])

    text, markup = created_message(group)
    try:
        sent = await bot.send_message(
            chat_id, text, parse_mode="HTML", reply_markup=markup, message_thread_id=thread_id
        )
        await bot.pin_chat_message(chat_id, sent.message_id, disable_notification=True)
    except Exception as e:
        logger.warning(f"Could not post/pin the Open message for group {group['id']}: {e}")
    logger.info(
        f"Group {group['id']} created from the Mini App by user {user_id} in chat {chat_id}"
    )
    return group


async def handle_pending_group_create(
    update: Update, context: ContextTypes.DEFAULT_TYPE, token: str
) -> None:
    """/start cg_<token> in a group: claim the creator's token and finish in this chat."""
    chat, user, message = update.effective_chat, update.effective_user, update.message
    if chat.type not in ("group", "supergroup"):
        await message.reply_text("Open this link from a Telegram group chat.", parse_mode="HTML")
        return

    payload = pending.pop(token, user.id)
    if payload is None:
        logger.info(f"Rejected a group-create link from user {user.id} in chat {chat.id}")
        await message.reply_text(EXPIRED_MSG, parse_mode="HTML")
        return

    thread_id = message.message_thread_id if message.is_topic_message else None  # forum topic
    if await finish(context.bot, token, payload, chat.id, user.id, thread_id) is None:
        await message.reply_text(ERROR_MSG, parse_mode="HTML")


async def _bot_can_post(bot: Bot, chat_id: int) -> bool:
    try:
        me = await bot.get_chat_member(chat_id, bot.id)
    except Exception as e:  # "chat not found" when the bot was never in it
        logger.info(f"Bot cannot see chat {chat_id}: {e}")
        return False
    if me.status == "restricted":  # may have left the chat while still restricted
        return bool(me.is_member and me.can_send_messages)
    return me.status in ("member", "administrator", "creator")


async def handle_chat_shared(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """The Mini App chat picker (requestChat) returned a chat. Telegram doesn't document which
    chat this service message lands in, so nothing here depends on update.effective_chat, and we
    only ever post in the picked chat."""
    user, shared = update.effective_user, update.message.chat_shared
    logger.info(
        f"chat_shared from user {user.id} in chat {update.effective_chat.id}: "
        f"request {shared.request_id} -> chat {shared.chat_id}"
    )
    token = pending.token_for_request(user.id, shared.request_id)
    if token is None:
        return
    # Claim before any await so a redelivered update can't create the group twice.
    payload = pending.pop(token, user.id)
    if payload is None:
        return

    bot = context.bot
    if not await _bot_can_post(bot, shared.chat_id):
        pending.release(token, pending.NEEDS_BOT)  # Mini App falls back to the startgroup link
        return
    if await get_telegram_group_member_ids(bot, shared.chat_id, user.id) is None:
        logger.warning(f"User {user.id} picked chat {shared.chat_id} but is not in it")
        pending.release(token, pending.FAILED)
        return
    await finish(bot, token, payload, shared.chat_id, user.id)


def create_chat_shared_handler() -> MessageHandler:
    return MessageHandler(filters.StatusUpdate.CHAT_SHARED, handle_chat_shared)
