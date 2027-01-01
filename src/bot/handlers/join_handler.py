import logging

from telegram import Update
from telegram.ext import ContextTypes

from bot.utils import ERROR_MSG, get_display_name, h
from bot.utils.telegram_chat import (
    get_telegram_group_member_ids,
    in_group_chat,
    joined_text,
)
from infrastructure import get_db
from services import GroupService
from shared import (
    GroupMemberAlreadyExistsException,
    GroupNotFoundException,
    UnauthorizedGroupJoinException,
)

logger = logging.getLogger(__name__)


async def handle_join_group(
    update: Update, context: ContextTypes.DEFAULT_TYPE, group_id: int
) -> None:
    """
    Handle joining a group via deeplink.
    Validates Telegram group membership and adds user to the expense group.
    Sends confirmation to both user and the Telegram group chat.

    Args:
        update: Telegram Update object
        context: Bot context
        group_id: The ID of the group to join
    """
    telegram_user = update.effective_user
    if not telegram_user:
        logger.warning("Join attempt without user information")
        return

    logger.info(f"User {telegram_user.id} attempting to join group {group_id} via deeplink")

    try:
        async with get_db() as db:
            # Get group info first
            group = await GroupService.get_group_by_id(db, group_id)
            if not group:
                await update.message.reply_text(
                    "<b>Group not found.</b>\n\n"
                    "The group may have been deleted or the link is invalid.",
                    parse_mode="HTML",
                )
                return

            telegram_chat_id = group.get("telegram_chat_id")
            if not telegram_chat_id:
                logger.error(f"Group {group_id} has no telegram_chat_id")
                await update.message.reply_text(
                    "<b>Unable to verify group membership.</b>\n\n"
                    "Please contact the group administrator.",
                    parse_mode="HTML",
                )
                return

            # Verify user is in the Telegram group
            telegram_group_member_ids = await get_telegram_group_member_ids(
                context.bot, telegram_chat_id, telegram_user.id
            )

            if telegram_group_member_ids is None:
                await update.message.reply_text(
                    "<b>Unable to verify Telegram group membership.</b>\n\n"
                    "Please ensure you are a member of the Telegram group chat "
                    "and that the bot has administrator privileges.",
                    parse_mode="HTML",
                )
                return

            # Prepare user data for service layer
            user_data = {
                "id": telegram_user.id,
                "username": telegram_user.username,
                "first_name": telegram_user.first_name,
                "last_name": telegram_user.last_name,
            }

            # Join the group via service
            await GroupService.join_group(
                db,
                group_id=group_id,
                user_data=user_data,
                telegram_group_member_ids=telegram_group_member_ids,
            )

            # Send success message to user
            user_display_name = get_display_name(user_data)
            group_name = h(group["name"])
            success_msg = (
                f"<b>Successfully joined {group_name}!</b>\n\n"
                "You can now start splitting bills with your group members.\n\n"
                "Use /groups to view all your groups."
            )
            await update.message.reply_text(success_msg, parse_mode="HTML")

            # Send notification to Telegram group chat
            group_notification = joined_text(user_display_name, group_name)
            try:
                await in_group_chat(
                    telegram_chat_id,
                    lambda cid: context.bot.send_message(
                        chat_id=cid, text=group_notification, parse_mode="HTML"
                    ),
                )
            except Exception as e:
                # Log but don't fail if notification can't be sent
                logger.warning(f"Could not send join notification to group chat: {e}")

            logger.info(f"User {telegram_user.id} successfully joined group {group_id}")

    except GroupNotFoundException:
        await update.message.reply_text(
            "<b>Group not found.</b>\n\nThe group may have been deleted.", parse_mode="HTML"
        )
    except GroupMemberAlreadyExistsException:
        await update.message.reply_text(
            "<b>You are already a member of this group.</b>\n\n"
            "Use /groups to view all your groups.",
            parse_mode="HTML",
        )
    except UnauthorizedGroupJoinException:
        await update.message.reply_text(
            "<b>You cannot join this group.</b>\n\n"
            "You must be a member of the Telegram group chat to join this expense group.\n"
            "Please ask the group owner to add you to the Telegram group first.",
            parse_mode="HTML",
        )
    except Exception as e:
        logger.error(f"Error joining group: {e}", exc_info=True)
        await update.message.reply_text(ERROR_MSG)
