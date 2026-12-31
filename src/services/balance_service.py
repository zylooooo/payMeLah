import logging
from collections import defaultdict
from decimal import Decimal
from typing import Dict, List, Tuple

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Expense, ExpenseCategory, ExpenseParticipant, Payment, User
from shared import GroupNotFoundException, UnauthorizedActionException
from shared.currency_units import money_unit

from .group_service import GroupService

logger = logging.getLogger(__name__)


class BalanceService:
    """
    Service for calculating and managing balances between users in groups.
    Handles balance calculations considering expenses and payments.
    """

    @staticmethod
    def effective_simplify(group: dict, user: dict) -> bool:
        """
        Whether balances should be simplified for this viewer: the group default wins
        when it is on; otherwise the user's own preference applies.
        """
        return bool(group.get("simplify_debts", True) or user.get("simplify_debts", True))

    @staticmethod
    async def get_group_balances(
        db: AsyncSession, group_id: int, requesting_user_id: int, simplify: bool = True
    ) -> Dict[str, any]:
        """
        Calculate all balances within a group.

        Args:
            db: Database session.
            group_id: The group ID.
            requesting_user_id: Must be a member of the group.
            simplify: If True, apply min-transactions simplification to debts.

        Returns:
            Dict with keys: group, members, debts, simplified_count, currency, conversion_warnings (always empty; kept for API shape),
            total_spend, per_currency_totals, requesting_user_stats.
            members: sorted list of {user_id, username, first_name, last_name, balance}.
            debts: list of {from_user_id, to_user_id, amount} — simplified or raw.
            requesting_user_stats: {total_paid, total_share, net_balance} for the requesting user.

        Raises:
            GroupNotFoundException, UnauthorizedActionException.
        """
        logger.info(f"Calculating group balances for group {group_id} (simplify={simplify})")

        group = await GroupService.get_group_by_id(db, group_id)
        if not group:
            raise GroupNotFoundException(f"Group {group_id} not found")

        if not await GroupService.is_member(db, group_id, requesting_user_id):
            raise UnauthorizedActionException(
                f"User {requesting_user_id} is not a member of group {group_id}"
            )

        members = await GroupService.get_group_members_with_details(db, group_id)
        member_ids = [m["user_id"] for m in members]
        group_currency = group["default_currency"]

        # Calculate raw net debts (expense debts minus payments already made).
        # Amounts are converted to the group's default currency using each row's stored
        # exchange_rate (no live lookups) before summing.
        expense_debts, expense_warnings = await BalanceService._calculate_expense_debts(
            db, group_id, member_ids, group_currency
        )
        payment_credits, payment_warnings = await BalanceService._calculate_payment_credits(
            db, group_id, member_ids, group_currency
        )
        tolerance = Decimal(str(group.get("settle_tolerance", GroupService.BASE_SETTLE_TOLERANCE)))
        net_debts = BalanceService._combine_debts_and_payments(
            expense_debts, payment_credits, tolerance, money_unit(group_currency)
        )
        conversion_warnings = expense_warnings + payment_warnings

        # Produce the debt list — simplified or raw
        if simplify:
            debts_list = BalanceService._simplify_debts(net_debts, member_ids)
        else:
            debts_list = [
                {"from_user_id": from_id, "to_user_id": to_id, "amount": amount}
                for (from_id, to_id), amount in net_debts.items()
                if amount > 0
            ]

        # Figma 12: "Simplifying would cut this to N payments." (cheap: net_debts is already built)
        simplified_count = (
            len(debts_list)
            if simplify
            else len(BalanceService._simplify_debts(net_debts, member_ids))
        )

        # Net balance per member (positive = owed money, negative = owes money)
        member_balances = BalanceService._calculate_member_balances(net_debts, member_ids)

        members_with_balances = []
        for member in members:
            uid = member["user_id"]
            members_with_balances.append(
                {
                    "user_id": uid,
                    "username": member.get("username"),
                    "first_name": member.get("first_name"),
                    "last_name": member.get("last_name"),
                    "balance": member_balances.get(uid, Decimal("0")),
                }
            )
        members_with_balances.sort(key=lambda x: x["balance"], reverse=True)

        (
            total_spend,
            per_currency_totals,
            group_per_category,
            spend_warnings,
        ) = await BalanceService._get_expense_currency_data(db, group_id, group_currency)
        conversion_warnings = list(dict.fromkeys(conversion_warnings + spend_warnings))

        (
            user_paid,
            user_share,
            my_per_category,
            user_spend_warnings,
        ) = await BalanceService._calculate_user_spend_stats(
            db, group_id, requesting_user_id, group_currency
        )
        requesting_user_stats = {
            "total_paid": user_paid,
            "total_share": user_share,
            "net_balance": member_balances.get(requesting_user_id, Decimal("0")),
            "payments_sent": sum(
                (v for (f, _t), v in payment_credits.items() if f == requesting_user_id),
                Decimal("0"),
            ).quantize(Decimal("0.01")),
            "payments_received": sum(
                (v for (_f, t), v in payment_credits.items() if t == requesting_user_id),
                Decimal("0"),
            ).quantize(Decimal("0.01")),
        }
        conversion_warnings = list(dict.fromkeys(conversion_warnings + user_spend_warnings))

        cent = Decimal("0.01")
        categories = [
            {
                "category": c,
                "total": group_per_category.get(c, Decimal("0")).quantize(cent),
                "my_share": my_per_category.get(c, Decimal("0")).quantize(cent),
            }
            for c in {*group_per_category, *my_per_category}
        ]
        categories = [c for c in categories if c["total"] or c["my_share"]]
        categories.sort(key=lambda c: (-c["total"], -c["my_share"], c["category"]))

        logger.info(f"Calculated balances for group {group_id}: {len(debts_list)} debt(s)")
        return {
            "group": group,
            "members": members_with_balances,
            "debts": debts_list,
            "simplified_count": simplified_count,
            "currency": group_currency,
            "conversion_warnings": conversion_warnings,
            "total_spend": total_spend,
            "per_currency_totals": per_currency_totals,
            "requesting_user_stats": requesting_user_stats,
            "categories": categories,
        }

    @staticmethod
    def _bucket_category(raw: str | None) -> str:
        """A valid ExpenseCategory value, else "other" (None or legacy free text)."""
        try:
            return ExpenseCategory(raw).value
        except ValueError:
            return ExpenseCategory.OTHER.value

    @staticmethod
    async def get_pair_breakdown(
        db: AsyncSession, group_id: int, viewer_id: int, other_id: int
    ) -> Dict[str, any]:
        """Bills and payments between the viewer and one other user (any membership state).

        Amounts are signed: + means the other person owes the viewer more.
        """
        group = await GroupService.get_group_by_id(db, group_id)
        if not group:
            raise GroupNotFoundException(f"Group {group_id} not found")
        pair = {viewer_id, other_id}

        expense_rows = (
            await db.execute(
                select(
                    Expense.id,
                    Expense.payer_id,
                    Expense.description,
                    Expense.category,
                    Expense.expense_date,
                    Expense.exchange_rate,
                    ExpenseParticipant.share_amount,
                )
                .join(ExpenseParticipant, ExpenseParticipant.expense_id == Expense.id)
                .where(
                    Expense.group_id == group_id,
                    Expense.payer_id.in_(pair),
                    ExpenseParticipant.user_id.in_(pair),
                    ExpenseParticipant.user_id != Expense.payer_id,
                )
            )
        ).all()
        payment_rows = (
            await db.execute(
                select(
                    Payment.id,
                    Payment.from_user_id,
                    Payment.to_user_id,
                    Payment.description,
                    Payment.payment_date,
                    Payment.amount,
                    Payment.exchange_rate,
                ).where(
                    Payment.group_id == group_id,
                    Payment.from_user_id.in_(pair),
                    Payment.to_user_id.in_(pair),
                    Payment.from_user_id != Payment.to_user_id,
                )
            )
        ).all()
        tolerance = Decimal(str(group.get("settle_tolerance", GroupService.BASE_SETTLE_TOLERANCE)))
        items, total = BalanceService._pair_items(
            expense_rows,
            payment_rows,
            viewer_id,
            unit=money_unit(group["default_currency"]),
            tolerance=tolerance,
        )
        return {"currency": group["default_currency"], "total": total, "items": items}

    @staticmethod
    def _pair_items(
        expense_rows,
        payment_rows,
        viewer_id: int,
        unit: Decimal = Decimal("0.01"),
        tolerance: Decimal = Decimal("0.005"),
    ) -> Tuple[List[dict], Decimal]:
        """Signed, rate-converted items (newest first) and the pair's net total.

        Items are rounded to `unit`; the total is the unrounded sum rounded once, with the same
        tolerance rule as _combine_debts_and_payments, so it matches the All-debts amount.
        Items may therefore not add up exactly to the total.

        expense row: (id, payer_id, description, category, date, rate, share_amount)
            where share_amount belongs to the pair's other party than the payer.
        payment row: (id, from_user_id, to_user_id, description, date, amount, rate)
        """
        items = []
        raw_total = Decimal("0")
        for id_, payer_id, desc, category, day, rate, share in expense_rows:
            amount = Decimal(str(share)) * Decimal(str(rate))
            signed = amount if payer_id == viewer_id else -amount
            raw_total += signed
            items.append(
                {
                    "kind": "expense",
                    "id": id_,
                    "description": desc,
                    "category": BalanceService._bucket_category(category),
                    "date": day,
                    "amount": signed.quantize(unit),
                }
            )
        for id_, from_id, _to_id, desc, day, amount, rate in payment_rows:
            value = Decimal(str(amount)) * Decimal(str(rate))
            signed = value if from_id == viewer_id else -value
            raw_total += signed
            items.append(
                {
                    "kind": "payment",
                    "id": id_,
                    "description": desc,
                    "category": None,
                    "date": day,
                    "amount": signed.quantize(unit),
                }
            )
        items.sort(key=lambda i: (i["date"], i["id"]), reverse=True)
        tolerance = max(tolerance, unit / 2)
        total = Decimal("0") if abs(raw_total) <= tolerance else raw_total
        return items, total.quantize(unit)

    @staticmethod
    async def get_category_bills(db: AsyncSession, group_id: int, viewer_id: int) -> Dict[str, any]:
        """Every bill in the group, in the group's currency, for the category chart's breakdown."""
        group = await GroupService.get_group_by_id(db, group_id)
        if not group:
            raise GroupNotFoundException(f"Group {group_id} not found")
        rows = (
            await db.execute(
                select(
                    Expense.id,
                    Expense.description,
                    Expense.category,
                    Expense.expense_date,
                    Expense.amount,
                    Expense.currency,
                    Expense.exchange_rate,
                    ExpenseParticipant.share_amount,
                    User.id,
                    User.username,
                    User.first_name,
                    User.last_name,
                )
                .outerjoin(
                    ExpenseParticipant,
                    and_(
                        ExpenseParticipant.expense_id == Expense.id,
                        ExpenseParticipant.user_id == viewer_id,
                    ),
                )
                .outerjoin(User, User.id == Expense.payer_id)
                .where(Expense.group_id == group_id)
                .order_by(Expense.expense_date.desc(), Expense.id.desc())
            )
        ).all()
        currency = group["default_currency"]
        items, categories = BalanceService._category_bills(rows, currency)
        return {"currency": currency, "items": items, "categories": categories}

    @staticmethod
    def _category_bills(rows, currency: str) -> Tuple[List[dict], List[dict]]:
        """Bills converted to `currency`, and each category's totals.

        Totals are the unrounded sums rounded once, like the chart's, so the rounded bills may
        not add up exactly to them.

        row: (id, description, category, date, amount, currency, rate, viewer's share or None,
              payer id, username, first_name, last_name)
        """
        unit = money_unit(currency)
        items = []
        totals: Dict[str, List[Decimal]] = defaultdict(lambda: [Decimal("0"), Decimal("0")])
        for id_, desc, raw, day, amount, own, rate, share, uid, username, first, last in rows:
            category = BalanceService._bucket_category(raw)
            rate = Decimal(str(rate))
            total = Decimal(str(amount)) * rate
            mine = Decimal(str(share or 0)) * rate
            totals[category][0] += total
            totals[category][1] += mine
            payer = {"id": uid, "username": username, "first_name": first, "last_name": last}
            items.append(
                {
                    "id": id_,
                    "description": desc,
                    "category": category,
                    "date": day,
                    "payer": None if uid is None else payer,
                    "amount": total.quantize(unit),
                    "my_share": mine.quantize(unit),
                    "original": None if own == currency else {"currency": own, "amount": amount},
                }
            )
        categories = [
            {"category": c, "total": t.quantize(unit), "my_share": m.quantize(unit)}
            for c, (t, m) in totals.items()
        ]
        return items, categories

    @staticmethod
    async def get_user_balance_in_group(
        db: AsyncSession, group_id: int, user_id: int, simplify: bool = True
    ) -> Dict[str, any]:
        """
        Get a specific user's balance details in a group.

        Args:
            db: Database session.
            group_id: The group ID.
            user_id: The user ID.
            simplify: Whether to apply debt simplification.

        Returns:
            Dict with keys: group, net_balance, owes_to, owed_by, currency.

        Raises:
            GroupNotFoundException, UnauthorizedActionException.
        """
        logger.info(f"Getting balance for user {user_id} in group {group_id} (simplify={simplify})")

        group_balances = await BalanceService.get_group_balances(
            db, group_id, user_id, simplify=simplify
        )

        user_balance = next((m for m in group_balances["members"] if m["user_id"] == user_id), None)
        members_lookup = {m["user_id"]: m for m in group_balances["members"]}

        owes_to = []
        owed_by = []
        for debt in group_balances["debts"]:
            if debt["from_user_id"] == user_id:
                to_user = members_lookup.get(debt["to_user_id"], {})
                owes_to.append(
                    {
                        "user_id": debt["to_user_id"],
                        "username": to_user.get("username"),
                        "first_name": to_user.get("first_name"),
                        "last_name": to_user.get("last_name"),
                        "amount": debt["amount"],
                    }
                )
            elif debt["to_user_id"] == user_id:
                from_user = members_lookup.get(debt["from_user_id"], {})
                owed_by.append(
                    {
                        "user_id": debt["from_user_id"],
                        "username": from_user.get("username"),
                        "first_name": from_user.get("first_name"),
                        "last_name": from_user.get("last_name"),
                        "amount": debt["amount"],
                    }
                )

        stats = group_balances.get("requesting_user_stats") or {}
        total_paid = stats.get("total_paid", Decimal("0"))
        total_share = stats.get("total_share", Decimal("0"))

        return {
            "group": group_balances["group"],
            "net_balance": user_balance["balance"] if user_balance else Decimal("0"),
            "owes_to": owes_to,
            "owed_by": owed_by,
            "currency": group_balances["currency"],
            "conversion_warnings": group_balances.get("conversion_warnings", []),
            "total_paid": total_paid,
            "total_share": total_share,
            "total_spend": group_balances.get("total_spend", Decimal("0")),
        }

    @staticmethod
    def _simplify_debts(
        net_debts: Dict[Tuple[int, int], Decimal], member_ids: List[int]
    ) -> List[Dict]:
        """
        Reduce the number of transactions needed to settle all debts using
        the greedy min-transactions algorithm.

        Algorithm:
        1. Compute net balance per person from the raw debt pairs.
        2. Repeatedly match the biggest debtor with the biggest creditor.
        3. Transfer min(|debtor_balance|, creditor_balance) between them.
        4. Continue until all balances reach zero.

        This produces the minimum number of transactions to clear all debts.

        Args:
            net_debts: Consolidated pairwise debts {(from_id, to_id): amount}.
            member_ids: All member IDs in the group.

        Returns:
            List of {from_user_id, to_user_id, amount} dicts.
        """
        # Build net balance per person (positive = owed, negative = owes)
        balances: Dict[int, Decimal] = defaultdict(Decimal)
        for (from_user, to_user), amount in net_debts.items():
            balances[from_user] -= amount
            balances[to_user] += amount

        # Work only with non-zero balances (threshold to handle floating-point noise)
        EPSILON = Decimal("0.005")
        non_zero = {uid: bal for uid, bal in balances.items() if abs(bal) > EPSILON}

        simplified = []
        while len(non_zero) >= 2:
            debtor = min(non_zero, key=lambda x: non_zero[x])  # most negative
            creditor = max(non_zero, key=lambda x: non_zero[x])  # most positive

            # Both sides must be non-trivially non-zero
            if non_zero[creditor] <= EPSILON or abs(non_zero[debtor]) <= EPSILON:
                break

            transfer = min(abs(non_zero[debtor]), non_zero[creditor])
            transfer = transfer.quantize(Decimal("0.01"))

            if transfer > 0:
                simplified.append(
                    {"from_user_id": debtor, "to_user_id": creditor, "amount": transfer}
                )

            non_zero[debtor] += transfer
            non_zero[creditor] -= transfer

            # Remove settled balances
            non_zero = {uid: bal for uid, bal in non_zero.items() if abs(bal) > EPSILON}

        return simplified

    @staticmethod
    async def _get_expense_currency_data(
        db: AsyncSession,
        group_id: int,
        group_currency: str,
    ) -> Tuple[Decimal, dict, Dict[str, Decimal], List[str]]:
        """
        Single-query computation of total group spend (converted to group_currency via each expense's stored exchange_rate),
        per-original-currency expense totals, and per-category totals in group_currency.

        Returns:
            Tuple of (total_spend, per_currency_totals, per_category_totals, warning strings; always empty, kept for API shape).
        """
        total = Decimal("0")
        per_currency: dict = {}
        per_category: Dict[str, Decimal] = defaultdict(Decimal)

        result = await db.execute(
            select(Expense.amount, Expense.currency, Expense.exchange_rate, Expense.category).where(
                Expense.group_id == group_id
            )
        )
        for amount, currency, rate, category in result.all():
            amount = Decimal(str(amount))
            converted = amount * Decimal(str(rate))
            per_currency[currency] = per_currency.get(currency, Decimal("0")) + amount
            per_category[BalanceService._bucket_category(category)] += converted
            total += converted

        return (
            total.quantize(Decimal("0.01")),
            per_currency,
            {c: v.quantize(Decimal("0.01")) for c, v in per_category.items()},
            [],
        )

    @staticmethod
    async def _calculate_user_spend_stats(
        db: AsyncSession,
        group_id: int,
        user_id: int,
        group_currency: str,
    ) -> Tuple[Decimal, Decimal, Dict[str, Decimal], List[str]]:
        """
        Calculate how much a user has paid out-of-pocket and what their total
        share across all group expenses is (regardless of settlement status).

        Returns:
            Tuple of (total_paid, total_share, share per category, warnings).
        """
        total_paid = Decimal("0")
        total_share = Decimal("0")
        my_per_category: Dict[str, Decimal] = defaultdict(Decimal)

        paid_result = await db.execute(
            select(Expense.amount, Expense.exchange_rate).where(
                and_(Expense.group_id == group_id, Expense.payer_id == user_id)
            )
        )
        for amount, rate in paid_result.all():
            total_paid += Decimal(str(amount)) * Decimal(str(rate))

        # Sum of the user's share across all participations
        share_result = await db.execute(
            select(ExpenseParticipant.share_amount, Expense.exchange_rate, Expense.category)
            .join(Expense, ExpenseParticipant.expense_id == Expense.id)
            .where(and_(Expense.group_id == group_id, ExpenseParticipant.user_id == user_id))
        )
        for share_amount, rate, category in share_result.all():
            converted = Decimal(str(share_amount)) * Decimal(str(rate))
            total_share += converted
            my_per_category[BalanceService._bucket_category(category)] += converted

        cent = Decimal("0.01")
        return (
            total_paid.quantize(cent),
            total_share.quantize(cent),
            {c: v.quantize(cent) for c, v in my_per_category.items()},
            [],
        )

    @staticmethod
    async def _calculate_expense_debts(
        db: AsyncSession,
        group_id: int,
        member_ids: List[int],
        group_currency: str,
    ) -> Tuple[Dict[Tuple[int, int], Decimal], List[str]]:
        """
        Calculate debts from unsettled expense participations.
        Each share is multiplied by the rate stored on its expense (no network).

        Returns:
            Tuple of (debts dict, list of warning strings, always empty; kept for API shape).
            debts: {(debtor_id, creditor_id): amount} in group_currency.
        """
        debts: Dict[Tuple[int, int], Decimal] = defaultdict(Decimal)

        result = await db.execute(
            select(
                ExpenseParticipant.user_id,
                Expense.payer_id,
                ExpenseParticipant.share_amount,
                Expense.exchange_rate,
            )
            .join(Expense, ExpenseParticipant.expense_id == Expense.id)
            .where(
                and_(Expense.group_id == group_id, ExpenseParticipant.user_id != Expense.payer_id)
            )
        )
        for user_id, payer_id, share_amount, rate in result.all():
            debts[(user_id, payer_id)] += Decimal(str(share_amount)) * Decimal(str(rate))

        return debts, []

    @staticmethod
    async def _calculate_payment_credits(
        db: AsyncSession,
        group_id: int,
        member_ids: List[int],
        group_currency: str,
    ) -> Tuple[Dict[Tuple[int, int], Decimal], List[str]]:
        """
        Calculate credits from recorded payments/settlements.
        Each payment is multiplied by the rate stored on it (no network).

        Returns:
            Tuple of (credits dict, list of warning strings, always empty; kept for API shape).
        """
        credits: Dict[Tuple[int, int], Decimal] = defaultdict(Decimal)

        result = await db.execute(
            select(
                Payment.from_user_id, Payment.to_user_id, Payment.amount, Payment.exchange_rate
            ).where(Payment.group_id == group_id)
        )
        for from_id, to_id, amount, rate in result.all():
            if from_id and to_id:
                credits[(from_id, to_id)] += Decimal(str(amount)) * Decimal(str(rate))

        return credits, []

    @staticmethod
    def _combine_debts_and_payments(
        debts: Dict[Tuple[int, int], Decimal],
        payments: Dict[Tuple[int, int], Decimal],
        tolerance: Decimal = Decimal("0.005"),
        unit: Decimal = Decimal("0.01"),
    ) -> Dict[Tuple[int, int], Decimal]:
        """
        Combine expense debts and payment credits into net pairwise debts.
        Also consolidates bidirectional debts (A owes B and B owes A → one net debt).
        A pair whose net is within `tolerance` (the group's settle_tolerance) is settled.
        Debts are in whole `unit`s of the group currency (cents, or whole yen): within half a unit
        also counts as settled, so paying the amount shown always clears it, never flips it.
        """
        tolerance = max(tolerance, unit / 2)
        net: Dict[Tuple[int, int], Decimal] = defaultdict(Decimal)
        for key, amount in debts.items():
            net[key] += amount
        for key, amount in payments.items():
            net[key] -= amount

        # Consolidate bidirectional debts
        consolidated = {}
        processed = set()
        for (from_user, to_user), amount in net.items():
            if (from_user, to_user) in processed:
                continue
            reverse = net.get((to_user, from_user), Decimal("0"))
            raw = amount - reverse
            net_amount = Decimal("0") if abs(raw) <= tolerance else raw.quantize(unit)
            if net_amount > 0:
                consolidated[(from_user, to_user)] = net_amount
            elif net_amount < 0:
                consolidated[(to_user, from_user)] = abs(net_amount)
            processed.add((from_user, to_user))
            processed.add((to_user, from_user))

        return consolidated

    @staticmethod
    def _calculate_member_balances(
        debts: Dict[Tuple[int, int], Decimal], member_ids: List[int]
    ) -> Dict[int, Decimal]:
        """
        Compute net balance per member.
        Positive = they are owed money. Negative = they owe money.
        """
        balances = {uid: Decimal("0") for uid in member_ids}
        for (from_user, to_user), amount in debts.items():
            if from_user in balances:
                balances[from_user] -= amount
            if to_user in balances:
                balances[to_user] += amount
        return balances
