import logging

from telegram import Update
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
from bot.handlers.migrate_handler import create_migrate_handler
from bot.handlers.pending_group_handler import create_chat_shared_handler
from bot.utils.chat_context import ChatScopedContext
from config import BOT_API_TOKEN

logger = logging.getLogger(__name__)


def build_application(use_webhook: bool) -> Application:
    """PTB app with every handler registered. Lifecycle (start/stop/webhook) is owned by api.app."""
    builder = (
        Application.builder()
        .token(BOT_API_TOKEN)
        .context_types(ContextTypes(context=ChatScopedContext))
    )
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
    app.add_handler(create_balance_callback_handler())
    # Labels that only look like buttons (page number, "Select at least 1 participant").
    app.add_handler(CallbackQueryHandler(_ignore_press, pattern="^noop$"))
    # Last callback handler: buttons whose conversation is gone (ended, timed out, bot restarted).
    app.add_handler(CallbackQueryHandler(_expired_menu))
    # Mini App chat picker result (requestChat) and supergroup upgrades: service messages.
    app.add_handler(create_chat_shared_handler())
    app.add_handler(create_migrate_handler())

    app.add_error_handler(_error_handler)
    logger.info("Bot handlers registered")
    return app


async def _ignore_press(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.callback_query.answer()


async def _expired_menu(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.callback_query.answer(
        "This menu has expired. Please run the command again.", show_alert=True
    )


async def _error_handler(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.error("Exception while handling an update", exc_info=context.error)


__all__ = ["build_application"]
