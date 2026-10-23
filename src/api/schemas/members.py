from typing import Literal

from pydantic import BaseModel

from api.schemas.common import Money, StrictModel, UserId, UserRef
from models import GroupMemberRole

MemberAction = Literal["role", "owner", "remove"]


class MemberOut(UserRef):
    role: GroupMemberRole
    balance: Money  # + gets back, - owes, in MembersOut.currency
    is_me: bool
    actions: list[MemberAction]  # what the caller may do to this member


class MembersOut(BaseModel):
    """Members screen (19). Plan 3's add-expense form reads only members[].id/display_name."""

    currency: str
    invite_link: str
    members: list[MemberOut]


class RoleIn(StrictModel):
    role: Literal["admin", "member"]


class TransferOwnershipIn(StrictModel):
    user_id: UserId
