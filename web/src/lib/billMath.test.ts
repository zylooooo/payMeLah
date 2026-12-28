import cases from '../screens/expense/calcCases.json'
import { toCents } from '../screens/expense/splitMath'
import { commaChoice, evaluate, gapHint, isExpression, scaleToTotal, svcTaxParts, withSvcGst, withSvcTax } from './billMath'
import { fromCents } from './money'

const c = (s: string) => toCents(s)!

test('unbounded evaluate returns sums over the limit', () => {
  expect(evaluate('999999999+2')).toBeNull()
  expect(evaluate('999999999+2', false)).toBe(100_000_000_100)
})

describe('parity with the Python twin (calcCases.json, also run by pytest)', () => {
  test.each(cases.evaluate)('evaluate($in) = $out', ({ in: expr, out }) => {
    const r = evaluate(expr)
    expect(r === null ? null : fromCents(r)).toBe(out)
  })

  test.each(cases.scale)('scale $bases to $total', ({ bases, total, out }) => {
    expect(scaleToTotal(bases.map(c), c(total))?.map(fromCents)).toEqual(out)
  })

  test.each(cases.comma)('commaChoice($in) = $out', ({ in: text, out }) => {
    const r = commaChoice(text)
    expect(r && r.map(fromCents)).toEqual(out)
  })
  test.each(cases.svc_gst)('withSvcGst($in) = $out', ({ in: base, out }) => {
    expect(fromCents(withSvcGst(c(base)))).toBe(out)
  })

  test.each(cases.gap)('gapHint($base -> $total $currency)', ({ base, total, currency, pct, label, warn }) => {
    const g = gapHint(c(base), c(total), currency)
    expect(g.gapCents).toBe(c(total) - c(base))
    expect(g.pctTenths).toBe(Math.round(Number(pct) * 10))
    expect(g.label).toBe(label)
    expect(g.warn).toBe(warn)
  })
})

test('the 101-char case really is 101 chars', () => {
  expect(cases.evaluate.find((e) => e.in.length > 100)!.in).toHaveLength(101)
})

test.each([['12.50', false], ['12', false], ['12+1', true], ['-5', true], ['3x4', true], ['(2)', true], ['10%', true]])(
  'isExpression(%j) = %j',
  (s, yes) => expect(isExpression(s)).toBe(yes),
)

test('scaleToTotal: nothing to spread over', () => {
  expect(scaleToTotal([0, 0], 100)).toBeNull()
  expect(scaleToTotal([], 100)).toBeNull()
  expect(scaleToTotal([1, 2], -100)).toBeNull()
})

test('scaleToTotal: shares always sum to the total (200 seeded cases)', () => {
  let seed = 12345
  const rnd = (n: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return seed % n
  }
  for (let i = 0; i < 200; i++) {
    const bases: number[] = Array.from({ length: 1 + rnd(8) }, () => (rnd(5) === 0 ? 0 : rnd(200000)))
    if (!bases.some((b) => b > 0)) bases[0] = 1
    const total = rnd(100000000)
    const out = scaleToTotal(bases, total)!
    expect(out.reduce((a, b) => a + b, 0)).toBe(total)
    out.forEach((v, j) => {
      if (bases[j] === 0) expect(v).toBe(0)
    })
  }
})

describe('withSvcTax: any service & tax rate', () => {
  test('defaults are 10% service + 9% tax', () => {
    expect(fromCents(withSvcTax(c('100.00')))).toBe('119.90')
  })
  test('custom rates, tax compounds on service', () => {
    expect(fromCents(withSvcTax(c('100.00'), 10_000, 7_000))).toBe('117.70') // MYR-style 10% + 7%
    expect(fromCents(withSvcTax(c('100.00'), 0, 8_875))).toBe('108.88') // 8.875% tax only, half-up
    expect(withSvcTax(c('100.00'), 0, 0)).toBe(c('100.00'))
  })
  test('whole-unit currencies round each part to whole units', () => {
    // ¥1,234: 10% = 123.4 → 123; 10% of 1,357 = 135.7 → 136
    expect(withSvcTax(123_400, 10_000, 10_000, 100)).toBe(149_300)
  })
})

test('svcTaxParts: the receipt lines add up to the total', () => {
  expect(svcTaxParts(c('88.00'), 10_000, 9_000)).toEqual({ svc: 880, tax: 871, total: 10_551 })
  expect(svcTaxParts(123_400, 10_000, 10_000, 100)).toEqual({ svc: 12_300, tax: 13_600, total: 149_300 })
})
