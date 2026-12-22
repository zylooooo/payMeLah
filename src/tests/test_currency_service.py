"""
Unit tests for CurrencyService.
All HTTP calls are mocked — no real network requests are made.
"""

import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from services.currency_service import (
    _CACHE_TTL,
    _FAILURE_TTL,
    CurrencyService,
    _failures,
    _rate_cache,
)
from shared import ExchangeRateUnavailableException


def _mock_http_response(rates: dict) -> MagicMock:
    """Build a mock httpx Response that returns the given rates dict."""
    response = MagicMock()
    response.status_code = 200
    response.raise_for_status = MagicMock()
    response.json.return_value = {"result": "success", "rates": rates}
    return response


@pytest.fixture(autouse=True)
def clear_cache():
    """Ensure each test starts with a clean cache."""
    CurrencyService.clear_cache()
    yield
    CurrencyService.clear_cache()


class TestGetRate:
    @pytest.mark.asyncio
    async def test_same_currency_returns_one(self):
        """No network call needed when from == to."""
        rate = await CurrencyService.get_rate("SGD", "SGD")
        assert rate == Decimal("1")

    @pytest.mark.asyncio
    @patch("services.currency_service.httpx.AsyncClient")
    async def test_fetches_rate_from_api(self, mock_client_cls):
        """Rate is fetched from API when cache is empty."""
        mock_response = _mock_http_response({"MYR": 3.35, "USD": 0.74})
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client_cls.return_value.__aexit__ = AsyncMock(return_value=False)

        rate = await CurrencyService.get_rate("SGD", "MYR")

        assert rate == Decimal("3.35")
        mock_client.get.assert_called_once()

    @pytest.mark.asyncio
    @patch("services.currency_service.httpx.AsyncClient")
    async def test_uses_cache_on_second_call(self, mock_client_cls):
        """Second call for same base currency hits cache, not API."""
        mock_response = _mock_http_response({"USD": 0.74})
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client_cls.return_value.__aexit__ = AsyncMock(return_value=False)

        await CurrencyService.get_rate("SGD", "USD")
        await CurrencyService.get_rate("SGD", "USD")

        # API should only be called once despite two get_rate calls
        assert mock_client.get.call_count == 1

    @pytest.mark.asyncio
    @patch("services.currency_service.httpx.AsyncClient")
    async def test_cache_refreshes_after_ttl(self, mock_client_cls):
        """Expired cache triggers a fresh API call."""
        mock_response = _mock_http_response({"USD": 0.74})
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client_cls.return_value.__aexit__ = AsyncMock(return_value=False)

        # Seed cache with an expired entry
        _rate_cache["SGD"] = {
            "rates": {"USD": 0.70},
            "fetched_at": datetime.now(timezone.utc) - _CACHE_TTL - timedelta(seconds=1),
        }

        rate = await CurrencyService.get_rate("SGD", "USD")

        # Should have re-fetched and used the fresh rate
        assert rate == Decimal("0.74")
        mock_client.get.assert_called_once()

    @pytest.mark.asyncio
    @patch("services.currency_service.httpx.AsyncClient")
    async def test_raises_for_unsupported_currency(self, mock_client_cls):
        """Typed error raised when the target currency is not in the API response."""
        mock_response = _mock_http_response({"USD": 0.74})
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client_cls.return_value.__aexit__ = AsyncMock(return_value=False)

        with pytest.raises(ExchangeRateUnavailableException, match="SGD → XYZ"):
            await CurrencyService.get_rate("SGD", "XYZ")


class TestDescribeConversion:
    """Display-only conversion for the Expense detail chip, from a stored rate."""

    def test_same_currency_returns_none(self):
        assert (
            CurrencyService.describe_conversion(Decimal("10.00"), Decimal("1"), "SGD", "sgd")
            is None
        )

    def test_converts_and_inverts_rate(self):
        out = CurrencyService.describe_conversion(
            Decimal("7200000.00"), Decimal("0.000085"), "IDR", "SGD"
        )

        assert out == {"currency": "SGD", "amount": Decimal("612.00"), "rate": Decimal("11764.71")}

    def test_small_inverse_rate_keeps_precision(self):
        out = CurrencyService.describe_conversion(
            Decimal("10.00"), Decimal("11764.71"), "SGD", "IDR"
        )

        assert out["rate"] == Decimal("0.000085")

    def test_non_positive_rate_returns_none(self):
        assert (
            CurrencyService.describe_conversion(Decimal("5.00"), Decimal("0"), "IDR", "SGD") is None
        )


class TestErrors:
    @pytest.mark.asyncio
    @patch("services.currency_service.httpx.AsyncClient")
    async def test_429_raises_typed_error(self, mock_client_cls):
        response = MagicMock(status_code=429)
        mock_client = AsyncMock()
        mock_client.get = AsyncMock(return_value=response)
        mock_client_cls.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client_cls.return_value.__aexit__ = AsyncMock(return_value=False)

        with pytest.raises(ExchangeRateUnavailableException) as exc:
            await CurrencyService.get_rate("sgd", "usd")

        assert str(exc.value) == (
            "Couldn't get the SGD → USD exchange rate right now. Please try again in a few minutes."
        )


class TestFailuresAndConcurrency:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "outcome",
        [
            {"return_value": MagicMock(status_code=429)},
            {"side_effect": httpx.ReadTimeout("slow")},
            {"return_value": _mock_http_response({})},  # "success" with no rates
            {"return_value": MagicMock(status_code=200, **{"json.side_effect": ValueError("x")})},
        ],
        ids=["429", "timeout", "no-rates", "not-json"],
    )
    async def test_failed_rate_is_cached_60s(self, outcome):
        fetch = AsyncMock(**outcome)
        with patch("services.currency_service.httpx.AsyncClient.get", fetch):
            errors = []
            for _ in range(2):
                with pytest.raises(ExchangeRateUnavailableException) as exc:
                    await CurrencyService.get_rate("SGD", "USD")
                errors.append((str(exc.value), str(exc.value.__cause__)))
        assert fetch.await_count == 1
        assert errors[0] == errors[1]

    @pytest.mark.asyncio
    async def test_rate_recovers_after_failure_ttl(self):
        fetch = AsyncMock(side_effect=[httpx.ConnectError("down"), _mock_http_response({"USD": 1})])
        with patch("services.currency_service.httpx.AsyncClient.get", fetch):
            with pytest.raises(ExchangeRateUnavailableException):
                await CurrencyService.get_rate("SGD", "USD")
            error, at = _failures["SGD"]
            _failures["SGD"] = (error, at - _FAILURE_TTL)
            assert await CurrencyService.get_rate("SGD", "USD") == Decimal("1")

    @pytest.mark.asyncio
    async def test_unknown_target_does_not_block_the_base(self):
        fetch = AsyncMock(return_value=_mock_http_response({"USD": 0.74}))
        with patch("services.currency_service.httpx.AsyncClient.get", fetch):
            with pytest.raises(ExchangeRateUnavailableException):
                await CurrencyService.get_rate("SGD", "XYZ")
            assert await CurrencyService.get_rate("SGD", "USD") == Decimal("0.74")
        assert not _failures

    @pytest.mark.asyncio
    async def test_parallel_lookups_make_one_call(self):
        release = asyncio.Event()
        calls = []

        async def fetch(base):
            calls.append(base)
            await release.wait()
            return {"USD": 0.74}

        with patch.object(CurrencyService, "_fetch_rates", fetch):
            tasks = [asyncio.create_task(CurrencyService.get_rate("SGD", "USD")) for _ in range(5)]
            await asyncio.sleep(0)
            release.set()
            assert await asyncio.gather(*tasks) == [Decimal("0.74")] * 5
        assert calls == ["SGD"]

    @pytest.mark.asyncio
    async def test_cancelled_fetch_releases_the_lock(self):
        async def hang(base):
            await asyncio.Event().wait()

        with patch.object(CurrencyService, "_fetch_rates", hang):
            task = asyncio.create_task(CurrencyService.get_rate("SGD", "USD"))
            await asyncio.sleep(0)
            task.cancel()
        with patch.object(CurrencyService, "_fetch_rates", AsyncMock(return_value={"USD": 1})):
            assert await asyncio.wait_for(CurrencyService.get_rate("SGD", "USD"), 1) == Decimal("1")
