"""Per-user request limits for /api, applied to every router in api.app."""

import math
import time
from collections import deque

from fastapi import Request

from api.deps import CurrentUser
from api.errors import ApiError

WINDOW_SECONDS = 60
# Most writes post to the group chat, and Telegram allows a bot about 20 messages a minute per group.
MAX_WRITES = 20
# Far above normal use (a screen loads a handful of queries); stops scripts recomputing balances.
MAX_READS = 300
MAX_KEYS = 1000  # above this, idle users are dropped

# ponytail: in-memory, like the bot's limiters; move to a shared store if we ever run >1 instance.
_log: dict[tuple[int, bool], deque[float]] = {}  # (user id, is write) -> accepted request times


def retry_after(user_id: int, write: bool, now: float | None = None) -> int | None:
    """Count one request. None if it is allowed, else the whole seconds until the next one is."""
    now = time.monotonic() if now is None else now
    cutoff = now - WINDOW_SECONDS
    if len(_log) > MAX_KEYS:
        for key in [k for k, times in _log.items() if times[-1] <= cutoff]:
            del _log[key]
    times = _log.setdefault((user_id, write), deque())
    while times and times[0] <= cutoff:
        times.popleft()
    if len(times) >= (MAX_WRITES if write else MAX_READS):
        return math.ceil(times[0] - cutoff)
    times.append(now)
    return None


async def rate_limit(request: Request, user: CurrentUser) -> None:
    wait = retry_after(user["id"], request.method not in ("GET", "HEAD"))
    if wait is not None:
        # Not "rate_limited": the Mini App reads that code as the 24 h nudge cooldown.
        raise ApiError(
            429,
            "too_many_requests",
            "You're going too fast. Wait a minute and try again.",
            {"retry_after_seconds": wait},
        )
