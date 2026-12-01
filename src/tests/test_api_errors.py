"""Every error leaves the API as {"error": {"code", "message", "details"}} (spec §4.3)."""

from decimal import Decimal

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from api.errors import EXCEPTION_MAP, ApiError, not_found, register_error_handlers
from shared import (
    ExchangeRateUnavailableException,
    ExpenseNotFoundException,
    OutstandingBalanceException,
)


def _app(exc: Exception) -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/boom")
    async def boom():
        raise exc

    class Body(BaseModel):
        n: int

    @app.post("/body")
    async def body(b: Body):
        return b

    return app


async def _get(app: FastAPI, method: str = "GET", url: str = "/boom", **kw):
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://t") as c:
        return await c.request(method, url, **kw)


@pytest.mark.parametrize("exc_type,expected", EXCEPTION_MAP.items())
async def test_domain_exceptions_map_to_status_and_code(exc_type, expected):
    exc = (
        exc_type(Decimal("-12.5"), "SGD")
        if exc_type is OutstandingBalanceException
        else exc_type("nope")
    )
    r = await _get(_app(exc))
    assert (r.status_code, r.json()["error"]["code"]) == expected


async def test_outstanding_balance_carries_amount_and_currency():
    r = await _get(_app(OutstandingBalanceException(Decimal("-12.5"), "SGD")))
    assert r.json()["error"]["details"] == {"amount": "-12.50", "currency": "SGD"}


async def test_empty_domain_message_gets_a_neutral_fallback():
    r = await _get(_app(ExpenseNotFoundException()))
    assert r.json()["error"]["message"] == "Request failed"


async def test_api_error_passes_through():
    r = await _get(_app(ApiError(429, "rate_limited", "Slow down", {"retry_after_seconds": 5})))
    assert r.status_code == 429
    assert r.json() == {
        "error": {
            "code": "rate_limited",
            "message": "Slow down",
            "details": {"retry_after_seconds": 5},
        }
    }


async def test_not_found_helper():
    r = await _get(_app(not_found()))
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"


async def test_request_validation_is_422_without_echoing_input():
    r = await _get(_app(ValueError()), "POST", "/body", json={"n": "not-a-number"})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation"
    assert "not-a-number" not in r.text
    assert err["details"]["errors"][0]["loc"] == ["body", "n"]


async def test_unknown_route_is_json_404():
    r = await _get(_app(ValueError()), url="/nope")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"


async def test_unexpected_exception_is_generic_500():
    r = await _get(_app(RuntimeError("SELECT * FROM secrets")))
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "internal"
    assert "SELECT" not in r.text


async def test_rate_unavailable_is_503_with_message():
    msg = "Couldn't get the SGD → MYR exchange rate right now. Please try again in a few minutes."
    r = await _get(_app(ExchangeRateUnavailableException(msg)))
    assert r.status_code == 503
    assert r.json() == {"error": {"code": "rate_unavailable", "message": msg, "details": None}}
