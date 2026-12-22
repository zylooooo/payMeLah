"""A group upgraded to a supergroup gets a new chat id: move its expense groups along."""

import logging

from telegram import Update
from telegram.ext import ContextTypes, MessageHandler, filters

from infrastructure import get_db
from services import GroupService

logger = logging.getLogger(__name__)


async def handle_migrate(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    new_chat_id = message.migrate_to_chat_id
    if not new_chat_id:  # the paired migrate_from_chat_id message, sent in the new chat
        return
    try:
        async with get_db() as db:
            count = await GroupService.migrate_chat(db, message.chat.id, new_chat_id)
        logger.info(f"Moved {count} group(s) from chat {message.chat.id} to {new_chat_id}")
    except Exception as e:
        logger.error(f"Could not migrate chat {message.chat.id}: {e}", exc_info=True)


def create_migrate_handler() -> MessageHandler:
    return MessageHandler(filters.StatusUpdate.MIGRATE, handle_migrate)
