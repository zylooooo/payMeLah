"""Reset the e2e database and seed it through the services.

Run inside the e2e API container:  python -m tests.e2e_seed
Refuses to run unless ENV=test, because it TRUNCATEs every table.
"""

import asyncio
from datetime import date
from decimal import Decimal

from sqlalchemy import text

from config import ENV
from infrastructure import close_db, get_db
from models import ExpenseCategory, ExpenseSplitType
from services import ExpenseService, GroupService, UserService

ASH, MEI, RAJ = 1001, 1002, 1003


async def _expense(db, group_id, payer, amount, description, category, participants):
    await ExpenseService.create_expense(
        db,
        {
            "group_id": group_id,
            "created_by": payer,
            "payer_id": payer,
            "amount": Decimal(amount),
            "currency": "SGD",
            "description": description,
            "category": category.value,
            "expense_date": date(2026, 9, 26),
            "split_type": ExpenseSplitType.EQUAL,
            "participant_ids": participants,
        },
    )


async def seed() -> None:
    if ENV != "test":
        raise SystemExit(f"Refusing to wipe a non-test database (ENV={ENV!r}).")
    async with get_db() as db:
        await db.execute(
            text(
                "TRUNCATE users, groups, group_members, expenses, expense_participants, payments "
                "RESTART IDENTITY CASCADE"
            )
        )
        await db.commit()
        for uid, username, first in [(ASH, "ash", "Ash"), (MEI, "mei", "Mei"), (RAJ, "raj", "Raj")]:
            await UserService.create_user(db, uid, username, first, None)

        bali = await GroupService.create_group(db, "Bali Trip", None, "SGD", -1001, ASH)
        for uid in (MEI, RAJ):
            await GroupService.join_group(db, bali["id"], {"id": uid}, [uid])
        flat = await GroupService.create_group(db, "Flat 12-34", None, "SGD", -1002, MEI)
        await GroupService.join_group(db, flat["id"], {"id": ASH}, [ASH])

        await _expense(
            db,
            bali["id"],
            ASH,
            "90.00",
            "Chicken rice & kopi",
            ExpenseCategory.FOOD_AND_DRINK,
            [ASH, MEI, RAJ],
        )
        # Plan 2: an expense Ash isn't in (read-only for him) and a solo one he can delete
        # in the full-stack journey without moving any balance. Ash's Bali net stays +60.00.
        await _expense(
            db, bali["id"], MEI, "40.00", "Beach club", ExpenseCategory.ENTERTAINMENT, [MEI, RAJ]
        )
        await _expense(db, bali["id"], ASH, "12.00", "Sunscreen", ExpenseCategory.SHOPPING, [ASH])
        await _expense(
            db, flat["id"], MEI, "36.40", "PUB bill", ExpenseCategory.UTILITIES, [MEI, ASH]
        )
        # Plan 5 journey (leave blocked -> settle -> leave): Ash owes Mei 18.20 here only.
        hostel = await GroupService.create_group(db, "Hostel 5", None, "SGD", -1003, MEI)
        await GroupService.join_group(db, hostel["id"], {"id": ASH}, [ASH])
        await _expense(
            db,
            hostel["id"],
            MEI,
            "36.40",
            "Hostel deposit",
            ExpenseCategory.ACCOMMODATION,
            [MEI, ASH],
        )
        # Plan 6, screen 27: one archived group Ash owns, one Mei owns.
        japan = await GroupService.create_group(db, "Japan 2025", None, "JPY", -1005, ASH)
        await GroupService.join_group(db, japan["id"], {"id": MEI}, [MEI])
        await GroupService.archive_group(db, japan["id"], ASH)
        cny = await GroupService.create_group(db, "CNY Steamboat", None, "SGD", -1004, MEI)
        await GroupService.join_group(db, cny["id"], {"id": ASH}, [ASH])
        await GroupService.archive_group(db, cny["id"], MEI)
    await close_db()


if __name__ == "__main__":
    asyncio.run(seed())
