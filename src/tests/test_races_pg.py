"""Race tests against a real Postgres: locks and unique constraints can't be shown with mocks.

Skipped unless PG_TEST_URL (postgresql+asyncpg://…/pml_ci or /pml_e2e) points at a database
already migrated with `alembic upgrade head`.
"""

# ruff: noqa: B023  (the lambdas run inside the loop iteration that makes them)
import asyncio
import os
import random
import subprocess
import sys
from collections import Counter
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import delete, make_url, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

PG_TEST_URL = os.getenv("PG_TEST_URL")
if not PG_TEST_URL:
    pytest.skip("PG_TEST_URL is not set", allow_module_level=True)
if make_url(PG_TEST_URL).database not in ("pml_e2e", "pml_ci"):
    raise RuntimeError("PG_TEST_URL must name a throwaway database: pml_e2e or pml_ci.")

from models import (  # noqa: E402
    Expense,
    ExpenseParticipant,
    ExpenseSplitType,
    Group,
    GroupMember,
    GroupMemberRole,
    Payment,
    User,
)
from services import CurrencyService, ExpenseService, GroupService, PaymentService  # noqa: E402
from shared import (  # noqa: E402
    DuplicatePaymentException,
    GroupMemberNotFoundException,
    OutstandingBalanceException,
    UnauthorizedActionException,
)

SRC = Path(__file__).resolve().parent.parent
TIMEOUT = 20  # seconds; a hang must fail, not stall CI
# SGD per unit. Powers of two, so cross rates and rescales are exact.
VALUE = {"SGD": Decimal(1), "USD": Decimal(2), "EUR": Decimal(4)}


@pytest.fixture(autouse=True)
def fake_rates(monkeypatch):
    async def fetch(cls, base):
        await asyncio.sleep(0.01)
        return {code: str(VALUE[base] / value) for code, value in VALUE.items()}

    monkeypatch.setattr(CurrencyService, "_fetch_rates", classmethod(fetch))
    CurrencyService.clear_cache()  # also drops asyncio locks tied to the previous test's loop
    yield
    CurrencyService.clear_cache()


@pytest.fixture
async def Session():
    # NullPool: every session is its own connection
    engine = create_async_engine(PG_TEST_URL, poolclass=NullPool)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


@pytest.fixture
async def make_group(Session):
    group_ids, user_ids = [], []

    async def make(size):
        """A new SGD group; returns (group_id, [owner, member, ...])."""
        base = random.randrange(10**12, 10**15)
        users = list(range(base, base + size))
        async with Session() as db:
            db.add_all(User(id=u, first_name="race") for u in users)
            await db.flush()  # groups.created_by has no ORM relationship to order by
            group = Group(name="race", telegram_chat_id=-base, created_by=users[0])
            db.add(group)
            await db.flush()
            db.add_all(
                GroupMember(
                    group_id=group.id,
                    user_id=u,
                    role=GroupMemberRole.OWNER if u == users[0] else GroupMemberRole.MEMBER,
                )
                for u in users
            )
            await db.commit()
        group_ids.append(group.id)
        user_ids.extend(users)
        return group.id, users

    yield make

    async with Session() as db:
        # payments only SET NULL on group delete; the rest cascades
        await db.execute(delete(Payment).where(Payment.group_id.in_(group_ids)))
        await db.execute(delete(Group).where(Group.id.in_(group_ids)))
        await db.execute(delete(User).where(User.id.in_(user_ids)))
        await db.commit()


async def race(Session, *calls, delays=None):
    """Run each call(db) on its own connection, released together. Returns results/exceptions."""
    barrier = asyncio.Barrier(len(calls))

    async def run(call, delay):
        async with Session() as db:
            await db.connection()  # connect first, so connection setup doesn't spread them out
            await barrier.wait()
            await asyncio.sleep(delay)
            return await call(db)

    delays = delays or [0] * len(calls)
    return await asyncio.gather(*map(run, calls, delays), return_exceptions=True)


def failures(results):
    return [r for r in results if isinstance(r, BaseException)]


def expense_data(group_id, payer, participants, **extra):
    return {
        "group_id": group_id,
        "created_by": payer,
        "payer_id": payer,
        "amount": Decimal("100.00"),
        "currency": "SGD",
        "description": "race",
        "category": None,
        "expense_date": date(2026, 12, 22),
        "split_type": ExpenseSplitType.EQUAL,
        "participant_ids": participants,
        **extra,
    }


async def test_parallel_updates_keep_one_row_per_person(Session, make_group):
    async with asyncio.timeout(TIMEOUT):
        group_id, users = await make_group(4)
        async with Session() as db:
            expense = await ExpenseService.create_expense(
                db, expense_data(group_id, users[0], users[:2])
            )

        def update(i):
            data = {"amount": Decimal(100 + i), "participant_ids": users[: 2 + i % 3]}
            return lambda db: ExpenseService.update_expense(db, expense["id"], data, users[0])

        results = await race(Session, *(update(i) for i in range(20)))
        assert failures(results) == []

        async with Session() as db:
            amount = await db.scalar(select(Expense.amount).where(Expense.id == expense["id"]))
            rows = (
                await db.execute(
                    select(ExpenseParticipant.user_id, ExpenseParticipant.share_amount).where(
                        ExpenseParticipant.expense_id == expense["id"]
                    )
                )
            ).all()
        assert len(rows) == len({user for user, _ in rows})
        assert sum(share for _, share in rows) == amount


async def test_parallel_transfers_leave_one_owner(Session, make_group):
    async with asyncio.timeout(TIMEOUT):
        group_id, (owner, *others) = await make_group(9)

        def transfer(target):
            return lambda db: GroupService.transfer_ownership(db, group_id, target, owner)

        results = await race(Session, *(transfer(u) for u in others))

        assert Counter(type(r) for r in results) == {
            type(None): 1,
            UnauthorizedActionException: len(others) - 1,
        }
        async with Session() as db:
            owners = await db.scalars(
                select(GroupMember.user_id).where(
                    GroupMember.group_id == group_id, GroupMember.role == GroupMemberRole.OWNER
                )
            )
            owners = owners.all()
        assert len(owners) == 1 and owners[0] != owner


async def test_parallel_identical_payments_record_one(Session, make_group):
    async with asyncio.timeout(TIMEOUT):
        group_id, (payee, payer) = await make_group(2)

        def pay(db):
            return PaymentService.record_payment(
                db, group_id, payer, payee, Decimal("12.50"), "SGD", recorded_by=payer
            )

        results = await race(Session, *[pay] * 10)

        assert Counter(type(r) for r in results) == {dict: 1, DuplicatePaymentException: 9}
        async with Session() as db:
            rows = await db.scalars(select(Payment.id).where(Payment.group_id == group_id))
            assert len(rows.all()) == 1


async def test_update_during_currency_change_does_not_deadlock(Session, make_group):
    async with asyncio.timeout(TIMEOUT):
        # Who goes first: neither (x3), the expense edit, the currency change.
        for delays in [(0, 0), (0, 0), (0, 0), (0, 0.1), (0.1, 0)]:
            group_id, users = await make_group(2)
            async with Session() as db:
                expense = await ExpenseService.create_expense(
                    db, expense_data(group_id, users[0], users)
                )

            results = await race(
                Session,
                lambda db: GroupService.update_group(
                    db, group_id, users[0], default_currency="EUR"
                ),
                lambda db: ExpenseService.update_expense(
                    db, expense["id"], {"currency": "USD"}, users[0]
                ),
                delays=delays,
            )
            assert failures(results) == [], delays

            async with Session() as db:
                currency, rate, group_currency = (
                    await db.execute(
                        select(Expense.currency, Expense.exchange_rate, Group.default_currency)
                        .join(Group, Group.id == Expense.group_id)
                        .where(Expense.id == expense["id"])
                    )
                ).one()
            assert (currency, group_currency) == ("USD", "EUR")
            assert rate == VALUE["USD"] / VALUE["EUR"], delays


async def test_remove_member_vs_new_expense_leaves_no_orphan_debt(Session, make_group):
    async with asyncio.timeout(TIMEOUT):
        # Who goes first: neither (x6), the removal, the expense.
        for delays in [(0, 0)] * 6 + [(0, 0.1), (0.1, 0)]:
            group_id, (owner, leaver) = await make_group(2)

            removed, created = await race(
                Session,
                lambda db: GroupService.remove_member(db, group_id, leaver, owner),
                lambda db: ExpenseService.create_expense(
                    db, expense_data(group_id, owner, [owner, leaver])
                ),
                delays=delays,
            )

            async with Session() as db:
                members = set(
                    await db.scalars(
                        select(GroupMember.user_id).where(GroupMember.group_id == group_id)
                    )
                )
                involved = set()
                for payer, participant in await db.execute(
                    select(Expense.payer_id, ExpenseParticipant.user_id)
                    .join(ExpenseParticipant, ExpenseParticipant.expense_id == Expense.id)
                    .where(Expense.group_id == group_id)
                ):
                    involved |= {payer, participant}
            assert involved <= members, delays

            # one wins, the other is turned away cleanly
            if removed is True:
                assert isinstance(created, GroupMemberNotFoundException), created
            else:
                assert isinstance(removed, OutstandingBalanceException), removed
                assert isinstance(created, dict), created


def alembic(revision, schema):
    env = {**os.environ, "DB_URL": PG_TEST_URL, "PGOPTIONS": f"-c search_path={schema}"}
    return subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", revision],
        cwd=SRC,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


async def test_migration_refuses_existing_duplicates(Session):
    schema = "race_migration"  # its own copy of the tables; the other tests' are untouched
    rows_sql = [
        text(f"SELECT * FROM {schema}.{table} ORDER BY id")
        for table in ("group_members", "expense_participants")
    ]
    async with Session() as db:
        await db.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await db.execute(text(f"CREATE SCHEMA {schema}"))
        await db.commit()
    try:
        before_run = alembic("e5f6a7b8c9d0", schema)
        assert before_run.returncode == 0, before_run.stderr

        async with Session() as db:
            for statement in (
                "INSERT INTO users (id, preferred_currency, created_at, updated_at, simplify_debts)"
                " VALUES (71, 'SGD', now(), now(), true), (72, 'SGD', now(), now(), true)",
                "INSERT INTO groups (id, name, default_currency, telegram_chat_id, created_at,"
                " updated_at, simplify_debts, is_archived)"
                " VALUES (81, 'g', 'SGD', -1, now(), now(), true, false)",
                # 71 is in twice, and both 71 and 72 are owners
                "INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES"
                " (81, 71, 'OWNER', now()), (81, 71, 'MEMBER', now()), (81, 72, 'OWNER', now())",
                "INSERT INTO expenses (id, group_id, amount, currency, exchange_rate, expense_date,"
                " split_type, created_at, updated_at, is_settled)"
                " VALUES (91, 81, 10, 'SGD', 1, current_date, 'EQUAL', now(), now(), false)",
                "INSERT INTO expense_participants (expense_id, user_id, share_amount, is_settled)"
                " VALUES (91, 72, 5, false), (91, 72, 5, false)",
            ):
                await db.execute(text(statement.replace("INTO ", f"INTO {schema}.")))
            await db.commit()
            before = [(await db.execute(sql)).all() for sql in rows_sql]

        refused = alembic("head", schema)

        assert refused.returncode != 0
        for named in (
            "uq_expense_participants_expense_user: expense_id=91, user_id=72",
            "uq_group_members_group_user: group_id=81, user_id=71",
            "uq_group_members_one_owner: group_id=81",
        ):
            assert named in refused.stderr
        async with Session() as db:
            assert [(await db.execute(sql)).all() for sql in rows_sql] == before
            version = await db.scalar(text(f"SELECT version_num FROM {schema}.alembic_version"))
            assert version == "e5f6a7b8c9d0"
            indexes = await db.scalars(
                text("SELECT indexname FROM pg_indexes WHERE schemaname = :s"), {"s": schema}
            )
            assert not [name for name in indexes if name.startswith("uq_")]
    finally:
        async with Session() as db:
            await db.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
            await db.commit()
