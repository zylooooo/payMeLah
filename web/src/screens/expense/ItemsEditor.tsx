import { DangerTriangleIcon, TrashBinMinimalisticIcon } from '@solar-icons/react/linear'
import { useRef, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { MoneyInput } from '../../components/MoneyInput'
import type { Schemas } from '../../lib/api'
import { gapHint, withSvcTax } from '../../lib/billMath'
import { currencySymbol, formatMoney, fromCents, MAX_CENTS, unitCents } from '../../lib/money'
import { defaultRates, pctMilli, rateValid, ratesLabel, taxWord, type Rates } from '../../lib/svcTax'
import { itemLabel, type Item, type ItemsResult } from './itemsMath'
import { toCents } from './splitMath'

type Member = Schemas['MemberOut']
type Props = {
  currency: string
  members: Member[]
  meId: number
  items: Item[]
  result: ItemsResult
  onItemsChange: (items: Item[]) => void
  onAmountChange: (amount: string) => void
  /** the items with service charge & tax added, and what they came to before */
  onFillWithSvc: (base: string, total: string) => void
  rates?: Rates
}

const FIELD = 'flex w-32 has-data-over:w-40 has-data-choice:w-40 has-data-[long=tight]:w-36 has-data-[long=tight]:px-2 has-data-[long=wide]:w-40 shrink-0 flex-wrap items-center gap-1 gap-y-0 rounded-lg bg-sunken px-3 py-2 focus-within:ring-2 focus-within:ring-focus'
const LINK = 'min-h-11 rounded-lg px-3 underline-offset-2 hover:underline font-display text-callout text-brand-text'
const CHIP =
  'pressable inline-flex max-w-full min-h-8 items-center gap-1.5 rounded-full py-0.5 pr-3 pl-0.5 text-footnote ring-1 ring-separator ring-inset aria-pressed:bg-brand-tint aria-pressed:text-brand-text aria-pressed:ring-brand'
const newItem = (): Item => ({ id: Math.random().toString(36).slice(2), name: '', price: '', people: [] })

/** Spec §5: items, who had each, then tax/service/discount spread in proportion. */
export function ItemsEditor({ currency, members, meId, items, result, onItemsChange, onAmountChange, onFillWithSvc, rates = defaultRates(currency) }: Props) {
  const [added, setAdded] = useState<string | null>(null)
  const nameRefs = useRef(new Map<string, HTMLInputElement>())
  const addRef = useRef<HTMLButtonElement>(null)
  // Removing an item would drop focus to <body>; land on the next item's name, else the one before, else "+ Add item".
  const remove = (i: number) => {
    const next = items[i + 1] ?? items[i - 1]
    onItemsChange(items.filter((_, j) => j !== i))
    ;(next ? nameRefs.current.get(next.id) : addRef.current)?.focus()
  }
  const money = (cents: number) => formatMoney(fromCents(cents), currency)
  const nameOf = (m: Member) => (m.id === meId ? 'You' : m.display_name)
  const update = (id: string, patch: Partial<Item>) => onItemsChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)))
  const toggle = (it: Item, who: number) =>
    update(it.id, { people: it.people.includes(who) ? it.people.filter((p) => p !== who) : [...it.people, who] })

  // every priced item, tagged or not, so "Use … as total" never leaves an untagged item out
  const itemsSum = items.reduce((a, it) => a + (toCents(it.price) ?? 0), 0)
  const totalMissing = result.target === 0
  const ratesOn = rateValid(rates.svc) && rateValid(rates.tax) && pctMilli(rates.svc) + pctMilli(rates.tax) > 0
  const filled = ratesOn && itemsSum > 0 ? withSvcTax(itemsSum, pctMilli(rates.svc), pctMilli(rates.tax), unitCents(currency)) : null
  const extras = result.itemIssue ? null : gapHint(result.baseSum, result.target, currency) // complete bills only
  const pct = extras && `${extras.pctTenths < 0 ? '−' : '+'}${(Math.abs(extras.pctTenths) / 10).toFixed(1)}%`

  return (
    <>
      <Card className="divide-y divide-separator">
        {items.map((it, i) => {
          // two "Coke"s would give screen readers two identical "Remove Coke" buttons
          const named = itemLabel(it, i)
          const label = items.some((x, j) => j !== i && itemLabel(x, j) === named) ? `${named} (item ${i + 1})` : named
          return (
            <div key={it.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-start gap-2">
                <input
                  autoFocus={it.id === added}
                  ref={(el) => {
                    if (el) nameRefs.current.set(it.id, el)
                    else nameRefs.current.delete(it.id)
                  }}
                  aria-label={`Name of item ${i + 1}`}
                  placeholder={`Item ${i + 1}`}
                  maxLength={100}
                  value={it.name}
                  onChange={(e) => update(it.id, { name: e.target.value })}
                  className="min-h-10 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-hint"
                />
                <label className={FIELD}>
                  <span aria-hidden className="text-hint">{currencySymbol(currency)}</span>
                  <MoneyInput
                    placeholder="0.00" aria-label={`Price of ${label}`} currency={currency} value={it.price}
                    onChange={(price) => update(it.id, { price })}
                    className="w-full min-w-0 flex-1 bg-transparent text-right font-display text-amount-m tabular-nums outline-none placeholder:text-hint"
                    previewClassName="flex basis-full justify-end whitespace-nowrap"
                  />
                </label>
                <button
                  type="button" aria-label={`Remove ${label}`}
                  onClick={() => remove(i)}
                  className="hover-fill grid size-10 shrink-0 place-items-center rounded-full text-hint"
                >
                  <TrashBinMinimalisticIcon size={20} aria-hidden />
                </button>
              </div>
              <div role="group" aria-label={`Who had ${label}`} className="flex flex-wrap gap-1.5">
                {members.map((m) => (
                  <button key={m.id} type="button" aria-pressed={it.people.includes(m.id)} onClick={() => toggle(it, m.id)} className={CHIP}>
                    <Avatar name={m.display_name} id={m.id} size="sm" round />
                    <span className="truncate">{nameOf(m)}</span>
                  </button>
                ))}
                <button
                  type="button" onClick={() => update(it.id, { people: members.map((m) => m.id) })}
                  className="min-h-8 rounded-full px-3 text-footnote font-semibold text-brand-text"
                >
                  All
                </button>
              </div>
            </div>
          )
        })}
        <button ref={addRef} type="button" onClick={() => { const it = newItem(); setAdded(it.id); onItemsChange([...items, it]) }} className={`${LINK} hover-row w-full rounded-none text-left`}>
          + Add item
        </button>
      </Card>

      {itemsSum > 0 && (
        <Card className="divide-y divide-separator text-callout">
          <div className="flex flex-col gap-1 px-4 py-3">
            <div className="flex justify-between">
              <span>Items</span>
              <span className="font-display tabular-nums">{money(itemsSum)}</span>
            </div>
            {totalMissing && (
              <div className="flex flex-wrap justify-center">
                {itemsSum <= MAX_CENTS && (
                  <button type="button" className={LINK} onClick={() => onAmountChange(fromCents(itemsSum))}>
                    Use {money(itemsSum)} as total
                  </button>
                )}
                {filled !== null && filled <= MAX_CENTS && (
                  <button type="button" className={LINK} onClick={() => onFillWithSvc(fromCents(itemsSum), fromCents(filled))}>
                    Use {money(filled)} (+ {ratesLabel(rates, taxWord(currency))})
                  </button>
                )}
              </div>
            )}
            {extras && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="flex-1">Tax, service & discounts</span>
                <span className="tabular-nums text-subtitle">{pct}</span>
                <span className="font-display tabular-nums">{extras.gapCents < 0 ? '−' : '+'}{fromCents(Math.abs(extras.gapCents))}</span>
                {(extras.label || extras.warn) && (
                  <span className={`flex basis-full items-center gap-1 text-footnote ${extras.warn ? 'text-owe' : 'text-subtitle'}`}>
                    {extras.warn && <DangerTriangleIcon size={16} aria-hidden />}
                    {extras.warn ? 'Big gap — missed an item?' : extras.label}
                  </span>
                )}
              </div>
            )}
          </div>
          {result.shares.size > 0 && (
            <p className="px-4 py-3 text-footnote wrap-anywhere text-subtitle tabular-nums">
              {members.filter((m) => result.shares.has(m.id)).map((m) => `${nameOf(m)} ${money(result.shares.get(m.id)!)}`).join(' · ')}
            </p>
          )}
        </Card>
      )}
    </>
  )
}
