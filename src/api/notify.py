"""Group-chat notifications for Mini App writes (spec §4.6, Figma 32)."""

import logging
from decimal import Decimal

from telegram import Bot, InlineKeyboardButton, InlineKeyboardMarkup

from bot.utils import get_display_name, h
from bot.utils.telegram_chat import in_group_chat
from config import BOT_NAME, MINIAPP_SHORT_NAME
from services import SplitCalculator
from shared.currency_units import money_unit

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
        await in_group_chat(
            chat_id,
            lambda cid: bot.send_message(
                chat_id=cid,
                text=text,
                parse_mode="HTML",
                reply_markup=markup,
                disable_web_page_preview=True,
            ),
        )
    except Exception:
        logger.warning("Group notification to %s failed", chat_id, exc_info=True)


def money_text(amount: Decimal, currency: str) -> str:
    # ponytail: ISO code, not a symbol ("SGD 32.40"), matching the bot's text views; add symbols if users ask
    return f"{currency} {amount:,.0f}" if money_unit(currency) == 1 else f"{currency} {amount:,.2f}"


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


_SPLIT_WORDS = {
    "equal": "split equally",
    "exact": "split by exact amounts",
    "percentage": "split by percentage",
    "custom": "split by shares",
}


def expense_saved_message(
    verb: str,
    group: dict,
    actor: dict,
    expense: dict,
    names: dict[int, str],
    participant_ids: list[int],
) -> tuple[str, list[tuple[str, str]]]:
    """Figma 32: '<b>Mei added Grab to airport</b>'. `names` are plain text; escaped here."""
    amount, currency = Decimal(expense["amount"]), expense["currency"]
    split_type = str(getattr(expense["split_type"], "value", expense["split_type"]))
    what = h(expense["description"]) if expense.get("description") else "an expense"
    n = len(participant_ids)
    how = (
        f"all on {h(names.get(participant_ids[0], 'someone'))}"
        if n == 1
        else f"{_SPLIT_WORDS[split_type]} between {n}"
    )
    lines = [
        f"<b>{get_display_name(actor)} {verb} {what}</b>",
        f"{money_text(amount, currency)} · {how}",
    ]
    if split_type == "equal" and n > 1:
        shares = SplitCalculator.calculate_equal_split(amount, n, currency)
        if len(set(shares)) == 1:  # skip "each" when remainder cents make shares differ
            payer = h(names.get(expense["payer_id"], "someone"))
            lines.append(f"Each owes {payer} {money_text(shares[0], currency)}")
    return "\n".join(lines), group_buttons(group)


def _party(payment: dict, side: str) -> str:
    """Escaped name of the payer ("from") or recipient ("to"); tolerates a missing user row."""
    return get_display_name(payment[f"{side}_user"] or {"id": payment[f"{side}_user_id"]})


def payment_recorded_message(
    payment: dict, payer_settled: bool
) -> tuple[str, list[tuple[str, str]]]:
    payer = _party(payment, "from")
    text = f"<b>{payer} paid {_party(payment, 'to')} {money_text(payment['amount'], payment['currency'])}</b>"
    if payer_settled:
        text += f"\n{payer} is debt-free now. Shiok."
    return text, [("View payment", startapp_url(f"p{payment['id']}"))]


def payment_undone_message(
    group: dict, actor: dict, payment: dict
) -> tuple[str, list[tuple[str, str]]]:
    text = (
        f"<b>{get_display_name(actor)} undid a payment</b>\n"
        f"{_party(payment, 'from')} → {_party(payment, 'to')} "
        f"{money_text(payment['amount'], payment['currency'])} is back in the balances."
    )
    return text, [("Balances", startapp_url(f"g{group['id']}_bal"))]
