"""
Unit tests for PaymentService.record_payment and delete_payment.
Tests validation rules and authorization without a real database.
"""

from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, call, patch

import pytest

from services.currency_service import CurrencyService
from services.group_service import GroupService
from services.payment_service import PaymentService
from shared import (
    DuplicatePaymentException,
    ExchangeRateUnavailableException,
    GroupMemberNotFoundException,
    PaymentNotFoundException,
    PaymentValidationException,
    UnauthorizedActionException,
)

PAYER_ID = 1
RECIPIENT_ID = 2
STRANGER_ID = 3
GROUP_ID = 10
CURRENCY = "SGD"


def _make_member_mock(user_id: int) -> MagicMock:
    m = MagicMock()
    m.user_id = user_id
    return m


def _make_payment_mock(
    payment_id: int, from_user_id: int, to_user_id: int = RECIPIENT_ID
) -> MagicMock:
    p = MagicMock()
    p.id = payment_id
    p.from_user_id = from_user_id
    p.to_user_id = to_user_id
    p.to_dict.return_value = {
        "id": payment_id,
        "from_user_id": from_user_id,
        "to_user_id": to_user_id,
    }
    return p


@pytest.fixture(autouse=True)
def lock_group():
    """The locked group row; its currency is CURRENCY unless a test changes it."""
    with patch.object(
        GroupService, "lock_group", AsyncMock(return_value=MagicMock(default_currency=CURRENCY))
    ) as lock:
        yield lock


def _make_db(payer_member=None, recipient_member=None) -> AsyncMock:
    """
    Build a mock DB for record_payment tests.
    Execute call order:
      1. Deduplication check  → no duplicate (returns None)
      2. Payer membership check
      3. Recipient membership check
    """
    db = AsyncMock()

    no_dup_result = MagicMock()
    no_dup_result.scalars.return_value.first.return_value = None  # no duplicate payment

    payer_result = MagicMock()
    payer_result.scalar_one_or_none.return_value = payer_member

    recipient_result = MagicMock()
    recipient_result.scalar_one_or_none.return_value = recipient_member

    db.execute.side_effect = [no_dup_result, payer_result, recipient_result]
    db.scalar = AsyncMock(return_value=CURRENCY)  # group default currency
    db.add = MagicMock()  # Session.add is sync; an AsyncMock here warns "never awaited"
    return db


class TestRecordPayment:
    @pytest.mark.asyncio
    async def test_records_valid_payment(self):
        """Happy path: both users are members, amount is positive."""
        db = _make_db(
            payer_member=_make_member_mock(PAYER_ID),
            recipient_member=_make_member_mock(RECIPIENT_ID),
        )
        # db.refresh is a no-op; Payment.__init__ sets attributes so to_dict() works
        db.refresh = AsyncMock(return_value=None)

        result = await PaymentService.record_payment(
            db, GROUP_ID, PAYER_ID, RECIPIENT_ID, Decimal("50.00"), CURRENCY, recorded_by=PAYER_ID
        )

        db.add.assert_called_once()
        db.commit.assert_awaited_once()
        assert result["from_user_id"] == PAYER_ID

    @pytest.mark.asyncio
    async def test_records_payment_locks_rate(self, lock_group):
        lock_group.return_value.default_currency = "MYR"
        db = _make_db(
            payer_member=_make_member_mock(PAYER_ID),
            recipient_member=_make_member_mock(RECIPIENT_ID),
        )
        db.scalar = AsyncMock(return_value="MYR")
        db.refresh = AsyncMock(return_value=None)
        get_rate = AsyncMock(return_value=Decimal("3.26"))
        with patch.object(CurrencyService, "get_rate", get_rate):
            await PaymentService.record_payment(
                db, GROUP_ID, PAYER_ID, RECIPIENT_ID, Decimal("50.00"), "SGD", recorded_by=PAYER_ID
            )
        # once to warm the cache before the lock, once under it
        assert get_rate.await_args_list == [call("SGD", "MYR")] * 2
        assert db.add.call_args.args[0].exchange_rate == Decimal("3.26")

    @pytest.mark.asyncio
    async def test_rate_unavailable_saves_no_payment(self):
        db = _make_db(
            payer_member=_make_member_mock(PAYER_ID),
            recipient_member=_make_member_mock(RECIPIENT_ID),
        )
        db.scalar = AsyncMock(return_value="MYR")
        get_rate = AsyncMock(side_effect=ExchangeRateUnavailableException("down"))
        with patch.object(CurrencyService, "get_rate", get_rate):
            with pytest.raises(ExchangeRateUnavailableException):
                await PaymentService.record_payment(
                    db,
                    GROUP_ID,
                    PAYER_ID,
                    RECIPIENT_ID,
                    Decimal("50.00"),
                    "SGD",
                    recorded_by=PAYER_ID,
                )
        db.add.assert_not_called()
        db.commit.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_locks_group_after_rate_and_before_duplicate_check(self, lock_group):
        db = _make_db(
            payer_member=_make_member_mock(PAYER_ID),
            recipient_member=_make_member_mock(RECIPIENT_ID),
        )
        order = []
        results = iter(db.execute.side_effect)
        db.execute.side_effect = lambda *_: order.append("query") or next(results)
        lock_group.side_effect = lambda *_: (
            order.append("lock") or MagicMock(default_currency=CURRENCY)
        )
        get_rate = AsyncMock(side_effect=lambda *_: order.append("rate") or Decimal("1"))
        with patch.object(CurrencyService, "get_rate", get_rate):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("50.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )
        assert order[:3] == ["rate", "lock", "query"]
        lock_group.assert_awaited_once_with(db, GROUP_ID)  # exclusive, not share=True

    @pytest.mark.asyncio
    async def test_recorded_by_is_required(self):
        with pytest.raises(TypeError, match="recorded_by"):
            await PaymentService.record_payment(
                AsyncMock(), GROUP_ID, PAYER_ID, RECIPIENT_ID, Decimal("10.00"), CURRENCY
            )

    @pytest.mark.asyncio
    async def test_raises_if_paying_self(self):
        """Cannot record a payment to yourself."""
        db = AsyncMock()
        with pytest.raises(ValueError, match="yourself"):
            await PaymentService.record_payment(
                db, GROUP_ID, PAYER_ID, PAYER_ID, Decimal("10.00"), CURRENCY, recorded_by=PAYER_ID
            )
        db.execute.assert_not_called()

    @pytest.mark.asyncio
    async def test_raises_if_amount_zero(self):
        """Amount must be positive."""
        db = AsyncMock()
        with pytest.raises(ValueError, match="greater than zero"):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("0.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )
        db.execute.assert_not_called()

    @pytest.mark.asyncio
    async def test_raises_if_amount_negative(self):
        db = AsyncMock()
        with pytest.raises(ValueError, match="greater than zero"):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("-5.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )

    @pytest.mark.asyncio
    async def test_raises_if_payer_not_member(self):
        """Payer must be a group member."""
        db = _make_db(payer_member=None, recipient_member=_make_member_mock(RECIPIENT_ID))
        with pytest.raises(GroupMemberNotFoundException, match=str(PAYER_ID)):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("20.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )
        db.commit.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_raises_if_recipient_not_member(self):
        """Recipient must be a group member."""
        db = _make_db(payer_member=_make_member_mock(PAYER_ID), recipient_member=None)
        with pytest.raises(GroupMemberNotFoundException, match=str(RECIPIENT_ID)):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("20.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )
        db.commit.assert_not_awaited()

    async def test_self_payment_is_a_payment_validation_error(self):
        db = AsyncMock()
        with pytest.raises(PaymentValidationException, match="yourself"):
            await PaymentService.record_payment(
                db, GROUP_ID, PAYER_ID, PAYER_ID, Decimal("10.00"), CURRENCY, recorded_by=PAYER_ID
            )

    async def test_duplicate_is_a_duplicate_payment_error(self):
        db = AsyncMock()
        db.scalar.return_value = CURRENCY
        dup = MagicMock()
        dup.scalars.return_value.first.return_value = _make_payment_mock(9, PAYER_ID)
        db.execute.return_value = dup
        with pytest.raises(DuplicatePaymentException, match="identical payment"):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("10.00"),
                CURRENCY,
                recorded_by=PAYER_ID,
            )
        db.commit.assert_not_awaited()

    async def test_third_party_cannot_record(self):
        db = AsyncMock()
        with pytest.raises(UnauthorizedActionException, match="made or received"):
            await PaymentService.record_payment(
                db,
                GROUP_ID,
                PAYER_ID,
                RECIPIENT_ID,
                Decimal("10.00"),
                CURRENCY,
                recorded_by=STRANGER_ID,
            )
        db.execute.assert_not_called()

    async def test_recipient_may_record_what_they_received(self):
        db = _make_db(
            payer_member=_make_member_mock(PAYER_ID),
            recipient_member=_make_member_mock(RECIPIENT_ID),
        )
        result = await PaymentService.record_payment(
            db,
            GROUP_ID,
            PAYER_ID,
            RECIPIENT_ID,
            Decimal("18.20"),
            CURRENCY,
            recorded_by=RECIPIENT_ID,
        )
        assert result["to_user_id"] == RECIPIENT_ID
        db.commit.assert_awaited_once()


class TestDeletePayment:
    def _make_delete_db(self, payment=None) -> AsyncMock:
        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none.return_value = payment
        db.execute.return_value = result
        return db

    async def test_payer_can_delete_own_payment(self):
        payment = _make_payment_mock(1, PAYER_ID)
        db = self._make_delete_db(payment)

        assert (
            await PaymentService.delete_payment(db, payment_id=1, requesting_user_id=PAYER_ID)
            is True
        )
        db.delete.assert_awaited_once_with(payment)
        db.commit.assert_awaited_once()

    async def test_recipient_can_delete(self):
        """'Someone paid me' is recorded by the recipient, so they must be able to undo it."""
        payment = _make_payment_mock(1, PAYER_ID, RECIPIENT_ID)
        db = self._make_delete_db(payment)

        assert (
            await PaymentService.delete_payment(db, payment_id=1, requesting_user_id=RECIPIENT_ID)
            is True
        )
        db.delete.assert_awaited_once_with(payment)

    async def test_third_party_cannot_delete(self):
        payment = _make_payment_mock(1, PAYER_ID, RECIPIENT_ID)
        db = self._make_delete_db(payment)

        with pytest.raises(UnauthorizedActionException, match="payer or the recipient"):
            await PaymentService.delete_payment(db, payment_id=1, requesting_user_id=STRANGER_ID)
        db.delete.assert_not_awaited()

    async def test_raises_if_payment_not_found(self):
        db = self._make_delete_db(payment=None)

        with pytest.raises(PaymentNotFoundException, match="not found"):
            await PaymentService.delete_payment(db, payment_id=999, requesting_user_id=PAYER_ID)
        db.delete.assert_not_awaited()


class TestCanDelete:
    def test_either_party(self):
        assert PaymentService.can_delete(PAYER_ID, RECIPIENT_ID, PAYER_ID) is True
        assert PaymentService.can_delete(PAYER_ID, RECIPIENT_ID, RECIPIENT_ID) is True

    def test_nobody_else(self):
        assert PaymentService.can_delete(PAYER_ID, RECIPIENT_ID, STRANGER_ID) is False


class TestGetPayment:
    def _db(self, payment) -> AsyncMock:
        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none.return_value = payment
        db.execute.return_value = result
        return db

    async def test_returns_payment_with_people_and_group_name(self):
        payment = _make_payment_mock(55, PAYER_ID)
        payment.from_user.to_dict.return_value = {"id": PAYER_ID, "first_name": "Ash"}
        payment.to_user.to_dict.return_value = {"id": RECIPIENT_ID, "first_name": "Mei"}
        payment.group.name = "Bali Trip"

        data = await PaymentService.get_payment(self._db(payment), 55)

        assert data["id"] == 55
        assert data["from_user"] == {"id": PAYER_ID, "first_name": "Ash"}
        assert data["to_user"] == {"id": RECIPIENT_ID, "first_name": "Mei"}
        assert data["group_name"] == "Bali Trip"

    async def test_missing_payment_is_none(self):
        assert await PaymentService.get_payment(self._db(None), 999) is None


class TestListPayments:
    def _db(self, payments) -> AsyncMock:
        db = AsyncMock()
        result = MagicMock()
        result.scalars.return_value.all.return_value = payments
        db.execute.return_value = result
        return db

    def _sql(self, db) -> str:
        return str(db.execute.await_args.args[0].compile(compile_kwargs={"literal_binds": True}))

    async def test_group_feed_is_newest_first_and_paged(self):
        p = _make_payment_mock(55, PAYER_ID)
        p.group.name = "Bali Trip"
        db = self._db([p])

        rows = await PaymentService.list_payments(db, limit=20, offset=40, group_id=GROUP_ID)

        assert [r["id"] for r in rows] == [55]
        assert rows[0]["group_name"] == "Bali Trip"
        sql = self._sql(db)
        assert f"payments.group_id = {GROUP_ID}" in sql
        assert "ORDER BY payments.created_at DESC, payments.id DESC" in sql
        assert "LIMIT 20 OFFSET 40" in sql

    async def test_member_feed_covers_my_groups_and_my_payments_only(self):
        db = self._db([])
        await PaymentService.list_payments(db, limit=20, member_id=PAYER_ID)
        sql = self._sql(db)
        assert "group_members.user_id = 1" in sql
        assert "payments.group_id IN" in sql
        assert f"payments.from_user_id = {PAYER_ID} OR payments.to_user_id = {PAYER_ID}" in sql

    async def test_member_feed_pages_by_before(self):
        db = self._db([])
        when = datetime(2026, 9, 26, 8, tzinfo=timezone.utc)
        await PaymentService.list_payments(db, limit=20, member_id=PAYER_ID, before=when)
        assert "payments.created_at < '2026-09-26 08:00:00+00:00'" in self._sql(db)

    async def test_count_payments(self):
        db = AsyncMock()
        db.execute.return_value = MagicMock(scalar_one=MagicMock(return_value=3))
        assert await PaymentService.count_payments(db, GROUP_ID) == 3
