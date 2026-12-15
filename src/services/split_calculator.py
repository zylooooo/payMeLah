import logging
from decimal import ROUND_HALF_UP, Decimal
from typing import List, Sequence

from shared import InvalidSplitException
from shared.currency_units import CENT, money_unit, sub_unit_error

logger = logging.getLogger(__name__)

class SplitCalculator:
    """
    Class for calculating expense split operations.
    Supports equal, exact, percentage and custom split types.
    """

    # Precision for currency calculations (2 decimal places)
    PRECISION = CENT

    @staticmethod
    def _unit(total: Decimal, currency: str | None) -> Decimal:
        """Shares move in the currency's smallest unit: cents, or whole yen/won/rupiah."""
        if err := sub_unit_error(total, currency):
            raise InvalidSplitException(err)
        return SplitCalculator.PRECISION if currency is None else money_unit(currency)

    @staticmethod
    def leftover_order(total: Decimal, user_ids: Sequence[int] | None, count: int) -> List[int]:
        """Who takes the rounding leftover first: indexes 0..count-1, shuffled by amount + user id.

        A stable mix, not random: web/src/screens/expense/splitMath.ts leftoverOrder mirrors it, so the
        Mini App preview names the same person the server stores, and re-saving the same split keeps them.
        No ids = list order (the first person), the old rule.
        """
        if not user_ids or len(user_ids) != count:
            return list(range(count))
        cents = int((Decimal(str(total)) * 100).to_integral_value())

        def fnv1a(text: str) -> int:
            h = 0x811C9DC5
            for b in text.encode():
                h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
            return h

        return sorted(range(count), key=lambda i: (fnv1a(f"{cents}:{user_ids[i]}"), i))

    @staticmethod
    def calculate_equal_split(
        total: Decimal, participant_count: int, currency: str | None = None, user_ids: Sequence[int] | None = None
    ) -> List[Decimal]:
        """
        Calculate equal split among participants.
        Remainder cents go out in leftover_order (by amount + user id), so no one always takes them.

        Args:
            total: Decimal - Total expense amount.
            participant_count: int - Number of participants.

        Returns:
            List[Decimal] - List of share amounts for each participant.
        """
        if participant_count <= 0:
            logger.warning(f"Invalid participant count: {participant_count}. Must be greater than 0.")
            raise InvalidSplitException("There must be at least one participant to split the expense.")

        total = Decimal(str(total))
        unit = SplitCalculator._unit(total, currency)
        base_share = (total / participant_count).quantize(unit, rounding=ROUND_HALF_UP)

        # Calculate remainder to distribute
        total_distributed = base_share * participant_count
        remainder = total - total_distributed
        remainder_units = int(remainder / unit)

        shares = [base_share] * participant_count
        for i in SplitCalculator.leftover_order(total, user_ids, participant_count)[: abs(remainder_units)]:
            shares[i] += unit if remainder_units > 0 else -unit

        return shares

    @staticmethod
    def calculate_exact_split(
        total: Decimal, amounts: List[Decimal], currency: str | None = None, user_ids: Sequence[int] | None = None
    ) -> List[Decimal]:
        """
        Validate and return exact split amounts.

        Args:
            total: Decimal - Total expense amount.
            amounts: List[Decimal] - List of exact split amounts given by the user.

        Returns:
            List[Decimal] - List of share amounts for each participant.
        """
        total = Decimal(str(total))
        SplitCalculator._unit(total, currency)
        amounts = [Decimal(str(a)).quantize(SplitCalculator.PRECISION) for a in amounts]
        for a in amounts:
            if err := sub_unit_error(a, currency):
                raise InvalidSplitException(err)

        # Check if the sum of split amounts matches the total amount
        amounts_sum = sum(amounts)
        if abs(amounts_sum - total) > SplitCalculator.PRECISION:
            logger.warning(
                f"Exact split validation failed: split amounts sum ({amounts_sum}) "
                f"does not match total amount ({total})"
            )
            raise InvalidSplitException(
                f"Split amounts {amounts_sum} do not match the total amount {total}"
            )

        return amounts

    @staticmethod
    def calculate_percentage_split(
        total: Decimal, percentages: List[Decimal], currency: str | None = None, user_ids: Sequence[int] | None = None
    ) -> List[Decimal]:
        """
        Calculate split based on percentages provided by the user.
        The rounding difference goes to the first person in leftover_order it won't push below zero.

        Args:
            total: Decimal - Total expense amount.
            percentages: List[Decimal] - List of percentages for each participant.

        Returns:
            List[Decimal] - List of share amounts for each participant.
        """
        total = Decimal(str(total))
        unit = SplitCalculator._unit(total, currency)
        percentages = [Decimal(str(p)) for p in percentages]

        percentages_sum = sum(percentages)
        if abs(percentages_sum - Decimal('100')) > Decimal('0.01'):
            logger.warning(
                f"Percentage split validation failed: percentages sum ({percentages_sum}%) "
                f"does not equal 100%"
            )
            raise InvalidSplitException(
                f"Percentages must sum up to 100% but got {percentages_sum}"
            )

        shares = []
        for percentage in percentages:
            share = (total * percentage / Decimal('100')).quantize(unit, rounding=ROUND_HALF_UP)
            shares.append(share)

        # Adjust for rounding errors
        diff = total - sum(shares)
        if diff != 0 and shares:
            order = SplitCalculator.leftover_order(total, user_ids, len(shares))
            shares[next(i for i in order if shares[i] + diff >= 0)] += diff

        return shares

    @staticmethod
    def calculate_custom_split(
        total: Decimal, shares: List[int], currency: str | None = None, user_ids: Sequence[int] | None = None
    ) -> List[Decimal]:
        """
        Calculate split based on share ratios provided by the user.
        E.g. [1, 2, 1] = [25%, 50%, 25%]
        The rounding difference goes to the first person in leftover_order it won't push below zero.

        Args:
            total: Decimal - Total expense amount.
            shares: List of share ratios (integers)

        Returns:
            List[Decimal] - List of share amounts for each participant.
        """
        total = Decimal(str(total))
        unit = SplitCalculator._unit(total, currency)
        total_shares = sum(shares)

        if total_shares <= 0:
            logger.warning(f"Invalid custom split: total share ratios ({total_shares}) must be greater than 0")
            raise InvalidSplitException("Total share ratios must be greater than 0")

        amounts = []
        for share in shares:
            amount = (total * Decimal(share) / Decimal(total_shares)).quantize(unit, rounding=ROUND_HALF_UP)
            amounts.append(amount)

        # Adjust for rounding
        diff = total - sum(amounts)
        if diff != 0 and amounts:
            order = SplitCalculator.leftover_order(total, user_ids, len(amounts))
            amounts[next(i for i in order if amounts[i] + diff >= 0)] += diff

        return amounts
