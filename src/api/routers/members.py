from fastapi import APIRouter

from api.deps import DbSession, Member
from api.schemas.common import UserRef
from api.schemas.members import MemberOut, MembersOut
from services import GroupService

router = APIRouter(prefix="/api", tags=["members"])


@router.get("/groups/{group_id}/members", response_model=MembersOut)
async def list_members(member: Member, db: DbSession) -> MembersOut:
    rows = await GroupService.get_group_members_with_details(db, member.group["id"])
    return MembersOut(
        members=[MemberOut(**UserRef.of(r).model_dump(), role=r["role"]) for r in rows]
    )
