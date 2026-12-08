"""Plan 5 API tests: the create-group hand-off, invite preview and join (non-member routes)."""

from unittest.mock import AsyncMock, patch

import pytest

from api import pending
from config import BOT_NAME
from shared import GroupMemberAlreadyExistsException, UnauthorizedGroupJoinException
from tests.api_helpers import api_client, group_row

BODY = {"name": " Bali Trip ", "default_currency": "sgd", "simplify_debts": False}


@pytest.fixture(autouse=True)
def _empty_store():
    pending._pending.clear()
    yield
    pending._pending.clear()


async def test_create_pending_group_returns_startgroup_url_bound_to_caller():
    async with api_client() as c:
        r = await c.post("/api/groups/pending", json=BODY)
    assert r.status_code == 200
    url = r.json()["startgroup_url"]
    prefix = f"https://t.me/{BOT_NAME}?startgroup=cg_"
    assert url.startswith(prefix)
    token = url.removeprefix(prefix)
    assert r.json()["token"] == token
    assert r.json()["chat_button_id"] is None  # no bot in tests: Mini App uses startgroup_url
    assert pending.pop(token, 1002) is None  # not the caller
    assert pending.pop(token, 1001) == {
        "name": "Bali Trip",
        "description": None,
        "default_currency": "SGD",
        "simplify_debts": False,
    }


@pytest.mark.parametrize(
    "body",
    [
        {**BODY, "name": ""},
        {**BODY, "name": "x" * 256},
        {**BODY, "description": "x" * 1001},
        {**BODY, "default_currency": "ZZZ"},
        {**BODY, "telegram_chat_id": -100},
        {"default_currency": "SGD"},
    ],
)
async def test_create_pending_group_validation_422(body):
    async with api_client() as c:
        r = await c.post("/api/groups/pending", json=body)
    assert r.status_code == 422
    assert pending._pending == {}


async def test_create_pending_group_requires_auth():
    async with api_client(user=None) as c:
        r = await c.post("/api/groups/pending", json=BODY)
    assert r.status_code == 401


GROUPS = "api.routers.groups"
OTHER_TG = {"id": 1003, "first_name": "Raj", "last_name": None, "username": "raj"}  # not a member
ROWS = [  # get_group_members_with_details shape: "id" is the GroupMember row id
    {
        "id": 1,
        "group_id": 12,
        "user_id": 1001,
        "role": "owner",
        "joined_at": "2026-09-01T00:00:00+00:00",
        "username": "ash",
        "first_name": "Ash",
        "last_name": "Loo",
    },
    {
        "id": 2,
        "group_id": 12,
        "user_id": 1002,
        "role": "member",
        "joined_at": "2026-09-02T00:00:00+00:00",
        "username": "mei",
        "first_name": "Mei",
        "last_name": None,
    },
]


GROUP = group_row()


def _lookups(group=GROUP, member=False, chat_ids=None):
    return (
        patch(f"{GROUPS}.GroupService.get_group_by_id", AsyncMock(return_value=group)),
        patch(f"{GROUPS}.GroupService.is_member", AsyncMock(return_value=member)),
        patch(
            f"{GROUPS}.GroupService.get_group_members_with_details", AsyncMock(return_value=ROWS)
        ),
        patch(f"{GROUPS}.get_telegram_group_member_ids", AsyncMock(return_value=chat_ids)),
    )


async def _get_invite(**kw):
    a, b, c, d = _lookups(**kw)
    with a, b, c, d:
        async with api_client(user=OTHER_TG) as client:
            return await client.get("/api/groups/12/invite")


async def test_get_invite_non_member_not_in_chat_404():
    r = await _get_invite(chat_ids=None)
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"


async def test_get_invite_missing_group_404():
    r = await _get_invite(group=None)
    assert r.status_code == 404


async def test_get_invite_for_someone_in_the_chat():
    r = await _get_invite(chat_ids=[1001, 1003])
    assert r.status_code == 200
    body = r.json()
    assert body == {
        "id": 12,
        "name": "Bali Trip",
        "currency": "SGD",
        "member_count": 2,
        "owner_name": "Ash Loo",
        "already_member": False,
        "members": [
            {"id": 1001, "display_name": "Ash Loo", "username": "ash"},
            {"id": 1002, "display_name": "Mei", "username": "mei"},
        ],
    }


async def test_get_invite_member_skips_telegram_and_is_flagged():
    a, b, c, d = _lookups(member=True)
    with a, b, c, d as tg:
        async with api_client() as client:
            r = await client.get("/api/groups/12/invite")
    assert r.json()["already_member"] is True
    tg.assert_not_awaited()


async def test_get_invite_rejects_out_of_range_id():
    async with api_client() as c:
        r = await c.get("/api/groups/99999999999/invite")
    assert r.status_code == 422


async def _join(join=None, **kw):
    a, _, _, d = _lookups(**kw)
    join = join or AsyncMock(return_value=True)
    with (
        a,
        d,
        patch(f"{GROUPS}.GroupService.join_group", join),
        patch(f"{GROUPS}.notify_group", new_callable=AsyncMock) as notify,
    ):
        async with api_client(user=OTHER_TG) as client:
            r = await client.post("/api/groups/12/join")
    return r, join, notify


async def test_join_group_missing_group_404():
    r, join, notify = await _join(group=None)
    assert r.status_code == 404
    join.assert_not_awaited()
    notify.assert_not_called()


async def test_join_group_success_posts_the_join_message():
    r, join, notify = await _join(chat_ids=[1001, 1003])
    assert r.status_code == 204
    _, group_id, user_arg, chat_ids = join.await_args.args
    assert (group_id, chat_ids) == (12, [1001, 1003])
    assert user_arg["id"] == 1003  # identity from initData, never the body
    bot, chat_id, text, buttons = notify.call_args.args
    assert (bot, chat_id) == (None, -100123)
    assert text == "<b>Raj</b> has joined the expense group <b>Bali Trip</b>!"
    assert buttons[0][0] == "Open Bali Trip" and buttons[0][1].endswith("?startapp=g12")


async def test_join_group_not_in_chat_is_indistinguishable_from_missing():
    denied = AsyncMock(side_effect=UnauthorizedGroupJoinException("not in chat"))
    r, join, notify = await _join(join=denied, chat_ids=None)
    missing, _, _ = await _join(group=None)
    assert r.status_code == 404
    assert r.json() == missing.json()  # no existence oracle
    assert join.await_args.args[3] == []  # None from the helper becomes "no verified ids"
    notify.assert_not_called()


async def test_join_group_already_member_409():
    dup = AsyncMock(side_effect=GroupMemberAlreadyExistsException("already"))
    r, _, notify = await _join(join=dup, chat_ids=[1003])
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "conflict"
    notify.assert_not_called()


async def test_join_group_with_bot_disabled_fails_closed_404():
    """Real helper + app.state.bot None: can't verify the chat, so the service refuses."""
    with (
        patch(f"{GROUPS}.GroupService.get_group_by_id", AsyncMock(return_value=group_row())),
        patch(
            f"{GROUPS}.GroupService.join_group",
            AsyncMock(side_effect=UnauthorizedGroupJoinException("not in chat")),
        ) as join,
    ):
        async with api_client(user=OTHER_TG) as client:
            r = await client.post("/api/groups/12/join")
    assert r.status_code == 404
    assert join.await_args.args[3] == []


async def test_prepare_chat_button_asks_telegram_for_a_group_picker_bound_to_the_user():
    from api.routers.groups import _prepare_chat_button

    bot = AsyncMock()
    bot.do_api_request.return_value = {"id": "btn42"}
    assert await _prepare_chat_button(bot, 1001, 777) == "btn42"
    endpoint = bot.do_api_request.await_args.args[0]
    kwargs = bot.do_api_request.await_args.kwargs["api_kwargs"]
    assert endpoint == "savePreparedKeyboardButton"
    assert kwargs["user_id"] == 1001
    assert kwargs["button"]["request_chat"] == {"request_id": 777, "chat_is_channel": False}


async def test_prepare_chat_button_failure_falls_back_to_none():
    from api.routers.groups import _prepare_chat_button

    bot = AsyncMock()
    bot.do_api_request.side_effect = RuntimeError("Bad Request: method not found")
    assert await _prepare_chat_button(bot, 1001, 777) is None
    assert await _prepare_chat_button(None, 1001, 777) is None


async def test_pending_status_is_visible_only_to_its_creator():
    token = pending.create(1001, {"name": "x"})
    async with api_client() as c:  # USER is 1001
        r = await c.get(f"/api/groups/pending/{token}")
    assert r.status_code == 200
    assert r.json() == {"status": "pending", "group_id": None}
    other = pending.create(1002, {"name": "y"})
    async with api_client() as c:
        r = await c.get(f"/api/groups/pending/{other}")
        assert r.status_code == 404
        assert (await c.get("/api/groups/pending/nope")).status_code == 404
