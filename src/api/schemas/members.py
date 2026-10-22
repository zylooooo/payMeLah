from pydantic import BaseModel

from api.schemas.common import UserRef
from models import GroupMemberRole


class MemberOut(UserRef):
    role: GroupMemberRole


class MembersOut(BaseModel):
    """Plan 3 needs only the people; Plan 5 adds currency, invite link and balances."""

    members: list[MemberOut]
