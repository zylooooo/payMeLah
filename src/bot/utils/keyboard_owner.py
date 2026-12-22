"""Who may press the buttons on a group-chat message: whoever the menu was opened for."""

from telegram import Update
from telegram.ext import ContextTypes

_KEY = "kbd_owners"
_MAX_PER_CHAT = 200


def remember_owner(context: ContextTypes.DEFAULT_TYPE, message_id: int, user_id: int) -> None:
    """Record that user_id owns the keyboard on message_id in this chat."""
    owners = context.chat_data.setdefault(_KEY, {})
    owners.pop(message_id, None)  # re-remembering makes it the newest
    owners[message_id] = user_id
    while len(owners) > _MAX_PER_CHAT:
        del owners[next(iter(owners))]


async def reject_non_owner(update: Update, context: ContextTypes.DEFAULT_TYPE) -> bool:
    """True if the press was refused (the callback query is then already answered).

    Fails closed: a menu we no longer know the owner of (e.g. after a restart) is expired.
    """
    if update.effective_chat and update.effective_chat.type == "private":
        return False
    query = update.callback_query
    owner_id = context.chat_data.get(_KEY, {}).get(query.message.message_id)
    if owner_id is None:
        await query.answer("This menu has expired. Please run the command again.", show_alert=True)
        return True
    if owner_id != update.effective_user.id:
        await query.answer("This is not your interaction.", show_alert=True)
        return True
    return False
