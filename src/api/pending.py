"""Pending Mini App group creations, waiting for the creator to pick a chat (spec 3.5).

Two ways to finish one: the Mini App chat picker (requestChat -> chat_shared, keyed by
request_id) or the startgroup link (/start cg_<token> in the chat). Entries outlive their
use so the Mini App can poll the outcome until they expire.
"""

# ponytail: in-memory token store; move to a DB table if we ever run >1 instance.
import secrets
import time
from dataclasses import dataclass

TTL_SECONDS = 30 * 60

# Statuses. A token can be claimed while it is PENDING, NEEDS_BOT or FAILED.
PENDING = "pending"  # waiting for a chat
WORKING = "working"  # claimed; the bot is creating the group
CREATED = "created"  # done, group_id set
NEEDS_BOT = "needs_bot"  # picked a chat the bot is not in; finish via the startgroup link
FAILED = "failed"  # creating the group raised; can be retried
_CLAIMABLE = (PENDING, NEEDS_BOT, FAILED)


@dataclass
class _Entry:
    creator: int
    payload: dict
    expires_at: float
    request_id: int
    status: str = PENDING
    group_id: int | None = None


_pending: dict[str, _Entry] = {}


def create(creator_id: int, payload: dict, now: float | None = None) -> str:
    """Store payload for creator_id and return a fresh token. One live token per creator."""
    now = time.time() if now is None else now
    stale = [t for t, e in _pending.items() if e.creator == creator_id or e.expires_at <= now]
    for t in stale:
        del _pending[t]
    token = secrets.token_urlsafe(16)
    # KeyboardButtonRequestChat.request_id is a signed 32-bit int; lookups also match the creator.
    _pending[token] = _Entry(
        creator_id, payload, now + TTL_SECONDS, secrets.randbelow(2**31 - 1) + 1
    )
    return token


def request_id(token: str) -> int:
    return _pending[token].request_id


def token_for_request(user_id: int, req_id: int) -> str | None:
    """The creator's token for a chat_shared request_id. Another user's id never matches."""
    return next(
        (t for t, e in _pending.items() if e.creator == user_id and e.request_id == req_id), None
    )


def pop(token: str, user_id: int, now: float | None = None) -> dict | None:
    """Claim the token (status WORKING) and return its payload. Single use until released.

    None if unknown, expired, already claimed/created, or user_id isn't the creator
    (who keeps the token)."""
    now = time.time() if now is None else now
    entry = _pending.get(token)
    if entry is None or entry.creator != user_id:
        return None
    if entry.expires_at <= now:
        del _pending[token]
        return None
    if entry.status not in _CLAIMABLE:
        return None
    entry.status = WORKING
    return entry.payload


def release(token: str, status: str, now: float | None = None) -> None:
    """Hand a claimed token back as NEEDS_BOT or FAILED (fresh TTL) so the creator can retry."""
    now = time.time() if now is None else now
    entry = _pending.get(token)
    if entry is not None:
        entry.status, entry.expires_at = status, now + TTL_SECONDS


def finish(token: str, group_id: int) -> None:
    entry = _pending.get(token)
    if entry is not None:
        entry.status, entry.group_id = CREATED, group_id


def status(token: str, user_id: int, now: float | None = None) -> tuple[str, int | None] | None:
    """(status, group_id) for the creator; None if unknown, expired or someone else's."""
    now = time.time() if now is None else now
    entry = _pending.get(token)
    if entry is None or entry.creator != user_id or entry.expires_at <= now:
        return None
    return entry.status, entry.group_id
