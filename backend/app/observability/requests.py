"""Request IDs, security headers and measured request metrics.

Written as plain ASGI middleware so streaming responses are never buffered."""

import asyncio
import logging
import re
import time
import uuid

from sqlalchemy import insert

from app.db.models import RequestMetric
from app.db.session import session_factory
from app.observability.tracing import span

log = logging.getLogger("nexus.request")
_buffer: list[dict] = []
_REQUEST_ID = re.compile(r"^[A-Za-z0-9\-]{8,64}$")
_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-resource-policy", b"same-site"),
]


def _template(scope) -> str | None:
    """The matched path with IDs replaced by parameter names, so metrics group by endpoint."""
    if scope.get("route") is None:
        return None
    path = scope["path"]
    for name, value in (scope.get("path_params") or {}).items():
        path = path.replace(str(value), f"{{{name}}}")
    return path


class RequestContextMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        incoming = dict(scope["headers"]).get(b"x-request-id", b"").decode("latin-1")
        request_id = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        state = scope.setdefault("state", {})
        state["request_id"] = request_id
        status = 500
        started = time.perf_counter()

        async def send_with_headers(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"] = [*message.get("headers", []), (b"x-request-id", request_id.encode()), *_HEADERS]
            await send(message)

        try:
            with span("http.request", method=scope["method"], request_id=request_id) as current:
                await self.app(scope, receive, send_with_headers)
                # The route template, not the raw path, which can contain an invitation token.
                current.set_attribute("http.route", _template(scope) or "unmatched")
                current.set_attribute("http.status_code", status)
        finally:
            duration = (time.perf_counter() - started) * 1000
            route = _template(scope)
            if route and "/health" not in route:
                _buffer.append({
                    "organization_id": state.get("organization_id"), "method": scope["method"], "route": route[:160], "status": status, "duration_ms": duration,
                })
                log.info("request", extra={"request_id": request_id, "method": scope["method"], "route": route, "status": status, "duration_ms": round(duration, 1)})


async def flush() -> None:
    global _buffer
    rows, _buffer = _buffer, []
    if not rows:
        return
    try:
        async with session_factory()() as db:
            await db.execute(insert(RequestMetric), rows)
            await db.commit()
    except Exception as exc:
        log.warning("could not store %d request metrics: %s", len(rows), exc)


async def flush_forever(interval: float = 5) -> None:
    while True:
        await asyncio.sleep(interval)
        await flush()
