import logging

from telegram.ext import Application, CallbackQueryHandler, CommandHandler, ContextTypes

from bot.conversations import (
    create_edit_expense_conversation_handler,
    create_expense_conversation_handler,
    create_group_conversation_handler,
    create_settle_conversation_handler,
    create_update_conversation_handler,
)
from bot.handlers import (
    app_command,
    balances_command,
    create_balance_callback_handler,
    create_expense_view_callback_handler,
    create_group_callback_handler,
    expenses_command,
    groups_command,
    profile_command,
    start_command,
)
from bot.handlers.pending_group_handler import create_chat_shared_handler
from config import BOT_API_TOKEN

logger = logging.getLogger(__name__)


def build_application(use_webhook: bool) -> Application:
    """PTB app with every handler registered. Lifecycle (start/stop/webhook) is owned by api.app."""
    builder = Application.builder().token(BOT_API_TOKEN)
    if use_webhook:
        builder = builder.updater(None)  # FastAPI's /webhook feeds update_queue
    app = builder.build()

    # Conversation handlers first (order matters).
    app.add_handler(create_update_conversation_handler())
    app.add_handler(create_group_conversation_handler())
    app.add_handler(create_expense_conversation_handler())
    app.add_handler(create_edit_expense_conversation_handler())
    # Settle must precede the balance callback handler to catch balance_settle_up.
    app.add_handler(create_settle_conversation_handler())

    app.add_handler(CommandHandler("start", start_command))
    app.add_handler(CommandHandler("app", app_command))
    app.add_handler(CommandHandler("profile", profile_command))
    app.add_handler(CommandHandler("groups", groups_command))
    app.add_handler(CommandHandler("expenses", expenses_command))
    app.add_handler(CommandHandler("balances", balances_command))

    app.add_handler(create_group_callback_handler())
    app.add_handler(create_expense_view_callback_handler())
    # Calculator buttons tapped after their conversation ended: stop the spinner, change nothing.
    app.add_handler(
        CallbackQueryHandler(
            lambda update, _context: update.callback_query.answer(),
            pattern="^expense_(svcgst|svcgst_undo|spread|reenter|comma(:.*)?)$",
        )
    )
    app.add_handler(create_balance_callback_handler())
    # Mini App chat picker result (requestChat); no other handler matches service messages.
    app.add_handler(create_chat_shared_handler())

    app.add_error_handler(_error_handler)
    logger.info("Bot handlers registered")
    return app


async def _error_handler(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.error("Exception while handling an update", exc_info=context.error)


__all__ = ["build_application"]
