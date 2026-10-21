"""Telegram Mini App initData validation (https://core.telegram.org/bots/webapps)."""

import hashlib
import hmac
import json
import logging
import time
from typing import Annotated
from urllib.parse import parse_qsl

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.errors import ApiError
from config import BOT_API_TOKEN, INIT_DATA_MAX_AGE
from infrastructure.database import db_session
from services import UserService
from shared import UserAlreadyExistsException

logger = logging.getLogger(__name__)

_UNAUTHORIZED = "Open PayMeLah from Telegram to continue."


class InitDataError(ValueError):
    """initData is missing, malformed, forged or expired. Never include the raw value."""


def validate_init_data(raw: str, bot_token: str, max_age: int, now: float | None = None) -> dict:
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True)
    except ValueError as e:
        raise InitDataError("malformed") from e
    keys = [k for k, _ in pairs]
    if len(keys) != len(set(keys)):
        raise InitDataError("duplicate field")
    data = dict(pairs)
    received = data.pop("hash", "")
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    # Compare bytes: compare_digest raises TypeError on non-ASCII str.
    if not hmac.compare_digest(expected.encode(), received.encode()):
        raise InitDataError("bad hash")
    try:
        auth_date = int(data["auth_date"])
        user = json.loads(data["user"])
        int(user["id"])
    except (KeyError, ValueError, TypeError) as e:
        raise InitDataError("missing or invalid fields") from e
    # Also reject future dates (60s clock-skew allowance), or a far-future auth_date never expires.
    if not -60 <= (time.time() if now is None else now) - auth_date <= max_age:
        raise InitDataError("expired")
    data["user"] = user
    return data


async def current_user(request: Request, db: Annotated[AsyncSession, Depends(db_session)]) -> dict:
    """The caller, identified ONLY by verified initData; created or refreshed on every request."""
    scheme, _, raw = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "tma" or not raw:
        raise ApiError(401, "unauthorized", _UNAUTHORIZED)
    try:
        tg_user = validate_init_data(raw, BOT_API_TOKEN, INIT_DATA_MAX_AGE)["user"]
    except InitDataError as e:
        logger.info("Rejected initData: %s", e)  # reason only, never the raw value
        raise ApiError(401, "unauthorized", _UNAUTHORIZED) from None
    return await _sync_user(db, tg_user)


async def _sync_user(db: AsyncSession, tg_user: dict) -> dict:
    user_id = int(tg_user["id"])
    fields = {k: tg_user.get(k) for k in ("username", "first_name", "last_name")}
    user = await UserService.get_user_by_id(db, user_id)
    if user is None:
        try:
            return await UserService.create_user(db, user_id, **fields)
        except (IntegrityError, UserAlreadyExistsException):
            await db.rollback()  # a parallel first request won the insert
            return await UserService.get_user_by_id(db, user_id)
    # update_user ignores None values, so only send real changes.
    changed = {k: v for k, v in fields.items() if v is not None and v != user[k]}
    return await UserService.update_user(db, user_id, changed) if changed else user
