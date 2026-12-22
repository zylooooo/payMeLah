import asyncio
import logging
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Dict

import httpx

from shared import ExchangeRateUnavailableException

logger = logging.getLogger(__name__)

_CACHE_TTL = timedelta(hours=1)
# ExchangeRate-API open endpoint — no key required, ~160 currencies, updates daily
# Attribution: https://www.exchangerate-api.com
_API_BASE = "https://open.er-api.com/v6/latest"

# In-memory rate cache: {base_currency: {'rates': {target: float, ...}, 'fetched_at': datetime}}
_rate_cache: Dict[str, dict] = {}
# A failed base is not retried for this long, so an outage doesn't queue every write on a timeout.
_FAILURE_TTL = timedelta(seconds=60)
_failures: Dict[str, tuple[str, datetime]] = {}  # base → (error text, failed at)
_locks: Dict[str, asyncio.Lock] = {}  # one fetch per base at a time


class CurrencyService:
    """
    Fetches live exchange rates from ExchangeRate-API open endpoint (no API key required).
    Covers ~160 currencies. Rates update daily; cached in-memory for 1 hour.
    """

    @classmethod
    async def get_rate(cls, from_currency: str, to_currency: str) -> Decimal:
        """
        Return how many units of to_currency equal 1 unit of from_currency.

        Args:
            from_currency: ISO 4217 source currency code (e.g. "USD").
            to_currency: ISO 4217 target currency code (e.g. "SGD").

        Returns:
            Exchange rate as a Decimal.

        Raises:
            ExchangeRateUnavailableException: If the rate cannot be obtained (unsupported
                currency, rate limit, or API/network failure).
        """
        from_currency = from_currency.upper()
        to_currency = to_currency.upper()

        if from_currency == to_currency:
            return Decimal("1")

        try:
            rates = await cls._get_rates_for_base(from_currency)
            if to_currency not in rates:
                raise ValueError(f"{to_currency} not in rates for {from_currency}")
            return Decimal(str(rates[to_currency]))
        except ValueError as e:
            logger.warning(f"Rate {from_currency} → {to_currency} unavailable: {e}")
            raise ExchangeRateUnavailableException(
                f"Couldn't get the {from_currency} → {to_currency} exchange rate right now. "
                "Please try again in a few minutes."
            ) from e

    @staticmethod
    def describe_conversion(
        amount: Decimal, rate: Decimal, from_currency: str, to_currency: str
    ) -> dict | None:
        """
        Display helper: `amount` converted into to_currency at the stored `rate`, plus the
        rate expressed as "1 <to_currency> = rate <from_currency>". Returns None when the
        currencies match or the rate is not positive, so callers simply hide the conversion.
        """
        if from_currency.upper() == to_currency.upper() or rate <= 0:
            return None
        inverse = Decimal(1) / rate
        return {
            "currency": to_currency.upper(),
            "amount": (amount * rate).quantize(Decimal("0.01")),
            # 2 dp would collapse e.g. 1 IDR = 0.000085 SGD to 0.00, so small rates keep 6 dp.
            "rate": inverse.quantize(Decimal("0.01") if inverse >= 1 else Decimal("0.000001")),
        }

    @classmethod
    async def _get_rates_for_base(cls, base: str) -> dict:
        """Return rates for the given base currency, using cache when fresh."""
        async with _locks.setdefault(base, asyncio.Lock()):
            cached = _rate_cache.get(base)
            if cached and datetime.now(timezone.utc) - cached["fetched_at"] < _CACHE_TTL:
                logger.debug(f"Cache hit for base currency {base}")
                return cached["rates"]

            failed = _failures.get(base)
            if failed and datetime.now(timezone.utc) - failed[1] < _FAILURE_TTL:
                raise ValueError(failed[0])

            logger.info(f"Fetching exchange rates for base currency {base}")
            try:
                rates = await cls._fetch_rates(base)
            except ValueError as e:  # includes a body that isn't JSON
                _failures[base] = (str(e), datetime.now(timezone.utc))
                raise
            _rate_cache[base] = {"rates": rates, "fetched_at": datetime.now(timezone.utc)}
            return rates

    @classmethod
    async def _fetch_rates(cls, base: str) -> dict:
        """Hit ExchangeRate-API open endpoint and return the rates dict."""
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                response = await client.get(f"{_API_BASE}/{base}")
                if response.status_code == 429:
                    raise ValueError(
                        f"Exchange rate API rate limit hit for {base}. Try again in ~20 minutes."
                    )
                response.raise_for_status()
                data = response.json()
                if not isinstance(data, dict) or data.get("result") != "success":
                    error_type = data.get("error-type") if isinstance(data, dict) else None
                    raise ValueError(
                        f"Exchange rate API error for {base}: {error_type or 'unknown'}"
                    )
                rates = data.get("rates")
                if not isinstance(rates, dict) or not rates:
                    raise ValueError(f"Exchange rate API sent no rates for {base}")
                return rates
        except httpx.HTTPStatusError as e:
            logger.error(f"HTTP error fetching rates for {base}: {e}")
            raise ValueError(
                f"Failed to fetch exchange rates for {base}: HTTP {e.response.status_code}"
            ) from e
        except httpx.RequestError as e:
            logger.error(f"Network error fetching rates for {base}: {e}")
            raise ValueError(f"Network error while fetching exchange rates: {e}") from e

    @classmethod
    def clear_cache(cls) -> None:
        """Clear the in-memory rate cache (useful for testing)."""
        _rate_cache.clear()
        _failures.clear()
        _locks.clear()
