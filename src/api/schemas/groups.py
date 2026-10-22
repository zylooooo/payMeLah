from datetime import datetime

from pydantic import BaseModel

from api.schemas.common import Money
from models import GroupMemberRole


class GroupSummary(BaseModel):
    id: int
    name: str
    currency: str
    member_count: int
    last_activity_at: datetime
    is_archived: bool
    my_net: Money  # + you're owed, - you owe, in the group's currency


class GroupList(BaseModel):
    groups: list[GroupSummary]
    archived_count: int


class GroupDetail(BaseModel):
    """Group home header (Figma 02 / 30)."""

    id: int
    name: str
    description: str | None
    currency: str
    role: GroupMemberRole
    is_archived: bool
    member_count: int
    expense_count: int
    payment_count: int
    my_net: Money  # + I'm owed, - I owe, in the group's currency
    owed_by_count: int  # people who owe me
    owes_to_count: int  # people I owe
