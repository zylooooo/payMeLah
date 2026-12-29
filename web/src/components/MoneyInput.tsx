import { Fragment, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { commaChoice, evaluate, isExpression, THOUSANDS } from '../lib/billMath'
import { amountSize, formatMoney, fromCents, MAX_CENTS, overLimitText, unitCents } from '../lib/money'
import { afterPress } from '../lib/press'
import { sanitizeMoney, toCents } from '../screens/expense/splitMath'

type Props = {
  value: string
  currency: string
  onChange: (money: string) => void
  'aria-label': string
  /** extra description from the caller, listed after the field's own */
  'aria-describedby'?: string
  className?: string
  style?: CSSProperties
  placeholder?: string
  onFocus?: () => void
  invalid?: boolean
  /** classes for the "= S$15.00" preview line */
  previewClassName?: string
  /** size the input (width and font) to its raw text (big amount field) */
  autoWidth?: boolean
  /** true while the field shows text that isn't an amount yet ("12,5" unanswered, "5+"); false again on unmount */
  onPendingChange?: (pending: boolean) => void
}

// unbounded and before sanitizeMoney, which would cut 11 digits to a different, valid amount.
// Compare only, never show: the result can pass 2^53.
// Spaces go first: evaluate rejects "10 000 000 000", and sanitizeMoney would cut it to a tenth.
const overLimit = (text: string) => (evaluate(text.replace(/\s/g, ''), false) ?? 0) > MAX_CENTS

/** Money field that also takes typed sums ("12+3"); `value`/`onChange` are always plain money strings or ''. */
export function MoneyInput({ value, currency, onChange, className, style, placeholder, onFocus, invalid, autoWidth, previewClassName = 'block text-center', onPendingChange, ...rest }: Props) {
  const previewId = useId()
  const [raw, setRaw] = useState(value)
  const [synced, setSynced] = useState(value) // last value we emitted / adopted
  if (value !== synced) {
    setSynced(value)
    setRaw(value) // parent changed it from outside
  }

  // value is what the parent holds; text it can't see would otherwise be silently treated as empty
  const pending = raw.trim() !== '' && value === ''
  useEffect(() => {
    if (!pending) return
    onPendingChange?.(true)
    return () => onPendingChange?.(false)
  }, [pending]) // eslint-disable-line react-hooks/exhaustive-deps -- parents pass inline callbacks

  // "12,5": decimal comma or a slipped thousands comma? Ask instead of guessing (the bot asks too).
  // Only once typing pauses or the field is left: "1,2" is on the way to "1,234.50".
  const [paused, setPaused] = useState(true)
  useEffect(() => {
    let cancel: (() => void) | undefined
    const t = setTimeout(() => (cancel = afterPress(() => setPaused(true))), 800)
    return () => {
      clearTimeout(t)
      cancel?.()
    }
  }, [raw])
  // yen: only readings that are whole amounts ("12,5" → ¥125, not ¥12.50)
  const readings = commaChoice(raw)?.filter((c) => c % unitCents(currency) === 0)
  const ambiguous = readings?.length ? readings : null
  const cents = !ambiguous && isExpression(raw) ? evaluate(raw) : null
  // ¥333.33 can't be paid: offer the whole amounts either side instead of rounding behind their back
  const unit = unitCents(currency)
  const typed = ambiguous ? null : (cents ?? toCents(raw))
  const wholeChoice = unit > 1 && typed !== null && typed % unit ? [Math.floor(typed / unit) * unit, Math.ceil(typed / unit) * unit].filter((c) => c > 0) : null
  const choice = paused ? (ambiguous ?? wholeChoice) : null
  const over = overLimit(raw) // said at once, no typing pause
  // A row's narrow field: "100000.00" needs its padding tightened; "= S$1,000,000.00" or longer still needs it
  // widened, which costs the name beside it
  const wide = raw.length > 10 || (cents !== null && formatMoney(fromCents(cents), currency).length > 12)
  // nothing while a choice or the limit shows: those widen the field already
  const long = over || ambiguous || wholeChoice ? undefined : wide ? 'wide' : raw.length > 8 ? 'tight' : undefined
  const commit = () => {
    setPaused(true)
    // only the text that was left: the press that blurred may set a new value before this runs
    if (cents !== null) setRaw((now) => (now === raw ? fromCents(cents) : now))
  }
  // Tidying moves what is below, so after a tap on something else it waits for that tap to land.
  const cancelCommit = useRef<() => void>(undefined)
  useEffect(() => () => cancelCommit.current?.(), [])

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
    const notMoney = /[^\d.,\s]/.test(plain) // "1e3", "12 sgd": letters would be dropped into a different amount
    if (overLimit(text) || commaChoice(text) || (!isExpression(text) && (notMoney || (plain.includes(',') && !THOUSANDS.test(plain))))) {
      setRaw(text) // over the limit, asked about, a comma the bot rejects too ("12,", "1,234,5"), or letters: not an amount yet
      money = ''
    } else if (isExpression(text)) {
      setRaw(text)
      const c = evaluate(text)
      money = c === null ? '' : fromCents(c)
    } else {
      money = sanitizeMoney(text)
      setRaw(money)
    }
    if (money && (toCents(money) ?? 0) % unit) money = '' // a ¥ amount with sen: not an amount until they pick
    setSynced(money)
    onChange(money)
  }

  return (
    <>
      <input
        aria-label={rest['aria-label']}
        aria-describedby={[over || cents !== null || choice ? previewId : '', rest['aria-describedby']].filter(Boolean).join(' ') || undefined}
        aria-invalid={invalid || over || undefined}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={raw}
        onFocus={() => {
          cancelCommit.current?.() // back before the release: the next blur tidies
          onFocus?.()
        }}
        onChange={(e) => change(e.target.value)}
        onBlur={() => (cancelCommit.current = afterPress(commit))}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        // maxWidth: a long typed sum must shrink with the row and scroll inside the field, not run off screen
        style={autoWidth ? { ...style, width: `${Math.max(4, raw.length) + 0.5}ch`, maxWidth: '100%' } : style}
        className={autoWidth ? `${className} ${amountSize(raw)}` : className}
      />
      {/* always mounted so aria-live announces; empty = zero height (and absolutely placed by the big-amount caller) */}
      {/* no text-subtitle while over: the a11y check skips theme classes and everything inside them */}
      {/* data-choice from the first keystroke, not when the question shows: callers make room for it, and
          room made as the field loses focus would move the button being tapped */}
      <span id={previewId} aria-live="polite" data-choice={!over && (ambiguous || wholeChoice) ? '' : undefined} data-long={long} className={`${previewClassName} text-footnote tabular-nums ${over ? '' : 'text-subtitle'}`}>
        {/* backing: red on the page or field grey is under 4.5:1. Narrow fields wrap it; the big amount's
            preview is absolute and would wrap onto the line below */}
        {over && <span data-over className={`rounded-md bg-section px-1 text-owe ${autoWidth ? '' : '-mx-1 whitespace-normal'}`}>{overLimitText(currency)}</span>}
        {!over && cents !== null && !wholeChoice && `= ${formatMoney(fromCents(cents), currency)}`}
        {!over && choice && (
          <span className={`inline-flex flex-wrap items-center gap-1 ${autoWidth ? 'justify-center' : 'justify-end'}`}>
            {wholeChoice && !ambiguous ? `No decimals in ${currency}:` : 'Did you mean'}
            {choice.map((c, i) => (
              <Fragment key={c}>
                {i > 0 && <span>or</span>}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c)}
                  className="min-h-6 rounded-md bg-brand-tint px-1.5 font-semibold text-brand-text"
                >
                  {formatMoney(fromCents(c), currency)}
                </button>
              </Fragment>
            ))}
            <span className="-ml-1">?</span>
          </span>
        )}
      </span>
    </>
  )
}
