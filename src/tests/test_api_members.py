from unittest.mock import AsyncMock, patch

from models import GroupMemberRole
from tests.api_helpers import api_client, as_member

ROWS = [
    {
        "id": 1,
        "group_id": 12,
        "user_id": 1001,
        "role": "owner",
        "joined_at": "2026-09-01T00:00:00+00:00",
        "first_name": "Ash",
        "last_name": "Loo",
        "username": "ash",
    },
    {
        "id": 2,
        "group_id": 12,
        "user_id": 1002,
        "role": "member",
        "joined_at": "2026-09-02T00:00:00+00:00",
        "first_name": None,
        "last_name": None,
        "username": "mei",
    },
]
DETAILS = "api.routers.members.GroupService.get_group_members_with_details"


async def test_list_members_200():
    with as_member(GroupMemberRole.MEMBER), patch(DETAILS, AsyncMock(return_value=ROWS)):
        async with api_client() as c:
            r = await c.get("/api/groups/12/members")

    assert r.status_code == 200
    assert r.json() == {
        "members": [
            {"id": 1001, "display_name": "Ash Loo", "username": "ash", "role": "owner"},
            {"id": 1002, "display_name": "mei", "username": "mei", "role": "member"},
        ]
    }


async def test_list_members_non_member_404():
    with as_member(None), patch(DETAILS, AsyncMock(return_value=ROWS)) as details:
        async with api_client() as c:
            r = await c.get("/api/groups/12/members")

    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    details.assert_not_awaited()
