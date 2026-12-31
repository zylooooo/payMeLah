import pytest

from api import rate_limit


@pytest.fixture(autouse=True)
def _fresh_api_rate_limit():
    """Every API test signs in as the same user; don't let earlier tests use up its allowance."""
    rate_limit._log.clear()
