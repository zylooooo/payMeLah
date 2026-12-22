"""One user_data per (user, chat), so conversations in two chats can't overwrite each other."""

from telegram.ext import CallbackContext


class ChatScopedContext(CallbackContext):
    @property
    def user_data(self):
        data = super().user_data
        if data is None or self._chat_id is None:
            return data
        return data.setdefault(self._chat_id, {})
