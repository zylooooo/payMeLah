"""Add fake friends + varied expenses to the dev DB for browser testing (Mode 2 in docs/miniapp-dev.md).

Run in the dev container:
  docker exec -e SEED_ME=<your telegram id> -e SEED_ME_NAME=<your name> paymelah-bot python -m scripts.seed_dev
WIPES every table first (deterministic: same data every run). Refuses unless ENV=dev.
"""

import asyncio
import os
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import text

from config import ENV
from infrastructure import close_db, get_db
from models import ExpenseSplitType
from services import ExpenseService, GroupService, UserService

ME = int(os.environ["SEED_ME"])  # your Telegram user id
ME_NAME = os.environ.get("SEED_ME_NAME", "Me")
MEI, RAJ, SIEW = 9001, 9002, 9003
TODAY = date.today()


async def exp(
    db,
    gid,
    payer,
    amount,
    desc,
    cat,
    parts,
    days_ago=0,
    currency="SGD",
    split=ExpenseSplitType.EQUAL,
    split_data=None,
):
    await ExpenseService.create_expense(
        db,
        {
            "group_id": gid,
            "created_by": payer,
            "payer_id": payer,
            "amount": Decimal(amount),
            "currency": currency,
            "description": desc,
            "category": cat,
            "expense_date": TODAY - timedelta(days=days_ago),
            "split_type": split,
            "participant_ids": parts,
            "split_data": split_data,
        },
    )


async def seed():
    if ENV != "dev":
        raise SystemExit(f"Refusing to wipe a non-dev database (ENV={ENV!r}).")
    async with get_db() as db:
        await db.execute(
            text(
                "TRUNCATE users, groups, group_members, expenses, expense_participants, payments "
                "RESTART IDENTITY CASCADE"
            )
        )
        await db.commit()
        for uid, un, fn in [
            (ME, None, ME_NAME),
            (MEI, "mei", "Mei Ling"),
            (RAJ, "raj", "Raj"),
            (SIEW, None, "Siew Hui"),
        ]:
            await UserService.create_user(db, uid, un, fn, None)

        bali = await GroupService.create_group(db, "Bali Trip 🌴", None, "SGD", -9001, ME)
        for uid in (MEI, RAJ, SIEW):
            await GroupService.join_group(db, bali["id"], {"id": uid}, [uid])
        flat = await GroupService.create_group(db, "Flat 12-34", None, "SGD", -9002, MEI)
        await GroupService.join_group(db, flat["id"], {"id": ME}, [ME])
        await GroupService.join_group(db, flat["id"], {"id": RAJ}, [RAJ])

        b, f = bali["id"], flat["id"]
        await exp(db, b, ME, "90.00", "Chicken rice & kopi", "food_and_drink", [ME, MEI, RAJ, SIEW])
        await exp(db, b, MEI, "40.00", "Beach club", "entertainment", [MEI, RAJ], 1)
        await exp(db, b, ME, "12.00", "Sunscreen", "shopping", [ME], 1)
        await exp(
            db, b, RAJ, "7200000", "Villa 3 nights", "accommodation", [ME, MEI, RAJ, SIEW], 2, "IDR"
        )
        await exp(db, b, SIEW, "64.50", "Grab to Ubud", "transport", [ME, SIEW], 3)
        await exp(
            db,
            b,
            ME,
            "100.00",
            "Spa",
            "health",
            [ME, MEI],
            4,
            split=ExpenseSplitType.EXACT,
            split_data={"amounts": [Decimal("30.00"), Decimal("70.00")]},
        )
        await exp(db, b, MEI, "3000", "Snacks", "groceries", [ME, MEI, RAJ], 40, "JPY")
        for i in range(25):  # enough rows to exercise infinite scroll
            await exp(
                db,
                b,
                [ME, MEI, RAJ][i % 3],
                f"{5 + i}.20",
                f"Coffee run #{i + 1}",
                "food_and_drink",
                [ME, MEI, RAJ],
                5 + i,
            )
        await exp(db, f, MEI, "36.40", "PUB bill", "utilities", [MEI, ME, RAJ])
        await exp(db, f, ME, "120.00", "NTUC run", "groceries", [MEI, ME, RAJ], 2)
        await exp(db, f, RAJ, "15.00", None, None, [ME, RAJ], 6)
    await close_db()


asyncio.run(seed())
