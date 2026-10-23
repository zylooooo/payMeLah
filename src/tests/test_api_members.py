"""Members list (Plan 3's route, extended by Plan 5), role, remove, transfer (screens 19, 20, 23)."""

from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest

from models import GroupMemberRole
from shared import (
    GroupMemberNotFoundException,
    OutstandingBalanceException,
    UnauthorizedActionException,
)
from tests.api_helpers import api_client, as_member

MOD = "api.routers.members"
SVC = f"{MOD}.GroupService"
DETAILS = f"{SVC}.get_group_members_with_details"
OWNER, ADMIN, MEMBER = GroupMemberRole.OWNER, GroupMemberRole.ADMIN, GroupMemberRole.MEMBER


def _row(user_id, role, first, username, joined):
    return {
        "id": user_id - 1000,
        "group_id": 12,
        "user_id": user_id,
        "role": role,
        "joined_at": f"2026-09-0{joined}T00:00:00+00:00",
        "username": username,
        "first_name": first,
        "last_name": None,
    }


ROWS = [  # join order; the API sorts by role
    _row(1003, "member", "Jun", "junwei", 3),
    _row(1001, "owner", "Ash", "ash", 1),
    _row(1002, "admin", "Mei", "mei", 2),
]
BALANCES = {
    "currency": "SGD",
    "members": [
        {"user_id": 1001, "balance": Decimal("72.40")},
        {"user_id": 1002, "balance": Decimal("-30")},
        {"user_id": 1003, "balance": Decimal("-42.4")},
    ],
}


def _list_patches():
    return (
        patch(DETAILS, AsyncMock(return_value=list(ROWS))),
        patch(f"{MOD}.BalanceService.get_group_balances", AsyncMock(return_value=BALANCES)),
    )


ROUTES = [  # (method, url, service method, json)
    ("GET", "/api/groups/12/members", "get_group_members_with_details", None),
    ("PATCH", "/api/groups/12/members/1002", "update_member_role", {"role": "member"}),
    ("DELETE", "/api/groups/12/members/1002", "remove_member", None),
    ("POST", "/api/groups/12/transfer-ownership", "transfer_ownership", {"user_id": 1002}),
]


@pytest.mark.parametrize("method, url, svc, body", ROUTES)
async def test_members_routes_non_member_404(method, url, svc, body):
    """Covers list_members / update_member_role / remove_member / transfer_ownership 404s."""
    with as_member(None), patch(f"{SVC}.{svc}", new_callable=AsyncMock) as call:
        async with api_client() as c:
            r = await c.request(method, url, json=body)
    assert r.status_code == 404
    call.assert_not_awaited()


async def test_list_members_as_owner():
    a, b = _list_patches()
    with as_member(OWNER), a, b:
        async with api_client() as c:
            r = await c.get("/api/groups/12/members")
    assert r.status_code == 200
    body = r.json()
    assert body["currency"] == "SGD"
    assert body["invite_link"].endswith("?startapp=j12")
    assert [m["id"] for m in body["members"]] == [1001, 1002, 1003]
    ash, mei, jun = body["members"]
    assert ash == {
        "id": 1001,
        "display_name": "Ash",
        "username": "ash",
        "role": "owner",
        "balance": "72.40",
        "is_me": True,
        "actions": [],
    }
    assert mei["actions"] == ["role", "owner", "remove"] and mei["balance"] == "-30.00"
    assert jun["actions"] == ["role", "owner", "remove"] and jun["is_me"] is False


async def test_list_members_as_admin_only_plain_members_are_actionable():
    a, b = _list_patches()
    with as_member(ADMIN), a, b:
        async with api_client() as c:
            r = await c.get("/api/groups/12/members")
    actions = {m["id"]: m["actions"] for m in r.json()["members"]}
    assert actions == {1001: [], 1002: [], 1003: ["remove"]}


async def test_update_member_role_calls_service_as_caller():
    with as_member(OWNER), patch(f"{SVC}.update_member_role", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch("/api/groups/12/members/1002", json={"role": "admin"})
    assert r.status_code == 204
    assert upd.await_args.args[1:] == (12, 1002, GroupMemberRole.ADMIN, 1001)


@pytest.mark.parametrize(
    "body", [{"role": "owner"}, {"role": "boss"}, {}, {"role": "admin", "x": 1}]
)
async def test_update_member_role_validation_422(body):
    with as_member(OWNER), patch(f"{SVC}.update_member_role", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch("/api/groups/12/members/1002", json=body)
    assert r.status_code == 422
    upd.assert_not_awaited()


async def test_update_member_role_admin_forbidden_403():
    denied = AsyncMock(
        side_effect=UnauthorizedActionException("Only the group owner can change member roles.")
    )
    with as_member(ADMIN), patch(f"{SVC}.update_member_role", denied):
        async with api_client() as c:
            r = await c.patch("/api/groups/12/members/1003", json={"role": "admin"})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"


async def test_update_member_role_accepts_telegram_sized_user_id():
    """Telegram ids exceed 2^31; users.id is BIGINT."""
    with as_member(OWNER), patch(f"{SVC}.update_member_role", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch("/api/groups/12/members/6123456789", json={"role": "admin"})
    assert r.status_code == 204
    assert upd.await_args.args[2] == 6123456789


async def test_remove_member_dms_the_removed_person():
    with (
        as_member(OWNER),
        patch(DETAILS, AsyncMock(return_value=list(ROWS))),
        patch(f"{SVC}.remove_member", new_callable=AsyncMock) as remove,
        patch(f"{MOD}.dm_or_group", new_callable=AsyncMock) as dm,
    ):
        async with api_client() as c:
            r = await c.delete("/api/groups/12/members/1003")
    assert r.status_code == 204
    assert remove.await_args.args[1:] == (12, 1003, 1001)
    dm.assert_called_once_with(
        None, 1003, -100123, "Jun, you were removed from the expense group <b>Bali Trip</b> by Ash."
    )


async def test_remove_member_with_balance_409_and_no_dm():
    owes = AsyncMock(side_effect=OutstandingBalanceException(Decimal("-42.40"), "SGD"))
    with (
        as_member(OWNER),
        patch(DETAILS, AsyncMock(return_value=list(ROWS))),
        patch(f"{SVC}.remove_member", owes),
        patch(f"{MOD}.dm_or_group", new_callable=AsyncMock) as dm,
    ):
        async with api_client() as c:
            r = await c.delete("/api/groups/12/members/1003")
    assert r.status_code == 409
    assert r.json()["error"]["details"] == {"amount": "-42.40", "currency": "SGD"}
    dm.assert_not_called()


async def test_remove_member_not_in_group_404():
    gone = AsyncMock(side_effect=GroupMemberNotFoundException("not a member"))
    with (
        as_member(OWNER),
        patch(DETAILS, AsyncMock(return_value=[])),
        patch(f"{SVC}.remove_member", gone),
    ):
        async with api_client() as c:
            r = await c.delete("/api/groups/12/members/1999")
    assert r.status_code == 404


async def test_remove_member_rejects_out_of_range_user_id():
    with as_member(OWNER):
        async with api_client() as c:
            r = await c.delete(f"/api/groups/12/members/{2**63}")
    assert r.status_code == 422


@pytest.mark.parametrize("bad", [0, 2**63])
async def test_transfer_ownership_rejects_out_of_range_user_id(bad):
    with as_member(OWNER):
        async with api_client() as c:
            r = await c.post("/api/groups/12/transfer-ownership", json={"user_id": bad})
    assert r.status_code == 422


async def test_transfer_ownership_dms_the_new_owner():
    with (
        as_member(OWNER),
        patch(DETAILS, AsyncMock(return_value=list(ROWS))),
        patch(f"{SVC}.transfer_ownership", new_callable=AsyncMock) as transfer,
        patch(f"{MOD}.dm_or_group", new_callable=AsyncMock) as dm,
    ):
        async with api_client() as c:
            r = await c.post("/api/groups/12/transfer-ownership", json={"user_id": 1002})
    assert r.status_code == 204
    assert transfer.await_args.args[1:] == (12, 1002, 1001)
    dm.assert_called_once_with(
        None, 1002, -100123, "Mei, Ash made you the owner of the expense group <b>Bali Trip</b>."
    )


async def test_transfer_ownership_by_admin_403():
    denied = AsyncMock(
        side_effect=UnauthorizedActionException("Only the group owner can transfer ownership.")
    )
    with (
        as_member(ADMIN),
        patch(DETAILS, AsyncMock(return_value=list(ROWS))),
        patch(f"{SVC}.transfer_ownership", denied),
        patch(f"{MOD}.dm_or_group", new_callable=AsyncMock) as dm,
    ):
        async with api_client() as c:
            r = await c.post("/api/groups/12/transfer-ownership", json={"user_id": 1003})
    assert r.status_code == 403
    dm.assert_not_called()
