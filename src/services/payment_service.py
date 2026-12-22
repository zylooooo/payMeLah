import logging
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from models import Group, GroupMember, Payment
from shared import (
    DuplicatePaymentException,
    GroupMemberNotFoundException,
    PaymentNotFoundException,
    PaymentValidationException,
    UnauthorizedActionException,
)
from shared.currency_units import sub_unit_error

from .currency_service import CurrencyService
from .group_service import GroupService

logger = logging.getLogger(__name__)


class PaymentService:
    """Service for recording and managing settlements between group members."""

    @staticmethod
    async def record_payment(
        db: AsyncSession,
        group_id: int,
        from_user_id: int,
        to_user_id: int,
        amount: Decimal,
        currency: str,
        description: Optional[str] = None,
        *,
        recorded_by: int,
    ) -> dict:
        """
        Record a payment from one group member to another.

        recorded_by: the user doing the recording; they must be the payer or the recipient.

        Args:
            db: Database session.
            group_id: The group this payment belongs to.
            from_user_id: The user who is paying.
            to_user_id: The user being paid.
            amount: The payment amount (must be > 0).
            currency: The currency code (e.g. "SGD").
            description: Optional note about the payment.
            recorded_by: The user doing the recording; must be the payer or recipient.

        Returns:
            The created Payment as a dict.

        Raises:
            UnauthorizedActionException: recorded_by is neither payer nor recipient.
            PaymentValidationException: payer == recipient, or amount <= 0.
            DuplicatePaymentException: the same payment was recorded in the last 30 seconds.
            GroupMemberNotFoundException: either user is not in the group.
            GroupNotFoundException: the group does not exist.
        """
        logger.info(
            f"Recording payment: user {from_user_id} pays {to_user_id} "
            f"{currency} {amount} in group {group_id}"
        )

        if recorded_by not in (from_user_id, to_user_id):
            raise UnauthorizedActionException("You can only record a payment you made or received.")

        if from_user_id == to_user_id:
            raise PaymentValidationException("Cannot record a payment to yourself.")

        if amount <= 0:
            raise PaymentValidationException("Payment amount must be greater than zero.")
        if err := sub_unit_error(amount, currency):
            raise PaymentValidationException(err)

        # Warm the rate cache first: no lock may be held during the HTTP call.
        group_currency = await db.scalar(select(Group.default_currency).where(Group.id == group_id))
        if group_currency:
            await CurrencyService.get_rate(currency, group_currency)

        # Exclusive: two identical simultaneous payments queue up here, so the second one
        # sees the first in the duplicate check. Also serialises with a currency change.
        group = await GroupService.lock_group(db, group_id)

        # Deduplication: reject identical payment within the last 30 seconds
        dedup_cutoff = datetime.now(timezone.utc) - timedelta(seconds=30)
        dup_result = await db.execute(
            select(Payment).where(
                and_(
                    Payment.group_id == group_id,
                    Payment.from_user_id == from_user_id,
                    Payment.to_user_id == to_user_id,
                    Payment.amount == amount,
                    Payment.currency == currency,
                    Payment.created_at >= dedup_cutoff,
                )
            )
        )
        if dup_result.scalars().first():
            raise DuplicatePaymentException(
                "An identical payment was just recorded. "
                "Please wait a moment before recording another."
            )

        # Both users must be members of the group
        payer_result = await db.execute(
            select(GroupMember).where(
                and_(GroupMember.group_id == group_id, GroupMember.user_id == from_user_id)
            )
        )
        if not payer_result.scalar_one_or_none():
            raise GroupMemberNotFoundException(
                f"Payer {from_user_id} is not a member of group {group_id}."
            )

        recipient_result = await db.execute(
            select(GroupMember).where(
                and_(GroupMember.group_id == group_id, GroupMember.user_id == to_user_id)
            )
        )
        if not recipient_result.scalar_one_or_none():
            raise GroupMemberNotFoundException(
                f"Recipient {to_user_id} is not a member of group {group_id}."
            )

        # A cache hit unless the currency changed since the unlocked read.
        exchange_rate = await CurrencyService.get_rate(currency, group.default_currency)

        payment = Payment(
            group_id=group_id,
            from_user_id=from_user_id,
            to_user_id=to_user_id,
            amount=amount,
            currency=currency,
            exchange_rate=exchange_rate,
            description=description,
            created_at=datetime.now(timezone.utc),
        )
        db.add(payment)
        await db.commit()
        await db.refresh(payment)

        logger.info(f"Payment {payment.id} recorded successfully")
        return payment.to_dict()

    @staticmethod
    async def get_payments_in_group(db: AsyncSession, group_id: int) -> List[dict]:
        """Return all payments in a group, newest first."""
        result = await db.execute(
            select(Payment).where(Payment.group_id == group_id).order_by(Payment.created_at.desc())
        )
        return [p.to_dict() for p in result.scalars().all()]

    @staticmethod
    def can_delete(from_user_id: Optional[int], to_user_id: Optional[int], user_id: int) -> bool:
        """Either side of a payment can undo it; whoever recorded it is always one of them."""
        return user_id in (from_user_id, to_user_id)

    @staticmethod
    async def delete_payment(db: AsyncSession, payment_id: int, requesting_user_id: int) -> bool:
        """
        Delete a recorded payment (undo). The payer or the recipient may delete it.

        Raises:
            PaymentNotFoundException: If payment not found.
            UnauthorizedActionException: If requester is neither payer nor recipient.
        """
        result = await db.execute(select(Payment).where(Payment.id == payment_id))
        payment = result.scalar_one_or_none()

        if not payment:
            raise PaymentNotFoundException(f"Payment {payment_id} not found.")

        if not PaymentService.can_delete(
            payment.from_user_id, payment.to_user_id, requesting_user_id
        ):
            raise UnauthorizedActionException(
                "Only the payer or the recipient can delete this payment."
            )

        await db.delete(payment)
        await db.commit()

        logger.info(f"Payment {payment_id} deleted by user {requesting_user_id}")
        return True

    @staticmethod
    def _with_people(payment: Payment) -> dict:
        """to_dict() plus payer/recipient User dicts and the group name (relationships must be loaded)."""
        data = payment.to_dict()
        data["from_user"] = payment.from_user.to_dict() if payment.from_user else None
        data["to_user"] = payment.to_user.to_dict() if payment.to_user else None
        data["group_name"] = payment.group.name if payment.group else None
        return data

    @staticmethod
    async def get_payment(db: AsyncSession, payment_id: int) -> Optional[dict]:
        """One payment with its people and group name, or None."""
        result = await db.execute(
            select(Payment)
            .options(
                joinedload(Payment.from_user),
                joinedload(Payment.to_user),
                joinedload(Payment.group),
            )
            .where(Payment.id == payment_id)
        )
        payment = result.scalar_one_or_none()
        return PaymentService._with_people(payment) if payment else None

    @staticmethod
    async def list_payments(
        db: AsyncSession,
        *,
        limit: int,
        offset: int = 0,
        group_id: Optional[int] = None,
        member_id: Optional[int] = None,
        before: Optional[datetime] = None,
    ) -> List[dict]:
        """
        Newest payments with people and group name. group_id: one group's feed.
        member_id: payments that user paid or received, in groups they still belong to
        (Home activity, mirroring expense activity). before: only older than this (activity cursor).
        """
        query = (
            select(Payment)
            .options(
                joinedload(Payment.from_user),
                joinedload(Payment.to_user),
                joinedload(Payment.group),
            )
            .order_by(Payment.created_at.desc(), Payment.id.desc())
            .limit(limit)
            .offset(offset)
        )
        if group_id is not None:
            query = query.where(Payment.group_id == group_id)
        if before is not None:
            query = query.where(Payment.created_at < before)
        if member_id is not None:
            query = query.where(
                Payment.group_id.in_(
                    select(GroupMember.group_id).where(GroupMember.user_id == member_id)
                ),
                or_(Payment.from_user_id == member_id, Payment.to_user_id == member_id),
            )
        result = await db.execute(query)
        return [PaymentService._with_people(p) for p in result.scalars().all()]

    @staticmethod
    async def count_payments(db: AsyncSession, group_id: int) -> int:
        result = await db.execute(
            select(func.count()).select_from(Payment).where(Payment.group_id == group_id)
        )
        return result.scalar_one()
