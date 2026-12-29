import { BackspaceIcon } from '@solar-icons/react/linear'
import { useEffect, useRef, useState } from 'react'
import { evaluate } from '../lib/billMath'
import { formatMoney, fromCents, unitCents } from '../lib/money'
import { taxWord, type Rates } from '../lib/svcTax'
import { haptic } from '../lib/telegram'
import { amountIsValid } from '../screens/expense/expenseFormState'
import { halfUp, toCents } from '../screens/expense/splitMath'
import { SvcTaxReceipt } from '../screens/expense/SvcTaxReceipt'
import { Sheet, SheetTitle } from './Sheet'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currency: string
  /** plain money string to start from ('' = empty) */
  initial: string
  /** what `initial` was before service charge & tax, if it already includes them: they mustn't be added twice */
  beforeSvc?: string
  onUse: (money: string) => void
  rates: Rates
  onUseSvc: (subtotal: string, total: string, rates: Rates) => void
}

type Key = { label: string; add: string; name: string; kind: 'num' | 'op' | 'fn' }
const num = (c: string, name = c): Key => ({ label: c, add: c, name, kind: 'num' })
const op = (label: string, add: string, name: string): Key => ({ label, add, name, kind: 'op' })
// Google-calculator layout: one smart bracket key frees a slot for "=" without a sixth row.
const KEYS: (Key | 'clear' | 'brackets' | 'back' | 'equals')[] = [
  'clear', 'brackets', { label: '%', add: '%', name: 'percent', kind: 'fn' }, op('÷', '/', 'divide'),
  num('7'), num('8'), num('9'), op('×', '*', 'times'),
  num('4'), num('5'), num('6'), op('−', '-', 'minus'),
  num('1'), num('2'), num('3'), op('+', '+', 'plus'),
  num('0'), num('.', 'point'), 'back', 'equals',
]
const KIND = {
  num: 'bg-section font-display text-[24px] font-semibold',
  op: 'bg-brand-tint font-display text-[24px] font-semibold text-brand-text',
  fn: 'bg-sunken font-display text-[24px] font-semibold',
}
// shorter on a short phone, so both buttons under the keys stay on screen
const KEY = 'pressable hover-fill flex h-14 [@media(max-height:700px)]:h-11 items-center justify-center rounded-2xl outline-focus focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:active:scale-100'
// A mouse click must not leave focus on a key: Chromium then treats it as :focus-visible and Enter re-presses it
// ("7", then "+3" typed, Enter → "7+37"). Tab still focuses keys for keyboard users.
const keepFocus = (e: { preventDefault: () => void }) => {
  e.preventDefault()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur() // a key Tab left focused, too
}
const show = (e: string) => e.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−')
/** ")" closes an open bracket after an operand; after an operand with none open, "×(" (no implied multiply in evaluate). */
const bracket = (e: string) => {
  const open = (e.match(/\(/g)?.length ?? 0) - (e.match(/\)/g)?.length ?? 0)
  const afterOperand = /[\d.)%]$/.test(e)
  return afterOperand ? (open > 0 ? ')' : '*(') : '('
}

/** The sheet body is only mounted while open, so each opening starts fresh from `initial`. */
function Keypad({ currency, initial, onUse, onSvcTax }: Pick<Props, 'currency' | 'initial' | 'onUse'> & { onSvcTax: (subtotal: string) => void }) {
  const [expr, setExpr] = useState(initial)
  // Like a phone calculator: after opening or "=", a digit/bracket starts a new sum; an operator continues.
  const [fresh, setFresh] = useState(true)
  const [done, setDone] = useState<string | null>(null) // the sum "=" just settled, shown above the result
  const [pops, setPops] = useState(0) // re-keys the result so its settle animation replays
  const [shakes, setShakes] = useState(0)
  const [bad, setBad] = useState(false) // "=" on a sum that can't be worked out
  const sum = expr ? evaluate(expr) : null
  // ¥ has no sen: like a till, Use hands over the sum to the nearest yen (the button shows which)
  const unit = unitCents(currency)
  const cents = sum === null ? null : halfUp(sum, unit) * unit
  const ok = cents !== null && amountIsValid(fromCents(cents), currency)
  const append = (add: string) => {
    haptic.impact('light')
    setExpr((e) => (fresh && /[\d.(]/.test(add) ? add : e.length < 100 ? e + add : e))
    setFresh(false)
    setDone(null)
    setPops(0)
    setBad(false)
  }
  const edit = (fn: (e: string) => string) => {
    haptic.impact('light')
    setExpr(fn)
    setFresh(false)
    setDone(null)
    setPops(0)
    setBad(false)
  }
  // After "=", backspace brings the sum back to fix a typo instead of chipping at the result.
  const back = () => (done !== null ? edit(() => done) : edit((e) => e.slice(0, -1)))
  const equals = () => {
    if (cents === null) {
      haptic.notify('error')
      setShakes((n) => n + 1)
      setBad(true)
      return
    }
    haptic.impact('medium')
    setDone(expr)
    setExpr(fromCents(sum!)) // keep the sen: "1000/3 =" then "×3" is ¥1000, not ¥999
    setFresh(true)
    setPops((n) => n + 1)
  }
  // Desktop Telegram: a real keyboard drives the same keys. Re-subscribed each render so it sees fresh state.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const k = e.key
      if (e.ctrlKey || e.metaKey || e.altKey || k.length > 1 && !['Enter', 'Backspace', 'Delete'].includes(k)) return
      // Enter on a button reached by Tab presses that button (mouse clicks never leave focus on a key: keepFocus)
      if (k === 'Enter' && e.target instanceof Element && e.target.matches('button:focus-visible')) return
      if (k === '(') append(!fresh && /[\d.)%]$/.test(expr) ? '*(' : '(') // no implied multiply, like the bracket key
      else if (/^[\d.+\-*/%)]$/.test(k)) append(k)
      else if (k === 'x' || k === 'X') append('*')
      else if (k === '=' || k === 'Enter') equals()
      else if (k === 'Backspace') back()
      else if (k === 'Delete') edit(() => '')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  const result = cents === null ? '0.00' : formatMoney(fromCents(cents), currency)
  // a long result shrinks, so the largest bill fits a 320px sheet
  const size = result.length <= 11 ? 'text-[40px]' : result.length <= 15 ? 'text-[40px] max-[359px]:text-[32px]' : 'text-[32px] max-[359px]:text-[28px]'
  return (
    <div className="pb-1">
      {/* Stable live region; only the inner wrapper remounts to replay the shake. */}
      <div className="mb-3 px-1 text-right" aria-live="polite">
        <div key={shakes} className={shakes ? 'animate-shake' : ''}>
        <div data-testid="calc-expression" className="min-h-7 break-all text-h3 text-subtitle tabular-nums">
          {done === null ? show(expr) : `${show(done)} =`}
        </div>
        <div
          key={pops}
          className={`origin-right font-display ${size} leading-tight font-extrabold tabular-nums transition-colors duration-200 ${cents === null ? 'text-hint' : ''} ${pops ? 'animate-calc-pop' : ''}`}
        >
          {result}
        </div>
        </div>
        <p className="min-h-[18px] text-footnote text-subtitle">{bad ? 'Finish the sum first (max 1,000,000,000.00)' : ''}</p>
      </div>
      <div className="grid grid-cols-4 gap-2 [@media(max-height:700px)]:gap-1.5">
        {KEYS.map((k) =>
          k === 'clear' ? (
            <button onMouseDown={keepFocus} key="clear" type="button" aria-label="AC, clear" onClick={() => edit(() => '')} className={`${KEY} ${KIND.fn}`}>
              AC
            </button>
          ) : k === 'brackets' ? (
            <button onMouseDown={keepFocus} key="brackets" type="button" aria-label="brackets" onClick={() => append(fresh ? '(' : bracket(expr))} className={`${KEY} ${KIND.fn}`}>
              ( )
            </button>
          ) : k === 'back' ? (
            <button onMouseDown={keepFocus} key="back" type="button" aria-label="backspace" onClick={back} className={`${KEY} bg-section`}>
              <BackspaceIcon size={26} aria-hidden />
            </button>
          ) : k === 'equals' ? (
            <button onMouseDown={keepFocus} key="equals" type="button" aria-label="equals" onClick={equals} className={`${KEY} ${KIND.op}`}>
              =
            </button>
          ) : (
            <button onMouseDown={keepFocus} key={k.name} type="button" aria-label={k.name} onClick={() => append(k.add)} className={`${KEY} ${KIND[k.kind]}`}>
              {k.label}
            </button>
          ),
        )}
      </div>
      {/* an unfinished sum isn't passed on; a finished plain number arrives as typed */}
      <button
        type="button"
        disabled={expr !== '' && !ok}
        onClick={() => onSvcTax(!ok ? '' : toCents(expr) === cents ? expr : fromCents(cents))}
        className="pressable hover-fill mt-3 h-12 w-full rounded-2xl bg-brand-tint text-callout font-semibold text-brand-text outline-focus focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
      >
        Add service charge & {taxWord(currency)}
      </button>
      <button
        type="button"
        disabled={!ok}
        onClick={() => ok && onUse(fromCents(cents))}
        className="pressable hover-fill mt-2 h-14 [@media(max-height:700px)]:h-12 w-full rounded-2xl bg-brand text-button text-on-brand outline-focus focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
      >
        {ok ? `Use ${formatMoney(fromCents(cents), currency)}` : 'Use'}
      </button>
    </div>
  )
}

function Views({ currency, initial, beforeSvc, onUse, rates, onUseSvc }: Omit<Props, 'open' | 'onOpenChange'>) {
  const [subtotal, setSubtotal] = useState<string | null>(null) // set on moving to service charge & tax
  const title = useRef<HTMLHeadingElement>(null)
  // the pressed button is gone, so focus would fall out of the sheet; the new title also says where they are
  useEffect(() => {
    if (subtotal !== null) title.current?.focus()
  }, [subtotal])
  return (
    <>
      <SheetTitle ref={title} tabIndex={-1} className="py-3 text-center font-display text-h3 outline-none [@media(max-height:700px)]:py-2">
        {subtotal === null ? 'Calculator' : `Service charge & ${taxWord(currency)}`}
      </SheetTitle>
      {subtotal === null ? (
        <Keypad currency={currency} initial={initial} onUse={onUse} onSvcTax={(sum) => setSubtotal(toCents(sum) === toCents(initial) ? (beforeSvc ?? sum) : sum)} />
      ) : (
        <SvcTaxReceipt currency={currency} subtotal={subtotal} rates={rates} onUse={onUseSvc} />
      )}
    </>
  )
}

/** One sheet, two views: the keypad, then service charge & tax on its sum. */
export function CalculatorSheet({ open, onOpenChange, ...rest }: Props) {
  // A new key each opening starts at the keypad, even if the closing sheet hasn't unmounted yet.
  const [opening, setOpening] = useState({ open, n: 0 })
  if (opening.open !== open) setOpening({ open, n: open ? opening.n + 1 : opening.n })
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <Views key={opening.n} {...rest} />
    </Sheet>
  )
}
