"""ExpenseIn validation, and parity with the frontend via the shared splitCases.json table."""

import json
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from api.schemas.expenses import ExpenseIn, _utc_today
from api.schemas.groups import GroupPatchIn, PendingGroupIn
from models import GroupMemberRole
from services.expense_service import ExpenseService
from shared import ExpenseValidationException, InvalidSplitException
from tests.api_helpers import api_client, as_member

CASES = json.loads(
    (
        Path(__file__).resolve().parents[2]
        / "web"
        / "src"
        / "screens"
        / "expense"
        / "splitCases.json"
    ).read_text(encoding="utf-8")
)


def _body(split_type="equal", amount="30.00", values=(None, None, None), **over):
    body = {
        "description": "Dinner",
        "amount": amount,
        "currency": "SGD",
        "category": "food_and_drink",
        "payer_id": 1,
        "split_type": split_type,
        "participants": [
            {"user_id": i + 1} if v is None else {"user_id": i + 1, "value": v}
            for i, v in enumerate(values)
        ],
    }
    return {**body, **over}


def _service_shares(case):
    body = ExpenseIn.model_validate(
        _body(
            case["split_type"], case["amount"], case["values"], currency=case.get("currency", "SGD")
        )
    )
    data = body.to_service()
    return ExpenseService._calculate_shares(
        body.amount, body.split_type, data["participant_ids"], data["split_data"], body.currency
    )


@pytest.mark.parametrize("case", [c for c in CASES if "shares" in c], ids=lambda c: c["name"])
def test_service_shares_match_shared_table(case):
    assert [f"{s:.2f}" for s in _service_shares(case)] == case["shares"]


@pytest.mark.parametrize(
    "case", [c for c in CASES if c.get("service_invalid")], ids=lambda c: c["name"]
)
def test_service_refuses_sub_unit_amounts_from_shared_table(case):
    with pytest.raises((InvalidSplitException, ExpenseValidationException)):
        _service_shares(case)


@pytest.mark.parametrize("case", [c for c in CASES if c.get("invalid")], ids=lambda c: c["name"])
def test_api_rejects_invalid_splits_from_shared_table(case):
    with pytest.raises(ValidationError):
        ExpenseIn.model_validate(_body(case["split_type"], case["amount"], case["values"]))


def test_to_service_shapes_split_data_like_the_bot():
    custom = ExpenseIn.model_validate(_body("custom", "84.00", ("2", "1", "1"))).to_service()
    assert custom["split_data"] == {"shares": [2, 1, 1]}
    assert custom["participant_ids"] == [1, 2, 3]
    assert custom["category"] == "food_and_drink"

    pct = ExpenseIn.model_validate(_body("percentage", "84.00", ("40", "30", "30"))).to_service()
    assert pct["split_data"] == {"percentages": [Decimal("40"), Decimal("30"), Decimal("30")]}

    exact = ExpenseIn.model_validate(_body("exact", "30.00", ("10", "20"))).to_service()
    assert exact["split_data"] == {"amounts": [Decimal("10"), Decimal("20")]}

    equal = ExpenseIn.model_validate(_body()).to_service()
    assert equal["split_data"] is None
    assert equal["description"] == "Dinner"
    assert equal["expense_date"] == _utc_today()


def test_blank_description_becomes_none():
    assert ExpenseIn.model_validate(_body(description="   ")).to_service()["description"] is None


@pytest.mark.parametrize(
    "over",
    [
        {"participants": [{"user_id": 1}, {"user_id": 1}]},
        {"participants": []},
        {"participants": [{"user_id": 1, "value": "10"}]},
        {"split_type": "exact", "participants": [{"user_id": 1}]},
        {
            "split_type": "exact",
            "amount": "10.00",
            "participants": [{"user_id": 1, "value": "0"}, {"user_id": 2, "value": "10"}],
        },
        {"expense_date": (_utc_today() + timedelta(days=2)).isoformat()},
        {"payer_id": "me"},
    ],
    ids=[
        "duplicate",
        "empty",
        "equal-with-value",
        "exact-missing-value",
        "zero-value",
        "future-date",
        "payer-not-int",
    ],
)
def test_schema_rejects(over):
    with pytest.raises(ValidationError):
        ExpenseIn.model_validate(_body(**over))


def test_tomorrow_is_allowed_for_timezones_ahead_of_utc():
    tomorrow = (_utc_today() + timedelta(days=1)).isoformat()
    assert (
        ExpenseIn.model_validate(_body(expense_date=tomorrow)).expense_date.isoformat() == tomorrow
    )


@pytest.mark.parametrize(
    "over",
    [{"payer_id": 10**30}, {"participants": [{"user_id": 10**30}]}],
    ids=["payer", "participant"],
)
async def test_giant_user_id_is_422(over):
    with as_member(GroupMemberRole.MEMBER):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=_body(**over))
    assert r.status_code == 422


@pytest.mark.parametrize(
    "model, body",
    [
        (ExpenseIn, _body(description="a\x00b")),
        (GroupPatchIn, {"name": "a\x00b"}),
        (GroupPatchIn, {"description": "a\x00b"}),
        (PendingGroupIn, {"name": "a\x00", "default_currency": "SGD"}),
    ],
    ids=["expense-description", "group-name", "group-description", "pending-name"],
)
def test_nul_byte_is_422(model, body):
    with pytest.raises(ValidationError):
        model.model_validate(body)


async def test_nul_byte_in_request_is_422():
    with as_member(GroupMemberRole.MEMBER):
        async with api_client() as c:
            r = await c.post("/api/groups/12/expenses", json=_body(description="a\x00b"))
    assert r.status_code == 422
