"""One user's conversation state must not leak between chats."""

from datetime import datetime, timezone

from telegram import Chat, Message, Update, User
from telegram.ext import Application, ContextTypes

from bot.utils.chat_context import ChatScopedContext


def _app() -> Application:
    return (
        Application.builder()
        .token("1:dummy")
        .context_types(ContextTypes(context=ChatScopedContext))
        .build()
    )


def _context(app, chat_id: int):
    message = Message(
        1,
        datetime.now(timezone.utc),
        Chat(chat_id, "group"),
        from_user=User(7, "Mei", False),
    )
    return app.context_types.context.from_update(Update(1, message=message), app)


def test_user_data_separate_per_chat():
    app = _app()
    first, second = _context(app, -1), _context(app, -2)
    first.user_data["settle_group_id"] = 1
    second.user_data["settle_group_id"] = 2
    assert first.user_data == {"settle_group_id": 1}
    assert _context(app, -2).user_data == {"settle_group_id": 2}

    second.user_data.clear()
    assert first.user_data == {"settle_group_id": 1}


def test_no_chat_uses_plain_dict_and_no_user_is_none():
    app = _app()
    assert ChatScopedContext(app, user_id=7).user_data is app.user_data[7]
    assert ChatScopedContext(app, chat_id=-1).user_data is None
