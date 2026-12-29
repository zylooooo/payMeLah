import { TrashBinMinimalisticIcon, UndoLeftIcon } from '@solar-icons/react/linear'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { InlineAlert } from '../../components/InlineAlert'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { TransferGraphic } from '../../components/TransferGraphic'
import { type Person, paymentTitle } from '../../lib/balances'
import { formatMoney } from '../../lib/money'
import { isNotFound, loadError } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'
import { confirmPopup, haptic, useBackButton } from '../../lib/telegram'
import { timeAgo } from '../../lib/time'
import { useMe } from '../home/queries'
import { usePayment, useUndoPayment } from './queries'

export function PaymentDetailScreen() {
  const id = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(id) && id > 0
  const [, navigate] = useLocation()
  const qc = useQueryClient()
  const q = usePayment(id, valid)
  const me = useMe()
  const undo = useUndoPayment()
  useBackButton(q.data ? `/groups/${q.data.group_id}` : '/')

  if (!valid || isNotFound(q.error)) return <NotFoundView subject="payment" />
  const error = loadError(q, me)
  if (error) {
    return (
      <QueryErrorView
        error={error}
        subject="this payment"
        onRetry={() => {
          void q.refetch()
          void me.refetch()
        }}
      />
    )
  }
  if (!q.data || !me.data) return <LoadingView />

  const p = q.data
  const meId = me.data.id
  const money = formatMoney(p.amount, p.currency)
  const remove = async () => {
    const ok = await confirmPopup({
      title: 'Delete this payment?',
      message: `The ${money} debt comes back for both of you.`,
      confirm: 'Delete',
      destructive: true,
    })
    if (!ok) return
    undo.mutate(
      { id: p.id, groupId: p.group_id },
      {
        onSuccess: () => {
          haptic.notify('success')
          navigate(`/groups/${p.group_id}`, { replace: true })
          qc.removeQueries({ queryKey: qk.payment(p.id) })
        },
      },
    )
  }
  const who = (u: Person) => (u.id === meId ? 'You' : u.display_name)

  return (
    <Screen>
      <div className="flex flex-col gap-4">
        <Card>
          <div className="flex flex-col items-center gap-1 px-4 py-6 text-center max-[359px]:px-3">
            <div className="mb-4">
              <TransferGraphic from={p.from_user} to={p.to_user} meId={meId} />
            </div>
            <h1 className="max-w-full font-display text-h2 wrap-anywhere">{paymentTitle(p, meId)}</h1>
            <p data-testid="payment-amount" className="font-display text-amount-l tabular-nums">
              {money}
            </p>
            <p className="mt-1 text-footnote text-subtitle">Recorded {timeAgo(p.created_at)}</p>
          </div>
        </Card>

        <Card>
          <ul className="divide-y divide-separator">
            {(
              [
                ['From', p.from_user, 'payment-from'],
                ['To', p.to_user, 'payment-to'],
              ] as const
            ).map(([label, u, testId]) => (
              <li key={label} data-testid={testId} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={u.display_name} id={u.id} round />
                <span className="min-w-0 wrap-anywhere">
                  <span className="block text-body font-medium">{label}</span>
                  <span className="block text-footnote text-subtitle">{who(u)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>

        {p.can_delete && (
          <>
            <p className="flex items-center gap-2.5 rounded-[14px] bg-sunken px-3.5 py-3 text-callout font-normal text-subtitle">
              <UndoLeftIcon size={20} aria-hidden className="shrink-0" />
              Recorded by mistake? Deleting it puts the {money} debt back.
            </p>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={undo.isPending}
              aria-busy={undo.isPending}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-danger-tint font-display text-button text-destructive disabled:opacity-50"
            >
              <TrashBinMinimalisticIcon size={20} aria-hidden />
              Delete payment
            </button>
            {undo.error && (
              <InlineAlert>{undo.error.message}</InlineAlert>
            )}
          </>
        )}
      </div>
    </Screen>
  )
}
