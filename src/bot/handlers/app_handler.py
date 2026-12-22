"""/app: open the Mini App. URL (t.me startapp) buttons, because web_app buttons don't work in groups."""

import logging

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import ContextTypes

# Module import: api.notify imports bot.utils, which loads the bot handlers (see pending_group_handler).
import api.notify as notify
from bot.utils import rate_limit
from infrastructure import get_db
from services import GroupService

logger = logging.getLogger(__name__)


def app_message(groups: list[dict]) -> tuple[str, InlineKeyboardMarkup]:
    """One button per active group linked to this chat; Home when there are none."""
    active = [g for g in groups if not g["is_archived"]]
    if not active:
        button = InlineKeyboardButton("Open PayMeLah", url=notify.startapp_url("home"))
        return "Tap to open PayMeLah.", InlineKeyboardMarkup([[button]])
    rows = [
        [InlineKeyboardButton(f"Open {g['name']}", url=notify.startapp_url(f"g{g['id']}"))]
        for g in active
    ]
    return "Tap to open this chat's group in PayMeLah.", InlineKeyboardMarkup(rows)


@rate_limit
async def app_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    groups: list[dict] = []
    if update.effective_chat.type in ("group", "supergroup"):
        try:
            async with get_db() as db:
                groups = await GroupService.get_group_by_chat_id(db, update.effective_chat.id)
        except Exception:
            # Still useful without the lookup: fall back to the Home button.
            logger.error("Failed to load groups for /app", exc_info=True)
    text, markup = app_message(groups)
    await update.message.reply_text(text, reply_markup=markup)
