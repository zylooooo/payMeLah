"""Pending Mini App group creations, waiting for the bot to be added to a chat (spec 3.5)."""

# ponytail: in-memory token store; move to a DB table if we ever run >1 instance.
import secrets
import time

TTL_SECONDS = 30 * 60

# token -> (creator_id, payload, expires_at)
_pending: dict[str, tuple[int, dict, float]] = {}


def create(creator_id: int, payload: dict, now: float | None = None) -> str:
    """Store payload for creator_id and return a fresh token. One live token per creator."""
    now = time.time() if now is None else now
    stale = [
        t
        for t, (owner, _, expires_at) in _pending.items()
        if owner == creator_id or expires_at <= now
    ]
    for t in stale:
        del _pending[t]
    token = secrets.token_urlsafe(16)
    _pending[token] = (creator_id, payload, now + TTL_SECONDS)
    return token


def restore(token: str, creator_id: int, payload: dict, now: float | None = None) -> None:
    """Put a popped token back (fresh TTL) after a failed attempt so the creator can retry."""
    now = time.time() if now is None else now
    _pending[token] = (creator_id, payload, now + TTL_SECONDS)


def pop(token: str, user_id: int, now: float | None = None) -> dict | None:
    """Single use. None if unknown, expired, or user_id isn't the creator (who keeps the token)."""
    now = time.time() if now is None else now
    entry = _pending.get(token)
    if entry is None or entry[0] != user_id:
        return None
    del _pending[token]
    return entry[1] if entry[2] > now else None
