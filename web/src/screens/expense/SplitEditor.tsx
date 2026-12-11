import { CheckCircleIcon, DangerTriangleIcon } from '@solar-icons/react/linear'
import { useState, type ReactNode } from 'react'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { MoneyInput } from '../../components/MoneyInput'
import type { Schemas } from '../../lib/api'
import { currencySymbol, formatMoney, fromCents } from '../../lib/money'
import { putRestOn, sanitizeMoney, type SplitResult, type SplitType } from './splitMath'
import type { SplitStatus } from './splitStatus'

type Member = Schemas['MemberOut']

const TABS: { type: SplitType; label: ReactNode; hint: string }[] = [
  { type: 'equal', label: 'Equal', hint: 'Everyone ticked pays the same. Untick anyone who wasn’t in on it.' },
  { type: 'exact', label: 'Exact', hint: 'Type what each person owes. We’ll shout if it doesn’t add up.' },
  {
    type: 'percentage',
    label: (<><span aria-hidden>%</span><span className="sr-only">Percent</span></>),
    hint: 'Percentages must total 100%. Leave someone at 0% to skip them.',
  },
  { type: 'custom', label: 'Shares', hint: 'Good for “I ate double lah”. Each share is worth the same.' },
]

const FIELD = 'flex items-center gap-1 rounded-lg bg-sunken px-3 py-2 focus-within:ring-2 focus-within:ring-brand'
const INPUT = 'w-full bg-transparent text-right font-display text-amount-m tabular-nums outline-none placeholder:text-hint'
const LINK = 'min-h-11 rounded-lg px-4 underline-offset-2 hover:underline font-display text-callout text-brand-text'

type Props = {
  amount: string
  currency: string
  members: Member[]
  meId: number
  type: SplitType
  values: Record<number, string>
  result: SplitResult
  status: SplitStatus
  onTypeChange: (type: SplitType) => void
  onValuesChange: (values: Record<number, string>) => void
}

/** Figma 04–07: one row per member; unticked / 0 = not in this expense. */
export function SplitEditor({ amount, currency, members, meId, type, values, result, status, onTypeChange, onValuesChange }: Props) {
  const [focused, setFocused] = useState<number | null>(null)
  const ids = members.map((m) => m.id)
  const money = (cents: number) => formatMoney(fromCents(cents), currency)
  const nameOf = (m: Member) => (m.id === meId ? 'You' : m.display_name)
  const set = (id: number, v: string) => onValuesChange({ ...values, [id]: v })
  const hint = TABS.find((t) => t.type === type)!.hint
  const restOn = type === 'exact' && result.issue === 'under' ? members.find((m) => m.id === focused) : undefined

  const trailing = (m: Member) => {
    const share = result.shares.get(m.id)
    const invalid = result.invalidId === m.id
    const field = `${FIELD}${invalid ? ' ring-2 ring-owe' : ''}`
    if (type === 'equal') {
      return share === undefined
        ? <span className="text-footnote text-hint">not in this one</span>
        : <span className="font-display text-amount-s text-subtitle tabular-nums">{money(share)}</span>
    }
    if (type === 'exact') {
      return (
        <label className={`${field} w-32 flex-wrap gap-y-0`}>
          <span aria-hidden className="text-hint">{currencySymbol(currency)}</span>
          <MoneyInput
            placeholder="0.00" aria-label={`Amount for ${nameOf(m)}`} currency={currency}
            invalid={invalid} value={values[m.id] ?? ''} onFocus={() => setFocused(m.id)}
            onChange={(v) => set(m.id, v)} className={`${INPUT} min-w-0 flex-1`} previewClassName="flex basis-full justify-end whitespace-nowrap"
          />
        </label>
      )
    }
    if (type === 'percentage') {
      return (
        <label className={`${field} w-24`}>
          <input
            inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`Percent for ${nameOf(m)}`}
            aria-invalid={invalid || undefined} value={values[m.id] ?? ''}
            onChange={(e) => set(m.id, sanitizeMoney(e.target.value))} className={INPUT}
          />
          <span aria-hidden className="text-hint">%</span>
        </label>
      )
    }
    const n = Number.parseInt(values[m.id] ?? '', 10) || 0
    const step = 'grid size-11 place-items-center text-h3 text-brand-text disabled:text-hint'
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
      <fieldset className="grid grid-cols-4 gap-1 rounded-xl bg-sunken p-1">
        <legend className="sr-only">Split type</legend>
        {TABS.map((t) => (
          <label
            key={t.type}
            className="grid min-h-11 cursor-pointer place-items-center rounded-lg text-center text-callout text-subtitle transition-colors hover:text-text has-checked:bg-section has-checked:text-text has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-brand"
          >
            <input type="radio" name="split-type" className="sr-only" checked={t.type === type} onChange={() => onTypeChange(t.type)} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <p className="text-footnote text-subtitle">{hint}</p>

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
            <div key={m.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
              {person}
              {trailing(m)}
            </div>
          )
        })}
      </Card>

      {type === 'equal' && (
        <div className="flex justify-around">
          <button type="button" className={LINK} onClick={() => onValuesChange(Object.fromEntries(ids.map((id) => [id, 'on'])))}>Select all</button>
          <button type="button" className={LINK} onClick={() => onValuesChange({})}>Clear</button>
        </div>
      )}
      {restOn && (
        <button type="button" className={`${LINK} mx-auto`} onClick={() => onValuesChange(putRestOn(amount, ids, values, restOn.id))}>
          Put the rest on {restOn.id === meId ? 'you' : restOn.display_name}
        </button>
      )}

      <div
        role="status"
        aria-atomic="true"
        className={`sticky bottom-0 -mx-4 flex items-center gap-2 px-4 py-3 text-callout ${status.tone === 'ok' ? 'bg-section text-owed dark:bg-owed/10' : 'bg-section text-owe dark:bg-owe/10'}`}
      >
        {status.tone === 'ok' ? <CheckCircleIcon size={20} aria-hidden /> : <DangerTriangleIcon size={20} aria-hidden />}
        <span className="flex-1">{status.text}</span>
        <span className="font-display tabular-nums">{status.aside}</span>
      </div>
    </div>
  )
}
