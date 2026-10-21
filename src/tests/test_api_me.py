from unittest.mock import AsyncMock, patch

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
