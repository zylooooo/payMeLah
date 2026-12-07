"""Pending Mini App group creations (spec 3.5, security item 8)."""

import pytest

from api import pending

PAYLOAD = {"name": "Bali", "description": None, "default_currency": "SGD", "simplify_debts": True}
T0 = 1_000_000.0


@pytest.fixture(autouse=True)
def _empty_store():
    pending._pending.clear()
    yield
    pending._pending.clear()


def test_token_is_urlsafe_and_unguessable_length():
    token = pending.create(1001, PAYLOAD, now=T0)
    assert len(token) >= 22
    assert all(c.isalnum() or c in "-_" for c in token)


def test_creator_gets_payload_once():
    token = pending.create(1001, PAYLOAD, now=T0)
    assert pending.pop(token, 1001, now=T0 + 1) == PAYLOAD
    assert pending.pop(token, 1001, now=T0 + 2) is None


def test_other_user_gets_nothing_and_cannot_burn_it():
    token = pending.create(1001, PAYLOAD, now=T0)
    assert pending.pop(token, 1002, now=T0 + 1) is None
    assert pending.pop(token, 1001, now=T0 + 2) == PAYLOAD


def test_expired_token_is_rejected_and_dropped():
    token = pending.create(1001, PAYLOAD, now=T0)
    assert pending.pop(token, 1001, now=T0 + pending.TTL_SECONDS + 1) is None
    assert token not in pending._pending


def test_unknown_token():
    assert pending.pop("nope", 1001, now=T0) is None


def test_new_token_replaces_the_creators_previous_one():
    first = pending.create(1001, PAYLOAD, now=T0)
    second = pending.create(1001, {**PAYLOAD, "name": "Bali 2"}, now=T0 + 5)
    assert pending.pop(first, 1001, now=T0 + 6) is None
    assert pending.pop(second, 1001, now=T0 + 6)["name"] == "Bali 2"


def test_create_purges_expired_tokens_of_other_users():
    pending.create(1002, PAYLOAD, now=T0)
    pending.create(1001, PAYLOAD, now=T0 + pending.TTL_SECONDS + 1)
    assert len(pending._pending) == 1


def test_request_id_is_int32_and_only_matches_its_creator():
    token = pending.create(1001, PAYLOAD, now=T0)
    rid = pending.request_id(token)
    assert 0 < rid < 2**31
    assert pending.token_for_request(1001, rid) == token
    assert pending.token_for_request(1002, rid) is None


def test_replacing_a_token_drops_its_request_id():
    first = pending.create(1001, PAYLOAD, now=T0)
    rid = pending.request_id(first)
    pending.create(1001, PAYLOAD, now=T0 + 1)
    assert pending.token_for_request(1001, rid) is None


def test_status_follows_claim_release_and_finish():
    token = pending.create(1001, PAYLOAD, now=T0)
    assert pending.status(token, 1001, now=T0) == (pending.PENDING, None)
    assert pending.status(token, 1002, now=T0) is None  # someone else's
    pending.pop(token, 1001, now=T0)
    assert pending.status(token, 1001, now=T0) == (pending.WORKING, None)
    assert pending.pop(token, 1001, now=T0) is None  # claimed: no second claim
    pending.release(token, pending.NEEDS_BOT, now=T0)
    assert pending.pop(token, 1001, now=T0) == PAYLOAD  # released: claimable again
    pending.finish(token, 12)
    assert pending.status(token, 1001, now=T0) == (pending.CREATED, 12)
    assert pending.pop(token, 1001, now=T0) is None  # done
    assert pending.status(token, 1001, now=T0 + pending.TTL_SECONDS + 1) is None  # expired
