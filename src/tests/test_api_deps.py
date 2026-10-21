from unittest.mock import AsyncMock

import pytest
from fastapi import APIRouter

from api.app import ROUTERS
from api.deps import Member, require_member
from api.errors import ApiError
from models import GroupMemberRole
from tests.api_helpers import USER, api_client, as_member, group_row, user_row


async def test_member_gets_membership():
    with as_member(GroupMemberRole.ADMIN):
        m = await require_member(AsyncMock(), 12, user_row(USER))
    assert m.role is GroupMemberRole.ADMIN
    assert m.group["id"] == 12
    assert m.user["id"] == 1001


async def test_non_member_is_404_not_403():
    with as_member(None), pytest.raises(ApiError) as exc:
        await require_member(AsyncMock(), 12, user_row(USER))
    assert exc.value.status == 404


async def test_missing_group_is_404():
    with as_member(GroupMemberRole.MEMBER, group=None), pytest.raises(ApiError) as exc:
        await require_member(AsyncMock(), 12, user_row(USER))
    assert exc.value.status == 404


probe = APIRouter(prefix="/api")


@probe.get("/groups/{group_id}/probe")
async def probe_route(m: Member) -> dict:
    return {"group": m.group["id"], "role": m.role.value}


@pytest.fixture
def with_probe(monkeypatch):
    monkeypatch.setattr("api.app.ROUTERS", [*ROUTERS, probe])


async def test_member_alias_on_a_route(with_probe):
    with as_member(GroupMemberRole.OWNER, group_row(12)):
        async with api_client(USER) as c:
            r = await c.get("/api/groups/12/probe")
    assert r.json() == {"group": 12, "role": "owner"}


@pytest.mark.parametrize("gid", ["0", "2147483648", "99999999999", "abc"])
async def test_out_of_range_group_id_is_422_not_500(with_probe, gid):
    async with api_client(USER) as c:
        r = await c.get(f"/api/groups/{gid}/probe")
    assert r.status_code == 422
