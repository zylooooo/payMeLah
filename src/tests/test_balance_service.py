"""
Unit tests for BalanceService._simplify_debts.
Tests the core debt simplification algorithm with various scenarios.
The algorithm should minimize the number of transactions to settle all debts.
"""

from collections import defaultdict
from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

from services.balance_service import BalanceService
from services.group_service import GroupService


def make_debts(pairs: list) -> dict:
    """Helper to build a net_debts dict from a list of (from_id, to_id, amount) tuples."""
    debts = {}
    for from_id, to_id, amount in pairs:
        debts[(from_id, to_id)] = Decimal(str(amount))
    return debts


class TestSimplifyDebts:
    def test_no_debts(self):
        result = BalanceService._simplify_debts({}, [1, 2, 3])
        assert result == []

    def test_single_debt_unchanged(self):
        """A simple A→B debt should remain unchanged."""
        debts = make_debts([(1, 2, "50.00")])
        result = BalanceService._simplify_debts(debts, [1, 2])
        assert len(result) == 1
        assert result[0]["from_user_id"] == 1
        assert result[0]["to_user_id"] == 2
        assert result[0]["amount"] == Decimal("50.00")

    def test_circular_debt_simplifies(self):
        """
        A owes B $10, B owes C $10, C owes A $10 → all net to zero.
        Simplified result should have 0 transactions.
        """
        debts = make_debts([(1, 2, "10.00"), (2, 3, "10.00"), (3, 1, "10.00")])
        result = BalanceService._simplify_debts(debts, [1, 2, 3])
        assert result == []

    def test_chain_debt_simplifies(self):
        """
        A owes B $10, B owes C $10.
        Simplified: A owes C $10 (1 transaction instead of 2).
        """
        debts = make_debts([(1, 2, "10.00"), (2, 3, "10.00")])
        result = BalanceService._simplify_debts(debts, [1, 2, 3])
        assert len(result) == 1
        assert result[0]["from_user_id"] == 1
        assert result[0]["to_user_id"] == 3
        assert result[0]["amount"] == Decimal("10.00")

    def test_total_amount_preserved(self):
        """Total debt amount should be the same before and after simplification."""
        debts = make_debts(
            [
                (1, 2, "30.00"),
                (2, 3, "20.00"),
                (3, 4, "15.00"),
                (4, 1, "5.00"),
            ]
        )
        member_ids = [1, 2, 3, 4]
        result = BalanceService._simplify_debts(debts, member_ids)

        # Each person's net balance should be preserved
        original_balances = defaultdict(Decimal)
        for (f, t), a in debts.items():
            original_balances[f] -= a
            original_balances[t] += a

        simplified_balances = defaultdict(Decimal)
        for txn in result:
            simplified_balances[txn["from_user_id"]] -= txn["amount"]
            simplified_balances[txn["to_user_id"]] += txn["amount"]

        for uid in member_ids:
            assert abs(original_balances[uid] - simplified_balances[uid]) < Decimal("0.01")

    def test_simplified_has_fewer_or_equal_transactions(self):
        """Simplified result should never have more transactions than raw debts."""
        debts = make_debts(
            [
                (1, 2, "10.00"),
                (2, 3, "10.00"),
                (3, 4, "10.00"),
            ]
        )
        result = BalanceService._simplify_debts(debts, [1, 2, 3, 4])
        assert len(result) <= 3

    def test_already_settled_returns_empty(self):
        """If net debts is empty, result should be empty."""
        result = BalanceService._simplify_debts({}, [1, 2, 3, 4, 5])
        assert result == []

    def test_all_amounts_positive(self):
        """All transaction amounts in result must be positive."""
        debts = make_debts(
            [
                (1, 2, "25.00"),
                (3, 2, "15.00"),
                (1, 3, "10.00"),
            ]
        )
        result = BalanceService._simplify_debts(debts, [1, 2, 3])
        for txn in result:
            assert txn["amount"] > 0


GROUP = {"id": 1, "name": "g", "default_currency": "SGD"}
MEMBERS = [
    {"user_id": uid, "username": None, "first_name": name, "last_name": None}
    for uid, name in [(1, "A"), (2, "B"), (3, "C")]
]
CHAIN = make_debts([(1, 2, "10.00"), (2, 3, "10.00")])  # A→B, B→C: simplifies to A→C


async def _balances(simplify: bool, credits: dict | None = None) -> dict:
    with (
        patch.object(GroupService, "get_group_by_id", AsyncMock(return_value=GROUP)),
        patch.object(GroupService, "is_member", AsyncMock(return_value=True)),
        patch.object(
            GroupService, "get_group_members_with_details", AsyncMock(return_value=MEMBERS)
        ),
        patch.object(
            BalanceService, "_calculate_expense_debts", AsyncMock(return_value=(CHAIN, []))
        ),
        patch.object(
            BalanceService,
            "_calculate_payment_credits",
            AsyncMock(return_value=(credits or {}, [])),
        ),
        patch.object(
            BalanceService,
            "_get_expense_currency_data",
            AsyncMock(
                return_value=(
                    Decimal("100"),
                    {"SGD": Decimal("100")},
                    {"transport": Decimal("40"), "food_and_drink": Decimal("60")},
                    [],
                )
            ),
        ),
        patch.object(
            BalanceService,
            "_calculate_user_spend_stats",
            AsyncMock(
                return_value=(Decimal("0"), Decimal("20"), {"food_and_drink": Decimal("20")}, [])
            ),
        ),
    ):
        return await BalanceService.get_group_balances(AsyncMock(), 1, 1, simplify=simplify)


async def _balances_with_payments() -> dict:
    credits = {(1, 2): Decimal("10.00"), (3, 1): Decimal("4.50"), (2, 3): Decimal("7")}
    return await _balances(simplify=True, credits=credits)


class TestPaymentTotals:
    async def test_my_payment_totals(self):
        stats = (await _balances_with_payments())["requesting_user_stats"]  # requesting user = 1
        assert stats["payments_sent"] == Decimal("10.00")
        assert stats["payments_received"] == Decimal("4.50")

    async def test_no_payments_is_zero(self):
        stats = (await _balances(simplify=True))["requesting_user_stats"]
        assert stats["payments_sent"] == stats["payments_received"] == Decimal("0.00")


def test_bucket_category():
    assert BalanceService._bucket_category("transport") == "transport"
    assert BalanceService._bucket_category(None) == "other"
    assert BalanceService._bucket_category("🍜 Food") == "other"


class TestCategories:
    async def test_union_sorted_by_total_then_my_share(self):
        assert (await _balances(simplify=True))["categories"] == [
            {"category": "food_and_drink", "total": Decimal("60.00"), "my_share": Decimal("20.00")},
            {"category": "transport", "total": Decimal("40.00"), "my_share": Decimal("0.00")},
        ]


class TestPairItems:
    # expense row: (id, payer_id, description, category, date, rate, share_amount)
    # payment row: (id, from_user_id, to_user_id, description, date, amount, rate)
    def test_signs_rates_order_and_total(self):
        from datetime import date

        expenses = [
            (7, 1, "Dinner", "food_and_drink", date(2026, 12, 3), Decimal("1"), Decimal("15.00")),
            (8, 2, "Taxi", "legacy text", date(2026, 12, 2), Decimal("0.5"), Decimal("10.00")),
        ]
        payments = [(3, 2, 1, None, date(2026, 12, 1), Decimal("5.00"), Decimal("1"))]
        items, total = BalanceService._pair_items(expenses, payments, viewer_id=1)
        assert [(i["kind"], i["id"], i["amount"]) for i in items] == [
            ("expense", 7, Decimal("15.00")),
            ("expense", 8, Decimal("-5.00")),
            ("payment", 3, Decimal("-5.00")),
        ]
        assert [i["category"] for i in items] == ["food_and_drink", "other", None]
        assert total == Decimal("5.00")

    def test_viewer_paying_payment_is_positive_and_same_date_orders_by_id_desc(self):
        from datetime import date

        d = date(2026, 12, 1)
        payments = [
            (1, 1, 2, "x", d, Decimal("4"), Decimal("1")),
            (2, 2, 1, "y", d, Decimal("1"), Decimal("1")),
        ]
        items, total = BalanceService._pair_items([], payments, viewer_id=1)
        assert [(i["id"], i["amount"]) for i in items] == [
            (2, Decimal("-1.00")),
            (1, Decimal("4.00")),
        ]
        assert total == Decimal("3.00")

    def test_whole_unit_currency_rounds_items_and_total_to_units(self):
        from datetime import date

        d = date(2026, 12, 1)
        rows = [(1, 1, "a", None, d, Decimal("1"), Decimal("1000") / 3)]
        items, total = BalanceService._pair_items(rows, [], 1, unit=Decimal("1"))
        assert items[0]["amount"] == Decimal("333")
        assert total == Decimal("333")

    def test_net_within_tolerance_is_zero(self):
        from datetime import date

        d = date(2026, 12, 1)
        rows = [(1, 1, "a", None, d, Decimal("1"), Decimal("0.004"))]
        items, total = BalanceService._pair_items(rows, [], 1)
        assert total == Decimal("0.00")
        assert items[0]["amount"] == Decimal("0.00")

    def test_total_is_rounded_from_the_unrounded_sum_not_the_items(self):
        from datetime import date

        d = date(2026, 12, 1)
        rows = [(i, 1, "a", None, d, Decimal("1"), Decimal("0.004")) for i in (1, 2, 3)]
        items, total = BalanceService._pair_items(rows, [], 1)
        assert sum(i["amount"] for i in items) == Decimal("0.00")
        assert total == Decimal("0.01")  # 0.012

    def test_no_rows(self):
        assert BalanceService._pair_items([], [], viewer_id=1) == ([], Decimal("0.00"))


class TestSimplifiedCount:
    async def test_raw_view_reports_what_simplifying_would_give(self):
        raw = await _balances(simplify=False)
        assert len(raw["debts"]) == 2
        assert raw["simplified_count"] == 1

    async def test_simplified_view_counts_its_own_debts(self):
        simplified = await _balances(simplify=True)
        assert simplified["simplified_count"] == len(simplified["debts"]) == 1


# ---- Locked exchange rates: balances use the stored per-row rate, never the network ----
from services.currency_service import CurrencyService  # noqa: E402


def _no_network():
    return patch.object(CurrencyService, "get_rate", AsyncMock(side_effect=AssertionError))


def _db_with(rows):
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=rows))
    return db


class TestStoredRates:
    async def test_expense_debts_use_stored_rate(self):
        db = _db_with([(2, 1, Decimal("15.00"), Decimal("3.26"))])
        with _no_network():
            debts, warnings = await BalanceService._calculate_expense_debts(db, 1, [1, 2], "SGD")
        assert dict(debts) == {(2, 1): Decimal("48.9000")}
        assert warnings == []

    async def test_settled_foreign_expense_stays_settled(self):
        with _no_network():
            debts, _ = await BalanceService._calculate_expense_debts(
                _db_with([(2, 1, Decimal("15.00"), Decimal("3.26"))]), 1, [1, 2], "SGD"
            )
            credits, _ = await BalanceService._calculate_payment_credits(
                _db_with([(2, 1, Decimal("48.90"), Decimal("1"))]), 1, [1, 2], "SGD"
            )
        assert BalanceService._combine_debts_and_payments(debts, credits) == {}

    async def test_rescaled_settled_group_stays_settled(self):
        k = Decimal("0.3067")
        with _no_network():
            debts, _ = await BalanceService._calculate_expense_debts(
                _db_with([(2, 1, Decimal("15.00"), Decimal("3.26") * k)]), 1, [1, 2], "SGD"
            )
            credits, _ = await BalanceService._calculate_payment_credits(
                _db_with([(2, 1, Decimal("48.90"), Decimal("1") * k)]), 1, [1, 2], "SGD"
            )
        assert BalanceService._combine_debts_and_payments(debts, credits) == {}

    def test_combine_quantizes_sub_cent_noise(self):
        combine = BalanceService._combine_debts_and_payments
        assert combine({(2, 1): Decimal("48.9000001")}, {(2, 1): Decimal("48.90")}) == {}
        assert combine({(2, 1): Decimal("49.0123")}, {(2, 1): Decimal("48.90")}) == {
            (2, 1): Decimal("0.11")
        }

    async def test_spend_stats_use_stored_rate(self):
        db = _db_with(
            [
                (Decimal("10.00"), "SGD", Decimal("3.26"), None),
                (Decimal("5.00"), "MYR", Decimal("1"), None),
            ]
        )
        with _no_network():
            total, per_currency, _, warnings = await BalanceService._get_expense_currency_data(
                db, 1, "SGD"
            )
        assert total == Decimal("37.60")
        assert per_currency == {"SGD": Decimal("10.00"), "MYR": Decimal("5.00")}
        assert warnings == []

    async def test_category_totals_use_stored_rate(self):
        db = _db_with(
            [
                (Decimal("10.00"), "MYR", Decimal("0.30"), "food_and_drink"),
                (Decimal("5.00"), "SGD", Decimal("1"), None),
            ]
        )
        _, _, per_cat, _ = await BalanceService._get_expense_currency_data(db, 1, "SGD")
        assert per_cat == {"food_and_drink": Decimal("3.00"), "other": Decimal("5.00")}


class TestSettleToleranceAfterCurrencyChange:
    """Regression: a settled pair's sub-cent residue, scaled by a currency change, must stay settled."""

    def test_rescaled_residue_stays_settled(self):
        # SGD era: A owes B 4.480848 (USD share at 1.3456), A paid the shown 4.48 → settled.
        debts = {(1, 2): Decimal("4.480848")}
        paid = {(1, 2): Decimal("4.48")}
        assert BalanceService._combine_debts_and_payments(debts, paid) == {}

        # Switch to IDR at 12000: everything scales; the 0.000848 residue becomes ~10 IDR.
        rate = Decimal("12000")
        debts = {k: v * rate for k, v in debts.items()}
        paid = {k: v * rate for k, v in paid.items()}
        assert BalanceService._combine_debts_and_payments(debts, paid) != {}  # the old bug
        tolerance = Decimal("0.005") * rate
        assert BalanceService._combine_debts_and_payments(debts, paid, tolerance) == {}

    def test_real_debt_above_tolerance_still_shows(self):
        debts = {(1, 2): Decimal("1000.004")}
        assert BalanceService._combine_debts_and_payments(debts, {}, Decimal("60")) == {
            (1, 2): Decimal("1000.00")
        }


class TestCategoryBills:
    """The bills behind the category chart, in the group's currency."""

    MEI = (2, "mei", "Mei", None)

    @staticmethod
    def row(id_, amount, share, category="transport", currency="SGD", rate="1", payer=MEI):
        share = None if share is None else Decimal(share)
        return (id_, f"Bill {id_}", category, date(2026, 9, 26), Decimal(amount), currency, Decimal(rate), share, *payer)

    def test_converts_the_bill_and_my_share_and_keeps_the_original(self):
        items, _ = BalanceService._category_bills([self.row(1, "74.80", "18.70", currency="MYR", rate="0.30")], "SGD")
        assert items[0]["amount"] == Decimal("22.44")
        assert items[0]["my_share"] == Decimal("5.61")
        assert items[0]["original"] == {"currency": "MYR", "amount": Decimal("74.80")}
        assert items[0]["payer"] == {
            "id": 2, "username": "mei", "first_name": "Mei", "last_name": None
        }

    def test_not_in_the_bill_no_payer_and_group_currency(self):
        rows = [self.row(1, "8.00", None, payer=(None, None, None, None))]
        items, _ = BalanceService._category_bills(rows, "SGD")
        assert items[0]["my_share"] == Decimal("0")
        assert items[0]["payer"] is None
        assert items[0]["original"] is None

    def test_legacy_and_missing_categories_are_other(self):
        rows = [self.row(1, "8.00", None, category="snacks"), self.row(2, "4.00", "1.00", category=None)]
        items, totals = BalanceService._category_bills(rows, "SGD")
        assert [i["category"] for i in items] == ["other", "other"]
        assert totals == [
            {"category": "other", "total": Decimal("12.00"), "my_share": Decimal("1.00")}
        ]

    def test_totals_round_once_like_the_chart(self):
        # Three bills of 0.333 each show 0.33, but the chart's slice is 0.999 -> 1.00.
        rows = [self.row(i, "1.11", "1.11", currency="MYR", rate="0.30") for i in range(3)]
        items, totals = BalanceService._category_bills(rows, "SGD")
        assert sum(i["amount"] for i in items) == Decimal("0.99")
        assert totals[0]["total"] == Decimal("1.00")
        assert totals[0]["my_share"] == Decimal("1.00")

    def test_whole_unit_currency(self):
        items, totals = BalanceService._category_bills(
            [self.row(1, "10.00", "5.00", rate="110.55")], "JPY"
        )
        assert items[0]["amount"] == Decimal("1106")
        assert totals[0]["total"] == Decimal("1106")
