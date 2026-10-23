from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy.exc import IntegrityError

from api.auth import _sync_user
from config import BOT_API_TOKEN
from tests.api_helpers import USER, api_client, sign_init_data, user_row


async def test_me_returns_profile_with_display_name():
    async with api_client(USER) as c:
        r = await c.get("/api/me")
    assert r.status_code == 200
    assert r.json() == {
        "id": 1001,
        "first_name": "Ash",
        "last_name": None,
        "username": "ash",
        "display_name": "Ash",
        "preferred_currency": "SGD",
        "simplify_debts": True,
    }


async def test_me_without_header_is_401():
    async with api_client(user=None) as c:
        r = await c.get("/api/me")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"


async def test_me_with_wrong_scheme_is_401():
    raw = sign_init_data(USER, BOT_API_TOKEN)
    async with api_client(user=None) as c:
        r = await c.get("/api/me", headers={"Authorization": f"Bearer {raw}"})
    assert r.status_code == 401


async def test_me_with_forged_init_data_is_401():
    raw = sign_init_data(USER, "999:not-our-bot")
    async with api_client(user=None) as c:
        r = await c.get("/api/me", headers={"Authorization": f"tma {raw}"})
    assert r.status_code == 401


@patch("api.auth.UserService")
async def test_me_with_valid_init_data_creates_user(svc):
    svc.get_user_by_id = AsyncMock(return_value=None)
    svc.create_user = AsyncMock(return_value=user_row(USER))
    raw = sign_init_data(USER, BOT_API_TOKEN)
    async with api_client(user=None) as c:
        r = await c.get("/api/me", headers={"Authorization": f"tma {raw}"})
    assert r.status_code == 200
    svc.create_user.assert_awaited_once()
    assert svc.create_user.await_args.args[1] == 1001  # id from initData, never the request


@patch("api.auth.UserService")
async def test_sync_user_updates_changed_names_only(svc):
    svc.get_user_by_id = AsyncMock(return_value=user_row(USER))
    svc.update_user = AsyncMock(return_value=user_row(USER, first_name="Ashley"))
    db = AsyncMock()
    await _sync_user(db, {**USER, "first_name": "Ashley"})
    svc.update_user.assert_awaited_once_with(db, 1001, {"first_name": "Ashley"})


@patch("api.auth.UserService")
async def test_sync_user_unchanged_does_not_write(svc):
    svc.get_user_by_id = AsyncMock(return_value=user_row(USER))
    svc.update_user = AsyncMock()
    await _sync_user(AsyncMock(), USER)
    svc.update_user.assert_not_awaited()


@patch("api.auth.UserService")
async def test_sync_user_concurrent_first_launch_reads_existing_row(svc):
    """Home fires 3 requests at once for a new user; the losing insert must not 500."""
    svc.get_user_by_id = AsyncMock(side_effect=[None, user_row(USER)])
    svc.create_user = AsyncMock(side_effect=IntegrityError("insert", {}, Exception()))
    db = AsyncMock()
    assert (await _sync_user(db, USER))["id"] == 1001
    db.rollback.assert_awaited_once()


UPDATE_USER = "api.routers.me.UserService.update_user"


async def test_update_me_changes_preferences():
    updated = user_row(USER, preferred_currency="MYR", simplify_debts=False)
    with patch(UPDATE_USER, new=AsyncMock(return_value=updated)) as update:
        async with api_client(USER) as c:
            r = await c.patch(
                "/api/me", json={"preferred_currency": "myr", "simplify_debts": False}
            )
    assert r.status_code == 200
    assert r.json() == {
        "id": 1001,
        "first_name": "Ash",
        "last_name": None,
        "username": "ash",
        "display_name": "Ash",
        "preferred_currency": "MYR",
        "simplify_debts": False,
    }
    update.assert_awaited_once()
    _db, user_id, changes = update.await_args.args
    assert user_id == USER["id"]  # identity from initData, never the body
    assert changes == {"preferred_currency": "MYR", "simplify_debts": False}


@pytest.mark.parametrize("body", [{}, {"preferred_currency": None}, {"simplify_debts": None}])
async def test_update_me_empty_or_null_is_a_no_op(body):
    with patch(UPDATE_USER, new=AsyncMock(return_value=user_row(USER))) as update:
        async with api_client(USER) as c:
            r = await c.patch("/api/me", json=body)
    assert r.status_code == 200
    assert update.await_args.args[2] == {}  # never writes NULL into NOT NULL columns


@pytest.mark.parametrize(
    "body",
    [{"preferred_currency": "QQQ"}, {"preferred_currency": "SG"}, {"preferred_currency": 123}],
)
async def test_update_me_bad_currency_422(body):
    with patch(UPDATE_USER, new=AsyncMock()) as update:
        async with api_client(USER) as c:
            r = await c.patch("/api/me", json=body)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    update.assert_not_awaited()


@pytest.mark.parametrize("value", ["false", "yes", 0, 1])
async def test_update_me_non_bool_simplify_422(value):
    with patch(UPDATE_USER, new=AsyncMock()) as update:
        async with api_client(USER) as c:
            r = await c.patch("/api/me", json={"simplify_debts": value})
    assert r.status_code == 422
    update.assert_not_awaited()


@pytest.mark.parametrize(
    "body",
    [
        {"nickname": "x"},
        {"id": 999},
        {"first_name": "Hacker"},
        {"last_name": "Hacker"},
        {"username": "admin"},
        {"simplify_debts": True, "id": 999},
    ],
)
async def test_update_me_rejects_unknown_and_identity_fields_422(body):
    with patch(UPDATE_USER, new=AsyncMock()) as update:
        async with api_client(USER) as c:
            r = await c.patch("/api/me", json=body)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation"
    update.assert_not_awaited()


async def test_update_me_unauthenticated_401():
    with patch(UPDATE_USER, new=AsyncMock()) as update:
        async with api_client(user=None) as c:  # real current_user, no Authorization header
            r = await c.patch("/api/me", json={"simplify_debts": False})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"
    update.assert_not_awaited()
