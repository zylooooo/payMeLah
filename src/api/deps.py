"""Typed dependency aliases. Routers import from here only."""

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession
from telegram import Bot

from api.auth import current_user
from api.errors import not_found
from api.schemas.common import PathId
from infrastructure.database import db_session
from models import GroupMemberRole
from services import GroupService

DbSession = Annotated[AsyncSession, Depends(db_session)]
CurrentUser = Annotated[dict, Depends(current_user)]


def get_bot(request: Request) -> Bot | None:
    return request.app.state.bot


TgBot = Annotated[Bot | None, Depends(get_bot)]


@dataclass(frozen=True)
class Membership:
    group: dict
    role: GroupMemberRole
    user: dict


async def require_member(db: AsyncSession, group_id: int, user: dict) -> Membership:
    """404 for both 'no such group' and 'not your group' so ids can't be probed (IDOR)."""
    role = await GroupService.get_member_role(db, group_id, user["id"])
    group = await GroupService.get_group_by_id(db, group_id) if role else None
    if group is None:
        raise not_found("Group not found")
    return Membership(group=group, role=role, user=user)


async def group_member(group_id: PathId, user: CurrentUser, db: DbSession) -> Membership:
    return await require_member(db, group_id, user)


Member = Annotated[Membership, Depends(group_member)]
