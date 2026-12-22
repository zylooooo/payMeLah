"""add_unique_constraints

One share per person per expense, one membership per person per group, one owner per group.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-22

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import context, op

revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# rule name -> query returning the ids that break it
_VIOLATIONS = {
    "uq_expense_participants_expense_user": "SELECT expense_id, user_id FROM expense_participants "
    "GROUP BY expense_id, user_id HAVING count(*) > 1 ORDER BY 1, 2",
    "uq_group_members_group_user": "SELECT group_id, user_id FROM group_members "
    "GROUP BY group_id, user_id HAVING count(*) > 1 ORDER BY 1, 2",
    "uq_group_members_one_owner": "SELECT group_id FROM group_members WHERE role = 'OWNER' "
    "GROUP BY group_id HAVING count(*) > 1 ORDER BY 1",
}


def _check_existing_rows() -> None:
    """Refuse to run over bad data. These are money records, so nothing is deleted or merged."""
    bind = op.get_bind()
    problems = []
    for rule, query in _VIOLATIONS.items():
        rows = bind.execute(sa.text(query)).mappings().all()
        if rows:
            ids = "; ".join(", ".join(f"{k}={v}" for k, v in row.items()) for row in rows)
            problems.append(f"{rule}: {ids}")
    if problems:
        raise RuntimeError(
            "Existing rows break the new unique rules, nothing was changed. Fix them and "
            "re-run.\n" + "\n".join(problems)
        )


def upgrade() -> None:
    if not context.is_offline_mode():  # --sql has no rows to read
        _check_existing_rows()
    op.create_unique_constraint(
        "uq_expense_participants_expense_user", "expense_participants", ["expense_id", "user_id"]
    )
    op.create_unique_constraint(
        "uq_group_members_group_user", "group_members", ["group_id", "user_id"]
    )
    op.create_index(
        "uq_group_members_one_owner",
        "group_members",
        ["group_id"],
        unique=True,
        postgresql_where=sa.text("role = 'OWNER'"),
    )


def downgrade() -> None:
    op.drop_index("uq_group_members_one_owner", table_name="group_members")
    op.drop_constraint("uq_group_members_group_user", "group_members", type_="unique")
    op.drop_constraint(
        "uq_expense_participants_expense_user", "expense_participants", type_="unique"
    )
