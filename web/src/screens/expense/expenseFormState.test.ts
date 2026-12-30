import { ApiError, type Schemas } from '../../lib/api'
import {
  amountIsValid, formFromExpense, newExpenseForm, saveErrorCopy, splitPhrase, toExpenseIn,
} from './expenseFormState'
import { resolveItems } from './itemsMath'
import { resolveSplit, type SplitType } from './splitMath'

const IDS = [1001, 1002, 1003, 1004]
const ref = (id: number, display_name: string) => ({ id, display_name, username: null })
const part = (id: number, share: string, percentage: string | null = null) => ({
  user: ref(id, `U${id}`), share, percentage, is_settled: false,
})
const detail = (o: Partial<Schemas['ExpenseDetail']> = {}): Schemas['ExpenseDetail'] => ({
  id: 7, group_id: 12, group_name: 'Bali Trip', description: 'Chicken rice & kopi', amount: '84.00',
  currency: 'SGD', category: 'food_and_drink', split_type: 'equal', expense_date: '2026-09-25',
  created_at: '2026-09-25T12:00:00Z', is_settled: false, payer: ref(1001, 'Ash'), created_by: ref(1001, 'Ash'),
  participants: [part(1001, '28.00'), part(1002, '28.00'), part(1003, '28.00')],
  conversion: null, can_edit: true, can_delete: true, may_be_settled: false, ...o,
})

test('newExpenseForm: everyone in, me paying, group currency, no category yet', () => {
  expect(newExpenseForm(IDS, 1001, 'SGD', '2026-09-26')).toEqual({
    amount: '', currency: 'SGD', description: '', category: null, expenseDate: '2026-09-26', payerId: 1001,
    splitType: 'equal',
    values: {
      equal: { 1001: 'on', 1002: 'on', 1003: 'on', 1004: 'on' }, exact: {}, percentage: {},
      custom: { 1001: '1', 1002: '1', 1003: '1', 1004: '1' },
    },
    items: [],
  })
})

test('formFromExpense: equal ticks only the participants and prefills Exact with the stored shares', () => {
  const f = formFromExpense(detail(), IDS)
  expect(f).toMatchObject({ amount: '84.00', description: 'Chicken rice & kopi', category: 'food_and_drink', expenseDate: '2026-09-25', payerId: 1001, splitType: 'equal' })
  expect(f.values.equal).toEqual({ 1001: 'on', 1002: 'on', 1003: 'on' })
  expect(f.values.exact).toEqual({ 1001: '28.00', 1002: '28.00', 1003: '28.00' })
})

test('formFromExpense: percentages come back from split_percentage', () => {
  const f = formFromExpense(detail({ split_type: 'percentage', participants: [part(1001, '33.60', '40.00'), part(1002, '50.40', '60.00')] }), IDS)
  expect(f.values.percentage).toEqual({ 1001: '40.00', 1002: '60.00' })
})

test('formFromExpense: shares are recovered, or the form falls back to Exact', () => {
  const shares = detail({ split_type: 'custom', participants: [part(1001, '33.60'), part(1002, '16.80'), part(1003, '16.80'), part(1004, '16.80')] })
  expect(formFromExpense(shares, IDS)).toMatchObject({ splitType: 'custom', values: { custom: { 1001: '2', 1002: '1', 1003: '1', 1004: '1' } } })
  const odd = detail({ amount: '100.00', split_type: 'custom', participants: [part(1001, '40.00'), part(1002, '60.00')] })
  expect(formFromExpense(odd, IDS)).toMatchObject({ splitType: 'exact', values: { exact: { 1001: '40.00', 1002: '60.00' } } })
})

test('formFromExpense: ex-members drop out; null category/description/payer are safe', () => {
  const f = formFromExpense(detail({ category: null, description: null, payer: null, participants: [part(1001, '42.00'), part(4242, '42.00')] }), IDS)
  expect(f).toMatchObject({ category: 'other', description: '', payerId: 1001 })
  expect(f.values.equal).toEqual({ 1001: 'on' })
})

test('toExpenseIn builds the API body', () => {
  const form = { ...newExpenseForm(IDS, 1002, 'SGD', '2026-09-26'), amount: '84', description: '  Kopi  ', category: 'food_and_drink' as const }
  const split = resolveSplit('equal', form.amount, IDS, form.values.equal)
  expect(toExpenseIn(form, split)).toEqual({
    description: 'Kopi', amount: '84.00', currency: 'SGD', category: 'food_and_drink', expense_date: '2026-09-26',
    payer_id: 1002, split_type: 'equal', participants: IDS.map((user_id) => ({ user_id })),
  })
})

test('splitPhrase: the line under the sentence says only what the sentence doesn’t', () => {
  const base = newExpenseForm(IDS, 1001, 'SGD')
  const phrase = (f: typeof base) => splitPhrase(f, resolveSplit(f.splitType as SplitType, f.amount, IDS, f.values[f.splitType as SplitType]))
  expect(phrase({ ...base, amount: '84' })).toBe('S$21.00 each')
  expect(phrase({ ...base, amount: '10.01' })).toBe('≈ S$2.50 each') // someone pays a cent more
  expect(phrase(base)).toBe('')
  expect(phrase({ ...base, amount: '84', splitType: 'custom' })).toBe('')
  expect(phrase({ ...base, amount: '84', splitType: 'exact', values: { ...base.values, exact: { 1001: '84' } } })).toBe('')
  expect(phrase({ ...base, amount: '90', splitType: 'exact', values: { ...base.values, exact: { 1001: '84' } } })).toBe('Split doesn’t add up yet')
  expect(phrase({ ...base, amount: '84', values: { ...base.values, equal: {} } })).toBe('Split doesn’t add up yet')
})

test('amountIsValid', () => {
  expect(['0.01', '84', '1000000000'].map((a) => amountIsValid(a))).toEqual([true, true, true])
  expect(['', '0', '1000000000.01', '1.234'].map((a) => amountIsValid(a))).toEqual([false, false, false, false])
  expect([amountIsValid('1000', 'JPY'), amountIsValid('333.33', 'JPY'), amountIsValid('333.33', 'SGD')]).toEqual([true, false, true])
})

test('saveErrorCopy', () => {
  expect(saveErrorCopy(new ApiError(409, 'conflict', 'x'))).toBe('Someone has already settled part of this, so it can’t be edited any more.')
  expect(saveErrorCopy(new ApiError(409, 'conflict', 'This group is archived. Unarchive it to add expenses.'))).toBe('This group is archived. Unarchive it to add expenses.')
  expect(saveErrorCopy(new ApiError(401, 'session_expired', 'x'))).toBe('Your session expired. Close and reopen the app.')
  expect(saveErrorCopy(new ApiError(401, 'unauthorized', 'x'))).not.toMatch(/expired/)
  expect(saveErrorCopy(new ApiError(403, 'forbidden', 'x'))).toBe('Only the person who added or paid for this, or a group admin, can edit it.')
  expect(saveErrorCopy(new ApiError(404, 'not_found', 'x'))).toBe('This group or expense isn’t there any more.')
  expect(saveErrorCopy(new ApiError(422, 'validation', 'x'))).toBe('Something doesn’t add up. Check the amount and the split, then try again.')
  expect(saveErrorCopy(new TypeError('Failed to fetch'))).toBe('Couldn’t save. Check your connection and try again.')
})

test('saveErrorCopy: rate_unavailable passes the server message through', () => {
  const msg = 'Couldn’t get the USD → SGD exchange rate right now. Please try again in a few minutes.'
  expect(saveErrorCopy(new ApiError(503, 'rate_unavailable', msg))).toBe(msg)
})

test('saveErrorCopy: a stranger in the split gets its own message', () => {
  expect(saveErrorCopy(new ApiError(422, 'validation', 'x', { user_ids: [4242] }))).toBe('Someone in this split is no longer in the group.')
})

test('items mode saves as a plain exact split', () => {
  const f = { ...newExpenseForm(IDS, 1001, 'SGD'), amount: '20', splitType: 'items' as const,
    items: [{ id: 'a', name: 'Kopi', price: '10', people: [1001, 1002] }] }
  const r = resolveItems(f.amount, IDS, f.items)
  expect(toExpenseIn(f, r)).toMatchObject({
    split_type: 'exact', participants: [{ user_id: 1001, value: '10.00' }, { user_id: 1002, value: '10.00' }],
  })
  expect(splitPhrase(f, r)).toBe('')
})

test('toExpenseIn: no category saves as Other', () => {
  const form = { ...newExpenseForm(IDS, 1001, 'SGD', '2026-09-26'), amount: '84' }
  expect(toExpenseIn(form, resolveSplit('equal', '84', IDS, form.values.equal, 1)).category).toBe('other')
})
