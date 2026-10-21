import time

import pytest

from api.auth import InitDataError, validate_init_data
from tests.api_helpers import USER, sign_init_data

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
    with pytest.raises(InitDataError):
        validate_init_data(raw, TOKEN, DAY)


def test_future_auth_date_rejected():
    now = 2_000_000_000
    raw = sign_init_data(USER, TOKEN, auth_date=now + 3600)
    with pytest.raises(InitDataError):
        validate_init_data(raw, TOKEN, DAY, now=now)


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
