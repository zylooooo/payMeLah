"""Per-user limits on /api."""

import re

from api import rate_limit as rl
from api.app import create_app
from tests.api_helpers import OTHER, api_client

WRITE = "/api/groups/pending"
BODY = {"name": "Bali Trip", "default_currency": "SGD"}


async def test_writes_over_the_limit_get_429_and_reads_still_work():
    async with api_client() as c:
        for _ in range(rl.MAX_WRITES):
            assert (await c.post(WRITE, json=BODY)).status_code == 200
        r = await c.post(WRITE, json=BODY)
        assert r.status_code == 429
        error = r.json()["error"]
        assert error["code"] == "too_many_requests"  # "rate_limited" is the nudge cooldown
        assert 0 < error["details"]["retry_after_seconds"] <= rl.WINDOW_SECONDS
        assert r.headers["retry-after"] == str(error["details"]["retry_after_seconds"])
        assert (await c.get("/api/me")).status_code == 200


async def test_one_user_cannot_use_up_anothers_allowance():
    async with api_client() as c:
        for _ in range(rl.MAX_WRITES + 1):
            await c.post(WRITE, json=BODY)
    async with api_client(OTHER) as c:
        assert (await c.post(WRITE, json=BODY)).status_code == 200


async def test_unauthenticated_requests_are_401_and_not_counted():
    async with api_client(user=None) as c:
        assert (await c.post(WRITE, json=BODY)).status_code == 401
    assert not rl._log


def test_window_slides_and_rejected_requests_do_not_extend_it():
    for i in range(rl.MAX_WRITES):
        assert rl.retry_after(1, True, now=100 + i) is None
    assert rl.retry_after(1, True, now=130) == 30  # the first one, at 100, leaves at 160
    assert rl.retry_after(1, True, now=159.5) == 1
    assert rl.retry_after(1, True, now=160) is None
    assert rl.retry_after(1, True, now=160) == 1  # the next, at 101, leaves at 161


def test_reads_have_their_own_limit():
    for _ in range(rl.MAX_READS):
        assert rl.retry_after(1, False, now=100) is None
    assert rl.retry_after(1, False, now=100) == rl.WINDOW_SECONDS
    assert rl.retry_after(1, True, now=100) is None


def test_idle_users_are_pruned():
    for uid in range(rl.MAX_KEYS + 1):
        rl.retry_after(uid, False, now=100)
    rl.retry_after(5000, False, now=200)
    assert list(rl._log) == [(5000, False)]


async def test_every_api_route_is_limited(monkeypatch):
    monkeypatch.setattr(rl, "retry_after", lambda *_: 5)
    async with api_client() as c:
        for path, methods in create_app().openapi()["paths"].items():
            for method in methods:
                r = await c.request(method, re.sub(r"{\w+}", "1", path))
                assert r.status_code == 429, (method, path)
