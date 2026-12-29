import { onlineManager } from '@tanstack/react-query'
import { vi } from 'vitest'
import { ApiError, type Schemas } from './api'
import { OfflineError, UnconfirmedError, matchExpense, matchPayment, sendOnce } from './confirmSave'

afterEach(() => onlineManager.setOnline(true))

const dropped = () => Promise.reject(new TypeError('Failed to fetch'))

test('offline: throws OfflineError and never sends', async () => {
  onlineManager.setOnline(false)
  const send = vi.fn(async () => 1)
  const find = vi.fn()
  await expect(sendOnce(send, find)).rejects.toThrow('You’re offline, so nothing was saved.')
  expect(send).not.toHaveBeenCalled()
  expect(find).not.toHaveBeenCalled()
})

test('an OfflineError from send is rethrown without a lookup', async () => {
  const find = vi.fn()
  await expect(sendOnce(() => Promise.reject(new OfflineError()), find)).rejects.toBeInstanceOf(OfflineError)
  expect(find).not.toHaveBeenCalled()
})

test('no answer, but it is there: resolves with the found item', async () => {
  const before = Date.now()
  let sentAt = 0
  const find = vi.fn(async (_since: Date) => 'found')
  const send = () => {
    sentAt = Date.now()
    return dropped()
  }
  await expect(sendOnce<string>(send, find)).resolves.toBe('found')
  const since = find.mock.calls[0][0].getTime()
  expect(since).toBeGreaterThanOrEqual(before)
  expect(since).toBeLessThanOrEqual(sentAt)
})

test('no answer and not found: UnconfirmedError', async () => {
  const p = sendOnce(dropped, async () => undefined)
  await expect(p).rejects.toBeInstanceOf(UnconfirmedError)
  await expect(p).rejects.toThrow('We couldn’t confirm that saved. Check the group before trying again.')
})

test('no answer and the check fails too: UnconfirmedError', async () => {
  await expect(sendOnce(dropped, dropped)).rejects.toBeInstanceOf(UnconfirmedError)
})

test('a server refusal is rethrown and find is not called', async () => {
  const refusal = new ApiError(409, 'conflict', 'Could not save')
  const find = vi.fn()
  await expect(sendOnce(() => Promise.reject(refusal), find)).rejects.toBe(refusal)
  expect(find).not.toHaveBeenCalled()
})

// The server can fail after committing, and a proxy answers 502/504 for a request still running.
const serverError = () => Promise.reject(new ApiError(500, 'internal', 'Could not save'))

test('a 5xx that saved anyway resolves with the found item', async () => {
  await expect(sendOnce<string>(serverError, async () => 'found')).resolves.toBe('found')
})

test('a 5xx with nothing found: UnconfirmedError', async () => {
  await expect(sendOnce(serverError, async () => undefined)).rejects.toBeInstanceOf(UnconfirmedError)
})

test('rate_unavailable stored nothing: rethrown without a lookup', async () => {
  const refusal = new ApiError(503, 'rate_unavailable', 'No exchange rate right now')
  const find = vi.fn()
  await expect(sendOnce(() => Promise.reject(refusal), find)).rejects.toBe(refusal)
  expect(find).not.toHaveBeenCalled()
})

const since = new Date('2026-12-28T04:00:00Z')
const body = { description: ' Kopi ', amount: '4.5', currency: 'SGD', payer_id: 1001 } as Schemas['ExpenseIn']
const item = (o: Partial<Schemas['ActivityItem']> = {}): Schemas['ActivityItem'] => ({
  kind: 'expense', id: 1, group_id: 12, group_name: 'Bali Trip', description: 'Kopi', category: 'other',
  amount: '4.50', currency: 'SGD', payer: { id: 1001, display_name: 'Ash', username: 'ash' }, my_net: '0.00',
  created_at: '2026-12-28T04:00:01Z', ...o,
})

test('matchExpense ignores an identical expense from before `since`', () => {
  expect(matchExpense([item({ created_at: '2026-12-28T03:59:00Z' })], 12, body, since)).toBeUndefined()
  expect(matchExpense([item({ created_at: '2026-12-28T04:00:00Z' })], 12, body, since)).toBeDefined()
})

test('matchExpense needs the same group, amount, currency, description and payer', () => {
  expect(matchExpense([item()], 12, body, since)).toEqual(item())
  expect(matchExpense([item({ description: null })], 12, { ...body, description: '  ' }, since)).toBeDefined()
  for (const other of [
    { group_id: 13 }, { amount: '4.51' }, { currency: 'MYR' }, { description: 'Teh' },
    { payer: { id: 1002, display_name: 'Mei', username: null } },
  ])
    expect(matchExpense([item(other)], 12, body, since)).toBeUndefined()
  const paid = { ...item(), kind: 'payment' } as unknown as Schemas['ActivityItem']
  expect(matchExpense([paid], 12, body, since)).toBeUndefined()
})

test('matchPayment needs the same people, amount and currency, from `since` on', () => {
  const sent = { from_user_id: 1001, to_user_id: 1005, amount: '18.2', currency: 'SGD' }
  const paid = (o: Partial<Schemas['PaymentOut']> = {}) =>
    ({
      id: 55, amount: '18.20', currency: 'SGD', from_user: { id: 1001 }, to_user: { id: 1005 },
      created_at: '2026-12-28T04:00:01Z', ...o,
    }) as Schemas['PaymentOut']
  expect(matchPayment([paid()], sent, since)).toEqual(paid())
  for (const other of [
    { created_at: '2026-12-28T03:59:59Z' }, { amount: '18.21' }, { currency: 'MYR' },
    { from_user: { id: 1005 } }, { to_user: { id: 1006 } },
  ] as Partial<Schemas['PaymentOut']>[])
    expect(matchPayment([paid(other)], sent, since)).toBeUndefined()
})
