import { useState } from 'react'
import { GlobalIcon, LockKeyholeMinimalisticIcon, PenIcon, TrashBinMinimalisticIcon } from '@solar-icons/react/linear'
import { Link, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CategoryIcon } from '../../components/CategoryIcon'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import type { Schemas } from '../../lib/api'
import { TONE_CLASS, conversionLine, convertedAmount, metaLine, participantLine, permissionNote, splitHeading } from '../../lib/expenseView'
import { formatMoney } from '../../lib/money'
import { isNotFound, loadError } from '../../lib/notFound'
import { useBackButton } from '../../lib/telegram'
import { useMe } from '../home/queries'
import { DeleteExpenseDialog } from './DeleteExpenseDialog'
import { useExpense } from './queries'

type Detail = Schemas['ExpenseDetail']

export function ExpenseDetail() {
  const { id } = useParams<{ id: string }>()
  const expenseId = Number(id)
  const valid = Number.isSafeInteger(expenseId) && expenseId > 0
  const expense = useExpense(expenseId, valid)
  const me = useMe()
  useBackButton(expense.data ? `/groups/${expense.data.group_id}` : '/')

  if (!valid || isNotFound(expense.error)) return <NotFoundView subject="expense" />
  const error = loadError(expense, me)
  if (error) {
    return (
      <QueryErrorView
        error={error}
        subject="this expense"
        onRetry={() => {
          void expense.refetch()
          void me.refetch()
        }}
      />
    )
  }
  if (!expense.data || !me.data) return <LoadingView />
  return <ExpenseDetailView e={expense.data} meId={me.data.id} />
}

const ACTION = 'hover-fill pressable flex h-11 flex-1 items-center justify-center gap-2 rounded-xl font-display text-amount-s'

function ExpenseDetailView({ e, meId }: { e: Detail; meId: number }) {
  const [confirming, setConfirming] = useState(false)
  const now = new Date()
  const note = permissionNote(e)
  const fx = conversionLine(e)
  const payerId = e.payer?.id ?? null
  const people = [...e.participants].sort((a, b) => Number(b.user.id === meId) - Number(a.user.id === meId))

  return (
    <Screen>
      <Card>
        <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
          <CategoryIcon category={e.category} size="lg" />
          <h1 className="mt-2 max-w-full font-display text-h2 break-words">{e.description || 'Untitled expense'}</h1>
          <p className="font-display text-amount-l tabular-nums">{formatMoney(e.amount, e.currency)}</p>
          {fx && (
            <p className="flex items-center gap-1 rounded-full bg-brand-tint px-3 py-1 text-caption text-brand-text">
              <GlobalIcon size={14} aria-hidden />
              {fx}
            </p>
          )}
          <p className="text-footnote text-subtitle">{metaLine(e, meId, now)}</p>
        </div>
      </Card>

      {(e.can_edit || e.can_delete) && (
        <div className="mt-4 flex gap-2">
          {e.can_edit && (
            <Link href={`/expenses/${e.id}/edit`} className={`${ACTION} bg-brand-tint text-brand-text`}>
              <PenIcon size={20} aria-hidden />
              Edit
            </Link>
          )}
          {e.can_delete && (
            <button type="button" onClick={() => setConfirming(true)} className={`${ACTION} bg-danger-tint text-destructive`}>
              <TrashBinMinimalisticIcon size={20} aria-hidden />
              Delete
            </button>
          )}
        </div>
      )}

      {note && (
        <p className="mt-4 flex items-start gap-2 rounded-2xl bg-sunken px-4 py-3 text-callout text-subtitle">
          <LockKeyholeMinimalisticIcon size={20} aria-hidden className="mt-0.5 shrink-0" />
          {note}
        </p>
      )}

      <section className="mt-6 flex flex-col gap-2">
        <SectionHeader>Paid by</SectionHeader>
        <Card>
          <PersonRow
            user={e.payer}
            name={e.payer ? (e.payer.id === meId ? 'You' : e.payer.display_name) : 'Someone'}
            label="paid the full bill"
            amount={formatMoney(e.amount, e.currency)}
            converted={convertedAmount(e, e.amount)}
            toneClass="text-text"
          />
        </Card>
      </section>

      <section className="mt-6 flex flex-col gap-2">
        <SectionHeader>{splitHeading(e.split_type, e.participants.length)}</SectionHeader>
        <Card className="divide-y divide-separator">
          {people.map((p) => {
            const line = participantLine(p, payerId, meId)
            return (
              <PersonRow
                key={p.user.id}
                user={p.user}
                name={line.name}
                label={line.label}
                amount={formatMoney(p.share, e.currency)}
                converted={convertedAmount(e, p.share)}
                toneClass={TONE_CLASS[line.tone]}
              />
            )
          })}
        </Card>
      </section>

      {e.can_delete && <DeleteExpenseDialog open={confirming} onOpenChange={setConfirming} expense={e} />}
    </Screen>
  )
}

type PersonRowProps = { user: Schemas['UserRef'] | null; name: string; label: string; amount: string; converted: string | null; toneClass: string }

function PersonRow({ user, name, label, amount, converted, toneClass }: PersonRowProps) {
  return (
    <div data-testid="person-row" className="flex items-center gap-3 px-4 py-3">
      <Avatar name={user?.display_name ?? name} id={user?.id ?? 0} round />
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-medium">{name}</p>
        <p className="text-footnote text-subtitle">{label}</p>
      </div>
      <div className="text-right">
        <p className={`font-display text-amount-s tabular-nums ${toneClass}`}>{amount}</p>
        {converted && <p className="text-caption text-subtitle tabular-nums">{converted}</p>}
      </div>
    </div>
  )
}
