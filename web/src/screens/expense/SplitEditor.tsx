import { CheckCircleIcon, DangerTriangleIcon } from '@solar-icons/react/linear'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { MoneyInput } from '../../components/MoneyInput'
import type { Schemas } from '../../lib/api'
import { currencySymbol, formatMoney, fromCents, unitCents } from '../../lib/money'
import type { SplitMode } from './expenseFormState'
import { ItemsEditor } from './ItemsEditor'
import type { Item, ItemsResult } from './itemsMath'
import { putRestOn, sanitizeMoney, spreadExact, type SplitResult } from './splitMath'
import { gapNote, type SplitStatus } from './splitStatus'
import type { Rates } from '../../lib/svcTax'

type Member = Schemas['MemberOut']

const TABS: { type: SplitMode; label: ReactNode; hint: string }[] = [
  { type: 'equal', label: 'Equal', hint: 'Everyone ticked pays the same. Untick anyone who wasn’t in on it.' },
  { type: 'exact', label: 'Exact', hint: 'Type what each person had — before tax is fine, we’ll spread the tax & service.' },
  {
    type: 'percentage',
    label: (<><span aria-hidden>%</span><span className="sr-only">Percent</span></>),
    hint: 'Percentages must total 100%. Leave someone at 0% to skip them.',
  },
  { type: 'custom', label: 'Shares', hint: 'Good for “I ate double lah”. Each share is worth the same.' },
  { type: 'items', label: 'Items', hint: 'Tap who shared each item. Tax, service and discounts are spread for you.' },
]

const FIELD = 'flex items-center gap-1 rounded-lg bg-sunken px-3 py-2 focus-within:ring-2'
const INPUT = 'w-full bg-transparent text-right font-display text-amount-m tabular-nums outline-none placeholder:text-hint'
const LINK = 'min-h-11 rounded-lg px-4 underline-offset-2 hover:underline font-display text-callout text-brand-text'
const PILL = 'hover-fill pressable min-h-11 rounded-full bg-brand-tint px-4 font-display text-callout font-semibold text-brand-text'

type Props = {
  amount: string
  currency: string
  members: Member[]
  meId: number
  type: SplitMode
  values: Record<number, string>
  result: SplitResult // an ItemsResult when type is 'items'
  status: SplitStatus
  items: Item[]
  onTypeChange: (type: SplitMode) => void
  onValuesChange: (values: Record<number, string>) => void
  onItemsChange: (items: Item[]) => void
  onAmountChange: (amount: string) => void
  onFillWithSvc: (base: string, total: string) => void
  /** who has an Exact field holding text that isn't an amount yet; null when none */
  onPendingChange?: (name: string | null) => void
  /** the form's Service & tax rates, for the Items "Use … as total" button */
  rates?: Rates
}

/** Figma 04–07: one row per member; unticked / 0 = not in this expense. */
export function SplitEditor({ amount, currency, members, meId, type, values, result, status, items, onTypeChange, onValuesChange, onItemsChange, onAmountChange, onFillWithSvc, onPendingChange, rates }: Props) {
  const [focused, setFocused] = useState<number | null>(null)
  // Exact rows still showing "12,5?" or "5+": their '' must not read as "not in this one" to Spread or Done.
  const [pending, setPending] = useState<number[]>([])
  const markPending = (id: number, on: boolean) => setPending((p) => (on ? [...p.filter((x) => x !== id), id] : p.filter((x) => x !== id)))
  const firstPending = members.find((m) => pending.includes(m.id))
  useEffect(() => {
    onPendingChange?.(firstPending ? (firstPending.id === meId ? 'you' : firstPending.display_name) : null)
    return () => onPendingChange?.(null) // leaving the split step must not leave Done stuck on "Finish …"
  }, [firstPending?.id]) // eslint-disable-line react-hooks/exhaustive-deps -- parent passes an inline callback
  const noteId = useId()
  const statusId = useId()
  const ids = members.map((m) => m.id)
  const money = (cents: number) => formatMoney(fromCents(cents), currency)
  const nameOf = (m: Member) => (m.id === meId ? 'You' : m.display_name)
  const set = (id: number, v: string) => onValuesChange({ ...values, [id]: v })
  const hint = TABS.find((t) => t.type === type)!.hint
  const restOn = type === 'exact' && result.issue === 'under' && !firstPending ? members.find((m) => m.id === focused) : undefined
  const gap = result.target - result.assigned
  const canSpread = type === 'exact' && !firstPending && (result.issue === 'under' || result.issue === 'over') && result.assigned > 0 && result.target > 0
  // Short by up to 35% (gapHint's "big gap" line) reads as a receipt's tax & service: lead with Spread.
  const taxLike = canSpread && gap > 0 && gap * 100 <= result.assigned * 35

  const restBtn = restOn && (
    <button key="rest" type="button" className={LINK} onClick={() => onValuesChange(putRestOn(amount, ids, values, restOn.id))}>
      Put the rest on {restOn.id === meId ? 'you' : restOn.display_name}
    </button>
  )
  const spreadBtn = canSpread && (
    <button key="spread" type="button" aria-describedby={noteId} className={taxLike ? PILL : LINK} onClick={() => onValuesChange(spreadExact(amount, ids, values, unitCents(currency)))}>
      Spread {money(Math.abs(gap))} {gap > 0 ? 'as tax & service' : 'discount'}
    </button>
  )

  // under the Spread button it explains (tax-like layout), else under the row of links
  const note = canSpread && (
    <p key="note" id={noteId} className="text-footnote text-subtitle tabular-nums">{gapNote(result.assigned, result.target, currency)}</p>
  )

  const trailing = (m: Member) => {
    const share = result.shares.get(m.id)
    const invalid = result.invalidId === m.id
    const field = `${FIELD} ${invalid ? 'ring-2 ring-owe' : 'focus-within:ring-focus'}`
    if (type === 'equal') {
      return share === undefined
        ? <span className="text-footnote text-hint">not in this one</span>
        : <span className="font-display text-amount-s text-subtitle tabular-nums">{money(share)}</span>
    }
    if (type === 'exact') {
      return (
        <label className={`${field} w-32 flex-wrap gap-y-0 has-data-over:w-40 has-data-choice:w-40 has-data-[long=tight]:w-36 has-data-[long=tight]:px-2 has-data-[long=wide]:w-40`}>
          <span aria-hidden className="text-hint">{currencySymbol(currency)}</span>
          <MoneyInput
            placeholder="0.00" aria-label={`Amount for ${nameOf(m)}`} currency={currency}
            invalid={invalid} aria-describedby={invalid ? statusId : undefined} value={values[m.id] ?? ''} onFocus={() => setFocused(m.id)}
            onChange={(v) => set(m.id, v)} onPendingChange={(on) => markPending(m.id, on)} className={`${INPUT} min-w-0 flex-1`} previewClassName="flex basis-full justify-end whitespace-nowrap"
          />
        </label>
      )
    }
    if (type === 'percentage') {
      return (
        <label className={`${field} w-24`}>
          <input
            inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`Percent for ${nameOf(m)}`}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? statusId : undefined} value={values[m.id] ?? ''}
            onChange={(e) => set(m.id, sanitizeMoney(e.target.value))} className={INPUT}
          />
          <span aria-hidden className="text-hint">%</span>
        </label>
      )
    }
    const n = Number.parseInt(values[m.id] ?? '', 10) || 0
    const step = 'grid size-11 max-[359px]:w-9 place-items-center text-h3 text-brand-text disabled:text-hint'
    return (
      <div className="flex items-center rounded-lg bg-sunken">
        <button type="button" aria-label={`Fewer shares for ${nameOf(m)}`} disabled={n <= 0} onClick={() => set(m.id, String(n - 1))} className={step}>−</button>
        {/* not <output>: its implicit role="status" would clash with the status bar */}
        <span className="w-6 text-center font-display text-amount-m tabular-nums">{n}</span>
        <button type="button" aria-label={`More shares for ${nameOf(m)}`} disabled={n >= 100} onClick={() => set(m.id, String(n + 1))} className={step}>+</button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="grid grid-cols-5 gap-1 rounded-xl bg-sunken p-1">
        <legend className="sr-only">Split type</legend>
        {TABS.map((t) => (
          <label
            key={t.type}
            className="grid min-h-11 cursor-pointer place-items-center rounded-lg text-center text-callout max-[359px]:text-footnote text-subtitle transition-colors hover:text-text has-checked:bg-thumb has-checked:text-text dark:has-checked:text-white has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-focus"
          >
            <input type="radio" name="split-type" className="sr-only" checked={t.type === type} onChange={() => onTypeChange(t.type)} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <p className="text-footnote text-subtitle">{hint}</p>

      {type === 'items' ? (
        <ItemsEditor
          currency={currency} members={members} meId={meId} items={items} result={result as ItemsResult}
          onItemsChange={onItemsChange} onAmountChange={onAmountChange} onFillWithSvc={onFillWithSvc} rates={rates}
        />
      ) : (
      <Card className="divide-y divide-separator">
        {members.map((m) => {
          const share = result.shares.get(m.id)
          const person = (
            <>
              <Avatar name={m.display_name} id={m.id} round />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-body ${share === undefined && type === 'equal' ? 'text-hint' : ''}`}>{nameOf(m)}</span>
                {(type === 'percentage' || type === 'custom') && (
                  <span className="block text-footnote text-hint tabular-nums">{share === undefined ? 'skipped' : `= ${money(share)}`}</span>
                )}
              </span>
            </>
          )
          return type === 'equal' ? (
            <label key={m.id} className="hover-row flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
              <input type="checkbox" className="size-6 shrink-0 accent-brand" checked={values[m.id] === 'on'} onChange={(e) => set(m.id, e.target.checked ? 'on' : '')} />
              {person}
              {trailing(m)}
            </label>
          ) : (
            <div key={m.id} className="flex min-h-14 items-center gap-3 px-4 py-2 max-[359px]:gap-2 max-[359px]:px-3">
              {person}
              {trailing(m)}
            </div>
          )
        })}
      </Card>
      )}

      {type === 'equal' && (
        <div className="flex justify-around">
          <button type="button" className={LINK} onClick={() => onValuesChange(Object.fromEntries(ids.map((id) => [id, 'on'])))}>Select all</button>
          <button type="button" className={LINK} onClick={() => onValuesChange({})}>Clear</button>
        </div>
      )}
      {(restOn || canSpread) && (
        <div className="flex flex-col items-center">
          <div className={`flex justify-center ${taxLike ? 'flex-col items-center gap-1' : 'flex-wrap'}`}>
            {taxLike ? [spreadBtn, note, restBtn] : [restBtn, spreadBtn]}
          </div>
          {canSpread && !taxLike && note}
        </div>
      )}

      <div
        id={statusId}
        role="status"
        aria-atomic="true"
        className={`sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 px-4 py-3 text-callout bg-section ${status.tone === 'ok' ? 'text-owed' : 'text-owe'}`}
      >
        {status.tone === 'ok' ? <CheckCircleIcon size={20} aria-hidden /> : <DangerTriangleIcon size={20} aria-hidden />}
        {/* a long name or two long sums: the text keeps room to read and the aside drops a line */}
        <span className="min-w-0 flex-1 basis-40 wrap-anywhere">{status.text}</span>
        <span className="ml-auto font-display tabular-nums">{status.aside}</span>
      </div>
    </div>
  )
}
