"""Fixed-window rate limiting. Redis when configured (shared across replicas), memory otherwise."""

import logging
import time

from fastapi import Request

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import decode_access_token

log = logging.getLogger("nexus.ratelimit")
_memory: dict[str, tuple[int, int]] = {}
_redis = None


def _redis_client():
    global _redis
    url = get_settings().redis_url
    if url and _redis is None:
        from redis.asyncio import from_url

        _redis = from_url(url, socket_connect_timeout=1, socket_timeout=1)
    return _redis


async def _increment(key: str, window: int) -> int:
    client = _redis_client()
    if client is not None:
        try:
            async with client.pipeline(transaction=True) as pipe:
                pipe.incr(f"rl:{key}:{window}")
                pipe.expire(f"rl:{key}:{window}", 70)
                return int((await pipe.execute())[0])
        except Exception as exc:  # Redis being down must not take the API down
            log.warning("redis unavailable, using in-process rate limiting: %s", exc)
    if len(_memory) > 20_000:
        for k in [k for k, (w, _) in _memory.items() if w != window]:
            _memory.pop(k, None)
    seen, count = _memory.get(key, (window, 0))
    count = count + 1 if seen == window else 1
    _memory[key] = (window, count)
    return count


async def enforce(key: str, limit: int) -> None:
    if not get_settings().rate_limit_enabled:
        return
    now = time.time()
    if await _increment(key, int(now // 60)) > limit:
        retry = 60 - int(now % 60)
        raise AppError(429, "rate_limited", f"Too many requests. Try again in {retry} seconds.", headers={"Retry-After": str(retry)})


def rate_limit(bucket: str):
    async def dependency(request: Request) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        limit = getattr(settings, f"rate_limit_{bucket}_per_minute")
        # Prefer the signed-in user: behind the web server, many people share one address.
        _, _, token = request.headers.get("Authorization", "").partition(" ")
        payload = decode_access_token(token) if token else None
        who = payload["sub"] if payload else request.client.host if request.client else "unknown"
        await enforce(f"{bucket}:{who}", limit)

    return dependency


def reset_memory() -> None:
    _memory.clear()
