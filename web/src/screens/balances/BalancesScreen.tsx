import { useState } from 'react'
import { AltArrowDownIcon, BellIcon } from '@solar-icons/react/linear'
import { HandMoneyIcon } from '@solar-icons/react/bold-duotone'
import { Link, useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { ApiError } from '../../lib/api'
import { type Balances, type Debt, countLabel, debtKey, nudgedLabel, orderDebts, splitDebts } from '../../lib/balances'
import { formatMoney } from '../../lib/money'
import { rise } from '../../lib/motion'
import { isNotFound, loadError } from '../../lib/notFound'
import { haptic, useBackButton, useMainButton } from '../../lib/telegram'
import { useMe } from '../home/queries'
import { CategoryDonut } from './CategoryDonut'
import { DebtView } from './DebtView'
import { NetTitle, NetWorking } from './NetCard'
import { PairBreakdown, PairPanel } from './PairBreakdown'
import { LONG_LIST, PeopleList, SHORT_LIST } from './PeopleList'
import { useBalances, useNudge, usePairBreakdown } from './queries'

export function BalancesScreen() {
  const { id } = useParams<{ id: string }>()
  return <GroupBalances key={id} />
}

function GroupBalances() {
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
  // Row order per view ("true" = simplified) for this visit, so rows don't jump under a finger.
  const [held, setHeld] = useState<Record<string, string[]>>({})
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
  // The first data drawn for a view sets its order; new debts join at the end. `b.simplified` is the view on screen,
  // which during a switch is still the old one. Setting state while rendering redraws before anything is painted.
  const kept = held[String(b.simplified)] ?? []
  const debts = orderDebts(b.debts, kept)
  const added = debts.map(debtKey).filter((k) => !kept.includes(k))
  if (added.length) setHeld({ ...held, [String(b.simplified)]: [...kept, ...added] })
  return (
    <Screen>
      <div className="flex flex-col gap-4">
        {/* DebtView keeps its place in both states, so a switch between them doesn't remount it and lose focus. */}
        {settled ? <AllSettled groupName={b.group_name} /> : <NetTitle b={b} />}
        <DebtView
          b={b}
          loading={q.isPlaceholderData}
          onChange={(simplified) => {
            haptic.selection()
            setAnimate(false)
            setView(simplified)
          }}
        />
        {!settled && <Debts b={{ ...b, debts }} meId={me.data.id} animate={animate} />}
        <CategoryDonut b={b} animate={animate} />
      </div>
    </Screen>
  )
}

function AllSettled({ groupName }: { groupName: string }) {
  return (
    <div className="flex flex-col items-center pt-10 text-center wrap-anywhere">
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

/** The 24 h nudge cooldown. The API's general limit is also a 429 (too_many_requests), and that one is shown. */
const isTooSoon = (e: unknown) => e instanceof ApiError && e.code === 'rate_limited'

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

/** A debt's list item. Its entrance is decided when it mounts, so a later refresh can't replay it. */
function DebtRow({ motion, className = '', children }: {
  motion: ReturnType<typeof rise>; className?: string; children: React.ReactNode
}) {
  const [m] = useState(motion)
  return (
    <li className={`px-4 py-3 ${className} ${m.className ?? ''}`} style={m.style}>
      {children}
    </li>
  )
}

/** One "owes you" row. Owns its own nudge mutation, so rows never share pending or error state. */
function NudgeRow({ d, b, motion }: { d: Debt; b: Balances; motion: ReturnType<typeof rise> }) {
  const name = d.from_user.display_name
  const uid = d.from_user.id
  const nudge = useNudge(b.group_id, b.simplified)
  const error = isTooSoon(nudge.error) ? null : nudge.error?.message
  const pair = usePair(b, uid)
  return (
    <DebtRow motion={motion}>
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
                // Cooldown: the refetch shows "Nudged · Nh" instead, so no message.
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
    </DebtRow>
  )
}

/** One "you owe" row with its Settle up link. */
function OweRow({ d, b, motion }: { d: Debt; b: Balances; motion: ReturnType<typeof rise> }) {
  const pair = usePair(b, d.to_user.id)
  // No view named = the server's default, so Settle up opens on the balances already fetched.
  const view = b.simplified === b.default_simplified ? '' : `&view=${b.simplified ? 'simplified' : 'all'}`
  return (
    <DebtRow motion={motion}>
      <Person b={b} user={d.to_user} label="you owe" tone="owe" amount={d.amount} panelId={pair.panelId} open={pair.open} onToggle={pair.toggle}>
        <Link
          href={`/groups/${b.group_id}/settle?to=${d.to_user.id}${view}`}
          aria-label={`Settle up with ${d.to_user.display_name}`}
          className={ACTION}
        >
          <HandMoneyIcon aria-hidden className="size-[18px] max-[379px]:hidden" /> Settle up
        </Link>
      </Person>
      {pair.panel}
    </DebtRow>
  )
}

function Debts({ b, meId, animate }: { b: Balances; meId: number; animate: boolean }) {
  const { toMe, fromMe, others, toMeTotal, fromMeTotal } = splitDebts(b, meId)
  // Debt rows rise in one after another, continuing across the three lists. Rows behind "Show all" don't, so
  // revealing them is instant.
  let n = 0
  const next = (i: number, { length }: Debt[]) =>
    rise(animate && !(length >= LONG_LIST && i >= SHORT_LIST), 40 * Math.min(n++, 5))

  return (
    <>
      {b.conversion_warnings.length > 0 && (
        <p className="px-1 text-footnote text-subtitle">
          Couldn’t get rates for {b.conversion_warnings.join(', ')}. Those amounts may be off.
        </p>
      )}

      {/* Each list's key includes the view, so a switch closes "Show all" and resets row errors. */}
      {fromMe.length > 0 && (
        <PeopleList
          key={`owe-${b.simplified}`}
          title="You owe"
          total={fromMe.length > 1 ? formatMoney(fromMeTotal, b.currency) : undefined}
          items={fromMe.map((d, i) => <OweRow key={debtKey(d)} d={d} b={b} motion={next(i, fromMe)} />)}
        />
      )}

      {toMe.length > 0 && (
        <PeopleList
          key={`owed-${b.simplified}`}
          title="Owes you"
          total={toMe.length > 1 ? formatMoney(toMeTotal, b.currency) : undefined}
          items={toMe.map((d, i) => <NudgeRow key={debtKey(d)} d={d} b={b} motion={next(i, toMe)} />)}
        />
      )}

      {others.length > 0 && (
        <PeopleList
          key={`others-${b.simplified}`}
          title="Between others"
          items={others.map((d, i) => (
            <DebtRow key={debtKey(d)} motion={next(i, others)} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Avatar name={d.from_user.display_name} id={d.from_user.id} round />
              <p className="min-w-0 flex-[1_1_8rem] text-body font-medium wrap-anywhere">
                {d.from_user.display_name} owes {d.to_user.display_name}
              </p>
              <span className="ml-auto whitespace-nowrap font-display text-amount-m tabular-nums text-subtitle">
                {formatMoney(d.amount, b.currency)}
              </span>
            </DebtRow>
          ))}
        />
      )}

      <NetWorking b={b} />
    </>
  )
}
