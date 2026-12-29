import html
import logging
import re
from decimal import Decimal, InvalidOperation
from typing import Optional, Tuple

import pycountry

from services.bill_calculator import comma_choice, evaluate, is_expression

logger = logging.getLogger(__name__)

# Constants
MAX_NAME_LENGTH = 64
MAX_GROUP_NAME_LENGTH = 255
CURRENCY_CODE_LENGTH = 3
MAX_EXPENSE_AMOUNT = Decimal("1000000000")
MIN_EXPENSE_AMOUNT = Decimal("0.01")
MAX_DESCRIPTION_LENGTH = 500


def validate_name(name: str) -> Tuple[bool, Optional[str]]:
    """
    Validate the user's input first name or last name

    Args:
        name: str - The name to validate

    Returns:
        Tuple of (is_valid, error_message)
    """
    if not name or not name.strip():
        return False, "Name cannot be empty. Please enter a valid name or use 'Skip'."

    name = name.strip()

    if len(name) > MAX_NAME_LENGTH:
        return False, f"Name is too long. Maximum length is {MAX_NAME_LENGTH} characters."

    return True, None


def validate_currency_code(currency_code: str) -> Tuple[bool, Optional[str]]:
    """
    Validate an ISO 4217 currency code using pycountry.

    Args:
        currency_code: str - The currency code input by the user

    Returns:
        Tuple of (is_valid, error_message)
    """
    if not currency_code or not currency_code.strip():
        return (
            False,
            "Currency code cannot be empty. Please enter a valid currency code or use 'Skip'.",
        )

    currency_code = currency_code.strip().upper()

    if len(currency_code) != CURRENCY_CODE_LENGTH:
        return (
            False,
            f"Currency code must be {CURRENCY_CODE_LENGTH} characters long. Please enter a valid currency code eg. (SGD, MYR, USD) etc.",
        )

    try:
        currency = pycountry.currencies.get(alpha_3=currency_code)
        if currency is None:
            return (
                False,
                f"{currency_code} is not a valid currency code. Please enter a valid currency code eg. (SGD, MYR, USD) etc.",
            )
        return True, None
    except (AttributeError, KeyError) as e:
        logger.warning(f"Error validating currency code {currency_code}: {e}")
        return (
            False,
            f"{currency_code} is not a valid currency code. Please enter a valid currency code eg. (SGD, MYR, USD) etc.",
        )
    except Exception as e:
        logger.error(
            f"An unexpected error occurred while validating currency code {currency_code}: {e}",
            exc_info=True,
        )
        return (
            False,
            f"An unexpected error occurred while validating currency code {currency_code}. Please try again.",
        )


def validate_group_name(name: str) -> Tuple[bool, Optional[str]]:
    """
    Validate if the user's input group name is valid.

    Args:
        name: str - The group name to validate

    Returns:
        Tuple of (is_valid, error_message)
    """
    if not name or not name.strip():
        return (
            False,
            "Group name cannot be empty. Please enter a valid group name between 1 and 255 characters.",
        )

    name = name.strip()

    if len(name) > MAX_GROUP_NAME_LENGTH:
        return (
            False,
            f"Group name must be between 1 and {MAX_GROUP_NAME_LENGTH} characters. Please enter a valid group name.",
        )

    return True, None


_THOUSANDS = re.compile(r"\s*[0-9]{1,3}(,[0-9]{3})+(\.[0-9]+)?")
CALC_ERROR = "Couldn't work that out — try e.g. 45.8+12"
_PLAIN = re.compile(r"[0-9]+(\.[0-9]*)?|\.[0-9]+")
TOO_MANY_DECIMALS = "Amounts can have at most 2 decimal places (e.g., 12.99)"
COMMA_QUESTION = "Did you mean"  # prefix of the ambiguous-comma question; handlers add the buttons


def _plain_amount(amount_str: str) -> Optional[Decimal]:
    """Plain number ('$1,234.50'); None when it isn't one. Commas only as thousands groups, the
    Mini App's rule; '12,5' is asked about (comma_choice) before this runs."""
    s = amount_str.strip()
    s = (
        s.removeprefix("S$") if s.startswith("S$") else s.removeprefix("$")
    )  # only a leading symbol: "1$2" isn't 12
    s = s.strip()
    if "," in s:
        if not _THOUSANDS.fullmatch(s):
            return None
        s = s.replace(",", "")
    # digits only: Decimal() would also take "1e3", "NaN" and "-5"; "-5" keeps its own message below
    s = s.removeprefix("+")  # "+5" was always accepted
    return Decimal(s) if _PLAIN.fullmatch(s.removeprefix("-")) else None


def expression_echo(text: str, amount: Decimal, currency: str) -> Optional[str]:
    """'88.5×1.199 = SGD 106.11' (HTML-escaped) for a calculator entry; None for plain numbers."""
    if not is_expression(text):
        return None
    shown = html.escape(text.strip().replace("*", "×").replace("/", "÷"))
    return f"{shown} = {currency} {amount}"


def validate_expense_amount(amount_str: str) -> Tuple[bool, Optional[str], Optional[Decimal]]:
    """
    Validate expense amount input by the user.

    Args:
        amount_str: str - The expense amount input by the user

    Returns:
        Tuple of (is_valid, error_message, validated_amount)
    """
    if not amount_str or not amount_str.strip():
        return False, "Amount cannot be empty.", None

    # unbounded: an over-limit reading still gets the cap message below
    choice = comma_choice(amount_str, bounded=False)
    if choice:
        return False, f"{COMMA_QUESTION} {choice[0]} or {choice[1]}?", None

    amount = _plain_amount(amount_str)
    if amount is None:
        amount = evaluate(amount_str, bounded=False)  # MIN/MAX below give the bot's own messages
        if amount is None:
            if is_expression(amount_str):
                return False, CALC_ERROR, None
            return False, "Invalid amount. Please enter a valid number (e.g., 25.50)", None

    if amount > MAX_EXPENSE_AMOUNT:  # before quantize: a 30-digit sum would raise there
        return False, f"Amount cannot be greater than {MAX_EXPENSE_AMOUNT}", None

    try:
        rounded = amount.quantize(Decimal("0.01"))
        if rounded != amount:  # plain "12.999"; the Mini App won't take a 3rd decimal either
            return False, TOO_MANY_DECIMALS, None
        amount = rounded

        if amount < MIN_EXPENSE_AMOUNT:
            return False, f"Amount cannot be less than {MIN_EXPENSE_AMOUNT}", None
        if amount > MAX_EXPENSE_AMOUNT:
            return False, f"Amount cannot be greater than {MAX_EXPENSE_AMOUNT}", None

        return True, None, amount
    except InvalidOperation:
        return False, "Invalid amount. Please enter a valid number (e.g., 25.50)", None


def validate_exact_split_amount(
    amount_str: str, total_amount: Decimal, already_allocated: Decimal = Decimal("0")
) -> Tuple[bool, Optional[str], Optional[Decimal]]:
    """
    Validate an individual exact split amount against the total expense amount.

    Args:
        amount_str: str - The amount input by the user
        total_amount: Decimal - The total expense amount
        already_allocated: Decimal - Sum of amounts already allocated to other participants

    Returns:
        Tuple of (is_valid, error_message, validated_amount)
    """
    # First, perform basic amount validation
    is_valid, error_msg, validated_amount = validate_expense_amount(amount_str)

    if not is_valid:
        return False, error_msg, None

    # Check if the individual amount exceeds the total expense
    if validated_amount > total_amount:
        return False, f"Amount cannot exceed the total expense of {total_amount}", None

    # Check if the amount exceeds the remaining unallocated amount
    remaining = total_amount - already_allocated
    if validated_amount > remaining:
        return False, f"Amount cannot exceed the remaining amount of {remaining}", None

    return True, None, validated_amount


def validate_expense_description(description: str) -> Tuple[bool, Optional[str]]:
    """
    Validate expense description input by the user.

    Returns:
        Tuple of (is_valid, error_message)
    """
    # Allow for empty or no description
    if not description or not description.strip():
        return True, None

    description = description.strip()

    # Date type is set to be TEXT in the database, but just set a soft cap to reduce data size
    if len(description) > MAX_DESCRIPTION_LENGTH:
        return False, f"Description cannot be longer than {MAX_DESCRIPTION_LENGTH} characters."

    return True, None


def validate_percentage_split(
    percentage_str: str, already_allocated: Decimal = Decimal("0")
) -> Tuple[bool, Optional[str], Optional[Decimal]]:
    """
    Validate a percentage input for percentage-based splits.

    Args:
        percentage_str: str - The percentage input by the user
        already_allocated: Decimal - Sum of percentages already allocated

    Returns:
        Tuple of (is_valid, error_message, validated_percentage)
    """
    if not percentage_str or not percentage_str.strip():
        return False, "Percentage cannot be empty.", None

    # Remove % symbol if present
    cleaned = percentage_str.strip().replace("%", "").strip()

    try:
        percentage = Decimal(cleaned).quantize(Decimal("0.01"))

        if percentage <= Decimal("0"):
            return False, "Percentage must be greater than 0.", None

        if percentage > Decimal("100"):
            return False, "Percentage cannot exceed 100%.", None

        # Check if this would exceed 100% total
        remaining = Decimal("100") - already_allocated
        if percentage > remaining:
            return False, f"Percentage cannot exceed remaining {remaining}%.", None

        return True, None, percentage
    except InvalidOperation:
        return False, "Invalid percentage. Please enter a valid number (e.g., 25 or 33.33).", None


def validate_custom_share(share_str: str) -> Tuple[bool, Optional[str], Optional[int]]:
    """
    Validate a custom share ratio input.

    Args:
        share_str: str - The share ratio input by the user (e.g., "2" for 2 shares)

    Returns:
        Tuple of (is_valid, error_message, validated_share)
    """
    if not share_str or not share_str.strip():
        return False, "Share cannot be empty.", None

    cleaned = share_str.strip()

    try:
        share = int(cleaned)

        if share <= 0:
            return False, "Share must be a positive whole number (1, 2, 3, etc.).", None

        if share > 100:
            return False, "Share cannot exceed 100.", None

        return True, None, share
    except ValueError:
        return False, "Invalid share. Please enter a whole number (e.g., 1, 2, 3).", None
