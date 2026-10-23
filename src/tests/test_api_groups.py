from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

from api.app import create_app
from tests.api_helpers import USER, api_client

LAST = datetime(2026, 9, 26, 10, tzinfo=timezone.utc)
ASH_ROW = {"id": 1001, "first_name": "Ash", "last_name": None, "username": "ash"}
MEI_ROW = {"id": 1002, "first_name": "Mei", "last_name": "Ling", "username": "mei"}
ACTIVE_CARDS = [
    {
        "id": 12,
        "name": "Bali Trip",
        "currency": "SGD",
        "member_count": 5,
        "last_activity_at": LAST,
        "is_archived": False,
        "my_net": Decimal("126.4"),
        "my_role": "owner",
        "owner": ASH_ROW,
        "archived_at": None,
    },
    {
        "id": 14,
        "name": "Flat 12-34",
        "currency": "SGD",
        "member_count": 3,
        "last_activity_at": LAST,
        "is_archived": False,
        "my_net": Decimal("-18.2"),
        "my_role": "member",
        "owner": MEI_ROW,
        "archived_at": None,
    },
]
ARCHIVED_CARDS = [
    {
        "id": 13,
        "name": "Old flat",
        "currency": "SGD",
        "member_count": 2,
        "last_activity_at": LAST,
        "is_archived": True,
        "my_net": Decimal("0"),
        "my_role": "member",
        "owner": MEI_ROW,
        "archived_at": LAST,
    },
]


def _patch_cards(archived: bool):
    result = (ARCHIVED_CARDS, 1) if archived else (ACTIVE_CARDS, 1)
    return patch("api.routers.groups.GroupService.get_group_cards", AsyncMock(return_value=result))


async def test_list_active_groups_with_my_net_and_archived_count():
    with _patch_cards(archived=False) as cards:
        async with api_client(USER) as c:
            r = await c.get("/api/groups")
    assert r.status_code == 200
    body = r.json()
    assert body["archived_count"] == 1
    assert [g["name"] for g in body["groups"]] == ["Bali Trip", "Flat 12-34"]
    assert body["groups"][0]["my_net"] == "126.40"
    assert body["groups"][1]["my_net"] == "-18.20"
    assert body["groups"][0]["last_activity_at"].startswith("2026-09-26T10:00:00")
    assert cards.await_args.args[1:] == (1001, False)


async def test_list_archived_groups():
    with _patch_cards(archived=True) as cards:
        async with api_client(USER) as c:
            r = await c.get("/api/groups", params={"archived": "true"})
    assert [g["name"] for g in r.json()["groups"]] == ["Old flat"]
    assert r.json()["groups"][0]["my_net"] == "0.00"
    assert cards.await_args.args[1:] == (1001, True)


async def test_list_groups_requires_auth():
    async with api_client(user=None) as c:
        r = await c.get("/api/groups")
    assert r.status_code == 401


async def test_archived_groups_carry_role_owner_and_archive_date():
    with _patch_cards(archived=True):
        async with api_client(USER) as c:
            r = await c.get("/api/groups", params={"archived": "true"})
    g = r.json()["groups"][0]
    assert g["my_role"] == "member"
    assert g["owner_name"] == "Mei Ling"
    assert g["archived_at"].startswith("2026-09-26T10:00:00")
    assert "owner" not in g  # the raw owner row never leaves the server


async def test_ownerless_group_has_no_owner_name():
    cards = AsyncMock(return_value=([{**ARCHIVED_CARDS[0], "owner": None}], 1))
    with patch("api.routers.groups.GroupService.get_group_cards", cards):
        async with api_client(USER) as c:
            r = await c.get("/api/groups", params={"archived": "true"})
    assert r.status_code == 200
    assert r.json()["groups"][0]["owner_name"] is None


def test_group_summary_schema_requires_archive_fields():
    schema = create_app().openapi()["components"]["schemas"]["GroupSummary"]
    assert {"my_role", "owner_name", "archived_at"} <= set(schema["required"])
