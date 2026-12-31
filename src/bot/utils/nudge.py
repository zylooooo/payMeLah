"""
Nudges: the one path shared by the bot's [Nudge] button and POST /api/groups/{id}/nudges.
DM first; if the bot can't DM them, post a no-amount reminder in the group chat.
"""

import logging
from datetime import timedelta

from telegram import InlineKeyboardButton, InlineKeyboardMarkup

# Module import, not `from … import`: api.notify imports bot.utils, which loads the bot
# handlers, which import this module. Names are resolved at call time to avoid the cycle.
import api.notify as notify
from bot.utils import h
from bot.utils.nudge_limiter import (
    can_nudge,
    claim_nudge,
    cooldown_remaining,
    restore_nudge,
)
from bot.utils.telegram_chat import in_group_chat
from services.balance_service import BalanceService

logger = logging.getLogger(__name__)


class NudgeCooldown(Exception):
    def __init__(self, remaining: timedelta):
        super().__init__(f"Nudged recently; {remaining} left")
        self.remaining = remaining


class NotOwed(Exception):
    """The nudgee doesn't currently owe the nudger anything in this group."""


class NudgeUndeliverable(Exception):
    def __init__(self, name: str):
        super().__init__(f"Couldn't reach {name}")
        self.name = name


def short_name(user: dict) -> str:
    """Plain text; wrap in h() inside HTML."""
    return user.get("first_name") or user.get("username") or f"User {user.get('id')}"


def nudge_dm_text(nudger_name: str, amount: str, group_name: str) -> str:
    return (
        f"<b>Friendly nudge from {h(nudger_name)}</b>\n"
        f"You owe {h(nudger_name)} {amount} in {h(group_name)}.\n"
        "Settle when you can, no stress."
    )


def nudge_group_text(nudgee: dict, group_name: str) -> str:
    # Posted in front of the whole group, so no amount (the bot's existing wording).
    mention = f"@{nudgee['username']}" if nudgee.get("username") else h(short_name(nudgee))
    return (
        f"{mention} Hey! Just a reminder that you have a pending "
        f"balance in <b>{h(group_name)}</b>. "
        "Use /balances to check the group balance!"
    )


def nudge_markup(group_id: int) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [InlineKeyboardButton("Settle up", url=notify.startapp_url(f"g{group_id}_bal"))],
            [InlineKeyboardButton("Open PayMeLah", url=notify.startapp_url(f"g{group_id}"))],
        ]
    )


async def _deliver(bot, group: dict, nudger: dict, nudgee: dict, amount: str) -> bool:
    try:
        await bot.send_message(
            chat_id=nudgee["id"],
            text=nudge_dm_text(short_name(nudger), amount, group["name"]),
            parse_mode="HTML",
            reply_markup=nudge_markup(group["id"]),
        )
        return True
    except Exception as e:  # never started the bot, or blocked it
        logger.debug(f"DM nudge to {nudgee['id']} failed: {e}")
    try:
        markup = InlineKeyboardMarkup(
            [[InlineKeyboardButton("Balances", url=notify.startapp_url(f"g{group['id']}_bal"))]]
        )
        await in_group_chat(
            group["telegram_chat_id"],
            lambda cid: bot.send_message(
                chat_id=cid,
                text=nudge_group_text(nudgee, group["name"]),
                parse_mode="HTML",
                reply_markup=markup,
            ),
        )
        return True
    except Exception as e:
        logger.debug(
            f"Group nudge for {nudgee['id']} in chat {group['telegram_chat_id']} failed: {e}"
        )
        return False


async def send_nudge(db, bot, *, group: dict, nudger: dict, nudgee_id: int, simplify: bool) -> dict:
    """
    Remind nudgee_id what they owe nudger in group. Returns the nudgee dict.
    Raises NudgeCooldown, NotOwed or NudgeUndeliverable. bot=None (BOT_DISABLED) only logs.
    """
    group_id, nudger_id = group["id"], nudger["id"]
    # ponytail: cooldown lives in nudge_limiter's in-process dict: lost on restart and wrong with
    # >1 worker. Move to a DB table if we scale out.
    if not can_nudge(nudger_id, nudgee_id, group_id):
        raise NudgeCooldown(cooldown_remaining(nudger_id, nudgee_id, group_id) or timedelta(0))

    # Claim before any await so two concurrent taps can't both pass the check; undo on failure.
    previous = claim_nudge(nudger_id, nudgee_id, group_id)
    try:
        balance = await BalanceService.get_user_balance_in_group(
            db, group_id, nudger_id, simplify=simplify
        )
        owed = next((d for d in balance["owed_by"] if d["user_id"] == nudgee_id), None)
        if owed is None:
            raise NotOwed()

        keys = ("username", "first_name", "last_name")
        nudgee = {"id": nudgee_id, **{k: owed.get(k) for k in keys}}
        if bot is None:
            logger.info(
                f"BOT_DISABLED: nudge {nudger_id} -> {nudgee_id} in group {group_id} not sent"
            )
        elif not await _deliver(
            bot, group, nudger, nudgee, notify.money_text(owed["amount"], balance["currency"])
        ):
            raise NudgeUndeliverable(short_name(nudgee))
    except BaseException:  # incl. cancellation: a failed nudge must not burn the cooldown
        restore_nudge(nudger_id, nudgee_id, group_id, previous)
        raise
    return nudgee
