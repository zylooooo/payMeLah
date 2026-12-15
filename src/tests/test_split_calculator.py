"""
Unit tests for SplitCalculator.
Tests cover all four split types and critical edge cases including rounding.
"""
from decimal import Decimal

import pytest

from services.split_calculator import SplitCalculator
from shared import InvalidSplitException


class TestEqualSplit:
    def test_equal_split_basic(self):
        shares = SplitCalculator.calculate_equal_split(Decimal('30.00'), 3)
        assert shares == [Decimal('10.00'), Decimal('10.00'), Decimal('10.00')]
        assert sum(shares) == Decimal('30.00')

    def test_equal_split_with_remainder(self):
        """$10 split 3 ways: two get $3.33, one gets $3.34."""
        shares = SplitCalculator.calculate_equal_split(Decimal('10.00'), 3)
        assert sum(shares) == Decimal('10.00')
        assert len(shares) == 3

    def test_equal_split_single_participant(self):
        shares = SplitCalculator.calculate_equal_split(Decimal('50.00'), 1)
        assert shares == [Decimal('50.00')]

    def test_equal_split_zero_participants_raises(self):
        with pytest.raises(InvalidSplitException):
            SplitCalculator.calculate_equal_split(Decimal('100.00'), 0)

    def test_equal_split_negative_participants_raises(self):
        with pytest.raises(InvalidSplitException):
            SplitCalculator.calculate_equal_split(Decimal('100.00'), -1)


class TestExactSplit:
    def test_exact_split_valid(self):
        amounts = [Decimal('20.00'), Decimal('30.00'), Decimal('50.00')]
        result = SplitCalculator.calculate_exact_split(Decimal('100.00'), amounts)
        assert result == amounts

    def test_exact_split_mismatch_raises(self):
        amounts = [Decimal('20.00'), Decimal('30.00')]
        with pytest.raises(InvalidSplitException):
            SplitCalculator.calculate_exact_split(Decimal('100.00'), amounts)

    def test_exact_split_two_participants(self):
        amounts = [Decimal('15.50'), Decimal('14.50')]
        result = SplitCalculator.calculate_exact_split(Decimal('30.00'), amounts)
        assert sum(result) == Decimal('30.00')


class TestPercentageSplit:
    def test_percentage_split_basic(self):
        shares = SplitCalculator.calculate_percentage_split(
            Decimal('100.00'), [Decimal('50'), Decimal('50')]
        )
        assert shares == [Decimal('50.00'), Decimal('50.00')]

    def test_percentage_split_uneven(self):
        shares = SplitCalculator.calculate_percentage_split(
            Decimal('100.00'), [Decimal('30'), Decimal('70')]
        )
        assert sum(shares) == Decimal('100.00')

    def test_percentage_split_not_100_raises(self):
        with pytest.raises(InvalidSplitException):
            SplitCalculator.calculate_percentage_split(
                Decimal('100.00'), [Decimal('40'), Decimal('40')]
            )

    def test_percentage_split_rounding_sums_to_total(self):
        """Three-way split with rounding — must sum to total exactly."""
        shares = SplitCalculator.calculate_percentage_split(
            Decimal('10.00'),
            [Decimal('33.33'), Decimal('33.33'), Decimal('33.34')]
        )
        assert sum(shares) == Decimal('10.00')


class TestCustomSplit:
    def test_custom_split_equal_ratios(self):
        shares = SplitCalculator.calculate_custom_split(Decimal('100.00'), [1, 1, 1, 1])
        assert sum(shares) == Decimal('100.00')
        assert all(s == Decimal('25.00') for s in shares)

    def test_custom_split_unequal_ratios(self):
        shares = SplitCalculator.calculate_custom_split(Decimal('100.00'), [1, 2, 1])
        assert sum(shares) == Decimal('100.00')
        assert shares[1] == shares[0] * 2

    def test_custom_split_zero_total_raises(self):
        with pytest.raises(InvalidSplitException):
            SplitCalculator.calculate_custom_split(Decimal('100.00'), [0, 0])


class TestLeftoverOrder:
    """Leftover cents are shuffled by amount + user id, not always the first person (2026-12-15).
    The golden orders are repeated in web/src/screens/expense/splitMath.test.ts: both must agree."""

    def test_golden_orders_match_the_frontend(self):
        assert SplitCalculator.leftover_order(Decimal("10.00"), [1, 2, 3], 3) == [1, 2, 0]
        assert SplitCalculator.leftover_order(Decimal("84.00"), [7000000001, 2, 3, 4], 4) == [0, 2, 1, 3]

    def test_no_ids_keeps_list_order(self):
        assert SplitCalculator.leftover_order(Decimal("10.00"), None, 3) == [0, 1, 2]
        assert SplitCalculator.calculate_equal_split(Decimal("10.00"), 3) == [Decimal("3.34"), Decimal("3.33"), Decimal("3.33")]

    def test_same_split_same_person_whatever_the_list_order(self):
        a = SplitCalculator.calculate_equal_split(Decimal("10.00"), 3, None, [1, 2, 3])
        b = SplitCalculator.calculate_equal_split(Decimal("10.00"), 3, None, [3, 1, 2])
        assert dict(zip([1, 2, 3], a, strict=True)) == dict(zip([3, 1, 2], b, strict=True))

    def test_everyone_takes_the_spare_cent_sometimes(self):
        takers = set()
        for cents in range(1000, 1100):
            shares = SplitCalculator.calculate_equal_split(Decimal(cents) / 100, 3, None, [11, 22, 33])
            assert sum(shares) == Decimal(cents) / 100
            if len(set(shares)) > 1:
                takers.add(max(range(3), key=lambda i: shares[i]) if cents % 3 == 1 else min(range(3), key=lambda i: shares[i]))
        assert takers == {0, 1, 2}
