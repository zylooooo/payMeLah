import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useLocation, useParams, useSearch } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { InlineAlert } from '../../components/InlineAlert'
import { LoadingView } from '../../components/LoadingView'
import { LockedFieldset } from '../../components/LockedFieldset'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Segmented } from '../../components/Segmented'
import {
  type Balances,
  type Candidate,
  type Direction,
  type Payment,
  amountHint,
  relevantDebt,
  settleCandidates,
  settleFooter,
} from '../../lib/balances'
import { amountSize, formatMoney, parseAmountInput } from '../../lib/money'
import { isNotFound, loadError } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'
import { haptic, useBackButton, useMainButton, useSecondaryButton } from '../../lib/telegram'
import { useGuardedRun } from '../../lib/useGuardedRun'
import { useBalances } from '../balances/queries'
import { useMe } from '../home/queries'
import { PaymentRecorded } from './PaymentRecorded'
import { useRecordPayment, useUndoPayment } from './queries'

export function SettleScreen() {
  const groupId = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(groupId) && groupId > 0
  const search = new URLSearchParams(useSearch())
  const prefillTo = Number(search.get('to')) || null
  const prefillFrom = Number(search.get('from')) || null
  const [, navigate] = useLocation()
  // null = not chosen yet: open on whichever side has a debt (see below)
  const [chosen, setDirection] = useState<Direction | null>(prefillFrom ? 'received' : prefillTo ? 'paid' : null)
  const [picked, setPicked] = useState<number | null>(prefillTo ?? prefillFrom)
  const [amountText, setAmountText] = useState<string | null>(null) // null = prefill from the debt
  const [recorded, setRecorded] = useState<Payment | null>(null)
  // The last balances fetched since this payment, kept while a later refetch runs.
  const [since, setSince] = useState<Balances | null>(null)
  const run = useGuardedRun()
  const hintId = useId()
  const asked = search.get('view')
  const view = asked === 'all' ? false : asked === 'simplified' ? true : null // null = the server's default
  const q = useBalances(groupId, view, valid)
  const qc = useQueryClient()
  const me = useMe()
  const record = useRecordPayment(groupId)
  const undo = useUndoPayment()

  const meId = me.data?.id
  const debts = q.data?.debts ?? []
  const direction: Direction =
    chosen ??
    (!debts.some((d) => d.from_user.id === meId) && debts.some((d) => d.to_user.id === meId) ? 'received' : 'paid')
  const candidates = q.data && meId ? settleCandidates(q.data, meId, direction) : []
  const person =
    candidates.find((c) => c.user.id === picked) ??
    candidates.find((c) => relevantDebt(c, direction) !== null) ??
    null
  const raw = amountText ?? (person ? (relevantDebt(person, direction) ?? '') : '')
  const currency = q.data?.currency ?? 'SGD'
  const amount = parseAmountInput(raw, currency)

  const submit = () => {
    if (!person || !amount || !meId) return
    setSince(null)
    setPicked(person.user.id) // freeze the form so Undo brings back the same values
    setAmountText(amount)
    setDirection(direction) // else Undo re-derives it from the now-settled balances and can flip it
    const [from, to] = direction === 'paid' ? [meId, person.user.id] : [person.user.id, meId]
    void run(() => record.mutateAsync({ from_user_id: from, to_user_id: to, amount, currency }, { onSuccess: setRecorded }))
  }

  // While recording, Back stays: leaving would lose the result, and a second try could record it twice.
  useBackButton(
    valid && !recorded ? `/groups/${groupId}/balances` : valid ? null : '/',
    record.isPending ? async () => false : undefined,
  )
  useMainButton(
    recorded
      ? { text: `Back to ${recorded.group_name}`, onClick: () => navigate(`/groups/${groupId}`) }
      : q.data && me.data
        ? {
            text: amount ? `Record ${formatMoney(amount, currency)} payment` : 'Record payment',
            onClick: submit,
            enabled: Boolean(person && amount),
            // While balances refetch, the prefilled debt may already be settled. Only this button waits:
            // a failed or offline refetch frees it, as an endless lock would be a trap.
            loading: record.isPending || q.isFetching,
          }
        : null,
  )
  useSecondaryButton(
    recorded
      ? {
          text: 'Undo',
          loading: undo.isPending,
          onClick: () => undo.mutate({ id: recorded.id, groupId }, { onSuccess: () => setRecorded(null) }),
        }
      : null,
  )

  if (!valid || isNotFound(q.error)) return <NotFoundView subject="group" />
  const error = loadError(q, me)
  if (error) {
    return (
      <QueryErrorView
        error={error}
        subject="this group"
        onRetry={() => {
          void q.refetch()
          void me.refetch()
        }}
      />
    )
  }
  if (!q.data || !me.data) return <LoadingView />
  if (recorded) {
    // Still invalidated = not refetched since the payment: those balances would claim it is still owed.
    const fresh = qc.getQueryState(qk.balances(groupId, view))?.isInvalidated ? null : q.data
    if (fresh && fresh !== since) setSince(fresh)
    return <PaymentRecorded payment={recorded} after={fresh ?? since} meId={me.data.id} error={undo.error?.message} />
  }

  const hint = amountHint(person, direction, raw, currency)
  const pick = (c: Candidate) => {
    haptic.selection()
    setPicked(c.user.id)
    setAmountText(null)
    record.reset()
  }
  const you = { name: me.data.display_name, label: 'You', id: me.data.id }
  const themName = person?.user.display_name ?? '?'
  const them = { name: themName, label: themName, id: person?.user.id ?? 0 }
  const [payer, payee] = direction === 'paid' ? [you, them] : [them, you]
  const status = record.isPending
    ? ''
    : q.isFetching
      ? 'Checking the latest balances…'
      : q.isRefetchError
        ? 'We couldn’t refresh balances, so this may be out of date.'
        : ''
  return (
    <Screen>
      <h1 className="mb-3 px-1 font-display text-h2">Settle up</h1>
      {/* Changing anything mid-send resets the mutation and drops its result. */}
      <LockedFieldset locked={record.isPending}>
      <div className="flex flex-col gap-4">
        <Segmented
          label="Who paid"
          value={direction}
          onChange={(d) => {
            haptic.selection()
            setDirection(d)
            setPicked(null)
            setAmountText(null)
            record.reset()
          }}
          options={[
            { value: 'paid', label: 'I paid' },
            { value: 'received', label: 'I got paid' },
          ]}
        />

        <Card>
          <div className="flex items-start justify-center gap-4 px-4 py-6 max-[359px]:gap-2">
            <Party {...payer} />
            <svg aria-hidden viewBox="0 0 80 32" fill="none" className="mt-3 h-8 w-20 shrink-0 text-doodle max-[359px]:w-12">
              <path
                d="M6 16h66m-10-9 10 9-10 9"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <Party {...payee} />
          </div>
        </Card>

        {/* min-w-0: a fieldset otherwise grows to its longest name */}
        <fieldset className="min-w-0">
          <legend className="contents">
            <SectionHeader>{direction === 'paid' ? 'Paying' : 'Paid by'}</SectionHeader>
          </legend>
          {candidates.length === 0 ? (
            <p className="px-1 text-callout text-subtitle">No one else is in this group yet.</p>
          ) : (
            <Card>
              <ul className="divide-y divide-separator">
                {candidates.map((c) => {
                  const checked = c.user.id === person?.user.id
                  const [status, tone] = c.youOwe
                    ? [`you owe ${formatMoney(c.youOwe, currency)}`, 'text-owe']
                    : c.owesYou
                      ? [`owes you ${formatMoney(c.owesYou, currency)}`, 'text-owed']
                      : ['settled with you', 'text-hint']
                  return (
                    <li key={c.user.id}>
                      <label className="hover-row flex cursor-pointer items-center gap-3 px-4 py-3">
                        <input type="radio" name="person" className="peer sr-only" checked={checked} onChange={() => pick(c)} />
                        <span
                          aria-hidden
                          className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-hint text-on-brand peer-checked:border-brand peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
                        >
                          {checked && '✓'}
                        </span>
                        <Avatar name={c.user.display_name} id={c.user.id} round />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body font-medium">{c.user.display_name}</span>
                          <span className={`block text-footnote ${tone}`}>{status}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}
        </fieldset>

        <section>
          <SectionHeader>Amount</SectionHeader>
          <Card>
            <div className="flex flex-col items-center gap-3 p-5">
              <div className="w-full">
              <div className="flex w-full items-center gap-3">
                <span className="rounded-full bg-sunken px-3 py-1.5 text-callout">{currency}</span>
                <input
                  aria-label="Amount"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={raw}
                  onChange={(e) => {
                    setAmountText(e.target.value)
                    record.reset()
                  }}
                  aria-describedby={hint ? hintId : undefined}
                  aria-invalid={(raw.trim() !== '' && !amount) || undefined}
                  className={`min-w-0 flex-1 bg-transparent font-display leading-[48px] font-bold tabular-nums outline-none ${amountSize(raw)}`}
                />
              </div>
              {/* always mounted so aria-live announces; empty = no height */}
              <p id={hintId} aria-live="polite" className={hint ? 'mt-3 text-center text-footnote text-subtitle' : undefined}>
                {hint}
              </p>
              </div>
              {record.error && <InlineAlert>{record.error.message}</InlineAlert>}
            </div>
          </Card>
        </section>

        {person && <p className="px-1 text-footnote text-hint">{settleFooter(person.user.display_name, direction)}</p>}
      </div>
      {/* Last, so nothing above moves; always mounted so it is announced. text-text: it must pass 4.5:1. */}
      <p role="status" className={status ? 'mt-2 px-1 text-footnote' : undefined}>
        {status}
      </p>
      </LockedFieldset>
    </Screen>
  )
}

function Party({ name, label, id }: { name: string; label: string; id: number }) {
  return (
    <span className="flex min-w-14 flex-col items-center gap-2">
      <Avatar name={name} id={id} size="lg" round />
      <span className="max-w-full text-center text-callout wrap-anywhere">{label}</span>
    </span>
  )
}
