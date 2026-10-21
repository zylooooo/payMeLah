from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from api.schemas.common import Money, UserRef


class ActivityItem(BaseModel):
    kind: Literal["expense"]
    id: int
    group_id: int
    group_name: str
    description: str | None
    category: str | None
    amount: Money
    currency: str
    payer: UserRef | None
    my_net: Money  # + you lent, - you borrowed
    created_at: datetime
