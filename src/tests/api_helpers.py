"""Shared helpers for API tests. Signs initData exactly the way Telegram does."""

import hashlib
import hmac
import json
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, contextmanager
from decimal import Decimal
from unittest.mock import AsyncMock, patch
from urllib.parse import urlencode

from httpx import ASGITransport, AsyncClient

from api.app import create_app
from api.auth import current_user
from infrastructure.database import db_session
from models import GroupMemberRole

_UNSET = object()

USER = {"id": 1001, "first_name": "Ash", "last_name": None, "username": "ash"}
OTHER = {"id": 1002, "first_name": "Mei", "last_name": None, "username": "mei"}


def sign_init_data(
    user: dict | None, bot_token: str, auth_date: int | str | None = None, **extra: str
) -> str:
    """user=None omits the user field; a str auth_date lets tests sign malformed values."""
    fields = {"auth_date": str(int(time.time()) if auth_date is None else auth_date), **extra}
    if user is not None:
        fields["user"] = json.dumps({k: v for k, v in user.items() if v is not None})
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def user_row(tg: dict = USER, **overrides) -> dict:
    """UserService-shaped dict (User.to_dict())."""
    return {
        "id": tg["id"],
        "username": tg.get("username"),
        "first_name": tg.get("first_name"),
        "last_name": tg.get("last_name"),
        "preferred_currency": "SGD",
        "simplify_debts": True,
        "created_at": "2026-09-01T00:00:00+00:00",
        "updated_at": "2026-09-01T00:00:00+00:00",
        **overrides,
    }


def group_row(id: int = 12, **overrides) -> dict:
    """GroupService.get_group_by_id-shaped dict."""
    return {
        "id": id,
        "name": "Bali Trip",
        "description": None,
        "default_currency": "SGD",
        "telegram_chat_id": -100123,
        "created_by": USER["id"],
        "created_at": "2026-09-01T00:00:00+00:00",
        "updated_at": "2026-09-01T00:00:00+00:00",
        "simplify_debts": True,
        "is_archived": False,
        **overrides,
    }


def expense_row(id: int = 1, **overrides) -> dict:
    """ExpenseService.get_expense_by_id / get_expenses_by_group_id-shaped dict."""
    row = {
        "id": id,
        "group_id": 12,
        "description": "Grab to airport",
        "amount": Decimal("32.40"),
        "currency": "SGD",
        "exchange_rate": Decimal("1"),
        "payer_id": OTHER["id"],
        "expense_date": "2026-09-26",
        "category": "transport",
        "split_type": "equal",
        "created_by": OTHER["id"],
        "created_at": "2026-09-26T06:40:00+00:00",
        "updated_at": "2026-09-26T06:40:00+00:00",
        "is_settled": False,
    }
    return {**row, **overrides}


@asynccontextmanager
async def api_client(
    user: dict | None = USER, db: AsyncMock | None = None
) -> AsyncIterator[AsyncClient]:
    """create_app() with the DB mocked and, unless user=None, auth replaced by that user."""
    app = create_app()
    session = db or AsyncMock()

    async def _db():
        yield session

    app.dependency_overrides[db_session] = _db
    if user is not None:
        app.dependency_overrides[current_user] = lambda: user_row(user)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@contextmanager
def as_member(role: GroupMemberRole | None, group=_UNSET):
    """Patch the guard's lookups. role=None → non-member; group=None → group doesn't exist."""
    g = group_row() if group is _UNSET else group
    with (
        patch("api.deps.GroupService.get_member_role", AsyncMock(return_value=role)),
        patch("api.deps.GroupService.get_group_by_id", AsyncMock(return_value=g)),
    ):
        yield
