import { useEffect, useId, useState, type CSSProperties } from 'react'
import { commaChoice, evaluate, isExpression, THOUSANDS } from '../lib/billMath'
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

  // "12,5": decimal comma or a slipped thousands comma? Ask instead of guessing (the bot asks too).
  // Only once typing pauses or the field is left: "1,2" is on the way to "1,234.50".
  const [paused, setPaused] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setPaused(true), 800)
    return () => clearTimeout(t)
  }, [raw])
  const ambiguous = commaChoice(raw)
  const choice = paused ? ambiguous : null
  const cents = !ambiguous && isExpression(raw) ? evaluate(raw) : null
  const commit = () => {
    setPaused(true)
    if (cents !== null) setRaw(fromCents(cents))
  }

  const pick = (c: number) => {
    const money = fromCents(c)
    setRaw(money)
    setSynced(money)
    onChange(money)
  }

  const change = (text: string) => {
    setPaused(false)
    let money: string
    const plain = text.trim().replace(/^S?\$\s*/, '')
    if (commaChoice(text) || (!isExpression(text) && plain.includes(',') && !THOUSANDS.test(plain))) {
      setRaw(text) // asked about, or a comma the bot would reject too ("12,", "1,234,5"): not an amount yet
      money = ''
    } else if (isExpression(text)) {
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
        aria-describedby={cents !== null || choice ? previewId : undefined}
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
        {choice && (
          <span className="inline-flex items-center gap-1">
            Did you mean
            {choice.map((c, i) => (
              <span key={c} className="inline-flex items-center gap-1">
                {i > 0 && 'or'}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c)}
                  className="min-h-6 rounded-md bg-sunken px-2 font-semibold text-brand-text"
                >
                  {formatMoney(fromCents(c), currency)}
                </button>
              </span>
            ))}
            <span className="-ml-1">?</span>
          </span>
        )}
      </span>
    </>
  )
}
