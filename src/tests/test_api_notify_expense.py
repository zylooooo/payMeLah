from decimal import Decimal

from api.notify import expense_saved_message, group_buttons
from tests.api_helpers import OTHER, USER, group_row

NAMES = {1001: "Ash", 1002: "Mei", 1003: "Raj", 1004: "Kai"}
GRAB = {
    "id": 99,
    "group_id": 12,
    "description": "Grab to airport",
    "amount": Decimal("32.40"),
    "currency": "SGD",
    "payer_id": 1002,
    "split_type": "equal",
}


def test_added_equal_split_follows_figma_32():
    text, buttons = expense_saved_message(
        "added", group_row(), OTHER, GRAB, NAMES, [1001, 1002, 1003, 1004]
    )
    assert text == (
        "<b>Mei added Grab to airport</b>\n"
        "SGD 32.40 · split equally between 4\n"
        "Each owes Mei SGD 8.10"
    )
    assert buttons == group_buttons(group_row())


def test_uneven_equal_split_has_no_each_line():
    expense = {**GRAB, "amount": Decimal("10.00")}
    text, _ = expense_saved_message("added", group_row(), OTHER, expense, NAMES, [1001, 1002, 1003])
    assert "Each owes" not in text


def test_edited_other_split_types():
    for split_type, words in [
        ("exact", "split by exact amounts"),
        ("percentage", "split by percentage"),
        ("custom", "split by shares"),
    ]:
        text, _ = expense_saved_message(
            "edited", group_row(), USER, {**GRAB, "split_type": split_type}, NAMES, [1001, 1002]
        )
        assert text == f"<b>Ash edited Grab to airport</b>\nSGD 32.40 · {words} between 2"


def test_single_participant_reads_naturally():
    text, _ = expense_saved_message("added", group_row(), USER, GRAB, NAMES, [1003])
    assert text.splitlines()[1] == "SGD 32.40 · all on Raj"


def test_user_text_is_escaped():
    expense = {**GRAB, "description": "<script>x</script>"}
    actor = {"id": 5, "first_name": "A&B", "last_name": None, "username": None}
    text, _ = expense_saved_message(
        "added", group_row(), actor, expense, {1002: "<Mei>"}, [1001, 1002]
    )
    assert "<b>A&amp;B added &lt;script&gt;x&lt;/script&gt;</b>" in text
    assert "Each owes &lt;Mei&gt;" in text


def test_missing_description():
    text, _ = expense_saved_message(
        "added", group_row(), OTHER, {**GRAB, "description": None}, NAMES, [1002]
    )
    assert text.startswith("<b>Mei added an expense</b>")
