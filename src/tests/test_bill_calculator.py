"""bill_calculator parity with the frontend via the shared calcCases.json table."""

import json
from decimal import Decimal
from pathlib import Path

import pytest

from services.bill_calculator import (
    comma_choice,
    evaluate,
    gap_hint,
    is_expression,
    scale_to_total,
    with_svc_gst,
)

CASES = json.loads(
    (
        Path(__file__).resolve().parents[2]
        / "web"
        / "src"
        / "screens"
        / "expense"
        / "calcCases.json"
    ).read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", CASES["evaluate"], ids=lambda c: c["in"][:30])
def test_evaluate(case):
    got = evaluate(case["in"])
    assert (None if got is None else str(got)) == case["out"]


@pytest.mark.parametrize("expr", ["__import__('os')", "2**10", "1e3", "5+10%%"])
def test_evaluate_rejects_python_and_junk(expr):
    assert evaluate(expr) is None


@pytest.mark.parametrize("expr", ["S$12+3", "$ 12 + 3"])
def test_evaluate_strips_currency_prefix(expr):
    assert evaluate(expr) == Decimal("15.00")


def test_is_expression():
    assert is_expression("3x4") and is_expression("10%") and is_expression("(1)")
    assert not is_expression("12.50") and not is_expression("")


@pytest.mark.parametrize("case", CASES["scale"])
def test_scale_to_total(case):
    got = scale_to_total([Decimal(b) for b in case["bases"]], Decimal(case["total"]))
    assert [str(x) for x in got] == case["out"]


def test_scale_to_total_none_cases():
    assert scale_to_total([Decimal("0"), Decimal("0")], Decimal("5")) is None
    assert scale_to_total([Decimal("1")], Decimal("-1")) is None


@pytest.mark.parametrize("case", CASES["comma"], ids=lambda c: c["in"])
def test_comma_choice(case):
    r = comma_choice(case["in"])
    assert (r and [str(x) for x in r]) == case["out"]


def test_comma_choice_strips_currency_prefix():
    assert comma_choice("S$ 12,5") == (Decimal("12.50"), Decimal("125.00"))


@pytest.mark.parametrize("case", CASES["svc_gst"])
def test_with_svc_gst(case):
    assert str(with_svc_gst(Decimal(case["in"]))) == case["out"]


@pytest.mark.parametrize(
    "case", CASES["gap"], ids=lambda c: f"{c['base']}-{c['total']}-{c['currency']}"
)
def test_gap_hint(case):
    h = gap_hint(Decimal(case["base"]), Decimal(case["total"]), case["currency"])
    assert str(h.pct) == case["pct"]
    assert h.label == case["label"]
    assert h.warn is case["warn"]
    assert h.gap == Decimal(case["total"]) - Decimal(case["base"])


def test_gap_hint_zero_base():
    h = gap_hint(Decimal("0.00"), Decimal("5.00"), "SGD")
    assert (str(h.pct), h.label, h.warn) == ("0.0", None, False)
