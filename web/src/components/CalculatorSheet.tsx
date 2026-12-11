import { BackspaceIcon } from '@solar-icons/react/linear'
import { useState } from 'react'
import { evaluate } from '../lib/billMath'
import { formatMoney, fromCents } from '../lib/money'
import { haptic } from '../lib/telegram'
import { amountIsValid } from '../screens/expense/expenseFormState'
import { Sheet } from './Sheet'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currency: string
  /** plain money string to start from ('' = empty) */
  initial: string
  onUse: (money: string) => void
}

type Key = { label: string; add: string; name: string; kind: 'num' | 'op' | 'fn' }
const num = (c: string, name = c): Key => ({ label: c, add: c, name, kind: 'num' })
const op = (label: string, add: string, name: string): Key => ({ label, add, name, kind: 'op' })
const KEYS: (Key | 'clear' | 'back')[] = [
  'clear', { label: '(', add: '(', name: 'open bracket', kind: 'fn' }, { label: ')', add: ')', name: 'close bracket', kind: 'fn' }, op('÷', '/', 'divide'),
  num('7'), num('8'), num('9'), op('×', '*', 'times'),
  num('4'), num('5'), num('6'), op('−', '-', 'minus'),
  num('1'), num('2'), num('3'), op('+', '+', 'plus'),
  { label: '%', add: '%', name: 'percent', kind: 'num' }, num('0'), num('.', 'point'), 'back',
]
const KIND = {
  num: 'bg-section font-display text-[24px] font-semibold',
  op: 'bg-brand-tint font-display text-[24px] font-semibold text-brand-text',
  fn: 'bg-sunken font-display text-[24px] font-semibold',
}
const KEY = 'pressable hover-fill flex h-14 items-center justify-center rounded-2xl outline-link focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:active:scale-100'
const show = (e: string) => e.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−')

/** The sheet body is only mounted while open, so each opening starts fresh from `initial`. */
function Keypad({ currency, initial, onUse }: Omit<Props, 'open' | 'onOpenChange'>) {
  const [expr, setExpr] = useState(initial)
  // Like a phone calculator: the first digit/bracket replaces the seeded amount; an operator continues from it.
  const [fresh, setFresh] = useState(true)
  const cents = expr ? evaluate(expr) : null
  const ok = cents !== null && amountIsValid(fromCents(cents))
  const press = (fn: (e: string) => string) => {
    haptic.impact('light')
    setFresh(false)
    setExpr(fn)
  }
  return (
    <div className="pb-1">
      <div className="mb-3 px-1 text-right" aria-live="polite">
        <div data-testid="calc-expression" className="min-h-7 break-all text-h3 text-subtitle tabular-nums">{show(expr)}</div>
        <div className={`font-display text-[40px] leading-tight font-extrabold tabular-nums ${cents === null ? 'text-hint' : ''}`}>
          {cents === null ? '0.00' : formatMoney(fromCents(cents), currency)}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {KEYS.map((k) =>
          k === 'clear' ? (
            <button key="clear" type="button" aria-label="AC, clear" onClick={() => press(() => '')} className={`${KEY} ${KIND.fn}`}>
              AC
            </button>
          ) : k === 'back' ? (
            <button key="back" type="button" aria-label="backspace" onClick={() => press((e) => e.slice(0, -1))} className={`${KEY} bg-sunken`}>
              <BackspaceIcon size={26} aria-hidden />
            </button>
          ) : (
            <button key={k.name} type="button" aria-label={k.name} onClick={() => press((e) => (fresh && /[\d.(]/.test(k.add) ? k.add : e.length < 100 ? e + k.add : e))} className={`${KEY} ${KIND[k.kind]}`}>
              {k.label}
            </button>
          ),
        )}
      </div>
      <button
        type="button"
        disabled={!ok}
        onClick={() => ok && onUse(fromCents(cents))}
        className="pressable hover-fill mt-3 h-14 w-full rounded-2xl bg-brand text-button text-on-brand outline-link focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
      >
        {ok ? `Use ${formatMoney(fromCents(cents), currency)}` : 'Use'}
      </button>
    </div>
  )
}

export function CalculatorSheet({ open, onOpenChange, ...rest }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Calculator">
      <Keypad {...rest} />
    </Sheet>
  )
}
