import type { Schemas } from './api'
import { categoryLabel } from './categories'
import { formatMoney, moneyTone, type MoneyTone } from './money'
import { dayMonth, parseDate, shortDate } from './time'

type Item = Schemas['ExpenseListItem']
type Detail = Schemas['ExpenseDetail']
type Participant = Schemas['ParticipantOut']
type UserRef = Schemas['UserRef']
type Group = Schemas['GroupDetail']

export const TONE_CLASS: Record<MoneyTone, string> = { owed: 'text-owed', owe: 'text-owe', settled: 'text-subtitle' }

/** Same wording as Plan 1's ActivityRow, so Home and Group home read alike. */
export const ROW_LABELS: Record<MoneyTone, string> = { owed: 'you lent', owe: 'you borrowed', settled: 'all even' }

/** Amount labels for a member's balance in a group: + gets back, - owes. */
export const MEMBER_LABELS: Record<MoneyTone, string> = { owed: 'gets back', owe: 'owes', settled: 'settled up' }

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

export const firstName = (u: UserRef) => u.display_name.split(' ')[0]

export function rowSubtitle(item: Item, meId: number, now: Date): string {
  const who = item.payer ? (item.payer.id === meId ? 'You' : firstName(item.payer)) : 'Someone'
  return `${who} paid ${formatMoney(item.amount, item.currency)} · ${shortDate(item.expense_date, now)}`
}

const MONTH = new Intl.DateTimeFormat('en-SG', { month: 'long', year: 'numeric' })

/** Newest-first items → "This week" / "Last week" / "September 2026" sections (weeks start Monday). */
export function sectionize<T extends { expense_date: string }>(items: T[], now: Date): { title: string; items: T[] }[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const lastMonday = new Date(monday)
  lastMonday.setDate(monday.getDate() - 7)
  const out: { title: string; items: T[] }[] = []
  for (const it of items) {
    const d = parseDate(it.expense_date)
    const title = d >= monday ? 'This week' : d >= lastMonday ? 'Last week' : MONTH.format(d)
    const last = out[out.length - 1]
    if (last?.title === title) last.items.push(it)
    else out.push({ title, items: [it] })
  }
  return out
}

/** No expenses and no payments yet: Group home shows its empty state. */
export const isEmptyGroup = (g: Group): boolean => g.expense_count === 0 && g.payment_count === 0

/** Balance hero on Group home (Figma 02 / 30). */
export function heroSummary(g: Group): { title: string; tone: MoneyTone; subtitle: string | null } {
  if (isEmptyGroup(g)) return { title: 'Nothing yet', tone: 'settled', subtitle: null }
  const tone = moneyTone(g.my_net)
  if (tone === 'owed') {
    const verb = g.owed_by_count === 1 ? 'owes' : 'owe'
    return { title: 'You’re owed', tone, subtitle: `${people(g.owed_by_count)} ${verb} you · ${g.currency}` }
  }
  if (tone === 'owe') return { title: 'You owe', tone, subtitle: `You owe ${people(g.owes_to_count)} · ${g.currency}` }
  return { title: 'All square', tone, subtitle: `Nothing owed either way · ${g.currency}` }
}

/** One row under "Split …" on Expense detail (Figma 08 / 09). Grey rows use the 'settled' tone. */
export function participantLine(
  p: Participant,
  payerId: number | null,
  meId: number,
): { name: string; label: string; tone: MoneyTone } {
  const isMe = p.user.id === meId
  const name = isMe ? 'You' : p.user.display_name
  const pct = p.percentage != null ? ` · ${Number(p.percentage)}%` : ''
  if (p.user.id === payerId) return { name, label: `${isMe ? 'your share' : 'their share'}${pct}`, tone: 'settled' }
  if (p.is_settled) return { name, label: `settled up${pct}`, tone: 'settled' }
  if (isMe) return { name, label: `you borrowed${pct}`, tone: 'owe' }
  if (payerId === meId) return { name, label: `owes you${pct}`, tone: 'owed' }
  return { name, label: `borrowed${pct}`, tone: 'settled' }
}

const SPLIT: Record<Detail['split_type'], string> = {
  equal: 'Split equally',
  exact: 'Split by exact amounts',
  percentage: 'Split by percentage',
  custom: 'Split by shares',
}
export const splitHeading = (t: Detail['split_type'], n: number) => `${SPLIT[t]} · ${people(n)}`

/** Why Edit/Delete are missing. Mirrors ExpenseService: a current member who added or paid, or a group owner/admin. */
export function permissionNote(e: Detail): string | null {
  if (e.can_edit) return null
  if (e.can_delete) return 'This can’t be edited any more: someone’s settled up or left the group. You can still delete it.'
  const adder = e.created_by ? firstName(e.created_by) : null
  const payer = e.payer && e.payer.id !== e.created_by?.id ? firstName(e.payer) : null
  if (adder && payer) return `Only ${adder} (who added this), ${payer} (who paid) or a group admin can edit or delete it.`
  if (adder) return `Only ${adder} (who added this) or a group admin can edit or delete it.`
  if (payer) return `Only ${payer} (who paid) or a group admin can edit or delete it.`
  return 'Only the person who added or paid for this, or a group admin, can edit or delete it.'
}

export function metaLine(e: Detail, meId: number, now: Date): string {
  const by = e.created_by ? (e.created_by.id === meId ? 'you' : firstName(e.created_by)) : 'someone'
  return `${categoryLabel(e.category)} · added by ${by} · ${dayMonth(e.expense_date, now)}`
}

export function conversionLine(e: Detail): string | null {
  const c = e.conversion
  if (!c) return null
  const n = Number(c.rate)
  // Rates below 1 (e.g. 1 IDR = 0.000085 SGD) need significant digits, not 2 dp.
  const rate = n.toLocaleString('en-SG', n >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 })
  return `≈ ${formatMoney(c.amount, c.currency)} at 1 ${c.currency} = ${rate} ${e.currency}`
}

/** A bill-currency amount in the group currency, scaled by the bill's own conversion so rows add up to its total. */
export function convertedAmount(e: Detail, amount: string): string | null {
  const c = e.conversion
  if (!c || Number(e.amount) === 0) return null
  return `≈ ${formatMoney(String((Number(amount) * Number(c.amount)) / Number(e.amount)), c.currency)}`
}

export const deleteBody =(e: Detail) =>
  `${e.description ? `“${e.description}”` : 'This expense'} will be removed and everyone’s balances recalculated. Can’t undo this one.`

export const MAY_BE_SETTLED = 'Heads up: someone may have already paid this back. That payment stays, so balances might shift.'
