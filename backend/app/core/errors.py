"""One error shape for the whole API: {"error": {"code", "message", "request_id", "details"?}}."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("nexus.errors")


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None, headers=None):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.details, self.headers = details, headers


def not_found(what: str = "Resource") -> AppError:
    # Also used when a record exists but belongs to someone else, so existence is never revealed.
    return AppError(404, "not_found", f"{what} was not found, or you don't have access to it.")


def forbidden(message: str = "Your role doesn't allow this action.") -> AppError:
    return AppError(403, "forbidden", message)


def bad_request(code: str, message: str, details: dict | None = None) -> AppError:
    return AppError(400, code, message, details)


def conflict(code: str, message: str, details: dict | None = None) -> AppError:
    return AppError(409, code, message, details)


def _body(request: Request, code: str, message: str, details=None) -> dict:
    error = {"code": code, "message": message, "request_id": getattr(request.state, "request_id", None)}
    if details:
        error["details"] = details
    return {"error": error}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(request: Request, exc: AppError):
        return JSONResponse(_body(request, exc.code, exc.message, exc.details), exc.status, exc.headers)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        return JSONResponse(_body(request, "http_error", str(exc.detail)), exc.status_code, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        # Never echo submitted values back: they may contain passwords.
        fields = {".".join(str(p) for p in e["loc"][1:]) or "body": e["msg"].removeprefix("Value error, ") for e in exc.errors()}
        first = next(iter(fields.values()), "Invalid input")
        return JSONResponse(_body(request, "validation_error", first, {"fields": fields}), 422)

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception):
        log.exception("unhandled error", extra={"request_id": getattr(request.state, "request_id", None)})
        return JSONResponse(_body(request, "internal_error", "Something failed on the server. Try again, or share the request ID with your administrator."), 500)
