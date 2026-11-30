import { useState } from 'react'
import { BellIcon, InfoCircleIcon } from '@solar-icons/react/linear'
import { HandMoneyIcon } from '@solar-icons/react/bold-duotone'
import { Link, useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Segmented } from '../../components/Segmented'
import { ApiError } from '../../lib/api'
import { type Balances, type Debt, bannerText, netBars, nudgedLabel, signedMoney, simplifyHint, splitDebts } from '../../lib/balances'
import { centsOf, formatMoney, moneyTone } from '../../lib/money'
import { isNotFound } from '../../lib/notFound'
import { haptic, useBackButton, useMainButton } from '../../lib/telegram'
import { useMe } from '../home/queries'
import { useBalances, useNudge } from './queries'

export function BalancesScreen() {
  const groupId = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(groupId) && groupId > 0
  const [, navigate] = useLocation()
  const [view, setView] = useState<boolean | null>(null) // null = the group's default view
  const q = useBalances(groupId, view, valid)
  const me = useMe()
  useBackButton(valid ? `/groups/${groupId}` : '/')
  const settled = q.data?.debts.length === 0
  useMainButton(
    q.data && me.data && !settled
      ? { text: 'Record a payment', onClick: () => navigate(`/groups/${groupId}/settle`) }
      : null,
  )

  if (!valid || isNotFound(q.error)) return <NotFoundView subject="group" />
  const error = q.error ?? me.error
  if (error) {
    return (
      <QueryErrorView
        error={error}
        subject="balances"
        onRetry={() => {
          void q.refetch()
          void me.refetch()
        }}
      />
    )
  }
  if (!q.data || !me.data) return <LoadingView />
  const b = q.data
  return (
    <Screen>
      <div className="flex flex-col gap-4">
        <Segmented
          label="Debt view"
          value={b.simplified ? 'simplified' : 'all'}
          onChange={(v) => {
            haptic.selection()
            setView(v === 'simplified')
          }}
          options={[
            { value: 'simplified', label: 'Simplified' },
            { value: 'all', label: 'All debts' },
          ]}
        />
        {settled ? <AllSettled groupName={b.group_name} /> : <Debts b={b} meId={me.data.id} />}
      </div>
    </Screen>
  )
}

function AllSettled({ groupName }: { groupName: string }) {
  return (
    <div className="flex flex-col items-center pt-10 text-center">
      <img src="/emoji/party_popper.png" alt="" width={160} height={160} className="size-40" />
      <h1 className="mt-4 font-display text-h1">Steady lah, all square!</h1>
      <p className="mt-2 text-body text-subtitle">
        Nobody owes anybody in {groupName}. Go makan again, then add it here.
      </p>
      <span className="mt-4 rounded-full bg-sunken px-3 py-1 text-callout text-subtitle">All settled</span>
    </div>
  )
}

const ACTION =
  'hover-fill pressable flex h-9 shrink-0 items-center gap-2 rounded-[10px] bg-brand-tint px-3.5 font-display text-amount-s text-brand-text'

const NET_TEXT = { owed: 'text-owed', owe: 'text-owe', settled: 'text-hint' } as const

const isTooSoon = (e: unknown) => e instanceof ApiError && e.status === 429

/** One "owes you" row. Owns its own nudge mutation, so rows never share pending or error state. */
function NudgeRow({ d, b }: { d: Debt; b: Balances }) {
  const name = d.from_user.display_name
  const uid = d.from_user.id
  const nudge = useNudge(b.group_id, b.simplified)
  const error = isTooSoon(nudge.error) ? null : nudge.error?.message
  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        <Avatar name={name} id={uid} round />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium">{name}</p>
          <p className="text-footnote text-owed">owes you</p>
        </div>
        <span className="font-display text-amount-m tabular-nums text-owed">{formatMoney(d.amount, b.currency)}</span>
        {d.nudge_retry_after_seconds ? (
          <span className="px-3.5 text-center font-display text-amount-s text-brand-text max-[419px]:px-0 max-[379px]:max-w-16">
            {nudgedLabel(d.nudge_retry_after_seconds)}
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Nudge ${name}`}
            disabled={nudge.isPending}
            onClick={() =>
              nudge.mutate(uid, {
                onSuccess: () => haptic.notify('success'),
                // 429: the refetch shows "Nudged · Nh" instead, so no message.
                onError: (e) => !isTooSoon(e) && haptic.notify('error'),
              })
            }
            className={`${ACTION} disabled:opacity-55`}
          >
            <BellIcon aria-hidden className="size-[18px]" /> <span className="max-[379px]:hidden">Nudge</span>
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 pl-[52px] text-footnote text-owe">
          {error}
        </p>
      )}
    </li>
  )
}

function Debts({ b, meId }: { b: Balances; meId: number }) {
  const { toMe, fromMe, others, toMeTotal, fromMeTotal } = splitDebts(b, meId)

  return (
    <>
      <p
        role="note"
        className={`flex items-center gap-2.5 rounded-[14px] px-3.5 py-3 text-callout font-normal ${
          b.simplified ? 'bg-brand-tint text-brand-text' : 'bg-sunken text-subtitle'
        }`}
      >
        <InfoCircleIcon aria-hidden className="size-5 shrink-0" />
        {bannerText(b)}
      </p>

      {b.conversion_warnings.length > 0 && (
        <p className="px-1 text-footnote text-subtitle">
          Couldn’t get rates for {b.conversion_warnings.join(', ')}. Those amounts may be off.
        </p>
      )}

      {toMe.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between px-1">
            <SectionHeader>You get back</SectionHeader>
            <span data-testid="to-me-total" className="text-callout text-brand-text">
              {formatMoney(toMeTotal, b.currency)}
            </span>
          </div>
          <Card>
            <ul className="divide-y divide-separator">
              {/* key includes the view, so row errors reset when the view toggles */}
              {toMe.map((d) => (
                <NudgeRow key={`${b.simplified}-${d.from_user.id}`} d={d} b={b} />
              ))}
            </ul>
          </Card>
        </section>
      )}

      {fromMe.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between px-1">
            <SectionHeader>You owe</SectionHeader>
            <span className="text-callout text-brand-text">{formatMoney(fromMeTotal, b.currency)}</span>
          </div>
          <Card>
            <ul className="divide-y divide-separator">
              {fromMe.map((d) => {
                const name = d.to_user.display_name
                return (
                  <li key={d.to_user.id} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={name} id={d.to_user.id} round />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body font-medium">{name}</p>
                      <p className="text-footnote text-owe">you owe</p>
                    </div>
                    <span className="font-display text-amount-m tabular-nums text-owe">
                      {formatMoney(d.amount, b.currency)}
                    </span>
                    <Link
                      href={`/groups/${b.group_id}/settle?to=${d.to_user.id}${b.simplified ? '' : '&view=all'}`}
                      aria-label={`Settle up with ${name}`}
                      className={ACTION}
                    >
                      <HandMoneyIcon aria-hidden className="size-[18px]" /> <span className="max-[379px]:hidden">Settle up</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </Card>
        </section>
      )}

      {others.length > 0 && (
        <section>
          <SectionHeader>Between others</SectionHeader>
          <Card>
            <ul className="divide-y divide-separator">
              {others.map((d) => (
                <li key={`${d.from_user.id}-${d.to_user.id}`} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={d.from_user.display_name} id={d.from_user.id} round />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-medium">
                      {d.from_user.display_name} → {d.to_user.display_name}
                    </p>
                    <p className="text-footnote text-subtitle">
                      {d.from_user.display_name} owes {d.to_user.display_name}
                    </p>
                  </div>
                  <span className="font-display text-amount-m tabular-nums text-subtitle">
                    {formatMoney(d.amount, b.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {!b.simplified && b.simplified_count < b.debts.length && (
        <p className="px-1 text-footnote text-subtitle">{simplifyHint(b.simplified_count)}</p>
      )}

      {b.simplified && (
        <section>
          <SectionHeader>Everyone’s net</SectionHeader>
          <Card>
            <ul className="flex flex-col gap-3 p-4">
              {netBars(b, meId).map((r) => {
                const c = centsOf(r.amount)
                const tone = NET_TEXT[moneyTone(r.amount)]
                return (
                  <li key={r.id} className="flex items-center gap-2.5">
                    <span className="w-[52px] shrink-0 truncate text-callout">{r.label}</span>
                    <span aria-hidden className="relative h-3.5 w-[170px] min-w-10">
                      <span className="absolute top-0 left-1/2 h-full w-px bg-hint/50" />
                      <span
                        className={`absolute top-0.5 h-2.5 animate-grow-x rounded-[5px] ${c >= 0 ? 'left-1/2 origin-left bg-owed' : 'right-1/2 origin-right bg-owe'}`}
                        style={{ width: `${r.share * 50}%` }}
                      />
                    </span>
                    <span className={`flex-1 text-right font-display text-amount-s tabular-nums ${tone}`}>
                      {signedMoney(r.amount, b.currency)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Card>
        </section>
      )}
    </>
  )
}
