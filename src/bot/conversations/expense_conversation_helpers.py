"""
Shared helpers for the create/edit expense ConversationHandlers.

Both conversations manage a "last bot message" (to edit in place rather than
spam new messages) and a set of user_data keys to clear on exit. They differ
only in which user_data key holds the message id and which keys get cleared,
so every function here is parameterized by that.
"""

import logging
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Callable, List, Optional, Tuple

from telegram import Update
from telegram.ext import ContextTypes

from bot.keyboards import ExpenseKeyboard
from bot.utils import get_display_name
from services.bill_calculator import comma_choice, gap_hint, scale_to_total, with_svc_gst
from shared.currency_units import money_unit
from utils.validators import COMMA_QUESTION, MAX_EXPENSE_AMOUNT

logger = logging.getLogger(__name__)


def cleanup_conversation(context: ContextTypes.DEFAULT_TYPE, keys_to_remove: list) -> None:
    """Cleanup conversation state."""
    for key in keys_to_remove:
        context.user_data.pop(key, None)


async def cleanup_previous_keyboard(
    update: Update, context: ContextTypes.DEFAULT_TYPE, message_key: str
) -> None:
    """Clean up inline keyboard from previous bot message."""
    message_id = context.user_data.get(message_key)
    if not message_id:
        return

    chat_id = update.effective_chat.id
    try:
        await context.bot.edit_message_reply_markup(
            chat_id=chat_id, message_id=message_id, reply_markup=None
        )
    except Exception as e:
        # Cleanup failures do not block the conversation, fail silently
        logger.warning(
            f"Failed to remove keyboard for message {message_id} in chat {chat_id}: {e}",
            exc_info=True,
        )
    finally:
        context.user_data.pop(message_key, None)


async def send_or_edit_message(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
    text: str,
    message_key: str,
    keyboard=None,
) -> None:
    """Unified message handler for both callback queries and text messages."""
    if update.callback_query:
        await update.callback_query.edit_message_text(
            text, parse_mode="HTML", reply_markup=keyboard
        )
        context.user_data[message_key] = update.callback_query.message.message_id
    else:
        await cleanup_previous_keyboard(update, context, message_key)
        sent_message = await update.message.reply_text(
            text, parse_mode="HTML", reply_markup=keyboard
        )
        context.user_data[message_key] = sent_message.message_id


async def send_validation_error(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
    error_msg: str,
    message_key: str,
    keyboard=None,
) -> None:
    """
    Send validation error message with proper keyboard cleanup.
    Tries to edit the previous message first, falls back to sending new message.
    """
    message_id = context.user_data.get(message_key)
    chat_id = update.effective_chat.id

    if message_id:
        try:
            await context.bot.edit_message_text(
                chat_id=chat_id,
                message_id=message_id,
                text=error_msg,
                parse_mode="HTML",
                reply_markup=keyboard,
            )
            return
        except Exception as e:
            logger.debug(f"Failed to edit message {message_id} for validation error: {e}")

    await cleanup_previous_keyboard(update, context, message_key)
    sent_message = await update.message.reply_text(
        error_msg, parse_mode="HTML", reply_markup=keyboard
    )
    context.user_data[message_key] = sent_message.message_id


@dataclass
class ParticipantValueCollector:
    """
    Config for the generic per-participant value collection state machine
    (used for exact-amount / percentage / custom-share entry in both the
    create and edit expense conversations).
    """

    pending_key: str
    values_key: str
    message_key: str
    collecting_state: Any
    back_action: str
    get_participant_ids: Callable[[ContextTypes.DEFAULT_TYPE], List[int]]
    get_members: Callable[[ContextTypes.DEFAULT_TYPE], List[dict]]
    validate: Callable[[ContextTypes.DEFAULT_TYPE, str, Decimal], Tuple[bool, Optional[str], Any]]
    build_keyboard: Callable[[], Any]
    build_prompt_text: Callable[[ContextTypes.DEFAULT_TYPE, str, int, int, dict], str]
    build_error_text: Callable[[ContextTypes.DEFAULT_TYPE, str, dict], str]
    check_completion: Callable[[ContextTypes.DEFAULT_TYPE, list], Optional[str]]
    on_complete: Callable[[Update, ContextTypes.DEFAULT_TYPE, list], Any]
    on_back_to_start: Callable[[Update, ContextTypes.DEFAULT_TYPE], Any]
    cancel_fn: Callable[[Update, ContextTypes.DEFAULT_TYPE], Any]
    # Exact only: on a mismatch keep the rows and offer Spread / Re-enter instead of wiping.
    build_mismatch_keyboard: Optional[Callable[[ContextTypes.DEFAULT_TYPE, list], Any]] = None
    on_spread: Optional[Callable[[Update, ContextTypes.DEFAULT_TYPE, list], Any]] = None


def with_comma_choice(keyboard, text: str, error_msg: Optional[str]) -> Any:
    """On the 'Did you mean 12.50 or 125.00?' error, add one button per reading."""
    choice = comma_choice(text) if error_msg and error_msg.startswith(COMMA_QUESTION) else None
    return ExpenseKeyboard.with_comma_row(keyboard, (str(choice[0]), str(choice[1]))) if choice else keyboard


def take_echo(context: ContextTypes.DEFAULT_TYPE, key: str) -> str:
    """Pop the last calculator echo ('12+3 = SGD 15.00') as an italic first line, or ''."""
    echo = context.user_data.pop(key, None)
    return f"<i>{echo}</i>\n\n" if echo else ""


def svc_gst_fill(currency: str, amount: Optional[Decimal]) -> Optional[Decimal]:
    """The +10% svc +9% GST amount, or None when not offered (non-SGD, missing, over the limit)."""
    if currency != "SGD" or amount is None:
        return None
    filled = with_svc_gst(Decimal(str(amount)))
    return filled if filled <= MAX_EXPENSE_AMOUNT else None


def add_svc_gst_row(keyboard, currency: str, amount, prev) -> Any:
    """Top row: '+10% svc +9% GST → SGD x', or 'Undo (SGD prev)' once applied."""
    if prev is not None:
        return ExpenseKeyboard.with_svc_gst_row(keyboard, f"Undo (SGD {prev})", undo=True)
    filled = svc_gst_fill(currency, amount)
    if filled is None:
        return keyboard
    return ExpenseKeyboard.with_svc_gst_row(keyboard, f"+10% svc +9% GST → SGD {filled}")


SVC_TAX_TIP = (
    "\n\n<i>Service charge or tax on the receipt? Type them as percents: "
    "<code>100+10%+9%</code> adds 10% service, then 9% tax on top. Any rates work.</i>"
)

PRE_TAX_TIP = "\n\n<i>Before-tax amounts are fine — I'll spread the tax &amp; service at the end.</i>"


def exact_mismatch_text(total_entered: Decimal, amount: Decimal, currency: str) -> str:
    hint = gap_hint(total_entered, amount, currency)
    side = "left" if hint.gap >= 0 else "over"
    label = f" · {hint.label}" if hint.label else ""
    warn = "\nBig gap — missed an item?" if hint.warn else ""
    return (
        "<b>Amounts don't match</b>\n\n"
        f"Amounts add up to {currency} {total_entered} of {currency} {amount}.\n"
        f"{currency} {abs(hint.gap)} {side} ({hint.pct:+}%{label}){warn}"
    )


def exact_mismatch_keyboard(total_entered: Decimal, amount: Decimal, currency: str) -> Any:
    gap = amount - total_entered
    if total_entered <= 0:
        return ExpenseKeyboard.get_spread_keyboard(None)
    if gap > 0:
        return ExpenseKeyboard.get_spread_keyboard(f"Spread {currency} {gap} as tax & service")
    return ExpenseKeyboard.get_spread_keyboard(f"Spread {currency} {-gap} discount")


def spread_values(values_list: list, amount: Decimal, currency: str | None = None) -> Optional[list]:
    return scale_to_total(values_list, Decimal(str(amount)), money_unit(currency))


def _complete_values(context: ContextTypes.DEFAULT_TYPE, cfg: "ParticipantValueCollector"):
    """Every row entered (the mismatch screen is showing), else None — e.g. a stale button."""
    pending = context.user_data.get(cfg.pending_key)
    if not pending:
        return None
    ids = cfg.get_participant_ids(context)
    values = pending.get(cfg.values_key, {})
    if not ids or pending.get("current_index", 0) < len(ids) or any(p not in values for p in ids):
        return None
    return [values[p] for p in ids]


async def prompt_participant_value(
    update: Update, context: ContextTypes.DEFAULT_TYPE, cfg: ParticipantValueCollector
) -> int:
    """Show the prompt for the next uncollected participant, or finish the collection."""
    participant_ids = cfg.get_participant_ids(context)
    members = cfg.get_members(context)

    if cfg.pending_key not in context.user_data:
        context.user_data[cfg.pending_key] = {cfg.values_key: {}, "current_index": 0}
    pending = context.user_data[cfg.pending_key]
    current_index = pending["current_index"]

    if current_index >= len(participant_ids):
        values_list = [pending[cfg.values_key][pid] for pid in participant_ids]
        mismatch_msg = cfg.check_completion(context, values_list)
        if mismatch_msg and cfg.build_mismatch_keyboard:
            keyboard = cfg.build_mismatch_keyboard(context, values_list)
            await send_or_edit_message(update, context, mismatch_msg, cfg.message_key, keyboard)
            return cfg.collecting_state
        if mismatch_msg:
            await send_or_edit_message(
                update, context, mismatch_msg, cfg.message_key, cfg.build_keyboard()
            )
            context.user_data[cfg.pending_key] = {cfg.values_key: {}, "current_index": 0}
            return await prompt_participant_value(update, context, cfg)
        return await cfg.on_complete(update, context, values_list)

    current_participant_id = participant_ids[current_index]
    current_member = next((m for m in members if m.get("user_id") == current_participant_id), {})
    current_name = get_display_name(current_member)

    message = cfg.build_prompt_text(
        context, current_name, current_index, len(participant_ids), pending
    )
    keyboard = cfg.build_keyboard()
    await send_or_edit_message(update, context, message, cfg.message_key, keyboard)
    return cfg.collecting_state


async def handle_participant_value(
    update: Update, context: ContextTypes.DEFAULT_TYPE, cfg: ParticipantValueCollector
) -> int:
    """Handle a callback (cancel/back) or text-message input for the current participant."""
    if update.callback_query:
        query = update.callback_query
        await query.answer()
        action, data = ExpenseKeyboard.extract_callback_info(query.data)

        if action == ExpenseKeyboard.ACTION_CANCEL:
            return await cfg.cancel_fn(update, context)
        if action == ExpenseKeyboard.ACTION_COMMA and data and cfg.build_mismatch_keyboard:
            return await _take_participant_value(update, context, cfg, data)
        if action == ExpenseKeyboard.ACTION_SPREAD and cfg.on_spread:
            values_list = _complete_values(context, cfg)
            if values_list is None:
                return cfg.collecting_state
            return await cfg.on_spread(update, context, values_list)
        if action == ExpenseKeyboard.ACTION_REENTER and cfg.build_mismatch_keyboard:
            if _complete_values(context, cfg) is None:
                return cfg.collecting_state
            context.user_data[cfg.pending_key] = {cfg.values_key: {}, "current_index": 0}
            return await prompt_participant_value(update, context, cfg)
        if action == cfg.back_action:
            pending = context.user_data.get(cfg.pending_key, {})
            current_index = pending.get("current_index", 0)

            if current_index > 0:
                participant_ids = cfg.get_participant_ids(context)
                prev_participant_id = participant_ids[current_index - 1]
                pending[cfg.values_key].pop(prev_participant_id, None)
                pending["current_index"] = current_index - 1
                return await prompt_participant_value(update, context, cfg)
            else:
                context.user_data.pop(cfg.pending_key, None)
                return await cfg.on_back_to_start(update, context)

        return cfg.collecting_state

    return await _take_participant_value(update, context, cfg, update.message.text)


async def _take_participant_value(
    update: Update, context: ContextTypes.DEFAULT_TYPE, cfg: ParticipantValueCollector, text: str
) -> int:
    """Validate typed (or comma-button) input and store it for the current participant."""
    pending = context.user_data.get(cfg.pending_key, {})
    current_index = pending.get("current_index", 0)
    if current_index >= len(cfg.get_participant_ids(context)):
        # Every row is in and the mismatch screen is up: show it again.
        return await prompt_participant_value(update, context, cfg)
    already_allocated = sum(pending.get(cfg.values_key, {}).values())

    is_valid, error_msg, value = cfg.validate(context, text, already_allocated)

    if not is_valid:
        enhanced_error = cfg.build_error_text(context, error_msg, pending)
        keyboard = with_comma_choice(cfg.build_keyboard(), text, error_msg)
        await send_validation_error(update, context, enhanced_error, cfg.message_key, keyboard)
        return cfg.collecting_state

    participant_ids = cfg.get_participant_ids(context)
    current_participant_id = participant_ids[current_index]
    pending[cfg.values_key][current_participant_id] = value
    pending["current_index"] = current_index + 1

    return await prompt_participant_value(update, context, cfg)
