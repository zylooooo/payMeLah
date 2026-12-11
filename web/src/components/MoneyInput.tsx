import { useId, useState, type CSSProperties } from 'react'
import { evaluate, isExpression } from '../lib/billMath'
import { formatMoney, fromCents } from '../lib/money'
import { sanitizeMoney } from '../screens/expense/splitMath'

type Props = {
  value: string
  currency: string
  onChange: (money: string) => void
  'aria-label': string
  className?: string
  style?: CSSProperties
  placeholder?: string
  onFocus?: () => void
  invalid?: boolean
  /** classes for the "= S$15.00" preview line */
  previewClassName?: string
  /** size the input to its raw text (big amount field) */
  autoWidth?: boolean
}

/** Money field that also takes typed sums ("12+3"); `value`/`onChange` are always plain money strings or ''. */
export function MoneyInput({ value, currency, onChange, className, style, placeholder, onFocus, invalid, autoWidth, previewClassName = 'block text-center', ...rest }: Props) {
  const previewId = useId()
  const [raw, setRaw] = useState(value)
  const [synced, setSynced] = useState(value) // last value we emitted / adopted
  if (value !== synced) {
    setSynced(value)
    setRaw(value) // parent changed it from outside
  }

  const cents = isExpression(raw) ? evaluate(raw) : null
  const commit = () => {
    if (cents !== null) setRaw(fromCents(cents))
  }

  const change = (text: string) => {
    let money: string
    if (isExpression(text)) {
      setRaw(text)
      const c = evaluate(text)
      money = c === null ? '' : fromCents(c)
    } else {
      money = sanitizeMoney(text)
      setRaw(money)
    }
    setSynced(money)
    onChange(money)
  }

  return (
    <>
      <input
        aria-label={rest['aria-label']}
        aria-describedby={cents !== null ? previewId : undefined}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={raw}
        onFocus={onFocus}
        onChange={(e) => change(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        // maxWidth: a long typed sum must shrink with the row and scroll inside the field, not run off screen
        style={autoWidth ? { ...style, width: `${Math.max(4, raw.length) + 0.5}ch`, maxWidth: '100%' } : style}
        className={className}
      />
      {/* always mounted so aria-live announces; empty = zero height (and absolutely placed by the big-amount caller) */}
      <span id={previewId} aria-live="polite" className={`${previewClassName} text-footnote text-subtitle tabular-nums`}>
        {cents !== null && `= ${formatMoney(fromCents(cents), currency)}`}
      </span>
    </>
  )
}
