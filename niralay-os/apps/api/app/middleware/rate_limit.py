"""
In-memory sliding-window rate limiter for unauthenticated endpoints.

Used as a FastAPI dependency on /public/* routes. State is per process, so
with N API workers the effective limit is N x the configured value. That is
fine as an abuse brake; put a CDN/WAF in front for hard guarantees.
"""

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

from app.core.settings import get_settings


class SlidingWindowLimiter:
    def __init__(self, limit_attr: str, window_seconds: int = 60) -> None:
        self._limit_attr = limit_attr
        self._window = window_seconds
        self._hits: "dict[str, deque[float]]" = defaultdict(deque)
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def __call__(self, request: Request) -> None:
        cfg = get_settings()
        limit = getattr(cfg, self._limit_attr)
        if limit <= 0:  # 0 disables limiting
            return
        key = client_ip(request, cfg.TRUST_PROXY_HEADERS)
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > self._window:
                hits.popleft()
            if len(hits) >= limit:
                retry_after = max(1, int(self._window - (now - hits[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please try again shortly.",
                    headers={"Retry-After": str(retry_after)},
                )
            hits.append(now)


def client_ip(request: Request, trust_proxy: bool) -> str:
    if trust_proxy:
        # The last entry is the one appended by our own proxy; earlier ones
        # are client-supplied and spoofable.
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


public_read_limiter = SlidingWindowLimiter("PUBLIC_READ_RATE_LIMIT_PER_MINUTE")
public_booking_limiter = SlidingWindowLimiter("PUBLIC_BOOKING_RATE_LIMIT_PER_MINUTE")
