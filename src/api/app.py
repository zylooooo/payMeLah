"""The single ASGI app: Telegram webhook, /api, and the built Mini App."""

import hmac
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from telegram import Update

from api.errors import register_error_handlers
from api.rate_limit import rate_limit
from api.routers import balances, currencies, expenses, groups, me, members, payments
from bot.bot import build_application
from bot.config import setup_commands
from config import BOT_DISABLED, ENV, WEB_DIST, WEBHOOK_SECRET, WEBHOOK_URL
from infrastructure import close_db

logger = logging.getLogger(__name__)

ROUTERS: list[APIRouter] = [
    me.router,
    groups.router,
    expenses.router,
    members.router,
    currencies.router,
    balances.router,
    payments.router,
]

# frame-ancestors: Telegram Web (K/A) iframes the app; native clients use a webview.
# img-src t.me: Telegram profile photos.
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://t.me; "
    "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; "
    "frame-ancestors https://web.telegram.org https://*.telegram.org"
)


class SPAStaticFiles(StaticFiles):
    """Serves web/dist; unknown client routes get index.html, unknown /api/* stays a JSON 404."""

    async def get_response(self, path: str, scope):
        path = path.replace("\\", "/")  # Starlette uses the OS separator (Windows)
        if path.startswith("api/"):
            raise StarletteHTTPException(404)
        immutable = path.startswith("assets/")  # Vite content-hashes these
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as e:
            if e.status_code != 404 or immutable:  # a missing chunk must 404, not cache index.html
                raise
            response = await super().get_response("index.html", scope)
        response.headers["Cache-Control"] = (
            "public, max-age=31536000, immutable" if immutable else "no-cache"
        )
        return response


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        if BOT_DISABLED:
            logger.info("BOT_DISABLED=true: Telegram bot not started")
            yield
            return
        ptb = build_application(use_webhook=bool(WEBHOOK_URL))
        async with ptb:  # initialize/shutdown; post_init/post_shutdown only run under run_*()
            await setup_commands(ptb.bot)
            await ptb.start()
            try:
                if WEBHOOK_URL:
                    await ptb.bot.set_webhook(
                        url=WEBHOOK_URL,
                        secret_token=WEBHOOK_SECRET,
                        allowed_updates=Update.ALL_TYPES,
                        drop_pending_updates=True,
                    )
                    logger.info("Webhook registered")
                else:
                    await ptb.updater.start_polling(
                        allowed_updates=Update.ALL_TYPES, drop_pending_updates=True
                    )
                    logger.info("Polling started")
                app.state.ptb, app.state.bot = ptb, ptb.bot
                yield
            finally:
                if ptb.updater and ptb.updater.running:
                    await ptb.updater.stop()
                await ptb.stop()
    finally:
        await close_db()


def _add_security_headers(request: Request, response: Response, *, hsts: bool) -> Response:
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"  # per-user money data
    if hsts:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = CSP
    return response


def create_app() -> FastAPI:
    # Fail closed: an unset or misspelt ENV counts as deployed.
    local = ENV in ("dev", "test")
    app = FastAPI(
        title="PayMeLah",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs" if local else None,
        redoc_url=None,
        openapi_url="/openapi.json" if local else None,
        generate_unique_id_function=lambda route: route.name,  # operationId = function name
    )
    app.state.bot = None
    app.state.ptb = None
    register_error_handlers(app)
    # The catch-all 500 handler runs in ServerErrorMiddleware, outside the http middleware.
    internal = app.exception_handlers[Exception]

    async def _internal_with_headers(request: Request, e: Exception) -> Response:
        return _add_security_headers(request, await internal(request, e), hsts=not local)

    app.add_exception_handler(Exception, _internal_with_headers)

    @app.middleware("http")
    async def _security_headers(request: Request, call_next):
        return _add_security_headers(request, await call_next(request), hsts=not local)

    @app.api_route("/health", methods=["GET", "HEAD"], include_in_schema=False)
    async def health() -> PlainTextResponse:
        return PlainTextResponse("OK")

    @app.post("/webhook", include_in_schema=False)
    async def webhook(request: Request) -> Response:
        ptb = request.app.state.ptb
        token = request.headers.get("x-telegram-bot-api-secret-token", "")
        if (
            ptb is None
            or not WEBHOOK_SECRET
            or not hmac.compare_digest(token.encode(), WEBHOOK_SECRET.encode())
        ):
            return Response(status_code=403)
        try:
            update = Update.de_json(await request.json(), ptb.bot)
        except Exception:  # malformed body: 400, not a logged 500
            return Response(status_code=400)
        await ptb.update_queue.put(update)
        return Response()

    for router in ROUTERS:
        app.include_router(router, dependencies=[Depends(rate_limit)])
    if WEB_DIST.is_dir():  # absent in local dev (Vite serves the app) and in unit tests
        app.mount("/", SPAStaticFiles(directory=WEB_DIST, html=True), name="spa")
    return app
