import { ApiError, type Schemas } from '../../lib/api'
import type { Category } from '../../lib/categories'
import { OfflineError, UnconfirmedError } from '../../lib/confirmSave'
import { formatMoney, fromCents, MAX_CENTS, unitCents } from '../../lib/money'
import type { Item } from './itemsMath'
import { recoverShares, toCents, type SplitResult, type SplitType } from './splitMath'

/** The tab bar: the backend's split types plus the client-only Items mode (saved as exact). */
export type SplitMode = SplitType | 'items'

export type ExpenseFormValues = {
  amount: string
  currency: string
  description: string
  category: Category | null // null until picked: Add shows a suggestion or "Choose", and saves Other
  expenseDate: string // YYYY-MM-DD
  payerId: number
  splitType: SplitMode
  values: Record<SplitType, Record<number, string>> // each tab keeps its own inputs
  items: Item[] // Items tab; not stored server-side
}

type Detail = Schemas['ExpenseDetail']
type DetailParticipant = Detail['participants'][number]

export const SPLIT_WORD: Record<SplitMode, string> = {
  equal: 'equally',
  exact: 'by exact amounts',
  percentage: 'by percentage',
  custom: 'by shares',
  items: 'by items',
}

/** Today in the user's timezone as YYYY-MM-DD (en-CA formats dates that way). */
export const localToday = (): string => new Date().toLocaleDateString('en-CA')

export function localYesterday(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.toLocaleDateString('en-CA')
}

export function amountIsValid(amount: string, currency = ''): boolean {
  const c = toCents(amount)
  return c !== null && c > 0 && c <= MAX_CENTS && c % unitCents(currency) === 0
}

export function newExpenseForm(memberIds: number[], payerId: number, currency: string, today = localToday()): ExpenseFormValues {
  const all = (v: string) => Object.fromEntries(memberIds.map((id) => [id, v]))
  return {
    amount: '', currency, description: '', category: null, expenseDate: today, payerId, splitType: 'equal',
    values: { equal: all('on'), exact: {}, percentage: {}, custom: all('1') },
    items: [],
  }
}

/** Edit prefill from Plan 2's ExpenseDetail. People who have left the group drop out. */
export function formFromExpense(e: Detail, memberIds: number[]): ExpenseFormValues {
  const base = newExpenseForm(memberIds, e.payer?.id ?? memberIds[0], e.currency, e.expense_date)
  const mine = e.participants
    .filter((p) => memberIds.includes(p.user.id))
    .sort((a, b) => memberIds.indexOf(a.user.id) - memberIds.indexOf(b.user.id))
  const by = (f: (p: DetailParticipant) => string) => Object.fromEntries(mine.map((p) => [p.user.id, f(p)]))
  const form: ExpenseFormValues = {
    ...base,
    amount: e.amount,
    description: e.description ?? '',
    category: e.category ?? 'other',
    splitType: e.split_type,
    values: { ...base.values, equal: by(() => 'on'), exact: by((p) => p.share) },
  }
  if (e.split_type === 'percentage') form.values.percentage = by((p) => p.percentage ?? '0')
  if (e.split_type === 'custom') {
    const ratios = recoverShares(e.amount, mine.map((p) => p.share), unitCents(e.currency), mine.map((p) => p.user.id))
    if (ratios) form.values.custom = Object.fromEntries(mine.map((p, i) => [p.user.id, String(ratios[i])]))
    else form.splitType = 'exact' // ratios aren't stored; Exact keeps every cent as it was
  }
  return form
}

export function toExpenseIn(f: ExpenseFormValues, split: SplitResult): Schemas['ExpenseIn'] {
  return {
    description: f.description.trim(),
    amount: fromCents(toCents(f.amount) ?? 0),
    currency: f.currency,
    category: f.category ?? 'other',
    expense_date: f.expenseDate,
    payer_id: f.payerId,
    split_type: f.splitType === 'items' ? 'exact' : f.splitType,
    participants: split.participants,
  }
}

/** The line under the sentence: what each person pays, or that it doesn't add up. The sentence says the rest. */
export function splitPhrase(f: ExpenseFormValues, split: SplitResult): string {
  if (split.issue) return 'Split doesn’t add up yet'
  if (f.splitType !== 'equal' || !amountIsValid(f.amount, f.currency)) return ''
  const shares = [...split.shares.values()]
  const low = Math.min(...shares)
  return `${low === Math.max(...shares) ? '' : '≈ '}${formatMoney(fromCents(low), f.currency)} each`
}

export function saveErrorCopy(err: unknown): string {
  if (err instanceof OfflineError || err instanceof UnconfirmedError) return err.message
  if (err instanceof ApiError) {
    if (err.code === 'session_expired') return 'Your session expired. Close and reopen the app.'
    if (err.code === 'conflict' && /archived/i.test(err.message)) return err.message
    if (err.code === 'conflict') return 'Someone has already settled part of this, so it can’t be edited any more.'
    if (err.code === 'rate_unavailable') return err.message
    if (err.code === 'forbidden') return 'Only the person who added or paid for this, or a group admin, can edit it.'
    if (err.code === 'not_found') return 'This group or expense isn’t there any more.'
    if (err.code === 'validation' && err.details?.user_ids) return 'Someone in this split is no longer in the group.'
    if (err.code === 'validation') return 'Something doesn’t add up. Check the amount and the split, then try again.'
  }
  return 'Couldn’t save. Check your connection and try again.'
}
