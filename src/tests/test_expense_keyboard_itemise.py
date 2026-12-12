from bot.keyboards import ExpenseKeyboard


def test_itemise_row_with_group():
    rows = ExpenseKeyboard.get_split_type_keyboard(group_id=12).inline_keyboard
    button = rows[-2][0]
    assert button.text == "🧾 Itemise in app"
    assert button.url.endswith("?startapp=n12")


def test_no_itemise_row_without_group():
    assert ExpenseKeyboard.get_split_type_keyboard() == ExpenseKeyboard.get_split_type_keyboard(
        group_id=None
    )
    rows = ExpenseKeyboard.get_split_type_keyboard().inline_keyboard
    assert len(rows) == 5 and all(b.url is None for row in rows for b in row)


def test_spread_keyboard():
    rows = ExpenseKeyboard.get_spread_keyboard("Spread SGD 17.51 as tax & service").inline_keyboard
    assert [r[0].callback_data for r in rows] == [
        "expense_spread",
        "expense_reenter",
        "expense_cancel",
    ]
    assert len(ExpenseKeyboard.get_spread_keyboard(None).inline_keyboard) == 2
