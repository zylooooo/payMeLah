import { fromCents, unitCents } from '../../lib/money'
import cases from './splitCases.json'
import {
  equalShares, leftoverOrder, putRestOn, spreadExact, recoverShares, resolveSplit, sanitizeMoney, toCents, weightedShares,
  type SplitType,
} from './splitMath'

type Case = {
  name: string; currency?: string; split_type: SplitType; amount: string; values: (string | null)[]
  shares?: string[]; invalid?: boolean; service_invalid?: boolean
}

describe('parity with src/services/split_calculator.py (splitCases.json, also run by pytest)', () => {
  for (const c of cases as Case[]) {
    test(c.name, () => {
      const ids = c.values.map((_, i) => i + 1)
      const values = Object.fromEntries(ids.map((id, i) => [id, c.values[i] ?? 'on']))
      const r = resolveSplit(c.split_type, c.amount, ids, values, unitCents(c.currency ?? 'SGD'))
      if (c.invalid || c.service_invalid) {
        expect(r.issue).not.toBeNull()
      } else {
        expect(r.issue).toBeNull()
        expect(ids.map((id) => fromCents(r.shares.get(id)!))).toEqual(c.shares)
      }
    })
  }
})

test.each([
  ['12', 1200], ['12.3', 1230], ['12.34', 1234], ['.5', 50], ['12.', 1200], ['0', 0], [' 7 ', 700],
  ['', null], ['.', null], ['1.234', null], ['-1', null], ['1e3', null], ['abc', null], ['12345678901', null],
])('toCents(%j) = %j', (s, cents) => {
  expect(toCents(s)).toBe(cents)
})

test('fromCents', () => {
  expect([1230, 5, 0, 100000000, -1].map(fromCents)).toEqual(['12.30', '0.05', '0.00', '1000000.00', '-0.01'])
})

test.each([
  ['84', '84'],
  ['S$1,234.50', '1234.50'], // pasted with symbol + thousands comma
  ['1,234', '1234'], // thousands comma, no decimals
  ['12,5', '12.5'], // lone comma = decimal point (some Android keyboards)
  ['12,50', '12.50'],
  ['12.345', '12.34'],
  ['1.2.3', '1.23'],
  ['12.', '12.'], // keep the dot while typing
  ['abc', ''],
  ['12345678901.9', '1234567890.9'], // ≤ 10 integer digits (cap is 1,000,000,000)
])('sanitizeMoney(%j) = %j', (raw, clean) => {
  expect(sanitizeMoney(raw)).toBe(clean)
})

test('ten-digit amounts are read, not cut', () => {
  expect(toCents('1000000000')).toBe(100_000_000_000)
  expect(sanitizeMoney('10000000000')).toBe('1000000000') // 10 whole digits kept
})

test('a percentage split of the largest bill is exact', () => {
  const r = resolveSplit('percentage', '1000000000', [1, 2, 3], { 1: '33.33', 2: '33.33', 3: '33.34' })
  expect([...r.shares.values()]).toEqual([33_330_000_000, 33_330_000_000, 33_340_000_000])
})

test('equalShares hands remainder cents to the first people', () => {
  expect(equalShares(1000, 3)).toEqual([334, 333, 333])
  expect(equalShares(2000, 3)).toEqual([666, 667, 667])
})

test('weightedShares only corrects to the total once the weights are complete', () => {
  expect(weightedShares(8400, [4000, 3000], 10000)).toEqual([3360, 2520]) // 70%: no correction yet
  expect(weightedShares(1000, [1, 1, 1], 3)).toEqual([334, 333, 333])
})

const IDS = [1001, 1002, 1003, 1004]

test('exact: skipped people drop out, member order is kept, values are 2-dp strings', () => {
  const r = resolveSplit('exact', '84.00', IDS, { 1002: '20', 1001: '64' })
  expect(r.issue).toBeNull()
  expect(r.participants).toEqual([{ user_id: 1001, value: '64.00' }, { user_id: 1002, value: '20.00' }])
})

test('exact: under and over report cents against the total (Figma 05)', () => {
  const under = resolveSplit('exact', '84.00', IDS, { 1001: '30', 1002: '20', 1003: '21.60' })
  expect(under).toMatchObject({ issue: 'under', assigned: 7160, target: 8400 })
  expect(resolveSplit('exact', '84.00', IDS, { 1001: '90' })).toMatchObject({ issue: 'over', assigned: 9000 })
})

test('percentage: basis points, 0 = skipped, > 100 is invalid', () => {
  const r = resolveSplit('percentage', '84.00', IDS, { 1001: '40', 1002: '30', 1003: '30', 1004: '0' })
  expect(r.issue).toBeNull()
  expect(r.participants.map((p) => p.value)).toEqual(['40.00', '30.00', '30.00'])
  expect(r.shares.has(1004)).toBe(false)
  expect(resolveSplit('percentage', '84.00', IDS, { 1001: '40', 1002: '50' })).toMatchObject({ issue: 'under', assigned: 9000, target: 10000 })
  expect(resolveSplit('percentage', '84.00', IDS, { 1003: '101' })).toMatchObject({ issue: 'invalid', invalidId: 1003 })
})

test('custom: whole shares; values are integer strings; all zero = nobody', () => {
  const r = resolveSplit('custom', '84.00', IDS, { 1001: '2', 1002: '1', 1003: '1', 1004: '1' })
  expect(r).toMatchObject({ issue: null, assigned: 5, target: 5 })
  expect(r.participants.map((p) => p.value)).toEqual(['2', '1', '1', '1'])
  expect(resolveSplit('custom', '84.00', IDS, { 1001: '0' }).issue).toBe('nobody')
  expect(resolveSplit('custom', '84.00', IDS, { 1001: '1.5' })).toMatchObject({ issue: 'invalid', invalidId: 1001 })
})

test('equal: unticked people drop out; nobody ticked = nobody', () => {
  const r = resolveSplit('equal', '84.00', IDS, { 1001: 'on', 1003: 'on' })
  expect(r.participants).toEqual([{ user_id: 1001 }, { user_id: 1003 }])
  expect(r.shares.get(1003)).toBe(4200)
  expect(resolveSplit('equal', '84.00', IDS, {}).issue).toBe('nobody')
})

test('putRestOn gives one person what the others leave (Figma 05 "Put the rest on Kai")', () => {
  const values = { 1001: '30', 1002: '20', 1003: '21.60' }
  expect(putRestOn('84.00', IDS, values, 1004)).toEqual({ ...values, 1004: '12.40' })
  expect(putRestOn('50.00', IDS, values, 1004)).toBe(values) // nothing left: unchanged
})

test('recoverShares finds whole ratios that reproduce stored amounts exactly, else null', () => {
  expect(recoverShares('84.00', ['33.60', '16.80', '16.80', '16.80'])).toEqual([2, 1, 1, 1])
  expect(recoverShares('10.00', ['3.34', '3.33', '3.33'])).toEqual([1, 1, 1])
  expect(recoverShares('10.00', ['2.50', '7.50'])).toEqual([1, 3])
  expect(recoverShares('10.00', ['3.33', '3.34', '3.33'])).toBeNull() // cent landed on someone else
  expect(recoverShares('10.00', ['0.01', '9.99'])).toBeNull() // ratio > 100
  expect(recoverShares('100.00', ['40.00', '60.00'])).toBeNull() // 2:3 isn't a multiple of the smallest
})

test('spreadExact scales non-zero rows to the total (spec §4)', () => {
  expect(spreadExact('105.51', [1, 2], { 1: '50', 2: '38' })).toEqual({ 1: '59.95', 2: '45.56' })
  expect(spreadExact('90', [1, 2], { 1: '60', 2: '40' })).toEqual({ 1: '54.00', 2: '36.00' })
  expect(spreadExact('105.51', [1, 2, 3], { 1: '50', 2: '38', 3: '' })).toEqual({ 1: '59.95', 2: '45.56', 3: '' })
  const bad = { 1: '50', 2: 'x' }
  expect(spreadExact('100', [1, 2], bad)).toBe(bad)
  const none = { 1: '', 2: '0' }
  expect(spreadExact('100', [1, 2], none)).toBe(none)
})

describe('whole-unit currencies (¥, ₩, Rp): shares the backend stores and people can actually pay', () => {
  const ids = [1, 2, 3]
  test('Spread hands out whole yen and still adds up', () => {
    const v = spreadExact('5800', ids, { 1: '2000', 2: '1500', 3: '1500' }, 100)
    expect(v).toEqual({ 1: '2320.00', 2: '1740.00', 3: '1740.00' })
  })
  test('Spread of an awkward ¥ total: whole yen, sum exact', () => {
    const v = spreadExact('1001', ids, { 1: '1', 2: '1', 3: '1' }, 100)
    expect(Object.values(v).map(toCents)).toEqual([33400, 33400, 33300])
  })
  test('recoverShares on whole-yen 1:1:1 shares', () => {
    expect(recoverShares('1000', ['334.00', '333.00', '333.00'], 100)).toEqual([1, 1, 1])
  })
})

test('leftoverOrder matches split_calculator.leftover_order (golden values repeated in pytest)', () => {
  expect(leftoverOrder(1000, 3, [1, 2, 3])).toEqual([1, 2, 0])
  expect(leftoverOrder(8400, 4, [7000000001, 2, 3, 4])).toEqual([0, 2, 1, 3])
  expect(leftoverOrder(1000, 3)).toEqual([0, 1, 2]) // no ids: the old first-person rule
})

test('recoverShares still reads custom splits saved under the old first-person rule', () => {
  // 10.00 as 1:1:1 before 2026-12-15 stored 3.34 / 3.33 / 3.33; today's order for ids 1,2,3 gives 3.33 / 3.34 / 3.33
  expect(recoverShares('10.00', ['3.34', '3.33', '3.33'], 1, [1, 2, 3])).toEqual([1, 1, 1])
  expect(recoverShares('10.00', ['3.33', '3.34', '3.33'], 1, [1, 2, 3])).toEqual([1, 1, 1])
})
