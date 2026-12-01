"""add_exchange_rate

Locks a group-currency exchange rate on each expense and payment.

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-01

"""

from decimal import Decimal
from typing import Sequence, Union

import httpx
import sqlalchemy as sa

from alembic import op

revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_COMMENT = "Group-currency units per 1 unit of this row's currency, locked when recorded"


def upgrade() -> None:
    """Add exchange_rate to expenses and payments, backfilled at today's rate."""
    for table in ("expenses", "payments"):
        op.add_column(
            table, sa.Column("exchange_rate", sa.Numeric(), nullable=True, comment=_COMMENT)
        )

    conn = op.get_bind()

    # Same-currency rows are exactly 1.
    for table in ("expenses", "payments"):
        conn.execute(
            sa.text(
                f"UPDATE {table} t SET exchange_rate = 1 FROM groups g "
                "WHERE g.id = t.group_id AND t.currency = g.default_currency"
            )
        )
    conn.execute(sa.text("UPDATE payments SET exchange_rate = 1 WHERE group_id IS NULL"))

    # Foreign-currency rows: one live lookup per (row currency -> group currency) pair.
    pairs = conn.execute(
        sa.text(
            "SELECT DISTINCT t.currency, g.default_currency FROM expenses t "
            "JOIN groups g ON g.id = t.group_id WHERE t.exchange_rate IS NULL "
            "UNION "
            "SELECT DISTINCT t.currency, g.default_currency FROM payments t "
            "JOIN groups g ON g.id = t.group_id WHERE t.exchange_rate IS NULL"
        )
    ).fetchall()

    cache: dict[str, dict] = {}
    for src, dst in pairs:
        if src not in cache:
            resp = httpx.get(f"https://open.er-api.com/v6/latest/{src}", timeout=10)
            resp.raise_for_status()
            cache[src] = resp.json()
        data = cache[src]
        if data.get("result") != "success" or dst not in data.get("rates", {}):
            raise RuntimeError(f"Cannot backfill exchange_rate: no {src} -> {dst} rate available")
        rate = Decimal(str(data["rates"][dst]))
        for table in ("expenses", "payments"):
            conn.execute(
                sa.text(
                    f"UPDATE {table} t SET exchange_rate = :rate FROM groups g "
                    "WHERE g.id = t.group_id AND t.exchange_rate IS NULL "
                    "AND t.currency = :src AND g.default_currency = :dst"
                ),
                {"rate": rate, "src": src, "dst": dst},
            )

    for table in ("expenses", "payments"):
        op.alter_column(table, "exchange_rate", nullable=False)


def downgrade() -> None:
    """Drop exchange_rate columns."""
    op.drop_column("payments", "exchange_rate")
    op.drop_column("expenses", "exchange_rate")
