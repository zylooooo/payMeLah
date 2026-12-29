import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { HandMoneyIcon, WalletIcon } from '@solar-icons/react/bold-duotone'
import { SettingsIcon } from '@solar-icons/react/linear'
import { Link, useLocation, useParams, useSearch } from 'wouter'
import { Card } from '../../components/Card'
import { CategoryIcon } from '../../components/CategoryIcon'
import { ExpenseRow } from '../../components/ExpenseRow'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { PaymentRow } from '../../components/PaymentRow'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import type { Schemas } from '../../lib/api'
import { mergeFeed } from '../../lib/balances'
import { CATEGORY_LABELS, CATEGORY_ORDER, type Category } from '../../lib/categories'
import { TONE_CLASS, heroSummary, isEmptyGroup, sectionize } from '../../lib/expenseView'
import { formatMoney } from '../../lib/money'
import { isNotFound, loadError } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'
import { useCountUp } from '../../lib/motion'
import { haptic, useBackButton, useMainButton } from '../../lib/telegram'
import { shortDate } from '../../lib/time'
import { useMe } from '../home/queries'
import { useGroup, useGroupExpenses, useGroupPayments, useRecentPayments } from './queries'

type Group = Schemas['GroupDetail']

/** Loading/error/404 wrapper. Only the loaded view owns the MainButton (one owner at a time). */
export function GroupHome() {
  const { id } = useParams<{ id: string }>()
  const groupId = Number(id)
  const valid = Number.isSafeInteger(groupId) && groupId > 0
  const group = useGroup(groupId, valid)
  const me = useMe()
  const qc = useQueryClient()
  useBackButton('/')

  if (!valid || isNotFound(group.error)) return <NotFoundView subject="group" />
  const error = loadError(group, me)
  if (error) {
    return (
      <QueryErrorView
        error={error}
        subject="this group"
        onRetry={() => {
          void group.refetch()
          void me.refetch()
        }}
      />
    )
  }
  if (!group.data || !me.data) {
    // Opened from a list: draw the header from the cached row at once, so the name has somewhere to
    // glide to (lib/motion.ts) and the screen doesn't flash a generic skeleton.
    const row = [false, true]
      .flatMap((a) => qc.getQueryData<Schemas['GroupList']>(qk.groups(a))?.groups ?? [])
      .find((g) => g.id === groupId)
    if (!row) return <LoadingView />
    return (
      <Screen>
        <GroupHeader id={row.id} name={row.name} members={row.member_count} archived={row.is_archived} />
        <div role="status" aria-busy="true" aria-label="Loading" className="skeleton h-40 rounded-2xl bg-section" />
      </Screen>
    )
  }
  return <GroupHomeLoaded g={group.data} meId={me.data.id} />
}

function GroupHomeLoaded({ g, meId }: { g: Group; meId: number }) {
  const [, navigate] = useLocation()
  // The filter lives in ?category= (the Balances donut links here with it), so Back can restore it.
  // Anything that isn't a chip is ignored.
  const linked = new URLSearchParams(useSearch()).get('category') as Category | 'payment' | null
  const category = linked && (linked === 'payment' || CATEGORY_ORDER.includes(linked)) ? linked : undefined
  const feed = useGroupExpenses(g.id, category === 'payment' ? undefined : category, category !== 'payment')
  const payments = useGroupPayments(g.id, category === 'payment')
  const recent = useRecentPayments(g.id, category === undefined)
  const empty = isEmptyGroup(g)
  useMainButton(
    g.is_archived
      ? null
      : { text: g.expense_count === 0 ? 'Add the first expense' : 'Add expense', onClick: () => navigate(`/groups/${g.id}/expenses/new`) },
  )
  const now = new Date()
  const expenseItems = feed.data?.pages.flatMap((p) => p.items) ?? []
  const entries =
    category === 'payment'
      ? mergeFeed([], payments.data?.pages.flatMap((p) => p.items) ?? [], false)
      : mergeFeed(expenseItems, category === undefined ? (recent.data?.items ?? []) : [], Boolean(feed.hasNextPage))
  const list = category === 'payment' ? payments : feed
  // "All" also depends on the recent-payments query (disabled elsewhere, where isPending stays true).
  const all = category === undefined
  const failed = (list.error && !list.data) || (all && recent.error && !recent.data)
  const loading = list.isPending || (all && recent.isPending)

  return (
    <Screen>
      <GroupHeader id={g.id} name={g.name} members={g.member_count} archived={g.is_archived} />

      <BalanceHero g={g} />

      {empty ? (
        <div className="flex flex-col items-center pt-8 text-center">
          <img src="/emoji/receipt.png" alt="" width={140} height={140} className="size-35" />
          <h2 className="mt-4 font-display text-h1">No expenses yet</h2>
          <p className="mt-2 text-body text-subtitle">
            Don’t act blur, add the first one!
            <br />
            Petrol, toll, bak kut teh… anything counts.
          </p>
        </div>
      ) : (
        <>
          <CategoryChips
            value={category}
            onChange={(c) => {
              haptic.selection()
              navigate(c ? `/groups/${g.id}?category=${c}` : `/groups/${g.id}`, { replace: true })
            }}
          />
          {/* A failed "Show older" keeps the loaded rows; only a failed first page replaces them. */}
          {failed ? (
            <p role="alert" className="px-4 py-8 text-center text-callout text-subtitle">
              {category === 'payment' ? 'Couldn’t load this list.' : 'Couldn’t load expenses.'}{' '}
              <button type="button" className="text-link hover:underline underline-offset-2" onClick={() => {
                  void list.refetch()
                  if (all) void recent.refetch()
                }}
              >
                Try again
              </button>
            </p>
          ) : loading ? (
            // The empty height stops the page shrinking (and jumping to the top) while a new filter loads.
            <div className="min-h-screen">
              <div role="status" aria-busy="true" aria-label="Loading" className="skeleton mt-6 h-40 rounded-2xl bg-section" />
            </div>
          ) : entries.length === 0 ? (
            <p className="px-4 py-10 text-center text-callout text-subtitle">
              {category === 'payment'
                ? 'No payments yet.'
                : category
                  ? `Nothing under ${CATEGORY_LABELS[category]} yet.`
                  : 'No expenses yet.'}
            </p>
          ) : (
            sectionize(entries, now).map((s) => (
              <section key={s.title} className="mt-6 flex flex-col gap-2">
                <SectionHeader>{s.title}</SectionHeader>
                <Card className="divide-y divide-separator">
                  {s.items.map((e) =>
                    e.kind === 'expense' ? (
                      <ExpenseRow key={e.key} item={e.item} meId={meId} now={now} />
                    ) : (
                      <PaymentRow
                        key={e.key}
                        p={e.payment}
                        meId={meId}
                        subtitle={`Payment · ${shortDate(e.expense_date, now)}`}
                      />
                    ),
                  )}
                </Card>
              </section>
            ))
          )}
          {list.isFetchNextPageError && (
            <p role="alert" className="mt-4 text-center text-footnote text-subtitle">
              {category === 'payment' ? 'Couldn’t load older payments.' : 'Couldn’t load older expenses.'}{' '}
              <button type="button" className="text-link hover:underline underline-offset-2" onClick={() => void list.fetchNextPage()}>
                Try again
              </button>.
            </p>
          )}
          {list.hasNextPage && (
            <button
              type="button"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
              className="hover-fill pressable mx-auto mt-4 block h-11 rounded-full bg-section px-5 text-callout text-link disabled:opacity-50"
            >
              Show older
            </button>
          )}
        </>
      )}
    </Screen>
  )
}

function GroupHeader({ id, name, members, archived }: { id: number; name: string; members: number; archived: boolean }) {
  return (
    <header className="px-1 pb-3">
      {/* w-fit: the morph snapshot is the text, not the full-width line */}
      <h1 data-morph-id={id} className="w-fit max-w-full font-display text-h2 break-words">
        {name}
      </h1>
      <p className="text-footnote text-hint">
        {members} {members === 1 ? 'member' : 'members'}
        {archived && ' · Archived'}
      </p>
    </header>
  )
}

const PILL = 'hover-fill pressable flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-tint font-display text-amount-s text-brand-text'

function BalanceHero({ g }: { g: Group }) {
  const hero = heroSummary(g)
  const empty = isEmptyGroup(g)
  const shown = useCountUp(g.my_net)
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className={`text-callout ${TONE_CLASS[hero.tone]}`}>{hero.title}</p>
          <p className={`relative inline-block font-display text-amount-l max-[359px]:text-h1 tabular-nums ${empty ? 'text-hint' : 'text-text'}`}>
            {shown === g.my_net ? (
              formatMoney(g.my_net, g.currency)
            ) : (
              <>
                {/* While it ticks, screen readers get the final figure; the tick is visual only. */}
                <span className="sr-only">{formatMoney(g.my_net, g.currency)}</span>
                <span aria-hidden>{formatMoney(shown, g.currency)}</span>
              </>
            )}
            {!empty && (
              <svg aria-hidden viewBox="0 0 150 8" fill="none" className="absolute -bottom-1 left-0 h-2 w-full text-doodle">
                <path pathLength={1} className="animate-draw [animation-delay:350ms]" d="M2 5c30-4 70-4 146-1" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            )}
          </p>
          {hero.subtitle && <p className="mt-2 text-footnote text-subtitle">{hero.subtitle}</p>}
        </div>
        <Link
          href={`/groups/${g.id}/settings`}
          aria-label="Group settings"
          className="group hover-fill pressable grid size-9 shrink-0 place-items-center rounded-full bg-bg-secondary text-subtitle hover:text-text"
        >
          {/* One full turn per hover (or keyboard focus); reduced motion skips it. */}
          <SettingsIcon size={20} className="group-hover:animate-turn group-focus-visible:animate-turn" />
        </Link>
      </div>
      {!empty && (
        <div className="grid grid-cols-2 gap-2 px-4 pb-4">
          <Link href={`/groups/${g.id}/balances`} className={PILL}>
            <WalletIcon size={20} aria-hidden />
            Balances
          </Link>
          <Link href={`/groups/${g.id}/settle`} className={PILL}>
            <HandMoneyIcon size={20} aria-hidden />
            Settle up
          </Link>
        </div>
      )}
    </Card>
  )
}

function CategoryChips({
  value,
  onChange,
}: {
  value?: Category | 'payment'
  onChange: (c?: Category | 'payment') => void
}) {
  const chip = (active: boolean) =>
    `hover-fill pressable flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-callout ${active ? 'bg-text text-bg' : 'bg-section text-text'}`
  // A mouse wheel only scrolls up/down, so on desktop the hidden-scrollbar row was stuck: turn the
  // wheel sideways while the row can still move, then let the page scroll. Non-passive so the page
  // doesn't scroll at the same time (React's onWheel is passive).
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = row.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return // trackpad / shift+wheel already scroll sideways
      const max = el.scrollWidth - el.clientWidth
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return
      e.preventDefault()
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY // Firefox can report lines, not pixels
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  // ponytail: all nine categories are always shown; hide unused ones if the row feels long
  return (
    <div
      ref={row}
      role="group"
      aria-label="Filter by category"
      className="-mx-4 mt-3 -mb-1 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button type="button" aria-pressed={!value} className={chip(!value)} onClick={() => onChange(undefined)}>
        All
      </button>
      <button type="button" aria-pressed={value === 'payment'} className={chip(value === 'payment')} onClick={() => onChange('payment')}>
        <HandMoneyIcon size={18} aria-hidden />
        Payments
      </button>
      {CATEGORY_ORDER.map((c) => (
        <button key={c} type="button" aria-pressed={value === c} className={chip(value === c)} onClick={() => onChange(c)}>
          <CategoryIcon category={c} size="sm" />
          {CATEGORY_LABELS[c]}
        </button>
      ))}
    </div>
  )
}
