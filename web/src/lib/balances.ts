/** View logic and copy for Balances (11/12/16), Settle up (13), Payment recorded (14) and feed rows. */
import type { Schemas } from './api'
import type { Category } from './categories'
import { centsOf, formatMoney, fromCents, MAX_CENTS, overLimitText, parseAmountInput, sumMoney, unitCents } from './money'
import { localDate } from './time'

export type Balances = Schemas['BalancesOut']
export type Debt = Schemas['DebtOut']
export type Payment = Schemas['PaymentOut']
export type Person = Schemas['UserRef']
export type Direction = 'paid' | 'received'
export type Candidate = { user: Person; youOwe: string | null; owesYou: string | null }
type ExpenseItem = Schemas['ExpenseListItem']

export function splitDebts(b: Balances, meId: number) {
  const toMe = b.debts.filter((d) => d.to_user.id === meId)
  const fromMe = b.debts.filter((d) => d.from_user.id === meId)
  const others = b.debts.filter((d) => d.to_user.id !== meId && d.from_user.id !== meId)
  return {
    toMe, fromMe, others,
    toMeTotal: sumMoney(toMe.map((d) => d.amount)),
    fromMeTotal: sumMoney(fromMe.map((d) => d.amount)),
  }
}

export const debtKey = (d: Debt) => `${d.from_user.id}-${d.to_user.id}`

/** Debts in `held` (keys) keep that order. The rest follow: people on nudge cooldown after everyone else, then
 *  largest first, then by key. */
export function orderDebts(debts: Debt[], held: string[] = []): Debt[] {
  const at = (d: Debt) => {
    const i = held.indexOf(debtKey(d))
    return i < 0 ? held.length : i
  }
  const nudged = (d: Debt) => Number(!!d.nudge_retry_after_seconds)
  return [...debts].sort(
    (a, b) =>
      at(a) - at(b) || nudged(a) - nudged(b) || centsOf(b.amount) - centsOf(a.amount) ||
      debtKey(a).localeCompare(debtKey(b)),
  )
}

export type NetLine = { key: 'paid' | 'share' | 'sent' | 'received' | 'rounding'; label: string; amount: string }

/** Net card working: signed lines that add up to `net_balance`, plus a Rounding line for any dust.
 *  Lines are snapped to the currency's unit first, so whole-unit currencies (¥) still add up on screen. */
export function netLines(my: Balances['my'], currency: string): NetLine[] {
  const u = unitCents(currency)
  const lines: [NetLine['key'], string, number][] = ([
    ['paid', 'You paid', centsOf(my.total_paid)],
    ['share', 'Your share of bills', -centsOf(my.total_share)],
    ['sent', 'Payments you made', centsOf(my.payments_sent)],
    ['received', 'Payments you received', -centsOf(my.payments_received)],
  ] as [NetLine['key'], string, number][]).map(([k, l, c]) => [k, l, Math.round(c / u) * u || 0])
  const rounding = centsOf(my.net_balance) - lines.reduce((t, [, , c]) => t + c, 0)
  if (rounding) lines.push(['rounding', 'Rounding', rounding])
  return lines.filter(([, , c]) => c !== 0).map(([key, label, c]) => ({ key, label, amount: fromCents(c) }))
}

export function netTitle(net: string): 'You get back' | 'You owe' | 'All square' {
  const c = centsOf(net)
  return c > 0 ? 'You get back' : c < 0 ? 'You owe' : 'All square'
}

/** Of what I paid, how much was my own share and how much comes back. Null unless someone owes me. */
export function paybackSplit(my: Balances['my']): { sharePct: number; backPct: number } | null {
  const paid = centsOf(my.total_paid)
  if (paid <= 0 || centsOf(my.net_balance) <= 0) return null
  const sharePct = Math.round((Math.min(centsOf(my.total_share), paid) / paid) * 100)
  return { sharePct, backPct: 100 - sharePct }
}

export type Slice = { category: Category; amount: string; pct: number }
const MAX_SLICES = 4

/** Category donut: top 4 by amount, the rest merged into Other (last). Integer pcts sum to 100 (largest remainder). */
export function donutSlices(cats: Balances['categories'], mode: 'group' | 'me'): { total: string; slices: Slice[] } {
  const rows = cats
    .map((c) => ({ category: c.category as Category, cents: centsOf(mode === 'group' ? c.total : c.my_share) }))
    .filter((r) => r.cents > 0)
    .sort((a, b) => b.cents - a.cents)
  const total = rows.reduce((t, r) => t + r.cents, 0)
  if (!total) return { total: '0.00', slices: [] }

  // 'other' never competes for a top place: it is whatever the kept named categories don't cover.
  const kept = rows.filter((r) => r.category !== 'other').slice(0, MAX_SLICES)
  const other = total - kept.reduce((t, r) => t + r.cents, 0)
  const merged = other ? [...kept, { category: 'other' as Category, cents: other }] : kept

  const pcts = merged.map((r) => Math.floor((r.cents * 100) / total))
  const order = merged.map((r, i) => ({ i, rem: (r.cents * 100) % total })).sort((a, b) => b.rem - a.rem || a.i - b.i)
  for (let n = 100 - pcts.reduce((t, p) => t + p, 0), k = 0; n > 0; n--, k++) pcts[order[k].i]++

  return {
    total: fromCents(total),
    slices: merged.map((r, i) => ({ category: r.category, amount: fromCents(r.cents), pct: pcts[i] })),
  }
}

type Bill = Schemas['CategoryBill']

/** What a bill counts for in the chart: its full amount, or my share of it. */
export const billValue = (it: Bill, mode: 'group' | 'me') => (mode === 'group' ? it.amount : it.my_share)

/**
 * The bills behind one slice, biggest first. `named` is every slice on the chart: Other takes the categories
 * without a slice of their own, each as its own group. `rounding` is the slice's total less its rounded bills.
 */
export function sliceBills(
  data: Schemas['CategoryBillsOut'], named: Category[], picked: Category, mode: 'group' | 'me',
): { groups: { category: Category; items: Bill[] }[]; count: number; rounding: string } {
  const cents = (it: Bill) => centsOf(billValue(it, mode))
  const sum = (items: Bill[]) => items.reduce((t, it) => t + cents(it), 0)
  const mine = data.categories.filter((c) => c.category === picked || (picked === 'other' && !named.includes(c.category)))
  const groups = mine
    .map(({ category }) => ({
      category,
      items: data.items.filter((it) => it.category === category && cents(it) > 0).sort((a, b) => cents(b) - cents(a)),
    }))
    .filter((g) => g.items.length > 0)
    .sort((a, b) => sum(b.items) - sum(a.items))
  const total = mine.reduce((t, c) => t + centsOf(mode === 'group' ? c.total : c.my_share), 0)
  return {
    groups,
    count: groups.reduce((t, g) => t + g.items.length, 0),
    rounding: fromCents(total - groups.reduce((t, g) => t + sum(g.items), 0)),
  }
}

export function signedMoney(amount: string, currency: string): string {
  const c = centsOf(amount)
  return `${c > 0 ? '+' : c < 0 ? '−' : ''}${formatMoney(amount, currency)}`
}

/** "6 bills · 1 payment"; a zero part is left out. */
export function countLabel(items: Schemas['PairItem'][]): string {
  const bills = items.filter((i) => i.kind === 'expense').length
  const pays = items.length - bills
  return [bills && `${bills} ${bills === 1 ? 'bill' : 'bills'}`, pays && `${pays} ${pays === 1 ? 'payment' : 'payments'}`]
    .filter(Boolean)
    .join(' · ')
}

export const nudgedLabel = (seconds: number) => `Nudged · ${Math.ceil(seconds / 3600)}h`

/** What the two debt views mean, for the "How debts are shown" sheet. `b` is the view on screen. */
export function viewCopy(b: Balances): { simplified: string; all: string } {
  const n = b.simplified_count
  const why = b.simplified
    ? b.default_simplified
      ? ` On because ${b.group_simplifies ? 'this group simplifies' : 'you prefer simplified'} debts.`
      : ''
    : n >= b.debts.length
      ? ''
      : n
        ? ` Simplifying would cut this to ${n} payment${n === 1 ? '' : 's'}.`
        : ' Simplifying would clear them all.'
  return {
    simplified: `Fewest payments, same totals.${why}`,
    all: 'Every debt as recorded. You can open the bills behind each one.',
  }
}

export function paymentTitle(p: Payment, meId: number): string {
  if (p.from_user.id === meId) return `You paid ${p.to_user.display_name}`
  if (p.to_user.id === meId) return `${p.from_user.display_name} paid you`
  return `${p.from_user.display_name} paid ${p.to_user.display_name}`
}

/** Settle up (13): everyone else, those with a debt in the chosen direction first. */
export function settleCandidates(b: Balances, meId: number, direction: Direction): Candidate[] {
  const owed = (from: number, to: number) =>
    b.debts.find((d) => d.from_user.id === from && d.to_user.id === to)?.amount ?? null
  const all = b.members
    .filter((m) => m.user.id !== meId)
    .map((m) => ({ user: m.user, youOwe: owed(meId, m.user.id), owesYou: owed(m.user.id, meId) }))
  const has = (c: Candidate) => relevantDebt(c, direction) !== null
  return [...all.filter(has), ...all.filter((c) => !has(c))]
}

export const relevantDebt = (c: Candidate, d: Direction) => (d === 'paid' ? c.youOwe : c.owesYou)

export function amountHint(c: Candidate | null, d: Direction, raw: string, currency = ''): string | null {
  if (raw.trim() && !parseAmountInput(raw, currency)) {
    const t = raw.replace(/\s/g, '') // "1 000 000 001" is over the limit, not badly formed
    // same shape as parseAmountInput without its length and range limits, to name the real reason
    const n = /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t) ? Number(t.replaceAll(',', '')) : 0
    if (Math.round(n * 100) > MAX_CENTS) return overLimitText(currency)
    if (unitCents(currency) === 1) return 'Use a number like 18.20.'
    return n % 1 ? `${currency} has no decimals. Use a whole number like 1820.` : 'Use a whole number like 1820.'
  }
  if (!c) return null
  const debt = relevantDebt(c, d)
  const name = c.user.display_name
  if (debt === null)
    return d === 'paid'
      ? `You’re square with ${name}. Recording this means ${name} owes you.`
      : `You’re square with ${name}. Recording this means you owe ${name}.`
  if (parseAmountInput(raw, currency) !== debt) return null
  return d === 'paid' ? 'Full amount owed. Paying part? Just change it.' : 'Full amount they owe. Got part of it? Just change it.'
}

export const settleFooter = (name: string, d: Direction) =>
  d === 'paid'
    ? `PayMeLah only keeps score. Pay ${name} via PayNow, cash, whatever works.`
    : 'PayMeLah only keeps score. Record it once the money’s with you.'

/** Payment recorded (14), computed from the balances refetched after the write; null = not refetched yet,
 *  so nothing is said about what is still owed. */
export function recordedCopy(p: Payment, after: Balances | null, meId: number) {
  const other = p.from_user.id === meId ? p.to_user : p.from_user
  const money = formatMoney(p.amount, p.currency)
  const square = after !== null && centsOf(after.my.net_balance) === 0
  const left = after?.debts.find(
    (d) =>
      (d.from_user.id === meId && d.to_user.id === other.id) ||
      (d.from_user.id === other.id && d.to_user.id === meId),
  )
  const rest = after && left
    ? left.from_user.id === meId
      ? `You still owe ${other.display_name} ${formatMoney(left.amount, after.currency)}.`
      : `${other.display_name} still owes you ${formatMoney(left.amount, after.currency)}.`
    : null
  return {
    title: square ? 'Paid up, shiok!' : 'Payment recorded',
    lines: [
      p.from_user.id === meId ? `You paid ${other.display_name} ${money}.` : `${other.display_name} paid you ${money}.`,
      ...(square ? [`${p.group_name} is all square for you now.`] : rest ? [rest] : []),
    ],
    chip: after?.debts.length === 0 ? `All settled in ${p.group_name}` : null,
    footnote: `We’ve told ${other.display_name} in the group chat.`,
  }
}

export type FeedEntry = { key: string; expense_date: string; created_at: string } & (
  | { kind: 'expense'; item: ExpenseItem }
  | { kind: 'payment'; payment: Payment }
)

/**
 * Group home "All" (02): expense pages + recent payments, newest first. While older expense
 * pages remain, payments older than the last loaded expense wait, so they never jump ahead.
 * `expense_date` is the sort/section key (Plan 2's sectionize reads it).
 */
export function mergeFeed(expenses: ExpenseItem[], payments: Payment[], moreExpenses: boolean): FeedEntry[] {
  const cutoff = moreExpenses ? (expenses.at(-1)?.expense_date ?? '') : ''
  const entries: FeedEntry[] = [
    ...expenses.map((item) => ({ kind: 'expense' as const, key: `e${item.id}`, expense_date: item.expense_date, created_at: item.created_at, item })),
    // The server's payment_date is a UTC day; the local day of created_at matches expense dates.
    ...payments
      .map((payment) => ({ kind: 'payment' as const, key: `p${payment.id}`, expense_date: localDate(payment.created_at), created_at: payment.created_at, payment }))
      .filter((e) => e.expense_date >= cutoff),
  ]
  return entries.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at))
}
