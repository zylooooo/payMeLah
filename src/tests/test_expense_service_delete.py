"""
Tests for expense deletion behavior:
- Settled expenses CAN be deleted (auth-only check for delete).
- Settled expenses still CANNOT be edited.
- Deletion cascades to participants so live balance computation stays correct.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import inspect as sa_inspect

from models import Expense, GroupMemberRole
from services.expense_service import ExpenseService
from services.group_service import GroupService
from shared import (
    ExpenseNotEditableException,
    ExpenseNotFoundException,
    UnauthorizedActionException,
)


def _make_result(scalar_value):
    """Build a mock query result whose scalar_one_or_none() returns scalar_value."""
    result = MagicMock()
    result.scalar_one_or_none.return_value = scalar_value
    return result


@pytest.fixture(autouse=True)
def lock_group():
    with patch.object(
        GroupService,
        "lock_group",
        AsyncMock(return_value=MagicMock(default_currency="SGD", is_archived=False)),
    ) as mock:
        yield mock


def _role(role=GroupMemberRole.MEMBER):
    """The requester's membership lookup; None = not a member."""
    return _make_result(role)


def _scalars_first(value):
    result = MagicMock()
    result.scalars.return_value.first.return_value = value
    return result


def _group_result(archived=False):
    group = MagicMock()
    group.to_dict.return_value = {"id": 12, "is_archived": archived}
    return _make_result(group)


def _make_expense(expense_id=1, created_by=42, payer_id=42):
    expense = MagicMock()
    expense.id = expense_id
    expense.created_by = created_by
    expense.payer_id = payer_id
    return expense


class TestDeleteSettledExpense:
    """Delete must only require authorization (creator/payer), not settlement state."""

    @pytest.mark.asyncio
    async def test_delete_succeeds_when_participant_settled(self):
        """Deleting an expense with settled non-payer participants must succeed."""
        expense = _make_expense()
        settled_participant = MagicMock()  # a settled non-payer participant exists

        db = AsyncMock()
        # Expense + role, unlocked then locked. No settled check: delete must not be
        # blocked by it.
        db.execute.side_effect = [_make_result(expense), _role()] * 2
        db.scalar.return_value = settled_participant

        result = await ExpenseService.delete_expense(db, expense_id=1, requesting_user_id=42)

        assert result is True
        db.delete.assert_awaited_once_with(expense)
        db.commit.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_delete_still_requires_authorization(self):
        """A user who is neither creator nor payer cannot delete."""
        expense = _make_expense(created_by=42, payer_id=42)

        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),
        ]

        with pytest.raises(UnauthorizedActionException):
            await ExpenseService.delete_expense(db, expense_id=1, requesting_user_id=999)

        db.delete.assert_not_awaited()


class TestCanDeleteExpense:
    """Handler-facing check used to show the Delete button / gate confirmation."""

    @pytest.mark.asyncio
    async def test_can_delete_true_for_creator_even_when_settled(self):
        expense = _make_expense()
        db = AsyncMock()
        db.execute.side_effect = [_make_result(expense), _role()]

        can_delete, reason = await ExpenseService.can_delete_expense(
            db, expense_id=1, requesting_user_id=42
        )

        assert can_delete is True
        assert reason == ""

    @pytest.mark.asyncio
    async def test_can_delete_false_for_unrelated_user(self):
        expense = _make_expense(created_by=42, payer_id=42)
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),
        ]

        can_delete, reason = await ExpenseService.can_delete_expense(
            db, expense_id=1, requesting_user_id=999
        )

        assert can_delete is False
        assert reason != ""


class TestEditStillBlockedWhenSettled:
    """Regression: editing a settled expense remains blocked."""

    @pytest.mark.asyncio
    async def test_update_blocked_when_participant_settled(self):
        expense = _make_expense()
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),  # unlocked pre-check
            _make_result(expense),
            _role(),
            _group_result(),
            _scalars_first(MagicMock()),  # settled non-payer participant
        ]

        with pytest.raises(ExpenseNotEditableException, match="settled"):
            await ExpenseService.update_expense(
                db, expense_id=1, update_data={"description": "x"}, requesting_user_id=42
            )

    @pytest.mark.asyncio
    async def test_can_modify_false_when_participant_settled(self):
        expense = _make_expense()
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),
            _group_result(),
            _scalars_first(MagicMock()),
        ]

        can_modify, reason = await ExpenseService.can_modify_expense(
            db, expense_id=1, requesting_user_id=42
        )

        assert can_modify is False
        assert "settled" in reason.lower()


def _ids_result(ids):
    result = MagicMock()
    result.scalars.return_value.all.return_value = ids
    return result


class TestEditBlockedWhenSomeoneLeft:
    """Editing would re-split an ex-member's share, so the server refuses it."""

    def _db(self, participant_ids, member_ids, payer_id=42, pre_check=False):
        db = AsyncMock()
        expense = _make_expense(payer_id=payer_id)
        db.execute.side_effect = [
            *([_make_result(expense), _role()] if pre_check else []),  # update_expense only
            _make_result(expense),
            _role(),
            _group_result(),
            _scalars_first(None),  # nobody settled
            _ids_result(participant_ids),
            _ids_result(member_ids),
        ]
        return db

    @pytest.mark.asyncio
    async def test_blocked_when_participant_left(self):
        db = self._db(participant_ids=[42, 99], member_ids=[42])
        can_modify, reason = await ExpenseService.can_modify_expense(db, 1, 42)
        assert can_modify is False
        assert "left the group" in reason

    @pytest.mark.asyncio
    async def test_blocked_when_payer_left(self):
        db = self._db(participant_ids=[42], member_ids=[42], payer_id=77, pre_check=True)
        with pytest.raises(ExpenseNotEditableException, match="left the group"):
            await ExpenseService.update_expense(db, 1, {"description": "x"}, 42)

    @pytest.mark.asyncio
    async def test_allowed_when_everyone_still_member(self):
        db = self._db(participant_ids=[42, 99], member_ids=[42, 99, 100])
        assert await ExpenseService.can_modify_expense(db, 1, 42) == (True, "")


class TestArchivedGroup:
    """Archived groups accept no new or edited expenses."""

    @pytest.mark.asyncio
    async def test_update_blocked_when_group_archived(self):
        db = AsyncMock()
        expense = _make_expense()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),
            _make_result(expense),
            _role(),
            _group_result(archived=True),
        ]

        with pytest.raises(ExpenseNotEditableException, match="archived"):
            await ExpenseService.update_expense(
                db, expense_id=1, update_data={"description": "x"}, requesting_user_id=42
            )

    @pytest.mark.asyncio
    async def test_create_blocked_when_group_archived(self, lock_group):
        lock_group.return_value.is_archived = True  # archived after the unlocked read
        group = {"default_currency": "SGD", "is_archived": False}
        data = {"group_id": 12, "created_by": 42, "currency": "SGD"}

        with (
            patch.object(GroupService, "get_group_by_id", AsyncMock(return_value=group)),
            patch.object(GroupService, "is_member", AsyncMock(return_value=True)),
            pytest.raises(ExpenseNotEditableException, match="archived"),
        ):
            await ExpenseService.create_expense(AsyncMock(), data)


class TestHasRelatedSettlements:
    """
    has_related_settlements powers the delete-confirmation warning: True when a
    non-payer participant is marked settled OR a payment from any non-payer
    participant to the payer exists in the expense's group (i.e. the debt may
    already have been paid via /settleup, which never sets is_settled).
    """

    def _expense(self):
        expense = _make_expense(payer_id=42)
        expense.group_id = 7
        return expense

    def _participants_result(self, rows):
        """rows: list of (user_id, is_settled) tuples."""
        result = MagicMock()
        result.all.return_value = rows
        return result

    @pytest.mark.asyncio
    async def test_true_when_non_payer_participant_settled(self):
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(self._expense()),
            self._participants_result([(99, True)]),
        ]
        assert await ExpenseService.has_related_settlements(db, expense_id=1) is True

    @pytest.mark.asyncio
    async def test_true_when_payment_from_participant_to_payer_exists(self):
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(self._expense()),
            self._participants_result([(99, False)]),
            _make_result(MagicMock()),  # a matching Payment row exists
        ]
        assert await ExpenseService.has_related_settlements(db, expense_id=1) is True

    @pytest.mark.asyncio
    async def test_false_when_no_settlement_and_no_payments(self):
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(self._expense()),
            self._participants_result([(99, False)]),
            _make_result(None),  # no matching Payment row
        ]
        assert await ExpenseService.has_related_settlements(db, expense_id=1) is False

    @pytest.mark.asyncio
    async def test_false_when_payer_is_only_participant(self):
        """No non-payer participants → nothing can be owed, no payment query needed."""
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(self._expense()),
            self._participants_result([]),
        ]
        assert await ExpenseService.has_related_settlements(db, expense_id=1) is False

    @pytest.mark.asyncio
    async def test_raises_when_expense_missing(self):
        db = AsyncMock()
        db.execute.side_effect = [_make_result(None)]
        with pytest.raises(ExpenseNotFoundException):
            await ExpenseService.has_related_settlements(db, expense_id=1)


class TestDeleteCascadesToParticipants:
    """
    Regression: balances are computed live from ExpenseParticipant rows, so
    deleting an expense must cascade-delete its participants for balances to
    update. Locks in the ORM cascade configuration that guarantees this.
    """

    def test_participants_relationship_has_delete_orphan_cascade(self):
        rel = sa_inspect(Expense).relationships["participants"]
        assert rel.cascade.delete
        assert rel.cascade.delete_orphan


class TestWhoMayChange:
    """Creator, payer, owner or admin, and only while still a member."""

    @staticmethod
    def _db(role):
        db = AsyncMock()
        db.execute.side_effect = [_make_result(_make_expense()), _role(role)] * 2
        return db

    @pytest.mark.asyncio
    @pytest.mark.parametrize("role", [GroupMemberRole.OWNER, GroupMemberRole.ADMIN])
    async def test_owner_and_admin_can_edit_and_delete_others_expense(self, role):
        assert await ExpenseService.delete_expense(self._db(role), 1, 999) is True
        assert await ExpenseService._assert_authorized(self._db(role), 1, 999)

    @pytest.mark.asyncio
    async def test_plain_member_cannot(self, lock_group):
        db = self._db(GroupMemberRole.MEMBER)
        with pytest.raises(UnauthorizedActionException, match="group admin"):
            await ExpenseService.delete_expense(db, 1, 999)
        db.delete.assert_not_awaited()
        lock_group.assert_not_awaited()  # a stranger never takes a lock

    @pytest.mark.asyncio
    async def test_ex_member_creator_cannot_delete(self):
        db = self._db(None)
        with pytest.raises(UnauthorizedActionException, match="group admin"):
            await ExpenseService.delete_expense(db, 1, 42)
        db.delete.assert_not_awaited()
        assert (await ExpenseService.can_delete_expense(self._db(None), 1, 42))[0] is False
        assert (await ExpenseService.can_modify_expense(self._db(None), 1, 42))[0] is False

    @pytest.mark.asyncio
    async def test_removed_while_waiting_for_the_lock(self):
        expense = _make_expense()
        db = AsyncMock()
        db.execute.side_effect = [
            _make_result(expense),
            _role(),
            _make_result(expense),
            _role(None),
        ]
        with pytest.raises(UnauthorizedActionException):
            await ExpenseService.delete_expense(db, 1, 42)
        db.delete.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_expense_gone_after_lock(self):
        db = AsyncMock()
        db.execute.side_effect = [_make_result(_make_expense()), _role(), _make_result(None)]
        with pytest.raises(ExpenseNotFoundException):
            await ExpenseService.delete_expense(db, 1, 42)
        db.delete.assert_not_awaited()
