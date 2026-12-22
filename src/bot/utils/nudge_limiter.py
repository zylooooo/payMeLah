from datetime import datetime, timedelta, timezone
from typing import Optional

_COOLDOWN = timedelta(hours=24)
_MAX_KEYS = 1000  # above this, expired entries are dropped

# {(nudger_id, nudgee_id, group_id): datetime of last nudge (UTC)}
_nudge_log: dict[tuple[int, int, int], datetime] = {}


def _key(nudger_id: int, nudgee_id: int, group_id: int) -> tuple[int, int, int]:
    return (nudger_id, nudgee_id, group_id)


def can_nudge(nudger_id: int, nudgee_id: int, group_id: int) -> bool:
    """Return True if the cooldown has expired (or was never set)."""
    last = _nudge_log.get(_key(nudger_id, nudgee_id, group_id))
    if last is None:
        return True
    return datetime.now(timezone.utc) - last >= _COOLDOWN


def claim_nudge(nudger_id: int, nudgee_id: int, group_id: int) -> Optional[datetime]:
    """Start the cooldown now and return the previous timestamp (None if none).

    Synchronous, so check-then-claim is atomic across awaits; undo with restore_nudge.
    """
    key = _key(nudger_id, nudgee_id, group_id)
    now = datetime.now(timezone.utc)
    if len(_nudge_log) > _MAX_KEYS:
        for old in [k for k, v in _nudge_log.items() if now - v >= _COOLDOWN]:
            del _nudge_log[old]
    previous = _nudge_log.get(key)
    _nudge_log[key] = now
    return previous


def restore_nudge(
    nudger_id: int, nudgee_id: int, group_id: int, previous: Optional[datetime]
) -> None:
    """Undo a claim_nudge after a failed send."""
    key = _key(nudger_id, nudgee_id, group_id)
    if previous is None:
        _nudge_log.pop(key, None)
    else:
        _nudge_log[key] = previous


def cooldown_remaining(nudger_id: int, nudgee_id: int, group_id: int) -> Optional[timedelta]:
    """Return the remaining cooldown duration, or None if no cooldown is active."""
    last = _nudge_log.get(_key(nudger_id, nudgee_id, group_id))
    if last is None:
        return None
    elapsed = datetime.now(timezone.utc) - last
    remaining = _COOLDOWN - elapsed
    return remaining if remaining.total_seconds() > 0 else None


def clear_all() -> None:
    """Clear all cooldown records. Used in tests."""
    _nudge_log.clear()
