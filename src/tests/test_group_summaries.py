from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

from models import GroupMemberRole
from services.group_service import GroupService


def _group(id, name, archived=False):
    g = MagicMock()
    g.id, g.name, g.default_currency, g.is_archived = id, name, "SGD", archived
    return g


def _owner(uid, first):
    u = MagicMock()
    u.to_dict.return_value = {
        "id": uid,
        "first_name": first,
        "last_name": None,
        "username": first.lower(),
    }
    return u


async def test_get_group_summaries_maps_rows():
    last = datetime(2026, 9, 26, 10, tzinfo=timezone.utc)
    archived_on = datetime(2026, 3, 14, tzinfo=timezone.utc)
    bali, old = _group(12, "Bali Trip"), _group(13, "Old flat", archived=True)
    old.updated_at = archived_on
    db = AsyncMock()
    db.execute.return_value = MagicMock(
        all=MagicMock(
            return_value=[
                (bali, 5, last, GroupMemberRole.OWNER, _owner(1001, "Ash")),
                (old, 2, last, GroupMemberRole.MEMBER, _owner(1002, "Mei")),
            ]
        )
    )
    rows = await GroupService.get_group_summaries(db, 1001)
    assert rows == [
        {
            "id": 12,
            "name": "Bali Trip",
            "currency": "SGD",
            "member_count": 5,
            "last_activity_at": last,
            "is_archived": False,
            "my_role": "owner",
            "owner": {"id": 1001, "first_name": "Ash", "last_name": None, "username": "ash"},
            "archived_at": None,
        },
        {
            "id": 13,
            "name": "Old flat",
            "currency": "SGD",
            "member_count": 2,
            "last_activity_at": last,
            "is_archived": True,
            "my_role": "member",
            "owner": {"id": 1002, "first_name": "Mei", "last_name": None, "username": "mei"},
            "archived_at": archived_on,
        },
    ]
    db.execute.assert_awaited_once()


async def test_get_group_cards_filters_archived_and_attaches_net():
    last = datetime(2026, 9, 26, 10, tzinfo=timezone.utc)
    rows = [
        {
            "id": 12,
            "name": "Bali Trip",
            "currency": "SGD",
            "member_count": 5,
            "last_activity_at": last,
            "is_archived": False,
        },
        {
            "id": 14,
            "name": "Flat 12-34",
            "currency": "SGD",
            "member_count": 3,
            "last_activity_at": last,
            "is_archived": False,
        },
        {
            "id": 13,
            "name": "Old flat",
            "currency": "SGD",
            "member_count": 2,
            "last_activity_at": last,
            "is_archived": True,
        },
    ]
    nets = {12: Decimal("126.4"), 14: Decimal("-18.2")}
    with (
        patch.object(GroupService, "get_group_summaries", AsyncMock(return_value=rows)),
        patch(
            "services.balance_service.BalanceService.get_user_balance_in_group",
            AsyncMock(side_effect=lambda db, gid, uid: {"net_balance": nets[gid]}),
        ) as bal,
    ):
        cards, archived_count = await GroupService.get_group_cards(AsyncMock(), 1001)

    assert archived_count == 1
    assert [c["name"] for c in cards] == ["Bali Trip", "Flat 12-34"]
    assert cards[0]["my_net"] == Decimal("126.4")
    assert cards[1]["my_net"] == Decimal("-18.2")
    assert bal.await_count == 2  # archived group's balance not computed


async def test_get_group_cards_can_return_archived_only():
    last = datetime(2026, 9, 26, 10, tzinfo=timezone.utc)
    rows = [
        {
            "id": 13,
            "name": "Old flat",
            "currency": "SGD",
            "member_count": 2,
            "last_activity_at": last,
            "is_archived": True,
        },
    ]
    with (
        patch.object(GroupService, "get_group_summaries", AsyncMock(return_value=rows)),
        patch(
            "services.balance_service.BalanceService.get_user_balance_in_group",
            AsyncMock(return_value={"net_balance": Decimal("0")}),
        ),
    ):
        cards, archived_count = await GroupService.get_group_cards(AsyncMock(), 1001, archived=True)

    assert archived_count == 1
    assert [c["name"] for c in cards] == ["Old flat"]
    assert cards[0]["my_net"] == Decimal("0")


async def test_summaries_query_scopes_to_my_groups_newest_first():
    db = AsyncMock()
    db.execute.return_value = MagicMock(all=MagicMock(return_value=[]))
    await GroupService.get_group_summaries(db, 1001)
    sql = str(db.execute.await_args.args[0])
    assert "group_members.user_id =" in sql
    assert "is_archived" not in sql.split("WHERE", 1)[1]  # archived groups are not filtered out
    assert "ORDER BY coalesce(" in sql and "groups.created_at) DESC" in sql
