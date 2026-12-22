import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

import api.app as app_module
from api.app import create_app
from shared import GroupNotFoundException


@pytest.fixture(autouse=True)
def no_dist(monkeypatch, tmp_path):
    monkeypatch.setattr(app_module, "WEB_DIST", tmp_path / "missing")


async def _client(app):
    return AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://t"
    )


@pytest.mark.parametrize("method", ["GET", "HEAD"])
async def test_health_answers_get_and_head(method):
    async with await _client(create_app()) as c:
        r = await c.request(method, "/health")
    assert r.status_code == 200


def _assert_security_headers(r):
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    csp = r.headers["content-security-policy"]
    assert "default-src 'self'" in csp
    assert "frame-ancestors https://web.telegram.org" in csp
    assert "https://t.me" in csp


async def test_security_headers_on_every_response():
    async with await _client(create_app()) as c:
        r = await c.get("/health")
    _assert_security_headers(r)


async def test_security_headers_on_unhandled_500():
    app = create_app()

    @app.get("/boom")
    async def boom():
        raise RuntimeError("boom")

    async with await _client(app) as c:
        r = await c.get("/boom")
    assert r.status_code == 500 and r.json()["error"]["code"] == "internal"
    _assert_security_headers(r)


def _app_with_ptb(monkeypatch, secret="s3cret"):
    monkeypatch.setattr(app_module, "WEBHOOK_SECRET", secret)
    app = create_app()
    app.state.ptb = MagicMock(update_queue=asyncio.Queue(), bot=MagicMock())
    return app


@pytest.mark.parametrize("headers", [{}, {"X-Telegram-Bot-Api-Secret-Token": "wrong"}])
async def test_webhook_rejects_missing_or_wrong_secret(monkeypatch, headers):
    app = _app_with_ptb(monkeypatch)
    async with await _client(app) as c:
        r = await c.post("/webhook", json={"update_id": 1}, headers=headers)
    assert r.status_code == 403
    assert app.state.ptb.update_queue.empty()


async def test_webhook_accepts_correct_secret(monkeypatch):
    app = _app_with_ptb(monkeypatch)
    async with await _client(app) as c:
        r = await c.post(
            "/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "s3cret"}
        )
    assert r.status_code == 200
    assert app.state.ptb.update_queue.qsize() == 1


async def test_webhook_malformed_body_400(monkeypatch):
    app = _app_with_ptb(monkeypatch)
    async with await _client(app) as c:
        r = await c.post(
            "/webhook", content=b"not json", headers={"X-Telegram-Bot-Api-Secret-Token": "s3cret"}
        )
    assert r.status_code == 400
    assert app.state.ptb.update_queue.empty()


async def test_webhook_403_when_bot_not_running(monkeypatch):
    monkeypatch.setattr(app_module, "WEBHOOK_SECRET", "s3cret")
    async with await _client(create_app()) as c:
        r = await c.post(
            "/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "s3cret"}
        )
    assert r.status_code == 403


async def test_docs_hidden_in_production(monkeypatch):
    monkeypatch.setattr(app_module, "ENV", "production")
    async with await _client(create_app()) as c:
        assert (await c.get("/docs")).status_code == 404
        assert (await c.get("/openapi.json")).status_code == 404


async def test_spa_fallback_and_caching(monkeypatch, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (dist / "assets" / "app-abc.js").write_text("console.log(1)")
    monkeypatch.setattr(app_module, "WEB_DIST", dist)
    async with await _client(create_app()) as c:
        home = await c.get("/")
        deep = await c.get("/groups/12")
        asset = await c.get("/assets/app-abc.js")
        api_404 = await c.get("/api/nope")
    assert "app" in home.text and home.headers["cache-control"] == "no-cache"
    assert "app" in deep.text and deep.headers["cache-control"] == "no-cache"
    assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert api_404.status_code == 404 and api_404.json()["error"]["code"] == "not_found"


async def test_missing_asset_is_404_not_cached_index(monkeypatch, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    monkeypatch.setattr(app_module, "WEB_DIST", dist)
    async with await _client(create_app()) as c:
        r = await c.get("/assets/app-old.js")
    assert r.status_code == 404
    assert "app" not in r.text
    assert "immutable" not in r.headers.get("cache-control", "")


def _fake_ptb(monkeypatch, *, webhook_url: str | None):
    """Records the lifecycle calls, in order, of a PTB Application stand-in."""
    calls: list[str] = []

    def rec(name, then=None):
        async def f(*args, **kwargs):
            calls.append(name)
            if then:
                then()

        return AsyncMock(side_effect=f)

    ptb = MagicMock()
    ptb.__aenter__ = rec("initialize")
    ptb.__aexit__ = rec("shutdown")
    ptb.start = rec("start")
    ptb.stop = rec("stop")
    ptb.bot.set_webhook = rec("set_webhook")
    ptb.updater.running = False
    ptb.updater.start_polling = rec(
        "start_polling", then=lambda: setattr(ptb.updater, "running", True)
    )
    ptb.updater.stop = rec("updater.stop")

    built = []
    monkeypatch.setattr(app_module, "BOT_DISABLED", False)
    monkeypatch.setattr(app_module, "WEBHOOK_URL", webhook_url)
    monkeypatch.setattr(app_module, "WEBHOOK_SECRET", "s3cret")
    monkeypatch.setattr(
        app_module, "build_application", lambda use_webhook: built.append(use_webhook) or ptb
    )
    monkeypatch.setattr(app_module, "setup_commands", rec("setup_commands"))
    monkeypatch.setattr(app_module, "close_db", rec("close_db"))
    return ptb, calls, built


async def test_lifespan_polling_mode(monkeypatch):
    ptb, calls, built = _fake_ptb(monkeypatch, webhook_url=None)
    app = create_app()
    async with app.router.lifespan_context(app):
        assert app.state.bot is ptb.bot and app.state.ptb is ptb
        # post_init never runs under a manual `async with ptb`: commands are set explicitly.
        assert calls == ["initialize", "setup_commands", "start", "start_polling"]
    assert built == [False]
    app_module.setup_commands.assert_awaited_once_with(ptb.bot)
    ptb.bot.set_webhook.assert_not_awaited()
    # post_shutdown never runs either: stop the updater, then the app, then close the DB.
    assert calls[4:] == ["updater.stop", "stop", "shutdown", "close_db"]


async def test_lifespan_webhook_mode(monkeypatch):
    ptb, calls, built = _fake_ptb(monkeypatch, webhook_url="https://x.example/webhook")
    app = create_app()
    async with app.router.lifespan_context(app):
        assert calls == ["initialize", "setup_commands", "start", "set_webhook"]
    assert built == [True]
    kwargs = ptb.bot.set_webhook.await_args.kwargs
    assert kwargs["url"] == "https://x.example/webhook"
    assert kwargs["secret_token"] == "s3cret"
    ptb.updater.start_polling.assert_not_awaited()
    assert calls[4:] == ["stop", "shutdown", "close_db"]


async def test_lifespan_closes_db_when_startup_fails(monkeypatch):
    ptb, calls, _ = _fake_ptb(monkeypatch, webhook_url="https://x.example/webhook")
    ptb.bot.set_webhook.side_effect = RuntimeError("telegram down")
    app = create_app()
    with pytest.raises(RuntimeError, match="telegram down"):
        async with app.router.lifespan_context(app):
            pass
    assert calls[-3:] == ["stop", "shutdown", "close_db"]


async def test_lifespan_with_bot_disabled_leaves_bot_none(monkeypatch):
    monkeypatch.setattr(app_module, "BOT_DISABLED", True)
    closed = []

    async def fake_close():
        closed.append(True)

    monkeypatch.setattr(app_module, "close_db", fake_close)
    app = create_app()
    async with app.router.lifespan_context(app):
        assert app.state.bot is None
    assert closed == [True]


@pytest.mark.parametrize("env", [None, "", "production", "prod", "Production"])
async def test_docs_hidden_when_env_unset(monkeypatch, env):
    monkeypatch.setattr(app_module, "ENV", env)
    async with await _client(create_app()) as c:
        assert (await c.get("/docs")).status_code == 404
        assert (await c.get("/openapi.json")).status_code == 404


@pytest.mark.parametrize("env", ["dev", "test"])
async def test_docs_shown_in_dev(monkeypatch, env):
    monkeypatch.setattr(app_module, "ENV", env)
    async with await _client(create_app()) as c:
        assert (await c.get("/docs")).status_code == 200
        assert (await c.get("/openapi.json")).status_code == 200


async def test_api_responses_are_no_store():
    app = create_app()

    @app.get("/api/ok")
    async def ok():
        return {}

    @app.get("/api/boom")
    async def boom():
        raise RuntimeError("boom")

    @app.get("/api/domain")
    async def domain():
        raise GroupNotFoundException("gone")

    @app.get("/api/int/{n}")
    async def typed(n: int):
        return {}

    expected = {
        "/api/ok": 200,
        "/api/boom": 500,
        "/api/domain": 404,
        "/api/int/x": 422,
        "/api/me": 401,
        "/api/nope": 404,
    }
    async with await _client(app) as c:
        for path, status in expected.items():
            r = await c.get(path)
            assert r.status_code == status, path
            assert r.headers["cache-control"] == "no-store", path
            _assert_security_headers(r)
        assert "cache-control" not in (await c.get("/health")).headers


@pytest.mark.parametrize("env, deployed", [("dev", False), ("test", False), (None, True)])
async def test_hsts_only_when_deployed(monkeypatch, env, deployed):
    monkeypatch.setattr(app_module, "ENV", env)
    app = create_app()

    @app.get("/api/boom")
    async def boom():
        raise RuntimeError("boom")

    async with await _client(app) as c:
        for path in ("/health", "/api/nope", "/api/boom"):
            r = await c.get(path)
            expected = "max-age=31536000" if deployed else None
            assert r.headers.get("strict-transport-security") == expected, path
