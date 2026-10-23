"""Plan 5 API tests: group settings writes (update, delete, archive, unarchive, leave)."""

from decimal import Decimal
from unittest.mock import AsyncMock, patch

import pytest

from api.app import create_app
from models import GroupMemberRole
from shared import OutstandingBalanceException, UnauthorizedActionException
from tests.api_helpers import api_client, as_member

SETTINGS_FIELDS = {  # Plan 2's GroupDetail + the two fields this plan adds
    "id",
    "name",
    "description",
    "currency",
    "simplify_debts",
    "is_archived",
    "created_at",
}


def test_get_group_response_has_settings_fields():
    spec = create_app().openapi()
    ok = spec["paths"]["/api/groups/{group_id}"]["get"]["responses"]["200"]
    ref = ok["content"]["application/json"]["schema"]["$ref"]
    props = spec["components"]["schemas"][ref.rsplit("/", 1)[1]]["properties"]
    assert SETTINGS_FIELDS <= props.keys(), SETTINGS_FIELDS - props.keys()


SVC = "api.routers.groups.GroupService"
OWNER, ADMIN, MEMBER = GroupMemberRole.OWNER, GroupMemberRole.ADMIN, GroupMemberRole.MEMBER

WRITES = [  # (method, url, service method, json)
    ("patch", "/api/groups/12", "update_group", {"simplify_debts": False}),
    ("delete", "/api/groups/12", "delete_group", None),
    ("post", "/api/groups/12/archive", "archive_group", None),
    ("post", "/api/groups/12/unarchive", "unarchive_group", None),
    ("post", "/api/groups/12/leave", "leave_group", None),
]


async def _call(client, method, url, json=None):
    return await client.request(method.upper(), url, json=json)


@pytest.mark.parametrize("method, url, svc, body", WRITES)
async def test_group_writes_non_member_404(method, url, svc, body):
    """Covers update/delete/archive/unarchive/leave _non_member_404."""
    with as_member(None), patch(f"{SVC}.{svc}", new_callable=AsyncMock) as call:
        async with api_client() as c:
            r = await _call(c, method, url, body)
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"
    call.assert_not_awaited()


@pytest.mark.parametrize("method, url, svc, body", WRITES)
async def test_group_writes_call_the_service_as_the_caller(method, url, svc, body):
    with as_member(OWNER), patch(f"{SVC}.{svc}", new_callable=AsyncMock) as call:
        async with api_client() as c:
            r = await _call(c, method, url, body)
    assert r.status_code == 204
    assert call.await_args.args[1:] == (12, 1001)


@pytest.mark.parametrize("method, url, svc, body", WRITES)
async def test_group_writes_role_violation_403(method, url, svc, body):
    denied = AsyncMock(side_effect=UnauthorizedActionException("Only the group owner can do that."))
    with as_member(MEMBER), patch(f"{SVC}.{svc}", denied):
        async with api_client() as c:
            r = await _call(c, method, url, body)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"


async def test_update_group_passes_only_sent_fields():
    with as_member(ADMIN), patch(f"{SVC}.update_group", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch(
                "/api/groups/12", json={"name": "  Bali 2027 ", "simplify_debts": False}
            )
    assert r.status_code == 204
    assert upd.await_args.kwargs == {"name": "Bali 2027", "simplify_debts": False}


async def test_update_group_null_name_is_a_no_op_not_a_500():
    with as_member(ADMIN), patch(f"{SVC}.update_group", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch("/api/groups/12", json={"name": None})
    assert r.status_code == 204
    assert upd.await_args.kwargs == {}


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "x" * 256},
        {"description": "x" * 1001},
        {"default_currency": "ZZZ"},
        {"colour": "red"},
    ],
)
async def test_update_group_validation_422(body):
    with as_member(OWNER), patch(f"{SVC}.update_group", new_callable=AsyncMock) as upd:
        async with api_client() as c:
            r = await c.patch("/api/groups/12", json=body)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    upd.assert_not_awaited()


async def test_leave_group_with_balance_409_with_details():
    owes = AsyncMock(side_effect=OutstandingBalanceException(Decimal("-18.20"), "SGD"))
    with as_member(MEMBER), patch(f"{SVC}.leave_group", owes):
        async with api_client() as c:
            r = await c.post("/api/groups/12/leave")
    assert r.status_code == 409
    err = r.json()["error"]
    assert err["code"] == "outstanding_balance"
    assert err["details"] == {"amount": "-18.20", "currency": "SGD"}
