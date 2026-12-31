"""Domain exception → HTTP mapping. Body is always {"error": {"code", "message", "details"}}."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from shared import (
    DuplicatePaymentException,
    ExchangeRateUnavailableException,
    ExpenseNotEditableException,
    ExpenseNotFoundException,
    ExpenseValidationException,
    GroupMemberAlreadyExistsException,
    GroupMemberNotFoundException,
    GroupNotFoundException,
    InvalidSplitException,
    OutstandingBalanceException,
    PaymentNotFoundException,
    PaymentValidationException,
    UnauthorizedActionException,
    UnauthorizedGroupJoinException,
    UserNotFoundException,
)

logger = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def not_found(message: str = "Not found") -> ApiError:
    return ApiError(404, "not_found", message)


EXCEPTION_MAP: dict[type[Exception], tuple[int, str]] = {
    GroupNotFoundException: (404, "not_found"),
    ExpenseNotFoundException: (404, "not_found"),
    UserNotFoundException: (404, "not_found"),
    GroupMemberNotFoundException: (404, "not_found"),
    UnauthorizedActionException: (403, "forbidden"),
    UnauthorizedGroupJoinException: (403, "forbidden"),
    OutstandingBalanceException: (409, "outstanding_balance"),
    ExpenseNotEditableException: (409, "conflict"),
    GroupMemberAlreadyExistsException: (409, "conflict"),
    InvalidSplitException: (422, "validation"),
    ExpenseValidationException: (422, "validation"),
    PaymentNotFoundException: (404, "not_found"),
    PaymentValidationException: (422, "validation"),
    DuplicatePaymentException: (409, "conflict"),
    ExchangeRateUnavailableException: (503, "rate_unavailable"),
}

_HTTP_CODES = {401: "unauthorized", 403: "forbidden", 404: "not_found", 405: "method_not_allowed"}


def _error(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    body = {"error": {"code": code, "message": message, "details": details}}
    return JSONResponse(status_code=status, content=body)


def _domain_handler(status: int, code: str):
    async def handler(_: Request, e: Exception) -> JSONResponse:
        details, fallback = None, "Request failed"
        if isinstance(e, OutstandingBalanceException):
            details = {"amount": f"{e.amount:.2f}", "currency": e.currency}
            fallback = "Settle up first."
        return _error(status, code, str(e) or fallback, details)

    return handler


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, e: ApiError) -> JSONResponse:
        response = _error(e.status, e.code, e.message, e.details)
        if e.status == 429 and e.details:
            response.headers["Retry-After"] = str(e.details["retry_after_seconds"])
        return response

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
        # loc/msg/type only: never echo the submitted input back.
        errors = [{k: err[k] for k in ("loc", "msg", "type")} for err in e.errors()]
        return _error(422, "validation", "Invalid request", {"errors": errors})

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        return _error(e.status_code, _HTTP_CODES.get(e.status_code, "error"), str(e.detail))

    for exc_type, (status, code) in EXCEPTION_MAP.items():
        app.add_exception_handler(exc_type, _domain_handler(status, code))

    @app.exception_handler(Exception)
    async def _internal(request: Request, e: Exception) -> JSONResponse:
        logger.error("Unhandled error on %s %s", request.method, request.url.path, exc_info=e)
        return _error(500, "internal", "Something went wrong. Please try again.")
