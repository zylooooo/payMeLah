import { onlineManager } from '@tanstack/react-query'
import { ApiError, OfflineError, type Schemas } from './api'
import { centsOf } from './money'

export { OfflineError } // defined in api.ts, where every request passes

export class UnconfirmedError extends Error {
  constructor() {
    super('We couldn’t confirm that saved. Check the group before trying again.')
  }
}

export type ActivityEntry = Schemas['ActivityItem'] | Schemas['PaymentOut']

/**
 * Sends a create once. If no trustworthy answer came back (none at all, or a 5xx, which can follow a commit
 * or come from a proxy while the request still runs), calls `find` to see whether it saved anyway.
 * A 4xx and rate_unavailable (raised before anything is stored) are rethrown untouched.
 * `since` is the time just before sending.
 */
export async function sendOnce<T>(send: () => Promise<T>, find: (since: Date) => Promise<T | undefined>): Promise<T> {
  if (!onlineManager.isOnline()) throw new OfflineError()
  // Phone clock against server times. Known limit: a phone running slow could match an older identical item.
  const since = new Date()
  try {
    return await send()
  } catch (e) {
    if (e instanceof OfflineError || (e instanceof ApiError && (e.status < 500 || e.code === 'rate_unavailable'))) throw e
    const found = await find(since).catch(() => undefined)
    if (found !== undefined) return found
    throw new UnconfirmedError()
  }
}

// No allowance for clock drift: missing a match is safe, a false match loses what was typed.
const isThis = (
  item: { amount: string; currency: string; created_at: string },
  body: { amount: number | string; currency: string },
  since: Date,
) =>
  new Date(item.created_at) >= since &&
  item.currency === body.currency &&
  centsOf(item.amount) === centsOf(String(body.amount))

export function matchExpense(
  items: ActivityEntry[], groupId: number, body: Schemas['ExpenseIn'], since: Date,
): ActivityEntry | undefined {
  return items.find(
    (i) =>
      i.kind === 'expense' &&
      i.group_id === groupId &&
      i.payer?.id === body.payer_id &&
      (i.description ?? '').trim() === body.description.trim() &&
      isThis(i, body, since),
  )
}

export function matchPayment(
  items: Schemas['PaymentOut'][], body: Schemas['PaymentIn'], since: Date,
): Schemas['PaymentOut'] | undefined {
  return items.find(
    (p) => p.from_user.id === body.from_user_id && p.to_user.id === body.to_user_id && isThis(p, body, since),
  )
}
