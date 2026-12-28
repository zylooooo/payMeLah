/**
 * Bill calculator maths. Money is integer cents; expressions are evaluated exactly as BigInt
 * rationals and rounded half-up to cents ONCE at the end. No eval/Function.
 * Mirrored by the Python twin via src/screens/expense/calcCases.json.
 */
import { halfUp } from '../screens/expense/splitMath'
import { MAX_CENTS } from './money'

const MAX_LEN = 100

/** "1,234" / "1,234.50": commas as thousands groups only. */
export const THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d*)?$/

type Q = { n: bigint; d: bigint } // d > 0, reduced

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a
  while (b) [a, b] = [b, a % b]
  return a
}
const q = (n: bigint, d: bigint = 1n): Q => {
  if (d < 0n) [n, d] = [-n, -d]
  const g = gcd(n, d) || 1n
  return { n: n / g, d: d / g }
}
const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d)
const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d)
const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d)
const hundredth = (a: Q) => q(a.n, a.d * 100n)

/** Commas, same rule as the bot: "1,234(.5)" thousands, "12,5" decimal comma, any other comma invalid. */
function literal(raw: string): Q | null {
  if (raw.includes(',') && !THOUSANDS.test(raw) && !/^\d+,\d{1,2}$/.test(raw)) return null
  const s = THOUSANDS.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.')
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s)
  if (!m || (!m[1] && !m[2])) return null
  const frac = m[2] ?? ''
  return q(BigInt((m[1] || '0') + frac), 10n ** BigInt(frac.length))
}

type Tok = { t: 'num'; v: Q } | { t: 'op'; v: string }

function tokenize(s: string): Tok[] | null {
  const out: Tok[] = []
  for (let i = 0; i < s.length; ) {
    const ch = s[i]
    if (/\s/.test(ch)) i++
    else if (/[\d.,]/.test(ch)) {
      const m = /^[\d.,]+/.exec(s.slice(i))![0]
      const v = literal(m)
      if (!v) return null
      out.push({ t: 'num', v })
      i += m.length
    } else {
      const op = '+-*/%()'.includes(ch) ? ch : 'xX×'.includes(ch) ? '*' : ch === '÷' ? '/' : null
      if (!op) return null
      out.push({ t: 'op', v: op })
      i++
    }
  }
  return out
}

/** Cents, or null if incomplete/invalid/negative/over the limit. bounded=false skips only the limit. */
export function evaluate(expr: string, bounded = true): number | null {
  if (expr.length > MAX_LEN) return null
  const toks = tokenize(expr.replace(/^\s*S?\$/, '')) // "S$12+3", like the bot
  if (!toks?.length) return null
  let p = 0
  const isOp = (v: string, at = p) => toks[at]?.t === 'op' && toks[at].v === v
  const fail = (): never => {
    throw new Error('bad')
  }

  // defer: first factor of a term after +/- leaves a trailing % for the "% of running total" rule,
  // unless the term goes on with * or / ("120+10%*2" → 10% is just 0.1).
  function factor(defer: boolean): Q {
    if (isOp('-')) {
      p++
      return mul(q(-1n), factor(defer))
    }
    let v: Q
    if (isOp('(')) {
      p++
      v = expr_()
      if (!isOp(')')) fail()
      p++
    } else {
      const t = toks![p]
      if (t?.t !== 'num') return fail()
      v = t.v
      p++
    }
    if (isOp('%') && !(defer && !isOp('*', p + 1) && !isOp('/', p + 1))) {
      p++
      v = hundredth(v)
    }
    return v
  }

  function term(defer: boolean): Q {
    let v = factor(defer)
    for (;;) {
      if (isOp('*')) {
        p++
        v = mul(v, factor(false))
      } else if (isOp('/')) {
        p++
        const d = factor(false)
        if (d.n === 0n) fail()
        v = mul(v, q(d.d, d.n))
      } else return v
    }
  }

  function expr_(): Q {
    let acc = term(false)
    while (isOp('+') || isOp('-')) {
      const plus = isOp('+')
      p++
      let rhs = term(true)
      if (isOp('%')) {
        p++
        rhs = mul(acc, hundredth(rhs))
      }
      acc = plus ? add(acc, rhs) : sub(acc, rhs)
    }
    return acc
  }

  try {
    const r = expr_()
    if (p !== toks.length || r.n < 0n) return null
    const cents = Number((2n * r.n * 100n + r.d) / (2n * r.d)) // half-up, r ≥ 0
    return bounded && cents > MAX_CENTS ? null : cents
  } catch {
    return null
  }
}

/**
 * A number with a comma and 1–2 digits after it ("12,5", "12,50") could be a decimal comma or a
 * mistyped thousands comma. Returns [decimal reading, comma-dropped reading] in cents so the
 * caller can ask "Did you mean 12.50 or 125.00?"; null when there is nothing to ask.
 */
export function commaChoice(text: string): [number, number] | null {
  let found = false
  const rewrite = (decimal: boolean) =>
    text.replace(/[\d.,]+/g, (run) => {
      if (!/^\d+,\d{1,2}$/.test(run)) return run
      found = true
      return run.replace(',', decimal ? '.' : '')
    })
  const a = evaluate(rewrite(true))
  const b = evaluate(rewrite(false))
  return found && a !== null && b !== null && a !== b ? [a, b] : null
}

/** Text with an operator in it; plain numbers keep today's path. */
export const isExpression = (s: string): boolean => /[-+*/×÷xX%()]/.test(s)

/**
 * Largest-remainder proportional allocation: Σ result === totalCents. null when Σbases ≤ 0.
 * Ties go to the earlier index. Works for totals below Σbases (discounts).
 */
export function scaleToTotal(bases: number[], totalCents: number, unit = 1): number[] | null {
  // unit 100 (yen, won…): hand out whole units; a total with a fraction of the unit can't be
  if (unit > 1) return totalCents % unit ? null : (scaleToTotal(bases, totalCents / unit)?.map((u) => u * unit) ?? null)
  const sum = bases.reduce((a, b) => a + BigInt(b), 0n)
  if (sum <= 0n || totalCents < 0) return null
  const total = BigInt(totalCents)
  const parts = bases.map((b, i) => ({ i, floor: (total * BigInt(b)) / sum, rem: (total * BigInt(b)) % sum }))
  let left = Number(total - parts.reduce((a, x) => a + x.floor, 0n))
  const out = parts.map((x) => Number(x.floor))
  for (const x of [...parts].sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1))) {
    if (left-- <= 0) break
    out[x.i]++
  }
  return out
}

/**
 * Receipt style: service on the base, then tax on base + service, each rounded half-up to the currency's unit.
 * Rates in thousandths of a percent (10% = 10_000) so 8.875% stays exact. S$100 at 10/9 → S$119.90.
 */
export function withSvcTax(baseCents: number, svcMilli = 10_000, taxMilli = 9_000, unit = 1): number {
  return svcTaxParts(baseCents, svcMilli, taxMilli, unit).total
}
/** The receipt lines behind withSvcTax: service, tax (on base + service) and total, in cents. */
export function svcTaxParts(baseCents: number, svcMilli: number, taxMilli: number, unit = 1) {
  const svc = halfUp(baseCents * svcMilli, 100_000 * unit) * unit
  const tax = halfUp((baseCents + svc) * taxMilli, 100_000 * unit) * unit
  return { svc, tax, total: baseCents + svc + tax }
}
export const withSvcGst = (baseCents: number) => withSvcTax(baseCents)

/** The extras line: signed gap, signed % of base in tenths (half-up, away from zero), label, warning. */
export function gapHint(baseSum: number, totalCents: number, currency: string) {
  const gapCents = totalCents - baseSum
  const mag = baseSum > 0 ? halfUp(Math.abs(gapCents) * 1000, baseSum) : 0
  const pctTenths = gapCents < 0 ? -mag : mag
  const near = (t: number) => Math.abs(pctTenths - t) <= 5
  const label =
    gapCents < 0
      ? 'Discount'
      : currency !== 'SGD'
        ? null
        : near(199)
          ? 'matches 10% service + 9% GST'
          : near(100)
            ? 'matches 10% service charge'
            : near(90)
              ? 'matches 9% GST'
              : null
  return { gapCents, pctTenths, label, warn: pctTenths > 350 || pctTenths < -500 }
}
