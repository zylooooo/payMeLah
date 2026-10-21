import { formatMoney, moneyTone, type MoneyTone } from '../lib/money'

const TONE_CLASS: Record<MoneyTone, string> = { owed: 'text-owed', owe: 'text-owe', settled: 'text-hint' }

/** Right-aligned "label over amount"; `small` = Figma Amount/S (feed rows), default Amount/M. */
export function Amount({
  amount,
  currency,
  labels,
  small = false,
}: {
  amount: string
  currency: string
  labels: Record<MoneyTone, string>
  small?: boolean
}) {
  const tone = moneyTone(amount)
  return (
    <div data-testid="amount" data-tone={tone} className={`flex shrink-0 flex-col items-end gap-px text-right ${TONE_CLASS[tone]}`}>
      <div className="text-caption">{labels[tone]}</div>
      <div data-testid="amount-value" className={`font-display tabular-nums ${small ? 'text-amount-s' : 'text-amount-m'}`}>
        {tone === 'settled' ? <span aria-hidden>✓</span> : formatMoney(amount, currency)}
      </div>
    </div>
  )
}
