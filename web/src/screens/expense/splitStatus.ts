import { formatMoney, fromCents } from '../../lib/money'
import { halfUp, toCents, type SplitResult, type SplitType } from './splitMath'

export type SplitStatus = { tone: 'ok' | 'warn'; text: string; aside: string; cta: string }

const pct = (basisPoints: number) => `${Number(fromCents(basisPoints))}%`
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

/** Status bar + MainButton label under the split editor (Figma 04–07). */
export function splitStatus(type: SplitType, amount: string, currency: string, r: SplitResult): SplitStatus {
  const money = (cents: number) => formatMoney(fromCents(cents), currency)
  const total = toCents(amount) ?? 0
  const unit = type === 'percentage' ? pct : money
  if (r.issue === 'invalid') {
    return { tone: 'warn', text: 'One of these doesn’t look right', aside: '', cta: 'Fix the highlighted amount' }
  }
  if (r.issue === 'nobody') {
    return { tone: 'warn', text: 'Nobody’s in this one yet', aside: '', cta: 'Pick at least one person' }
  }
  if (r.issue === 'under' || r.issue === 'over') {
    const gap = unit(Math.abs(r.target - r.assigned))
    const text = `${unit(r.assigned)} of ${unit(r.target)} assigned`
    return r.issue === 'under'
      ? { tone: 'warn', text, aside: `${gap} left`, cta: `Assign ${gap} more` }
      : { tone: 'warn', text, aside: `${gap} over`, cta: `Remove ${gap}` }
  }
  if (type === 'equal') {
    const shares = [...r.shares.values()]
    const each = Math.min(...shares)
    const even = shares.every((s) => s === each)
    return {
      tone: 'ok',
      text: `${people(shares.length)} · ${money(total)} covered`,
      aside: `${even ? '' : '≈ '}${money(each)} each`,
      cta: 'Done',
    }
  }
  if (type === 'custom') {
    const n = r.assigned
    return { tone: 'ok', text: `${n} ${n === 1 ? 'share' : 'shares'} · ${money(halfUp(total, n))} per share`, aside: '✓', cta: 'Done' }
  }
  if (type === 'percentage') return { tone: 'ok', text: `100% · ${money(total)} covered`, aside: '✓', cta: 'Done' }
  return { tone: 'ok', text: `${people(r.participants.length)} · ${money(total)} covered`, aside: '✓', cta: 'Done' }
}
