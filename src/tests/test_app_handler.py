"""/app: which Mini App buttons a chat gets."""

from bot.handlers.app_handler import app_message


def _urls(markup):
    return [row[0].url for row in markup.inline_keyboard]


def test_no_groups_opens_home():
    _, markup = app_message([])
    assert len(_urls(markup)) == 1 and _urls(markup)[0].endswith("?startapp=home")


def test_one_button_per_active_group_archived_skipped():
    groups = [
        {"id": 7, "name": "Bali", "is_archived": False},
        {"id": 8, "name": "Old", "is_archived": True},
        {"id": 9, "name": "JB", "is_archived": False},
    ]
    _, markup = app_message(groups)
    assert [u.rsplit("=", 1)[1] for u in _urls(markup)] == ["g7", "g9"]
    assert markup.inline_keyboard[0][0].text == "Open Bali"


def test_only_archived_groups_opens_home():
    _, markup = app_message([{"id": 8, "name": "Old", "is_archived": True}])
    assert _urls(markup)[0].endswith("?startapp=home")
