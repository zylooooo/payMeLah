"""add_settle_tolerance_to_groups

Per-group "counts as settled" threshold, so a currency change can't turn a settled
pair's sub-cent residue into a visible debt.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-01

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "groups",
        sa.Column(
            "settle_tolerance",
            sa.Numeric(),
            nullable=False,
            server_default="0.005",
            comment="Pair debts at or below this count as settled; grows when a currency "
            "change scales up old sub-cent residues",
        ),
    )


def downgrade() -> None:
    op.drop_column("groups", "settle_tolerance")
