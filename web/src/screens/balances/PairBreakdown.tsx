import { useState } from 'react'
import { Link } from 'wouter'
import { type Schemas } from '../../lib/api'
import { signedMoney } from '../../lib/balances'
import { categoryLabel } from '../../lib/categories'
import { centsOf, fromCents } from '../../lib/money'
import { dayMonth } from '../../lib/time'
import { usePairBreakdown } from './queries'

const SHOWN = 5
const tone = (amount: string) => {
  const c = centsOf(amount)
  return c > 0 ? 'text-owed' : c < 0 ? 'text-owe' : 'text-subtitle'
}
const LINE = 'flex items-center gap-3 py-2 text-callout'

function Item({ it, currency }: { it: Schemas['PairItem']; currency: string }) {
  const payment = it.kind === 'payment'
  return (
    <li>
      <Link
        data-testid="pair-item"
        href={payment ? `/payments/${it.id}` : `/expenses/${it.id}`}
        className={`hover-row ${LINE}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate">{payment ? 'Payment' : (it.description ?? categoryLabel(it.category))}</span>
          <span className="block text-footnote text-subtitle">{dayMonth(it.date)}</span>
        </span>
        <span className={`font-display tabular-nums ${tone(it.amount)}`}>{signedMoney(it.amount, currency)}</span>
      </Link>
    </li>
  )
}

/** The bills and payments behind one debt row: first 5, "Show N more", and a Rounding line when they don't add up to the row. */
export function PairBreakdown({ groupId, userId, open }: { groupId: number; userId: number; open: boolean }) {
  const q = usePairBreakdown(groupId, userId, open)
  const [all, setAll] = useState(false)
  if (q.isError) {
    return (
      <p role="alert" className="text-callout text-subtitle">
        Couldn’t load these bills.{' '}
        <button type="button" onClick={() => void q.refetch()} className="font-medium text-brand-text underline">
          Retry
        </button>
      </p>
    )
  }
  if (!q.data) {
    return (
      <div role="status" className="h-4 w-1/2 animate-pulse rounded bg-sunken">
        <span className="sr-only">Loading bills…</span>
      </div>
    )
  }

  const { items, total, currency } = q.data
  const rounding = centsOf(total) - items.reduce((t, i) => t + centsOf(i.amount), 0)
  const hidden = all ? 0 : Math.max(0, items.length - SHOWN)
  return (
    <>
      <ul className="divide-y divide-separator">
        {items.slice(0, all ? undefined : SHOWN).map((it) => (
          <Item key={`${it.kind}-${it.id}`} it={it} currency={currency} />
        ))}
        {rounding !== 0 && (
          <li data-testid="pair-rounding" className={LINE}>
            <span className="flex-1 text-subtitle">Rounding</span>
            <span className={`font-display tabular-nums ${tone(fromCents(rounding))}`}>
              {signedMoney(fromCents(rounding), currency)}
            </span>
          </li>
        )}
      </ul>
      {hidden > 0 && (
        <button type="button" onClick={() => setAll(true)} className="py-2 text-callout font-medium text-brand-text">
          Show {hidden} more
        </button>
      )}
    </>
  )
}

/** Height-animating wrapper. Content stays mounted once opened so closing can animate; `inert` keeps it out of tab order while shut. */
export function PairPanel({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  return (
    <div
      id={id}
      className={`grid transition-[grid-template-rows] duration-[260ms] ease-[var(--ease-out-expo)] ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
    >
      <div inert={!open} className="overflow-hidden pl-[52px]">
        {children}
      </div>
    </div>
  )
}
