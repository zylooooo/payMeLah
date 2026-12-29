import { useState } from 'react'
import { AltArrowDownIcon, BellIcon, InfoCircleIcon } from '@solar-icons/react/linear'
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
import { type Balances, type Debt, bannerText, countLabel, nudgedLabel, simplifyHint, splitDebts } from '../../lib/balances'
import { formatMoney } from '../../lib/money'
import { rise } from '../../lib/motion'
import { isNotFound, loadError } from '../../lib/notFound'
import { haptic, useBackButton, useMainButton } from '../../lib/telegram'
import { useMe } from '../home/queries'
import { CategoryDonut } from './CategoryDonut'
import { NetCard } from './NetCard'
import { PairBreakdown, PairPanel } from './PairBreakdown'
import { useBalances, useNudge, usePairBreakdown } from './queries'

export function BalancesScreen() {
  const groupId = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(groupId) && groupId > 0
  const [, navigate] = useLocation()
  const [view, setView] = useState<boolean | null>(null) // null = the group's default view
  const q = useBalances(groupId, view, valid)
  const me = useMe()
  useBackButton(valid ? `/groups/${groupId}` : '/')
  const settled = q.data?.debts.length === 0
  // Entrance motion plays once per mount: switching view turns it off for rows mounted afterwards.
  const [animate, setAnimate] = useState(true)
  useMainButton(
    q.data && me.data && !settled
      ? { text: 'Record a payment', onClick: () => navigate(`/groups/${groupId}/settle`) }
      : null,
  )

  if (!valid || isNotFound(q.error)) return <NotFoundView subject="group" />
  const error = loadError(q, me)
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
            setAnimate(false)
            setView(v === 'simplified')
          }}
          options={[
            { value: 'simplified', label: 'Simplified' },
            { value: 'all', label: 'All debts' },
          ]}
        />
        {settled ? <AllSettled groupName={b.group_name} /> : <Debts b={b} meId={me.data.id} animate={animate} />}
        <CategoryDonut b={b} animate={animate} />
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

const isTooSoon = (e: unknown) => e instanceof ApiError && e.status === 429

/**
 * Avatar, then the name with its amount under it, then the row's action. The action drops to a second line only when
 * the amount can't fit beside it. In the All debts view a "See bills" button ("See N bills" once they have loaded)
 * opens the bills behind the debt; a simplified debt has no single set of bills.
 */
function Person({ b, user, label, tone, amount, panelId, open, onToggle, children }: {
  b: Balances; user: { id: number; display_name: string }; label: string; tone: 'owed' | 'owe'; amount: string
  panelId: string; open: boolean; onToggle: () => void; children: React.ReactNode
}) {
  const expandable = !b.simplified
  // A closed row's query is inactive, so after an invalidation its data is stale: drop the count rather than show an old one.
  const pair = usePairBreakdown(b.group_id, user.id, false)
  const count = pair.data && !pair.isStale ? countLabel(pair.data.items) : null
  const cls = tone === 'owed' ? 'text-owed' : 'text-owe'
  const see = count ? `See ${count}` : 'See bills'
  return (
    <div className="flex items-center gap-3">
      <Avatar name={user.display_name} id={user.id} round />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        {/* min-w-min: the unbroken amount sets the narrowest this column gets; the name wraps inside it. */}
        <div className="min-w-min flex-1">
          <span className="block text-body font-medium wrap-anywhere">{user.display_name}</span>
          <span className="sr-only">, {label} </span>
          <span className={`block whitespace-nowrap font-display text-amount-m tabular-nums ${cls}`}>
            {formatMoney(amount, b.currency)}
          </span>
          {expandable && (
            <button
              type="button"
              aria-label={`${see} with ${user.display_name}`}
              aria-expanded={open}
              aria-controls={panelId}
              onClick={onToggle}
              className={`hover-row flex min-h-6 items-center gap-1 text-left text-footnote ${cls}`}
            >
              {see}
              <AltArrowDownIcon
                size={14}
                aria-hidden
                className={`shrink-0 transition-transform duration-[260ms] ease-[var(--ease-out-expo)] ${open ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

/** Open state for one All debts row. The panel mounts on first open and stays, so closing can animate. */
function usePair(b: Balances, userId: number) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const panelId = `pair-${b.group_id}-${userId}`
  return {
    open, panelId,
    toggle: () => { setSeen(true); setOpen((o) => !o) },
    panel: !b.simplified && seen && (
      <PairPanel id={panelId} open={open}>
        <PairBreakdown groupId={b.group_id} userId={userId} open={open} />
      </PairPanel>
    ),
  }
}

/** One "owes you" row. Owns its own nudge mutation, so rows never share pending or error state. */
function NudgeRow({ d, b, motion }: { d: Debt; b: Balances; motion: ReturnType<typeof rise> }) {
  const name = d.from_user.display_name
  const uid = d.from_user.id
  const nudge = useNudge(b.group_id, b.simplified)
  const error = isTooSoon(nudge.error) ? null : nudge.error?.message
  const pair = usePair(b, uid)
  return (
    <li className={`px-4 py-3 ${motion.className ?? ''}`} style={motion.style}>
      <Person b={b} user={d.from_user} label="owes you" tone="owed" amount={d.amount} panelId={pair.panelId} open={pair.open} onToggle={pair.toggle}>
        {d.nudge_retry_after_seconds ? (
          <span className="shrink-0 whitespace-nowrap font-display text-amount-s text-brand-text">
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
            <BellIcon aria-hidden className="size-[18px] max-[379px]:hidden" /> Nudge
          </button>
        )}
      </Person>
      {pair.panel}
      {error && (
        <p role="alert" className="mt-1 pl-[52px] text-footnote text-owe">
          {error}
        </p>
      )}
    </li>
  )
}

/** One "you owe" row with its Settle up link. */
function OweRow({ d, b, motion }: { d: Debt; b: Balances; motion: ReturnType<typeof rise> }) {
  const pair = usePair(b, d.to_user.id)
  return (
    <li className={`px-4 py-3 ${motion.className ?? ''}`} style={motion.style}>
      <Person b={b} user={d.to_user} label="you owe" tone="owe" amount={d.amount} panelId={pair.panelId} open={pair.open} onToggle={pair.toggle}>
        <Link
          href={`/groups/${b.group_id}/settle?to=${d.to_user.id}${b.simplified ? '' : '&view=all'}`}
          aria-label={`Settle up with ${d.to_user.display_name}`}
          className={ACTION}
        >
          <HandMoneyIcon aria-hidden className="size-[18px] max-[379px]:hidden" /> Settle up
        </Link>
      </Person>
      {pair.panel}
    </li>
  )
}

function Debts({ b, meId, animate }: { b: Balances; meId: number; animate: boolean }) {
  const { toMe, fromMe, others, toMeTotal, fromMeTotal } = splitDebts(b, meId)
  // Debt rows rise in one after another, continuing across the three lists.
  let n = 0
  const next = () => rise(animate, 260 + 50 * n++)

  return (
    <>
      <NetCard b={b} animate={animate} />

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
                <NudgeRow key={`${b.simplified}-${d.from_user.id}`} d={d} b={b} motion={next()} />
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
              {fromMe.map((d) => (
                <OweRow key={`${b.simplified}-${d.to_user.id}`} d={d} b={b} motion={next()} />
              ))}
            </ul>
          </Card>
        </section>
      )}

      {others.length > 0 && (
        <section>
          <SectionHeader>Between others</SectionHeader>
          <Card>
            <ul className="divide-y divide-separator">
              {others.map((d) => {
                const m = next()
                return (
                  <li
                    key={`${d.from_user.id}-${d.to_user.id}`}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${m.className ?? ''}`}
                    style={m.style}
                  >
                    <Avatar name={d.from_user.display_name} id={d.from_user.id} round />
                    <p className="min-w-0 flex-[1_1_8rem] text-body font-medium wrap-anywhere">
                      {d.from_user.display_name} owes {d.to_user.display_name}
                    </p>
                    <span className="ml-auto whitespace-nowrap font-display text-amount-m tabular-nums text-subtitle">
                      {formatMoney(d.amount, b.currency)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Card>
        </section>
      )}

      {!b.simplified && b.simplified_count < b.debts.length && (
        <p className="px-1 text-footnote text-subtitle">{simplifyHint(b.simplified_count)}</p>
      )}
    </>
  )
}
