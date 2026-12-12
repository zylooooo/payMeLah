"""Bill calculator maths: Python twin of web/src/lib/billMath.ts (shared case table: calcCases.json).

Expressions are exact Fractions, rounded half-up to cents ONCE at the end. No eval/ast.
"""

import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

MAX_LEN = 100
MAX_CENTS = 100_000_000  # 1,000,000.00

_THOUSANDS = re.compile(r"[0-9]{1,3}(,[0-9]{3})+(\.[0-9]*)?")
_DECIMAL_COMMA = re.compile(r"[0-9]+,[0-9]{1,2}")
_NUMBER = re.compile(r"([0-9]*)(?:\.([0-9]*))?")
_RUN = re.compile(r"[0-9.,]+")
_OPS = {"+": "+", "-": "-", "*": "*", "/": "/", "%": "%", "(": "(", ")": ")"}
_OPS.update({"x": "*", "X": "*", "×": "*", "÷": "/"})
_EXPR_CHARS = re.compile(r"[-+*/×÷xX%()]")


class _Bad(Exception):
    pass


def _cents(d: Decimal) -> int:
    return int((d * 100).to_integral_value(rounding=ROUND_HALF_UP))


def _money(cents: int) -> Decimal:
    return Decimal(cents).scaleb(-2)


def _half_up(n: int, d: int) -> int:
    """Round n/d half-up for n >= 0, d > 0."""
    return (2 * n + d) // (2 * d)


def _literal(raw: str) -> Fraction:
    """Commas, same rule as the Mini App: '1,234(.5)' thousands, '12,5' decimal, other commas bad."""
    if _THOUSANDS.fullmatch(raw):
        s = raw.replace(",", "")
    elif "," not in raw:
        s = raw
    elif _DECIMAL_COMMA.fullmatch(raw):
        s = raw.replace(",", ".", 1)
    else:
        raise _Bad
    m = _NUMBER.fullmatch(s)
    if not m or not (m[1] or m[2]):
        raise _Bad
    frac = m[2] or ""
    return Fraction(int((m[1] or "0") + frac), 10 ** len(frac))


def _tokenize(s: str) -> list:
    out: list = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch.isspace():
            i += 1
        elif ch in "0123456789.,":
            run = _RUN.match(s, i)[0]
            out.append(_literal(run))
            i += len(run)
        elif ch in _OPS:
            out.append(_OPS[ch])
            i += 1
        else:
            raise _Bad
    return out


def evaluate(expr: str, bounded: bool = True) -> Decimal | None:
    """Money as Decimal(0.01), or None if incomplete/invalid/negative/over the limit.

    bounded=False skips the sign and size checks, so the bot can give its usual
    "less than 0.01" / "greater than" messages and its own (higher) cap.
    """
    if len(expr) > MAX_LEN:
        return None
    s = expr.strip()
    for prefix in ("S$", "$"):
        if s.startswith(prefix):
            s = s[len(prefix) :]
            break
    try:
        toks = _tokenize(s)
        if not toks:
            return None
        r = _Parser(toks).run()
    except (_Bad, RecursionError):
        return None
    if r < 0 and bounded:
        return None
    cents = _half_up(abs(r.numerator) * 100, r.denominator)
    if r < 0:
        return -_money(cents)
    return _money(cents) if not bounded or cents <= MAX_CENTS else None


class _Parser:
    def __init__(self, toks: list):
        self.toks = toks
        self.p = 0

    def is_op(self, v: str, at: int | None = None) -> bool:
        i = self.p if at is None else at
        return i < len(self.toks) and self.toks[i] == v

    def run(self) -> Fraction:
        r = self.expr()
        if self.p != len(self.toks):
            raise _Bad
        return r

    # defer: first factor of a term after +/- leaves a trailing % for the "% of running total"
    # rule, unless the term goes on with * or / ("120+10%*2" -> 10% is just 0.1).
    def factor(self, defer: bool) -> Fraction:
        if self.is_op("-"):
            self.p += 1
            return -self.factor(defer)
        if self.is_op("("):
            self.p += 1
            v = self.expr()
            if not self.is_op(")"):
                raise _Bad
            self.p += 1
        else:
            t = self.toks[self.p] if self.p < len(self.toks) else None
            if not isinstance(t, Fraction):
                raise _Bad
            v = t
            self.p += 1
        if self.is_op("%") and not (
            defer and not self.is_op("*", self.p + 1) and not self.is_op("/", self.p + 1)
        ):
            self.p += 1
            v /= 100
        return v

    def term(self, defer: bool) -> Fraction:
        v = self.factor(defer)
        while True:
            if self.is_op("*"):
                self.p += 1
                v *= self.factor(False)
            elif self.is_op("/"):
                self.p += 1
                d = self.factor(False)
                if d == 0:
                    raise _Bad
                v /= d
            else:
                return v

    def expr(self) -> Fraction:
        acc = self.term(False)
        while self.is_op("+") or self.is_op("-"):
            plus = self.is_op("+")
            self.p += 1
            rhs = self.term(True)
            if self.is_op("%"):
                self.p += 1
                rhs = acc * rhs / 100
            acc = acc + rhs if plus else acc - rhs
        return acc


_AMBIGUOUS = re.compile(r"[0-9]+,[0-9]{1,2}")


def comma_choice(text: str, bounded: bool = True) -> tuple[Decimal, Decimal] | None:
    """'12,5' -> (12.50, 125.00): decimal comma vs mistyped thousands comma, for a "Did you mean"
    question. None when no number has a comma with 1-2 digits after it, or only one reading works.
    """
    found = False

    def rewrite(decimal: bool) -> str:
        def sub(m: re.Match) -> str:
            nonlocal found
            if not _AMBIGUOUS.fullmatch(m[0]):
                return m[0]
            found = True
            return m[0].replace(",", "." if decimal else "", 1)

        return _RUN.sub(sub, text)

    a, b = evaluate(rewrite(True), bounded), evaluate(rewrite(False), bounded)
    # bounded matches the Mini App exactly; unbounded (bot) must still never offer a negative reading
    ok = a is not None and b is not None and (bounded or (a > 0 and b > 0))
    return (a, b) if found and ok and a != b else None


def is_expression(s: str) -> bool:
    """Text with an operator in it; plain numbers keep today's path."""
    return bool(_EXPR_CHARS.search(s))


def scale_to_total(bases: list[Decimal], total: Decimal, unit: Decimal = Decimal("0.01")) -> list[Decimal] | None:
    """Largest-remainder allocation: sum(result) == total. None when sum(bases) <= 0.

    Ties go to the earlier index. Negative bases/total -> None, so floor `//` can never differ
    from the JS BigInt truncation. unit=1 (yen, won…) hands out whole units; a total with a
    fraction of the unit can't be split that way -> None.
    """
    step = _cents(unit)
    cents = [_cents(b) for b in bases]
    t = _cents(total)
    if t % step:
        return None
    if step > 1:
        out = scale_to_total(bases, _money(t // step))
        return None if out is None else [_money(_cents(c) * step) for c in out]
    s = sum(cents)
    if s <= 0 or t < 0 or min(cents) < 0:
        return None
    parts = [divmod(t * c, s) for c in cents]
    out = [f for f, _ in parts]
    left = t - sum(out)
    order = sorted(range(len(parts)), key=lambda i: (-parts[i][1], i))
    for i in order[:left]:
        out[i] += 1
    return [_money(c) for c in out]


def with_svc_gst(base: Decimal) -> Decimal:
    """Receipt style: svc on the base, then GST on base + svc, each rounded half-up."""
    b = _cents(base)
    svc = _half_up(b * 10, 100)
    return _money(b + svc + _half_up((b + svc) * 9, 100))


@dataclass(frozen=True)
class GapHint:
    gap: Decimal
    pct: Decimal  # one dp
    label: str | None
    warn: bool


def gap_hint(base_sum: Decimal, total: Decimal, currency: str) -> GapHint:
    base = _cents(base_sum)
    gap = _cents(total) - base
    mag = _half_up(abs(gap) * 1000, base) if base > 0 else 0
    tenths = -mag if gap < 0 else mag

    def near(t: int) -> bool:
        return abs(tenths - t) <= 5

    if gap < 0:
        label = "Discount"
    elif currency != "SGD":
        label = None
    elif near(199):
        label = "matches 10% service + 9% GST"
    elif near(100):
        label = "matches 10% service charge"
    elif near(90):
        label = "matches 9% GST"
    else:
        label = None
    return GapHint(_money(gap), Decimal(tenths).scaleb(-1), label, tenths > 350 or tenths < -500)
