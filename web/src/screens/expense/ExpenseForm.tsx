import { AltArrowDownIcon, AltArrowRightIcon, CalculatorIcon, CalendarIcon, CheckCircleIcon } from '@solar-icons/react/linear'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { Sheet } from '../../components/Sheet'
import type { Schemas } from '../../lib/api'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '../../lib/categories'
import { loadRates, ratesLabel, saveRates, taxWord, type Rates } from '../../lib/svcTax'
import { formatMoney, unitCents } from '../../lib/money'
import { suggestCategory } from '../../lib/suggestCategory'
import { dayMonth } from '../../lib/time'
import { confirmPopup, useBackButton, useClosingConfirmation, useMainButton } from '../../lib/telegram'
import { resolveItems } from './itemsMath'
import { SPLIT_WORD, amountIsValid, localToday, localYesterday, splitPhrase, toExpenseIn, type ExpenseFormValues } from './expenseFormState'
import { SplitEditor } from './SplitEditor'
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

// A tappable part of the sentence, underlined so it reads as text. min-h-7 in a leading-9 line keeps
// 8px between wrapped parts; min-w-6 keeps a two-letter name tappable.
const PART = 'hover-fill pressable inline-flex min-h-7 min-w-6 items-center justify-center rounded-md font-semibold text-brand-text underline decoration-brand-text/50 decoration-2 underline-offset-4'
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

const DATE_PILL = 'hover-fill pressable inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-callout whitespace-nowrap'
const datePill = (on: boolean) => `${DATE_PILL} ${on ? 'bg-brand text-on-brand' : 'bg-text/8 text-text'}`

/** Today and Yesterday in one tap; the calendar pill holds any other day. */
function DatePills({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const today = localToday()
  const yesterday = localYesterday()
  const other = value !== today && value !== yesterday
  return (
    <div role="group" aria-label="Date" className="flex flex-wrap gap-1.5">
      {([['Today', today], ['Yesterday', yesterday]] as const).map(([label, iso]) => (
        <button key={label} type="button" aria-pressed={value === iso} onClick={() => onChange(iso)} className={datePill(value === iso)}>
          {label}
        </button>
      ))}
      {/* The native date input sits invisibly over the pill, so tapping anywhere opens the OS date sheet. */}
      <div className={`${datePill(other)} relative min-w-11 justify-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus`}>
        <CalendarIcon size={18} aria-hidden />
        {other && <span>{dayMonth(value)}</span>}
        <input
          type="date"
          aria-label="Pick a date"
          max={today}
          value={value}
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => {
            if (e.target.value) onChange(e.target.value)
          }}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  )
}

/**
 * True for half a second after `covered` ends. Save then appears right where Use or Done was pressed, so the
 * second tap of a double tap would save the expense.
 */
function useJustUncovered(covered: boolean): boolean {
  const [state, setState] = useState({ covered, settling: false })
  // Set while rendering, not in an effect: Save must never be enabled in between.
  if (state.covered !== covered) setState({ covered, settling: !covered })
  useEffect(() => {
    if (!state.settling) return
    const timer = setTimeout(() => setState((s) => ({ ...s, settling: false })), 500)
    return () => clearTimeout(timer)
  }, [state.settling])
  return state.settling
}

/** Figma 03, with 04–07 as the `?step=split` sub-step of the same route (so state survives). */
export function ExpenseForm({ title, groupId, groupName, basePath, parentPath, members, meId, initial, saveLabel, saving, error, onSave, maySaved, nudgeItems: nudgeAllowed = false }: Props) {
  const [first] = useState(initial) // the parent builds a new `initial` on every render
  const [form, setForm] = useState(first)
  const [sheet, setSheet] = useState<'currency' | 'payer' | 'calc' | 'category' | null>(null)
  // the fill's subtotal (shown) and the amount before it (Undo restores that); cleared on any later edit
  const [fillFrom, setFillFrom] = useState<{ base: string; prev: string } | null>(null)
  const [rates, setRates] = useState(() => loadRates(groupId, initial.currency))
  const [, navigate] = useLocation()
  const splitStep = new URLSearchParams(useSearch()).get('step') === 'split'
  const [pendingName, setPendingName] = useState<string | null>(null) // an Exact row with unfinished text
  const [nudgeItems, setNudgeItems] = useState(() => nudgeAllowed && !itemsTried())
  const set = (patch: Partial<ExpenseFormValues>) => {
    const currency = patch.currency !== form.currency ? patch.currency : undefined // picking the same one changes nothing
    if ('amount' in patch || currency) setFillFrom(null)
    if (currency) setRates(loadRates(groupId, currency))
    if (patch.splitType === 'items') {
      markItemsTried()
      setNudgeItems(false)
    }
    setForm((f) => ({ ...f, ...patch }))
  }
  const unit = unitCents(form.currency)
  const fillWithSvc = (base: string, total: string) => {
    set({ amount: total })
    setFillFrom({ base, prev: fillFrom?.prev ?? form.amount }) // after set(): it clears fillFrom on any amount change
  }
  const applySvcTax = (subtotal: string, total: string, used: Rates) => {
    saveRates(groupId, form.currency, used)
    setRates(used)
    fillWithSvc(subtotal, total)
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
  useLayoutEffect(() => {
    if (formY.current !== null) window.scrollTo(0, splitStep ? 0 : formY.current)
  }, [splitStep])
  const closeSheet = (open: boolean) => {
    if (!open) setSheet(null)
  }

  const changed = JSON.stringify(form) !== JSON.stringify(first)
  useClosingConfirmation(changed)
  const editing = basePath.endsWith('/edit')
  // Never while editing, where a saved category must not change by itself.
  const suggested = editing || form.category ? null : suggestCategory(form.description)
  const category = form.category ?? suggested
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
  const settling = useJustUncovered(sheet !== null || splitStep)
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
          enabled: !settling && amountIsValid(form.amount, form.currency) && split.issue === null,
          loading: saving,
          onClick: () => onSave(toExpenseIn({ ...form, category }, split)),
        },
  )

  if (splitStep) {
    // keyed: a screen of its own, so Screen moves focus to its heading, and to the form's on the way back
    return (
      <Screen key="split">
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
          values={form.splitType === 'items' ? {} : form.values[form.splitType]}
          items={form.items}
          result={split}
          status={status}
          onTypeChange={(splitType) => set({ splitType })}
          onValuesChange={(v) => set({ values: { ...form.values, [form.splitType]: v } })}
          onItemsChange={(items) => set({ items })}
          onAmountChange={(amount) => set({ amount })}
          onFillWithSvc={fillWithSvc}
          onPendingChange={setPendingName}
          rates={rates}
        />
      </Screen>
    )
  }

  const people = split.participants.length
  const peopleText = `${people} ${people === 1 ? 'person' : 'people'}`
  const phrase = splitPhrase(form, split)
  return (
    <Screen>
      <header>
        <h1 className="font-display text-h2">{title}</h1>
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
            className="hover-fill pressable inline-flex min-h-11 items-center gap-1 rounded-full bg-text/8 px-3 font-display text-callout"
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
        </div>
        {fillFrom !== null && (
          <p className="mb-1 flex flex-wrap items-center justify-center gap-x-2 text-center text-footnote text-subtitle">
            <span>Incl. {ratesLabel(rates, taxWord(form.currency))} on {formatMoney(fillFrom.base, form.currency)}</span>
            <button type="button" onClick={undoFill} className="min-h-6 font-semibold text-link">
              Undo
            </button>
          </p>
        )}
        <button
          type="button"
          onClick={() => setSheet('calc')}
          className="hover-fill pressable inline-flex min-h-9 items-center gap-1.5 rounded-full bg-brand-tint px-3 text-footnote font-semibold text-brand-text"
        >
          <CalculatorIcon size={18} aria-hidden />
          Calculator, service charge & {taxWord(form.currency)}
        </button>
      </div>

      <Card>
        <div className="flex items-center gap-3 px-4 py-3">
          <button type="button" onClick={() => setSheet('category')} aria-label="Change category" className="hover-fill pressable rounded-[13px]">
            <CategoryIcon category={category} />
          </button>
          <label className="min-w-0 flex-1">
            <span className="block text-footnote text-subtitle">What was it for?</span>
            <input
              value={form.description}
              maxLength={1000}
              placeholder="Chicken rice & kopi"
              onChange={(e) => set({ description: e.target.value })}
              className="w-full bg-transparent text-body outline-none placeholder:text-hint"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={() => setSheet('category')}
          className="hover-row flex min-h-13 w-full items-center gap-2 border-t border-separator px-4 py-1 text-left text-body"
        >
          <span className="text-subtitle">Category</span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-end gap-x-2">
            {suggested && <span className="text-footnote text-subtitle">Suggested</span>}
            <span className={category ? '' : 'font-semibold text-brand-text'}>{category ? CATEGORY_LABELS[category] : 'Choose'}</span>
          </span>
          <AltArrowRightIcon size={16} aria-hidden className="shrink-0 text-subtitle" />
        </button>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-separator py-1.5 pr-2 pl-4">
          <span aria-hidden className="text-body text-subtitle">Date</span>
          <DatePills value={form.expenseDate} onChange={(expenseDate) => set({ expenseDate })} />
        </div>
      </Card>

      {/* Plain words are for the eye; each button's own name carries them for a screen reader. */}
      <Card className="mt-3 px-4 py-2">
        <p className="text-body leading-9">
          <span aria-hidden>Paid by </span>
          {/* the comma stays with the name; a long name gives way to it */}
          <span className="whitespace-nowrap">
            <button type="button" className={`${PART} max-w-[calc(100%-0.5em)]`} onClick={() => setSheet('payer')} aria-label={`Paid by ${nameOf(form.payerId)}, change`}>
              <span className="truncate">{cap(nameOf(form.payerId))}</span>
            </button>
            <span aria-hidden>,</span>
          </span>
          <span aria-hidden> split </span>
          <button type="button" className={PART} onClick={openSplit} aria-label={`Split ${SPLIT_WORD[form.splitType]}, change`}>
            {SPLIT_WORD[form.splitType]}
          </button>
          <span aria-hidden> between </span>
          <button type="button" className={PART} onClick={openSplit} aria-label={`Between ${peopleText}`}>
            {peopleText}
          </button>
        </p>
        {phrase && <p className={`pb-1 text-footnote tabular-nums ${split.issue ? 'text-owe' : 'text-subtitle'}`}>{phrase}</p>}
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
        beforeSvc={fillFrom?.base}
        onUse={(amount) => {
          if (amount !== form.amount) set({ amount }) // the same total keeps its Undo
          setSheet(null)
        }}
        rates={rates}
        onUseSvc={applySvcTax}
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
      <Sheet open={sheet === 'category'} onOpenChange={closeSheet} title="Category">
        <div className="grid grid-cols-3 gap-1.5 min-[360px]:gap-2">
          {CATEGORY_ORDER.map((c) => (
            <button
              key={c}
              type="button"
              aria-current={c === category ? 'true' : undefined}
              onClick={() => {
                set({ category: c })
                setSheet(null)
              }}
              className={`hover-fill pressable flex h-19 flex-col items-center justify-center gap-1.5 rounded-2xl text-caption max-[359px]:text-[11px]/4 min-[360px]:text-footnote min-[360px]:font-medium ${
                c === category ? 'bg-brand-tint inset-ring-2 inset-ring-brand-text' : 'bg-section'
              }`}
            >
              <CategoryIcon category={c} size="sm" />
              {CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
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
