import { AltArrowDownIcon, AltArrowRightIcon, CalculatorIcon, CheckCircleIcon } from '@solar-icons/react/linear'
import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { CalculatorSheet } from '../../components/CalculatorSheet'
import { Card } from '../../components/Card'
import { InlineAlert } from '../../components/InlineAlert'
import { LockedFieldset } from '../../components/LockedFieldset'
import { MoneyInput } from '../../components/MoneyInput'
import { CategoryIcon } from '../../components/CategoryIcon'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet } from '../../components/Sheet'
import type { Schemas } from '../../lib/api'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '../../lib/categories'
import { loadRates, ratesLabel, saveRates, taxWord, type Rates } from '../../lib/svcTax'
import { formatMoney, unitCents } from '../../lib/money'
import { shortDate } from '../../lib/time'
import { confirmPopup, useBackButton, useClosingConfirmation, useMainButton } from '../../lib/telegram'
import { resolveItems } from './itemsMath'
import { SPLIT_WORD, amountIsValid, localToday, splitPhrase, toExpenseIn, type ExpenseFormValues } from './expenseFormState'
import { SplitEditor } from './SplitEditor'
import { SvcTaxSheet } from './SvcTaxSheet'
import { resolveSplit, type SplitResult } from './splitMath'
import { itemsStatus, splitStatus, type SplitStatus } from './splitStatus'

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
  /** Edit only: a save got no clear answer and none has succeeded since, so it may have gone through. */
  maySaved?: boolean
  /** Add only: the one-time "Split by items" line. Editing a saved expense isn't the moment to discover a mode. */
  nudgeItems?: boolean
}

/** Faces shown in the Between row before "+N", so a big group can't push the row off screen. */
const MAX_FACES = 4

const ROW = 'hover-row flex min-h-13 w-full items-center gap-2 px-4 py-3 text-left text-body'
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// "Split by items" nudge: shown until this device has opened Items once, then never again.
const ITEMS_TRIED = 'pml-items-tried'
const itemsTried = () => {
  try {
    return localStorage.getItem(ITEMS_TRIED) === '1'
  } catch {
    return false
  }
}
const markItemsTried = () => {
  try {
    localStorage.setItem(ITEMS_TRIED, '1')
  } catch {
    /* private mode: the nudge just shows again next time */
  }
}

/** Figma 03, with 04–07 as the `?step=split` sub-step of the same route (so state survives). */
export function ExpenseForm({ title, groupId, groupName, basePath, parentPath, members, meId, initial, saveLabel, saving, error, onSave, maySaved, nudgeItems: nudgeAllowed = false }: Props) {
  const [first] = useState(initial) // the parent builds a new `initial` on every render
  const [form, setForm] = useState(first)
  const [sheet, setSheet] = useState<'currency' | 'payer' | 'calc' | 'svc' | null>(null)
  // the fill's subtotal (shown) and the amount before it (Undo restores that); cleared on any later edit
  const [fillFrom, setFillFrom] = useState<{ base: string; prev: string } | null>(null)
  const [rates, setRates] = useState(() => loadRates(groupId, initial.currency))
  const [, navigate] = useLocation()
  const splitStep = new URLSearchParams(useSearch()).get('step') === 'split'
  const [pendingName, setPendingName] = useState<string | null>(null) // an Exact row with unfinished text
  const [nudgeItems, setNudgeItems] = useState(() => nudgeAllowed && !itemsTried())
  const set = (patch: Partial<ExpenseFormValues>) => {
    if ('amount' in patch || 'currency' in patch) setFillFrom(null)
    if (patch.currency !== undefined && patch.currency !== form.currency) setRates(loadRates(groupId, patch.currency))
    if (patch.splitType === 'items') {
      markItemsTried()
      setNudgeItems(false)
    }
    setForm((f) => ({ ...f, ...patch }))
  }
  const unit = unitCents(form.currency)
  const applySvcTax = (subtotal: string, total: string, used: Rates) => {
    saveRates(groupId, form.currency, used)
    setRates(used)
    set({ amount: total })
    setFillFrom({ base: subtotal, prev: form.amount }) // after set(): it clears fillFrom on any amount change
    setSheet(null)
  }
  const undoFill = () => {
    if (fillFrom !== null) set({ amount: fillFrom.prev })
  }
  const ids = members.map((m) => m.id)
  const mode = form.splitType
  let split: SplitResult, status: SplitStatus
  if (mode === 'items') {
    const r = resolveItems(form.amount, ids, form.items, unit)
    split = r
    status = itemsStatus(form.amount, form.currency, r)
  } else {
    split = resolveSplit(mode, form.amount, ids, form.values[mode], unit)
    status = splitStatus(mode, form.amount, form.currency, split)
  }
  const nameOf = (id: number) => (id === meId ? 'you' : (members.find((m) => m.id === id)?.display_name ?? 'someone'))
  // Split opens at the top and leaving it returns here. Read scrollY before navigating: the shorter
  // Split screen would already have clamped it. Null (no scrolling) until Split has been opened.
  const formY = useRef<number | null>(null)
  // While saving it stays shut, like Back: the Split step shows no error, so a failure would go unseen.
  const openSplit = () => {
    if (saving) return
    formY.current = window.scrollY
    navigate(`${basePath}?step=split`, { replace: true })
  }
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (formY.current === null) return
    window.scrollTo(0, splitStep ? 0 : formY.current)
    heading.current?.focus({ preventScroll: true }) // both steps share one Screen, so it won't do this
  }, [splitStep])
  const closeSheet = (open: boolean) => {
    if (!open) setSheet(null)
  }

  const changed = JSON.stringify(form) !== JSON.stringify(first)
  useClosingConfirmation(changed)
  const editing = basePath.endsWith('/edit')
  const mayDiscard = () =>
    confirmPopup({
      ...(maySaved
        ? {
            title: 'Leave this expense?',
            message: 'Your last save may have gone through. Check the expense after you leave.',
            confirm: 'Leave',
          }
        : {
            title: editing ? 'Discard your changes?' : 'Discard this expense?',
            message: editing ? 'This expense will stay as it was.' : 'What you’ve typed will be lost.',
            confirm: 'Discard',
          }),
      destructive: true,
    })
  // While saving, Back stays: the request is already sent, and leaving would lose the draft if it fails.
  const mayLeave = saving ? async () => false : changed || maySaved ? mayDiscard : undefined
  useBackButton(splitStep ? basePath : parentPath, splitStep ? undefined : mayLeave)
  // A sheet owns the screen while open: no Save button to mis-tap under it (Telegram's native Save
  // sits outside the WebView, so the sheet can't cover it). It also keeps sheet edits out of a running save.
  useMainButton(
    sheet !== null
      ? null
      : splitStep
      ? pendingName
        ? { text: `Finish ${pendingName === 'you' ? 'your' : `${pendingName}’s`} amount`, enabled: false, onClick: () => {} }
        : { text: status.cta, enabled: split.issue === null, onClick: () => navigate(basePath, { replace: true }) }
      : {
          text: saveLabel,
          enabled: amountIsValid(form.amount, form.currency) && split.issue === null,
          loading: saving,
          onClick: () => onSave(toExpenseIn(form, split)),
        },
  )

  if (splitStep) {
    return (
      <Screen>
        <header className="mb-3">
          <h1 ref={heading} tabIndex={-1} className="font-display text-h2">Split</h1>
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
          values={form.splitType === 'items' ? {} : form.values[form.splitType]}
          items={form.items}
          result={split}
          status={status}
          onTypeChange={(splitType) => set({ splitType })}
          onValuesChange={(v) => set({ values: { ...form.values, [form.splitType]: v } })}
          onItemsChange={(items) => set({ items })}
          onAmountChange={(amount) => set({ amount })}
          onPendingChange={setPendingName}
          rates={rates}
        />
      </Screen>
    )
  }

  const people = split.participants.length
  const peopleText = `${people} ${people === 1 ? 'person' : 'people'}`
  const inSplit = members.filter((m) => split.participants.some((p) => p.user_id === m.id))
  const shown = shortDate(form.expenseDate) // Today, Yesterday, Mon…Sun, or "18 Sep"
  return (
    <Screen>
      <header>
        <h1 ref={heading} tabIndex={-1} className="font-display text-h2">{title}</h1>
        <p className="text-footnote text-hint">{groupName}</p>
      </header>

      {/* The body was read at the tap: an edit made while it saves would be lost without a word. */}
      <LockedFieldset locked={saving}>
      <div className="flex flex-col items-center gap-1 py-6">
        <div className="relative mb-5 flex max-w-full min-w-0 items-center gap-2 has-data-choice:mb-14">
          <button
            type="button"
            onClick={() => setSheet('currency')}
            aria-label={`Currency ${form.currency}, change`}
            className="hover-fill pressable inline-flex min-h-11 items-center gap-1 rounded-full bg-sunken px-3 font-display text-callout"
          >
            {form.currency} <AltArrowDownIcon size={16} aria-hidden />
          </button>
          <div className="min-w-0">
            <MoneyInput
              previewClassName="absolute top-full left-1/2 mt-1 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 text-center whitespace-nowrap"
              aria-label="Amount"
              placeholder="0.00"
              value={form.amount}
              currency={form.currency}
              onChange={(amount) => set({ amount })}
              autoWidth
              className="bg-transparent font-display leading-none font-extrabold tabular-nums outline-none placeholder:text-hint"
            />
          </div>
          <button
            type="button"
            aria-label="Calculator"
            onClick={() => setSheet('calc')}
            className="hover-fill pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-sunken"
          >
            <CalculatorIcon size={22} aria-hidden />
          </button>
        </div>
        <p className={`text-footnote ${split.issue ? 'rounded-xl bg-section px-3 py-2 text-owe' : 'text-subtitle'}`}>{splitPhrase(form, split)}</p>
        {fillFrom !== null ? (
          <p className="mt-2 flex items-center gap-2 text-footnote text-subtitle">
            <span>Incl. {ratesLabel(rates, taxWord(form.currency))} on {formatMoney(fillFrom.base, form.currency)}</span>
            <button type="button" onClick={undoFill} className="min-h-6 font-semibold text-link">
              Undo
            </button>
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setSheet('svc')}
            className="hover-fill pressable mt-2 min-h-8 rounded-full bg-brand-tint px-3 text-footnote font-semibold text-brand-text"
          >
            Calculate with service charge & {taxWord(form.currency)}
          </button>
        )}
      </div>

      <Card>
        <label className="flex items-center gap-3 px-4 py-3">
          <CategoryIcon category={form.category} />
          <span className="min-w-0 flex-1">
            <span className="block text-footnote text-subtitle">What was it for?</span>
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

      <fieldset className="mt-6">
        <legend className="w-full">
          <SectionHeader className="mb-2">Category</SectionHeader>
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {CATEGORY_ORDER.map((c) => (
            <label
              key={c}
              className="hover-fill relative flex min-h-[68px] min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-section px-0.5 py-2 text-center text-footnote leading-tight font-medium tracking-[-0.01em] max-[359px]:text-caption ring-inset transition-[box-shadow,background-color] duration-150 ease-out active:scale-[0.97] has-checked:bg-brand-tint has-checked:text-brand-text has-checked:ring-2 has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
            >
              <input type="radio" name="category" className="sr-only" checked={form.category === c} onChange={() => set({ category: c })} />
              <CategoryIcon category={c} />
              {CATEGORY_LABELS[c]}
            </label>
          ))}
        </div>
      </fieldset>

      <SectionHeader className="mt-6 mb-2">Who paid, who’s in</SectionHeader>
      {/* Grouped label/value rows (iOS Settings, Tricount): each row is one full-width tap target. */}
      <Card className="divide-y divide-separator">
        <button type="button" className={ROW} onClick={() => setSheet('payer')} aria-label={`Paid by ${nameOf(form.payerId)}, change`}>
          <span className="flex-1 whitespace-nowrap">Paid by</span>{' '}
          <span className="min-w-0 truncate text-subtitle">{cap(nameOf(form.payerId))}</span>
          <AltArrowRightIcon size={18} aria-hidden className="text-hint" />
        </button>
        <button type="button" className={ROW} onClick={openSplit} aria-label={`Split ${SPLIT_WORD[form.splitType]}, change`}>
          <span className="flex-1">Split</span>{' '}
          <span className="text-subtitle">{cap(SPLIT_WORD[form.splitType])}</span>
          <AltArrowRightIcon size={18} aria-hidden className="text-hint" />
        </button>
        <button type="button" className={ROW} onClick={openSplit}>
          <span className="flex-1">Between</span>{' '}
          {people > 0 && (
            <span aria-hidden className="flex items-center gap-1.5 max-[359px]:hidden">
              <span className="flex -space-x-1">
                {inSplit.slice(0, MAX_FACES).map((m) => (
                  <Avatar key={m.id} name={m.display_name} id={m.id} size="sm" round />
                ))}
              </span>
              {inSplit.length > MAX_FACES && <span className="text-footnote text-subtitle tabular-nums">+{inSplit.length - MAX_FACES}</span>}
            </span>
          )}
          <span className="whitespace-nowrap text-subtitle">{peopleText}</span>
          <AltArrowRightIcon size={18} aria-hidden className="text-hint" />
        </button>
        {/* The native date input sits invisibly over the row, so tapping anywhere opens the OS date sheet. */}
        <div className={`${ROW} relative has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-focus`}>
          <span className="flex-1">Date</span>{' '}
          <span className="text-subtitle">{shown}</span>
          <AltArrowRightIcon size={18} aria-hidden className="text-hint" />
          <input
            type="date"
            aria-label="Date"
            max={localToday()}
            value={form.expenseDate}
            onClick={(e) => e.currentTarget.showPicker?.()}
            onChange={(e) => {
              if (e.target.value) set({ expenseDate: e.target.value })
            }}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </div>
      </Card>
      {nudgeItems && form.splitType === 'equal' && amountIsValid(form.amount, form.currency) && (
        <p className="mt-2 px-4 text-footnote text-subtitle">
          Ordered different things?{' '}
          <button
            type="button"
            onClick={() => {
              if (saving) return
              set({ splitType: 'items' })
              openSplit()
            }}
            className="inline-flex min-h-6 items-center font-semibold text-link underline-offset-2 hover:underline"
          >
            Split by items
          </button>
        </p>
      )}
      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
      </LockedFieldset>

      <CalculatorSheet
        open={sheet === 'calc'}
        onOpenChange={closeSheet}
        currency={form.currency}
        initial={form.amount}
        onUse={(amount) => {
          set({ amount })
          setSheet(null)
        }}
      />
      <SvcTaxSheet
        open={sheet === 'svc'}
        onOpenChange={closeSheet}
        currency={form.currency}
        subtotal={form.amount}
        rates={rates}
        onUse={applySvcTax}
      />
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
                className="hover-row flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left"
              >
                <Avatar name={m.display_name} id={m.id} round />
                <span className="min-w-0 flex-1 truncate text-body">{m.id === meId ? 'You' : m.display_name}</span>
                {m.id === form.payerId && <CheckCircleIcon size={22} aria-hidden className="text-brand-text" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </Screen>
  )
}
