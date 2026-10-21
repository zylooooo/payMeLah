"""Group-chat notifications for Mini App writes (spec §4.6, Figma 32)."""

import logging
from decimal import Decimal

from telegram import Bot, InlineKeyboardButton, InlineKeyboardMarkup

from bot.utils import get_display_name, h
from config import BOT_NAME, MINIAPP_SHORT_NAME

logger = logging.getLogger(__name__)


def startapp_url(param: str) -> str:
    return f"https://t.me/{BOT_NAME}/{MINIAPP_SHORT_NAME}?startapp={param}"


async def notify_group(
    bot: Bot | None, chat_id: int, text: str, buttons: list[tuple[str, str]]
) -> None:
    """Post one HTML message with URL buttons in a single row. Never raises."""
    if bot is None:
        logger.info("Group notification to %s skipped (bot disabled): %s", chat_id, text)
        return
    markup = (
        InlineKeyboardMarkup([[InlineKeyboardButton(label, url=url) for label, url in buttons]])
        if buttons
        else None
    )
    try:
        await bot.send_message(
            chat_id=chat_id,
            text=text,
            parse_mode="HTML",
            reply_markup=markup,
            disable_web_page_preview=True,
        )
    except Exception:
        logger.warning("Group notification to %s failed", chat_id, exc_info=True)


def money_text(amount: Decimal, currency: str) -> str:
    # ponytail: ISO code, not a symbol ("SGD 32.40"), matching the bot's text views; add symbols if users ask
    return f"{currency} {amount:,.2f}"


def group_buttons(group: dict) -> list[tuple[str, str]]:
    """The [Open <group>] [Balances] pair under expense messages (Figma 32)."""
    return [
        (f"Open {group['name']}", startapp_url(f"g{group['id']}")),
        ("Balances", startapp_url(f"g{group['id']}_bal")),
    ]


def expense_deleted_message(
    group: dict, actor: dict, expense: dict
) -> tuple[str, list[tuple[str, str]]]:
    what = h(expense["description"]) if expense.get("description") else "an expense"
    text = (
        f"<b>{get_display_name(actor)} deleted {what}</b>\n"
        f"{money_text(expense['amount'], expense['currency'])} · balances updated"
    )
    return text, group_buttons(group)
