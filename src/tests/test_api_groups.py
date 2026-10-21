from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

from tests.api_helpers import USER, api_client

LAST = datetime(2026, 9, 26, 10, tzinfo=timezone.utc)
ACTIVE_CARDS = [
    {
        "id": 12,
        "name": "Bali Trip",
        "currency": "SGD",
        "member_count": 5,
        "last_activity_at": LAST,
        "is_archived": False,
        "my_net": Decimal("126.4"),
    },
    {
        "id": 14,
        "name": "Flat 12-34",
        "currency": "SGD",
        "member_count": 3,
        "last_activity_at": LAST,
        "is_archived": False,
        "my_net": Decimal("-18.2"),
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
