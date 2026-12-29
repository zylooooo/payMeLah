/**
 * Split maths in integer cents, mirroring src/services/split_calculator.py exactly:
 * ROUND_HALF_UP per share, then the rounding difference goes out in leftoverOrder.
 * splitCases.json is the shared table that both pytest and Vitest run.
 */
import { scaleToTotal } from '../../lib/billMath'
import { fromCents } from '../../lib/money'

export type SplitType = 'equal' | 'exact' | 'percentage' | 'custom'
export type ParticipantIn = { user_id: number; value?: string }
export type SplitIssue = 'under' | 'over' | 'nobody' | 'invalid'
export type SplitResult = {
  participants: ParticipantIn[] // request body: member order, skipped people removed
  shares: Map<number, number> // cents each participant owes, as the backend will store them
  assigned: number // exact: cents entered · percentage: basis points · custom: total shares · equal: people ticked
  target: number // exact: amount in cents · percentage: 10000 · custom/equal: same as assigned
  issue: SplitIssue | null // null = ready to save
  invalidId?: number // the member whose input can't be read
}

/** "12.3" → 1230, ".5" → 50. null unless it's a non-negative number with ≤ 2 decimals. */
export function toCents(s: string): number | null {
  const m = /^(\d{0,10})(?:\.(\d{0,2}))?$/.exec(s.trim())
  if (!m || (m[1] === '' && !m[2])) return null
  return Number(m[1] || '0') * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

/** Python Decimal ROUND_HALF_UP of num/den (num ≥ 0, den > 0), exact on integers. */
export const halfUp = (num: number, den: number): number => Math.floor((2 * num + den) / (2 * den))

/**
 * SplitCalculator.leftover_order: who takes the rounding leftover first, shuffled by amount + user id
 * (FNV-1a of "cents:id", ties by position). Stable, so preview and server name the same person.
 * No ids = list order (the first person), the old rule.
 */
export function leftoverOrder(totalCents: number, n: number, ids?: number[]): number[] {
  const order = Array.from({ length: n }, (_, i) => i)
  if (!ids || ids.length !== n) return order
  const fnv1a = (text: string) => {
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
    return h
  }
  const key = ids.map((id) => fnv1a(`${totalCents}:${id}`))
  return order.sort((a, b) => key[a] - key[b] || a - b)
}

/** SplitCalculator.calculate_equal_split, in steps of `unit` cents (100 = whole yen). */
export function equalShares(totalCents: number, n: number, unit = 1, ids?: number[]): number[] {
  if (totalCents % unit) unit = 1 // a ¥ amount with sen can't be saved anyway; preview in cents
  const base = halfUp(totalCents, n * unit) * unit
  const rem = (totalCents - base * n) / unit
  const shares = Array<number>(n).fill(base)
  for (const i of leftoverOrder(totalCents, n, ids).slice(0, Math.abs(rem))) shares[i] += Math.sign(rem) * unit
  return shares
}

/**
 * calculate_percentage_split (weights = basis points, denom 10000) and calculate_custom_split
 * (weights = shares, denom = their sum). The backend hands the rounding difference to the first
 * person in leftoverOrder; we do that only once the weights are complete, since an incomplete split
 * can't be saved and its per-row preview shouldn't swing.
 */
export function weightedShares(totalCents: number, weights: number[], denom: number, unit = 1, ids?: number[]): number[] {
  if (totalCents % unit) unit = 1
  const shares = weights.map((w) => halfUp(totalCents * w, denom * unit) * unit)
  if (shares.length && weights.reduce((a, b) => a + b, 0) === denom) {
    const d = totalCents - shares.reduce((a, b) => a + b, 0)
    const order = leftoverOrder(totalCents, shares.length, ids)
    shares[order.find((i) => shares[i] + d >= 0) ?? order[0]] += d // never a negative share (0% row)
  }
  return shares
}

/**
 * What a money/percent field may hold: digits and one decimal point, ≤ 2 decimals, ≤ 10 integer
 * digits. "S$1,234.50" and "1,234" drop thousands commas; a lone "12,5" comma is a decimal point.
 */
export function sanitizeMoney(raw: string): string {
  const dropCommas = raw.includes('.') || /^\D*\d{1,3}(,\d{3})+\D*$/.test(raw)
  const s = (dropCommas ? raw.replace(/,/g, '') : raw.replace(',', '.')).replace(/[^\d.]/g, '')
  const [int, ...frac] = s.split('.')
  return frac.length ? `${int.slice(0, 10)}.${frac.join('').slice(0, 2)}` : int.slice(0, 10)
}

function parseValue(type: SplitType, raw: string, unit: number): number | null {
  if (type === 'custom') return /^\d{1,3}$/.test(raw) && Number(raw) <= 100 ? Number(raw) : null
  const c = toCents(raw)
  return c === null || (type === 'percentage' && c > 10000) || (type === 'exact' && c % unit) ? null : c
}

export function resolveSplit(
  type: SplitType,
  amount: string,
  memberIds: number[],
  values: Record<number, string>,
  unit = 1, // unitCents(currency): 100 = shares in whole yen, like the backend
): SplitResult {
  const total = toCents(amount) ?? 0
  if (type === 'equal') {
    const ids = memberIds.filter((id) => values[id] === 'on')
    const cents = ids.length ? equalShares(total, ids.length, unit, ids) : []
    return {
      participants: ids.map((user_id) => ({ user_id })),
      shares: new Map(ids.map((id, i) => [id, cents[i]])),
      assigned: ids.length,
      target: ids.length,
      issue: ids.length ? null : 'nobody',
    }
  }
  const parsed = memberIds.map((id) => ({ id, units: parseValue(type, (values[id] ?? '').trim() || '0', unit) }))
  const bad = parsed.find((p) => p.units === null)
  if (bad) return { participants: [], shares: new Map(), assigned: 0, target: 0, issue: 'invalid', invalidId: bad.id }
  const inn = parsed.filter((p): p is { id: number; units: number } => (p.units ?? 0) > 0)
  const units = inn.map((p) => p.units)
  const assigned = units.reduce((a, b) => a + b, 0)
  const target = type === 'exact' ? total : type === 'percentage' ? 10000 : assigned
  const ids = inn.map((p) => p.id)
  const cents = type === 'exact' ? units : weightedShares(total, units, type === 'percentage' ? 10000 : assigned, unit, ids)
  return {
    participants: inn.map((p) => ({ user_id: p.id, value: type === 'custom' ? String(p.units) : fromCents(p.units) })),
    shares: new Map(inn.map((p, i) => [p.id, cents[i]])),
    assigned,
    target,
    issue: assigned < target ? 'under' : assigned > target ? 'over' : inn.length ? null : 'nobody',
  }
}

/** Figma 05 "Put the rest on Kai": give `userId` whatever the others leave of the total. */
export function putRestOn(
  amount: string,
  memberIds: number[],
  values: Record<number, string>,
  userId: number,
): Record<number, string> {
  const cents = memberIds.filter((id) => id !== userId).map((id) => toCents(values[id] || '0'))
  if (cents.some((c) => c === null)) return values // unreadable value → don't guess
  const others = cents.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const rest = (toCents(amount) ?? 0) - others
  return rest > 0 ? { ...values, [userId]: fromCents(rest) } : values
}

/**
 * Spec §4 "Spread as tax & service" / "Spread … discount": scale every non-zero row in proportion
 * so the rows add up to the total. Zero / empty rows stay out. Unreadable rows → unchanged.
 */
export function spreadExact(amount: string, memberIds: number[], values: Record<number, string>, unit = 1): Record<number, string> {
  const rows = memberIds.map((id) => ({ id, cents: toCents((values[id] ?? '').trim() || '0') }))
  if (rows.some((r) => r.cents === null)) return values
  const inn = rows.filter((r) => (r.cents ?? 0) > 0)
  const scaled = scaleToTotal(inn.map((r) => r.cents ?? 0), toCents(amount) ?? 0, unit)
  if (!scaled) return values
  return { ...values, ...Object.fromEntries(inn.map((r, i) => [r.id, fromCents(scaled[i])])) }
}

/**
 * Edit prefill for a shares split. The backend stores only amounts, so look for whole-number
 * ratios that reproduce them exactly (in member order); null → the form falls back to Exact.
 * ponytail: only finds ratios that are multiples of the smallest share (2:1:1 yes, 2:3 no).
 */
export function recoverShares(amount: string, amounts: string[], unit = 1, ids?: number[]): number[] | null {
  const total = toCents(amount)
  const cents = amounts.map(toCents)
  if (total === null || !cents.length || cents.some((c) => c === null || c <= 0)) return null
  const min = Math.min(...(cents as number[]))
  const ratios = (cents as number[]).map((c) => Math.round(c / min))
  if (ratios.some((r) => r > 100)) return null
  // ids: today's leftover rule; without: expenses saved before 2026-12-15 (leftover on the first person)
  const matches = (order?: number[]) =>
    weightedShares(total, ratios, ratios.reduce((a, b) => a + b, 0), unit, order).every((c, i) => c === cents[i])
  return matches(ids) || matches() ? ratios : null
}
