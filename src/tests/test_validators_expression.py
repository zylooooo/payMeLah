from decimal import Decimal

from utils.validators import (
    CALC_ERROR,
    expression_echo,
    validate_exact_split_amount,
    validate_expense_amount,
)


def test_expression_amount():
    assert validate_expense_amount("88.5*1.199") == (True, None, Decimal("106.11"))


def test_currency_prefix_spaces_and_x():
    assert validate_expense_amount("S$ 45 x 2") == (True, None, Decimal("90.00"))


def test_incomplete_expression():
    assert validate_expense_amount("3+") == (False, CALC_ERROR, None)
    assert CALC_ERROR == "Couldn't work that out — try e.g. 45.8+12"


def test_plain_amount_unchanged():
    assert validate_expense_amount("25.50") == (True, None, Decimal("25.50"))
    assert validate_expense_amount("$1,234.50") == (True, None, Decimal("1234.50"))
    ok, err, _ = validate_expense_amount("abc")
    assert not ok and err.startswith("Invalid amount")


def test_zero_result_hits_minimum():
    ok, err, _ = validate_expense_amount("0+0")
    assert not ok and err == validate_expense_amount("0")[1]


def test_negative_keeps_minimum_error():
    ok, err, _ = validate_expense_amount("-5")
    assert not ok and "less than" in err


def test_exact_split_expression():
    assert validate_exact_split_amount("10+5", Decimal("20")) == (True, None, Decimal("15.00"))


def test_echo():
    assert expression_echo("25", Decimal("25.00"), "SGD") is None
    assert expression_echo("88.5*1.199", Decimal("106.11"), "SGD") == "88.5×1.199 = SGD 106.11"
    assert expression_echo("1+<b>", Decimal("1"), "SGD").startswith("1+&lt;b&gt;")


def test_ambiguous_comma_is_asked():
    assert validate_expense_amount("12,5") == (False, "Did you mean 12.50 or 125.00?", None)
    assert validate_expense_amount("12,50")[1] == "Did you mean 12.50 or 1250.00?"
    assert validate_expense_amount("12,5+3")[1] == "Did you mean 15.50 or 128.00?"


def test_thousands_commas_still_plain():
    assert validate_expense_amount("1,234") == (True, None, Decimal("1234.00"))
    assert validate_expense_amount("S$ 2,000,000.50") == (True, None, Decimal("2000000.50"))


def test_no_echo_for_plain_or_prefixed_numbers():
    assert expression_echo("S$45", Decimal("45.00"), "SGD") is None
    assert expression_echo("1,234", Decimal("1234.00"), "SGD") is None


def test_sums_share_the_plain_cap_and_messages():
    assert validate_expense_amount("2000000+1") == (True, None, Decimal("2000001.00"))
    assert validate_expense_amount("1000000000") == (True, None, Decimal("1000000000.00"))
    assert (
        validate_expense_amount("1000000000+0.01")[1] == "Amount cannot be greater than 1000000000"
    )
    assert validate_expense_amount("10-20")[1] == "Amount cannot be less than 0.01"
    assert validate_expense_amount("-5")[1] == "Amount cannot be less than 0.01"


def test_plain_numbers_are_digits_only():
    assert validate_expense_amount("1e3")[0] is False
    assert validate_expense_amount("NaN")[0] is False
    assert (
        validate_expense_amount("12.999")[1]
        == "Amounts can have at most 2 decimal places (e.g., 12.99)"
    )
    assert validate_expense_amount("12.990") == (True, None, Decimal("12.99"))


def test_leading_plus_and_huge_sums():
    assert validate_expense_amount("+5") == (True, None, Decimal("5.00"))
    assert (
        validate_expense_amount("9" * 20 + "*" + "9" * 20)[1]
        == "Amount cannot be greater than 1000000000"
    )


def test_dollar_only_as_a_leading_symbol():
    assert validate_expense_amount("1$2")[0] is False
    assert validate_expense_amount("5$0")[0] is False
    assert validate_expense_amount("$12") == (True, None, Decimal("12.00"))
    assert validate_expense_amount("S$ 12") == (True, None, Decimal("12.00"))


def test_comma_question_offers_readings_above_a_million():
    assert validate_expense_amount("1234567,5")[1] == "Did you mean 1234567.50 or 12345675.00?"
