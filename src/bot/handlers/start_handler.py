import logging

from telegram import Update
from telegram.ext import ContextTypes

from bot.handlers.join_handler import handle_join_group
from bot.handlers.pending_group_handler import handle_pending_group_create
from bot.utils import ERROR_MSG, rate_limit, validate_chat_type
from config import BOT_NAME
from infrastructure import get_db
from services import UserService

logger = logging.getLogger(__name__)

NEW_USER_WELCOME_MSG: str = (
    f"<b>Welcome to {BOT_NAME}!</b>\n\n"
    "Use this bot to ✨automate the bill splitting process✨ with anyone!\n\n"
    'Click on the "menu" button to see the list of commands that I will be able to perform!\n\n'
    "If you have any question, please contact my developer at @zhiyiloo"
)


@rate_limit
@validate_chat_type("private", "group", "supergroup")
async def start_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """
    Handle the /start command with optional deeplink parameters.
    - Auto creates a new user if the user does not already exist.
    - Routes to join handler if deeplink parameter is join_group_{id}.
    - Sends a self-introduction message for regular start commands.
    """
    telegram_user = update.effective_user

    if not telegram_user:
        logger.warning("Received /start command without user information")
        return

    logger.info(f"Start command from user: {telegram_user.id} (@{telegram_user.username})")

    try:
        # Handle deeplink parameters first
        if context.args and len(context.args) > 0:
            start_param = context.args[0]

            # Mini App group creation: /start cg_<token> (startgroup hand-off, spec 3.5)
            if start_param.startswith("cg_"):
                await handle_pending_group_create(update, context, start_param[3:])
                return

            # Handle join_group deeplink: /start join_group_{group_id}
            if start_param.startswith("join_group_"):
                group_id_str = start_param.replace("join_group_", "", 1)
                try:
                    group_id = int(group_id_str)
                    # Route to join handler (it will handle user creation if needed)
                    await handle_join_group(update, context, group_id)
                    return
                except ValueError:
                    logger.warning(f"Invalid group ID in deeplink: {group_id_str}")
                    await update.message.reply_text(
                        "Invalid group link. Please reach out to the creator of this group.",
                        parse_mode="HTML",
                    )
                    return

        # Regular /start command - create user if needed and show welcome
        async with get_db() as db:
            # Check if the user already exists
            user = await UserService.get_user_by_id(db, telegram_user.id)

            if not user:
                # Create the new user if user does not already exist
                user = await UserService.create_user(
                    db,
                    telegram_user.id,
                    telegram_user.username,
                    telegram_user.first_name,
                    telegram_user.last_name,
                )

        # Send the welcome message
        await update.message.reply_text(NEW_USER_WELCOME_MSG, parse_mode="HTML")
    except Exception as e:
        logger.error(
            f"Error handling start command for user {telegram_user.id}: {e}", exc_info=True
        )
        await update.message.reply_text(ERROR_MSG)
