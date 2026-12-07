from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from api.schemas.common import CurrencyCode, Description, Money, Name, StrictModel, UserRef
from models import GroupMemberRole


class GroupSummary(BaseModel):
    id: int
    name: str
    currency: str
    member_count: int
    last_activity_at: datetime
    is_archived: bool
    my_net: Money  # + you're owed, - you owe, in the group's currency
    my_role: GroupMemberRole
    owner_name: str | None  # plain text; "Only the owner (Kai) can restore this." (27)
    archived_at: datetime | None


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
    simplify_debts: bool  # the group default (Settings 17/18); Plan 5
    created_at: datetime  # "since 12 Sep" on Settings; Plan 5


class GroupPatchIn(StrictModel):
    """Settings screen edits. Omitted or null fields are left unchanged."""

    name: Name | None = None
    description: Description | None = None
    default_currency: CurrencyCode | None = None
    simplify_debts: bool | None = None


class PendingGroupIn(StrictModel):
    """Create-group form (screen 24). The chat is picked afterwards in Telegram."""

    name: Name
    description: Description | None = None
    default_currency: CurrencyCode
    simplify_debts: bool = True


class PendingGroupOut(BaseModel):
    token: str
    startgroup_url: str
    # For WebApp.requestChat (Bot API 9.6). None if Telegram refused to prepare the button:
    # the Mini App then uses startgroup_url.
    chat_button_id: str | None


class PendingGroupStatusOut(BaseModel):
    status: Literal["pending", "working", "created", "needs_bot", "failed"]
    group_id: int | None


class InvitePreviewOut(BaseModel):
    """Join via invite (screen 25)."""

    id: int
    name: str
    currency: str  # the group default, named like GroupSummary/GroupDetail
    member_count: int
    owner_name: str | None
    members: list[UserRef]  # first 5, for the avatar stack
    already_member: bool
