import pycountry
from fastapi import APIRouter, Query

from api.deps import CurrentUser, DbSession, require_member
from api.schemas.currencies import CurrenciesOut, CurrencyRate
from services import CurrencyService, ExpenseService

router = APIRouter(prefix="/api", tags=["currencies"])

# Same set CurrencyCode validates against, so anything listed can be saved.
# ponytail: pycountry includes funds/metals (XAU, XTS…) the rate API can't convert; filter if anyone picks one.
ALL_CODES = sorted(c.alpha_3 for c in pycountry.currencies)


@router.get("/currencies", response_model=CurrenciesOut)
async def list_currencies(
    user: CurrentUser,
    db: DbSession,
    group_id: int | None = Query(default=None, ge=1, le=2_147_483_647),
) -> CurrenciesOut:
    if group_id is None:
        return CurrenciesOut(default=user["preferred_currency"], recent=[], all=ALL_CODES)
    member = await require_member(db, group_id, user)
    default = member.group["default_currency"]
    recent: list[CurrencyRate] = []
    rates_up = True
    for code in await ExpenseService.get_recent_currencies(db, group_id, exclude=default):
        rate = None
        if rates_up:  # after one failure, don't wait on the provider again this request
            try:
                rate = await CurrencyService.get_rate(default, code)
            except ValueError:
                rates_up = False
        recent.append(CurrencyRate(code=code, rate=rate))
    return CurrenciesOut(default=default, recent=recent, all=ALL_CODES)
