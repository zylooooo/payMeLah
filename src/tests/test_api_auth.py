import logging
import time

import pytest

from api.auth import InitDataError, InitDataExpiredError, validate_init_data
from config import BOT_API_TOKEN, INIT_DATA_MAX_AGE
from tests.api_helpers import USER, api_client, sign_init_data

TOKEN = "123456:test-token"
DAY = 86400


def test_valid_init_data_returns_parsed_user():
    raw = sign_init_data(USER, TOKEN, start_param="g12")
    data = validate_init_data(raw, TOKEN, DAY)
    assert data["user"]["id"] == 1001
    assert data["start_param"] == "g12"


def test_wrong_bot_token_rejected():
    with pytest.raises(InitDataError):
        validate_init_data(sign_init_data(USER, "999:other"), TOKEN, DAY)


def test_tampered_field_rejected():
    raw = sign_init_data(USER, TOKEN).replace("1001", "1002")
    with pytest.raises(InitDataError):
        validate_init_data(raw, TOKEN, DAY)


def test_expired_auth_date_rejected():
    raw = sign_init_data(USER, TOKEN, auth_date=int(time.time()) - DAY - 1)
    with pytest.raises(InitDataExpiredError):
        validate_init_data(raw, TOKEN, DAY)


def test_future_auth_date_rejected_but_not_as_expired():
    now = 2_000_000_000
    raw = sign_init_data(USER, TOKEN, auth_date=now + 3600)
    with pytest.raises(InitDataError) as e:
        validate_init_data(raw, TOKEN, DAY, now=now)
    assert not isinstance(e.value, InitDataExpiredError)


def test_old_but_forged_init_data_is_not_reported_as_expired():
    raw = sign_init_data(USER, "999:other", auth_date=int(time.time()) - DAY - 1)
    with pytest.raises(InitDataError) as e:
        validate_init_data(raw, TOKEN, DAY)
    assert not isinstance(e.value, InitDataExpiredError)


async def _code(raw: str | None) -> tuple[int, str]:
    headers = {} if raw is None else {"Authorization": f"tma {raw}"}
    async with api_client(user=None) as c:
        r = await c.get("/api/me", headers=headers)
    return r.status_code, r.json()["error"]["code"]


async def test_api_old_signed_init_data_is_session_expired():
    old = sign_init_data(USER, BOT_API_TOKEN, auth_date=int(time.time()) - INIT_DATA_MAX_AGE - 5)
    assert await _code(old) == (401, "session_expired")


@pytest.mark.parametrize(
    "raw",
    [
        sign_init_data(
            USER, "999:other", auth_date=int(time.time()) - INIT_DATA_MAX_AGE - 5
        ),  # forged + old
        sign_init_data(USER, BOT_API_TOKEN, auth_date=int(time.time()) + 3600),  # future-dated
        "garbage",
        None,  # no header
    ],
)
async def test_api_every_other_failure_stays_unauthorized(raw):
    assert await _code(raw) == (401, "unauthorized")


def test_max_age_boundary_accepted():
    now = 2_000_000_000
    raw = sign_init_data(USER, TOKEN, auth_date=now - DAY)
    assert validate_init_data(raw, TOKEN, DAY, now=now)["user"]["id"] == 1001


@pytest.mark.parametrize(
    "raw",
    [
        "",  # empty
        "garbage",  # not a query string
        "auth_date=1&hash=é",  # non-ASCII hash must not raise TypeError
        "user=%7B%7D&hash=abc&hash=def",  # duplicated hash
    ],
)
def test_malformed_input_rejected(raw):
    with pytest.raises(InitDataError):
        validate_init_data(raw, TOKEN, DAY)


def test_signed_but_missing_user_rejected():
    with pytest.raises(InitDataError):
        validate_init_data(sign_init_data(None, TOKEN), TOKEN, DAY)


def test_signed_but_non_numeric_auth_date_rejected():
    with pytest.raises(InitDataError):
        validate_init_data(sign_init_data(USER, TOKEN, auth_date="x"), TOKEN, DAY)


def test_signed_but_user_without_id_rejected():
    with pytest.raises(InitDataError):
        validate_init_data(sign_init_data({"first_name": "Ash"}, TOKEN), TOKEN, DAY)


async def test_expired_log_has_age_not_raw_value(caplog):
    caplog.set_level(logging.INFO, logger="api.auth")
    old = sign_init_data(USER, BOT_API_TOKEN, auth_date=int(time.time()) - 34 * 3600 - 5)
    assert await _code(old) == (401, "session_expired")
    assert "Rejected initData: expired (34h old)" in caplog.text
    assert "hash=" not in caplog.text and str(USER["id"]) not in caplog.text
