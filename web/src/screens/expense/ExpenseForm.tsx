import { AltArrowDownIcon, CheckCircleIcon } from '@solar-icons/react/linear'
import { useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CategoryIcon } from '../../components/CategoryIcon'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet } from '../../components/Sheet'
import type { Schemas } from '../../lib/api'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '../../lib/categories'
import { formatMoney } from '../../lib/money'
import { useBackButton, useClosingConfirmation, useMainButton } from '../../lib/telegram'
import { SPLIT_WORD, amountIsValid, localToday, splitPhrase, toExpenseIn, type ExpenseFormValues } from './expenseFormState'
import { SplitEditor } from './SplitEditor'
import { resolveSplit, sanitizeMoney } from './splitMath'
import { splitStatus } from './splitStatus'

type Member = Schemas['MemberOut']
type Props = {
  title: string
  groupId: number
  groupName: string
  basePath: string // this route; the split editor is `${basePath}?step=split`
  parentPath: string // where Back goes from the form
  members: Member[]
  meId: number
  initial: ExpenseFormValues
  saveLabel: string
  saving: boolean
  error: string | null
  onSave: (body: Schemas['ExpenseIn']) => void
}

const WORD = 'inline-flex min-h-9 items-center gap-0.5 rounded-md bg-brand-tint px-1.5 font-semibold text-brand-text'

/** Figma 03, with 04–07 as the `?step=split` sub-step of the same route (so state survives). */
export function ExpenseForm({ title, groupId, groupName, basePath, parentPath, members, meId, initial, saveLabel, saving, error, onSave }: Props) {
  const [form, setForm] = useState(initial)
  const [sheet, setSheet] = useState<'currency' | 'payer' | null>(null)
  const [, navigate] = useLocation()
  const splitStep = new URLSearchParams(useSearch()).get('step') === 'split'
  const set = (patch: Partial<ExpenseFormValues>) => setForm((f) => ({ ...f, ...patch }))
  const split = resolveSplit(form.splitType, form.amount, members.map((m) => m.id), form.values[form.splitType])
  const status = splitStatus(form.splitType, form.amount, form.currency, split)
  const nameOf = (id: number) => (id === meId ? 'you' : (members.find((m) => m.id === id)?.display_name ?? 'someone'))
  const openSplit = () => navigate(`${basePath}?step=split`, { replace: true })
  const closeSheet = (open: boolean) => {
    if (!open) setSheet(null)
  }

  useClosingConfirmation(JSON.stringify(form) !== JSON.stringify(initial))
  useBackButton(splitStep ? basePath : parentPath)
  useMainButton(
    splitStep
      ? { text: status.cta, enabled: split.issue === null, onClick: () => navigate(basePath, { replace: true }) }
      : {
          text: saveLabel,
          enabled: amountIsValid(form.amount) && split.issue === null,
          loading: saving,
          onClick: () => onSave(toExpenseIn(form, split)),
        },
  )

  if (splitStep) {
    return (
      <Screen>
        <header className="mb-3">
          <h1 className="font-display text-h2">Split</h1>
          <p className="text-footnote text-hint">
            {formatMoney(form.amount || '0', form.currency)}
            {form.description.trim() && ` · ${form.description.trim()}`}
          </p>
        </header>
        <SplitEditor
          amount={form.amount}
          currency={form.currency}
          members={members}
          meId={meId}
          type={form.splitType}
          values={form.values[form.splitType]}
          result={split}
          status={status}
          onTypeChange={(splitType) => set({ splitType })}
          onValuesChange={(v) => set({ values: { ...form.values, [form.splitType]: v } })}
        />
      </Screen>
    )
  }

  const people = split.participants.length
  const peopleText = `${people} ${people === 1 ? 'person' : 'people'}`
  return (
    <Screen>
      <header>
        <h1 className="font-display text-h2">{title}</h1>
        <p className="text-footnote text-hint">{groupName}</p>
      </header>

      <div className="flex flex-col items-center gap-1 py-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSheet('currency')}
            aria-label={`Currency ${form.currency}, change`}
            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-sunken px-3 font-display text-callout"
          >
            {form.currency} <AltArrowDownIcon size={16} aria-hidden />
          </button>
          <input
            aria-label="Amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={form.amount}
            onChange={(e) => set({ amount: sanitizeMoney(e.target.value) })}
            style={{ width: `${Math.max(4, form.amount.length) + 0.5}ch` }}
            className="bg-transparent font-display text-[44px] leading-none font-extrabold tabular-nums outline-none placeholder:text-hint"
          />
        </div>
        <p className={`text-footnote ${split.issue ? 'rounded-xl bg-section px-3 py-2 text-owe' : 'text-subtitle'}`}>{splitPhrase(form, split)}</p>
      </div>

      <Card>
        <label className="flex items-center gap-3 px-4 py-3">
          <CategoryIcon category={form.category} />
          <span className="min-w-0 flex-1">
            <span className="block text-caption text-hint">What was it for?</span>
            <input
              value={form.description}
              maxLength={1000}
              placeholder="Chicken rice & kopi"
              onChange={(e) => set({ description: e.target.value })}
              className="w-full bg-transparent text-body outline-none placeholder:text-hint"
            />
          </span>
        </label>
      </Card>

      <fieldset className="mt-5">
        <legend className="w-full"><SectionHeader>Category</SectionHeader></legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_ORDER.map((c) => (
            <label
              key={c}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-separator bg-section px-3 text-callout has-checked:border-text has-checked:bg-text has-checked:text-bg has-focus-visible:ring-2 has-focus-visible:ring-brand"
            >
              <input type="radio" name="category" className="sr-only" checked={form.category === c} onChange={() => set({ category: c })} />
              <CategoryIcon category={c} size="sm" />
              {CATEGORY_LABELS[c]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5"><SectionHeader>Who paid, who’s in</SectionHeader></div>
      <Card className="px-4 py-3">
        <p className="text-body leading-10">
          Paid by{' '}
          <button type="button" className={WORD} onClick={() => setSheet('payer')} aria-label={`Paid by ${nameOf(form.payerId)}, change`}>
            {nameOf(form.payerId)} <AltArrowDownIcon size={14} aria-hidden />
          </button>{' '}
          and split{' '}
          <button type="button" className={WORD} onClick={openSplit} aria-label={`Split ${SPLIT_WORD[form.splitType]}, change`}>
            {SPLIT_WORD[form.splitType]} <AltArrowDownIcon size={14} aria-hidden />
          </button>{' '}
          between{' '}
          <button type="button" className={WORD} onClick={openSplit} aria-label={`${peopleText} in, change`}>
            {peopleText} <AltArrowDownIcon size={14} aria-hidden />
          </button>{' '}
          on{' '}
          <input
            type="date"
            aria-label="Date"
            max={localToday()}
            value={form.expenseDate}
            onChange={(e) => {
              if (e.target.value) set({ expenseDate: e.target.value })
            }}
            className={WORD}
          />
        </p>
        {/* The "≈ S$x each" figure lives only in splitPhrase, under the amount. */}
        {people > 0 && (
          <div className="mt-2 flex -space-x-1">
            {members.filter((m) => split.shares.has(m.id)).map((m) => (
              <Avatar key={m.id} name={m.display_name} id={m.id} size="sm" round />
            ))}
          </div>
        )}
      </Card>
      <p className="mt-2 px-1 text-caption text-hint">Tip: tap any orange word to change it.</p>
      {error && <p role="alert" className="mt-3 px-1 text-callout text-destructive">{error}</p>}

      <Sheet open={sheet === 'currency'} onOpenChange={closeSheet} title="Currency">
        <CurrencyPicker
          groupId={groupId}
          value={form.currency}
          onPick={(currency) => {
            set({ currency })
            setSheet(null)
          }}
        />
      </Sheet>
      <Sheet open={sheet === 'payer'} onOpenChange={closeSheet} title="Who paid?">
        <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-section">
          {members.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                aria-current={m.id === form.payerId ? 'true' : undefined}
                onClick={() => {
                  set({ payerId: m.id })
                  setSheet(null)
                }}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left"
              >
                <Avatar name={m.display_name} id={m.id} round />
                <span className="flex-1 text-body">{m.id === meId ? 'You' : m.display_name}</span>
                {m.id === form.payerId && <CheckCircleIcon size={22} aria-hidden className="text-brand-text" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </Screen>
  )
}
