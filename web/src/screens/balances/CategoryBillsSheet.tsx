import { CloseCircleIcon } from '@solar-icons/react/linear'
import { Link } from 'wouter'
import { Card } from '../../components/Card'
import { CategoryIcon, categoryHue } from '../../components/CategoryIcon'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet, SheetClose, SheetTitle } from '../../components/Sheet'
import { HUE_HEX } from '../../components/tiles'
import type { Schemas } from '../../lib/api'
import { type Balances, type Slice, billValue, signedMoney, sliceBills } from '../../lib/balances'
import { type Category, categoryLabel } from '../../lib/categories'
import { firstName } from '../../lib/expenseView'
import { centsOf, formatMoney, sumMoney } from '../../lib/money'
import { dayMonth } from '../../lib/time'
import { useMe } from '../home/queries'
import type { useCategoryBills } from './queries'

type Mode = 'group' | 'me'

function Bill({ it, mode, currency, max, meId }: {
  it: Schemas['CategoryBill']; mode: Mode; currency: string; max: number; meId?: number
}) {
  const value = billValue(it, mode)
  const who = !it.payer ? 'Someone' : it.payer.id === meId ? 'You' : firstName(it.payer)
  const aside =
    mode === 'me' ? `of ${formatMoney(it.amount, currency)}`
    : it.original ? formatMoney(it.original.amount, it.original.currency)
    : null
  return (
    <li>
      <Link data-testid="category-bill" href={`/expenses/${it.id}`} className="hover-row block px-4 py-3">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate text-body font-medium">{it.description || 'Untitled expense'}</span>{' '}
          <span className="shrink-0 font-display text-amount-s tabular-nums">{formatMoney(value, currency)}</span>
        </span>{' '}
        <span className="flex gap-3 text-footnote text-subtitle">
          <span className="min-w-0 flex-1 truncate">{who} paid · {dayMonth(it.date)}</span>
          {aside && <> <span className="shrink-0 tabular-nums">{aside}</span></>}
        </span>
        <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-sunken">
          <span
            className="block h-full rounded-full"
            style={{ width: `${(centsOf(value) / max) * 100}%`, background: HUE_HEX[categoryHue(it.category)] }}
          />
        </span>
      </Link>
    </li>
  )
}

/** One category's bills, biggest first, as the whole group's amounts or my share of each. */
export function CategoryBillsSheet({ b, mode, slices, picked, open, onOpenChange, bills }: {
  b: Balances; mode: Mode; slices: Slice[]; picked: Category | null
  open: boolean; onOpenChange: (open: boolean) => void; bills: ReturnType<typeof useCategoryBills>
}) {
  const me = useMe()
  const slice = slices.find((s) => s.category === picked)
  if (!slice) return null
  const named = slices.map((s) => s.category)
  const found = bills.data && sliceBills(bills.data, named, slice.category, mode)
  const max = found ? Math.max(...found.groups.flatMap((g) => g.items.map((i) => centsOf(billValue(i, mode))))) : 0
  const mine = sumMoney(
    b.categories
      .filter((c) => c.category === slice.category || (slice.category === 'other' && !named.includes(c.category)))
      .map((c) => c.my_share),
  )
  const pct = slice.pct === 0 ? '<1%' : `${slice.pct}%`
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <div className="flex items-center gap-3 px-1 pt-3 pb-3.5">
        <CategoryIcon category={slice.category} />
        <div className="min-w-0 flex-1">
          <SheetTitle className="font-display text-h3">{categoryLabel(slice.category)}</SheetTitle>
          <p className="text-footnote text-subtitle">
            {found ? `${found.count} ${found.count === 1 ? 'bill' : 'bills, biggest first'}` : 'Bills in this category'}
          </p>
        </div>
        <SheetClose aria-label="Close" className="hover-row grid size-11 shrink-0 place-items-center rounded-full text-subtitle">
          <CloseCircleIcon size={24} aria-hidden />
        </SheetClose>
      </div>
      <p className="px-1 font-display text-amount-l wrap-anywhere tabular-nums">{formatMoney(slice.amount, b.currency)}</p>
      <p className="px-1 pt-0.5 pb-4 text-callout font-normal text-subtitle">
        {mode === 'group' ? `${pct} of group spend · your share ${formatMoney(mine, b.currency)}` : `${pct} of your share`}
      </p>
      {found ? (
        <div className="flex flex-col gap-4">
          {found.groups.map((g) => (
            <section key={g.category} className="flex flex-col gap-1.5">
              {slice.category === 'other' && <SectionHeader>{categoryLabel(g.category)}</SectionHeader>}
              <Card>
                <ul className="divide-y divide-separator">
                  {g.items.map((it) => (
                    <Bill key={it.id} it={it} mode={mode} currency={b.currency} max={max} meId={me.data?.id} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
          {centsOf(found.rounding) !== 0 && (
            <p className="flex justify-between px-4 text-callout text-subtitle">
              <span>Rounding</span>
              <span className="font-display tabular-nums">{signedMoney(found.rounding, b.currency)}</span>
            </p>
          )}
        </div>
      ) : bills.isError ? (
        <p role="alert" className="px-1 py-4 text-callout text-subtitle">
          Couldn’t load these bills.{' '}
          <button type="button" onClick={() => void bills.refetch()} className="font-medium text-brand-text underline">
            Retry
          </button>
        </p>
      ) : (
        <div role="status" className="skeleton h-40 rounded-2xl bg-section">
          <span className="sr-only">Loading bills…</span>
        </div>
      )}
    </Sheet>
  )
}
