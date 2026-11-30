import { AltArrowRightIcon, ArchiveIcon } from '@solar-icons/react/linear'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { PaymentRow } from '../../components/PaymentRow'
import { LoadingView } from '../../components/LoadingView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import type { Schemas } from '../../lib/api'
import { formatMoney, moneyTone, sumMoney } from '../../lib/money'
import { useBackButton, useMainButton, useSecondaryButton } from '../../lib/telegram'
import { localDate, shortDate } from '../../lib/time'
import { ActivityRow } from './ActivityRow'
import { AddExpenseGroupSheet } from './AddExpenseGroupSheet'
import { FirstRun } from './FirstRun'
import { GroupCard } from './GroupCard'
import { useActivity, useGroups, useMe } from './queries'

/** Rows shown before "Show more"; the API returns up to 20. */
const ACTIVITY_PREVIEW = 5

// Figma Doodle/underline (node 15:2), stroked with the themed doodle ink.
function DoodleUnderline() {
  return (
    <svg aria-hidden viewBox="0 0 200 22" preserveAspectRatio="none" fill="none" className="absolute -bottom-2 left-0 h-3.5 w-full text-doodle">
      <path pathLength={1} className="animate-draw [animation-delay:150ms]" d="M4 13C38 6 71 15 104 10C137 5 168 11 196 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path pathLength={1} className="animate-draw [animation-delay:400ms]" opacity="0.7" d="M14 18C52 13 96 18 132 14C154 12 172 14 188 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/**
 * The greeting answers "who owes who?" directly. Nets are summed per currency, never converted,
 * so a two-currency user reads "S$40.00 + kr8.00" rather than a made-up total.
 */
function Standing({ groups }: { groups: Schemas['GroupSummary'][] }) {
  const byCurrency = new Map<string, string[]>()
  for (const g of groups) byCurrency.set(g.currency, [...(byCurrency.get(g.currency) ?? []), g.my_net])
  const nets = [...byCurrency]
    .map(([currency, amounts]) => ({ currency, net: sumMoney(amounts) }))
    .filter((n) => moneyTone(n.net) !== 'settled')
  const tones = new Set(nets.map((n) => moneyTone(n.net)))
  const open = groups.filter((g) => moneyTone(g.my_net) !== 'settled').length

  let line
  if (nets.length === 0) line = <>you're all square.</>
  else if (tones.size > 1) line = <>here's who owes who.</> // owed in one currency, owing in another
  else {
    const owed = tones.has('owed')
    line = (
      <>
        {owed ? "you're owed " : 'you owe '}
        <span data-testid="standing-amount" className={`relative inline-block whitespace-nowrap tabular-nums ${owed ? 'text-owed' : 'text-owe'}`}>
          {nets.map((n) => formatMoney(n.net.replace('-', ''), n.currency)).join(' + ')}
          <DoodleUnderline />
        </span>
      </>
    )
  }
  const settled = groups.length - open
  const sub =
    groups.length === 0
      ? 'No active groups right now.'
      : open === 0
        ? `Everything's settled across ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}.`
        : `Across ${open} ${open === 1 ? 'group' : 'groups'}${settled ? ` · ${settled} settled up` : ''}`
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <h1 className="font-display text-amount-l break-words text-balance">{line}</h1>
      <p data-testid="standing-sub" className="text-callout text-subtitle">{sub}</p>
    </div>
  )
}

/** Consecutive items sharing a local calendar day, newest day first (the API already sorts). */
function byDay<T extends { created_at: string }>(items: T[]): [string, T[]][] {
  const days: [string, T[]][] = []
  for (const item of items) {
    const day = localDate(item.created_at)
    if (days.at(-1)?.[0] === day) days.at(-1)![1].push(item)
    else days.push([day, [item]])
  }
  return days
}

export function Home() {
  useBackButton(null)
  const me = useMe()
  const groups = useGroups(false)
  const activity = useActivity()
  const failed = me.error ?? groups.error ?? activity.error
  const [, navigate] = useLocation()
  const [picking, setPicking] = useState(false)
  const [showAll, setShowAll] = useState(false)
  // Only once everything loaded: QueryErrorView owns the MainButton ("Try again") on error, and
  // the button must not float over LoadingView.
  const loaded = !failed && me.data && activity.data
  const activeGroups = (loaded && groups.data?.groups) || []
  useMainButton(
    activeGroups.length === 0 || picking
      ? null // first run / archived-only / loading / error / sheet open
      : {
          text: 'Add expense',
          onClick: () =>
            activeGroups.length === 1 ? navigate(`/groups/${activeGroups[0].id}/expenses/new`) : setPicking(true),
        },
  )
  // Figma 01: "New group" (left, tint) beside "Add expense". Archived-only users get it too; first run uses FirstRun's MainButton.
  const hasGroups = !!loaded && !!groups.data && (groups.data.groups.length > 0 || groups.data.archived_count > 0)
  useSecondaryButton(hasGroups && !picking ? { text: 'New group', onClick: () => navigate('/groups/new') } : null)
  if (failed)
    return (
      <QueryErrorView
        error={failed}
        subject="your groups"
        onRetry={() => {
          void me.refetch()
          void groups.refetch()
          void activity.refetch()
        }}
      />
    )
  if (!me.data || !groups.data || !activity.data) return <LoadingView />
  if (groups.data.groups.length === 0 && groups.data.archived_count === 0) return <FirstRun />

  const { groups: active, archived_count } = groups.data
  const hidden = activity.data.length - ACTIVITY_PREVIEW
  const shown = showAll ? activity.data : activity.data.slice(0, ACTIVITY_PREVIEW)
  return (
    <Screen>
      <div className="flex flex-col gap-7">
        <header className="flex flex-col gap-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <p className="text-callout text-subtitle">Hey {me.data.first_name || me.data.display_name},</p>
            <Link href="/profile" aria-label="Your profile" className="pressable -my-1.5 grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full [&>span]:transition-shadow hover:[&>span]:ring-4 hover:[&>span]:ring-brand/35">
              <Avatar name={me.data.display_name} id={me.data.id} round />
            </Link>
          </div>
          <Standing groups={active} />
        </header>

        <section className="flex flex-col gap-2">
          <SectionHeader>Your groups</SectionHeader>
          {active.length > 0 || archived_count > 0 ? (
            <Card className="inset-rows">
              {active.map((g) => (
                <GroupCard key={g.id} group={g} flat />
              ))}
              {archived_count > 0 && (
                <Link href="/archived" data-testid="archived-row" className="hover-row flex min-h-11 items-center gap-3 px-4 py-3 active:opacity-80">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-text">
                    <ArchiveIcon size={20} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 text-body">Archived groups</span>
                  <span className="text-body text-hint tabular-nums">{archived_count}</span>
                  <span className="text-hint">
                    <AltArrowRightIcon size={18} aria-hidden />
                  </span>
                </Link>
              )}
            </Card>
          ) : null}
          {active.length === 0 && (
            <p data-testid="groups-empty" className="px-1 text-footnote text-subtitle">
              Unarchive a group or start a new one to split again.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SectionHeader>Recent activity</SectionHeader>
          {activity.data.length === 0 ? (
            <Card>
              <p data-testid="activity-empty" className="px-4 py-6 text-center text-callout text-subtitle">
                Nothing here yet lah. New expenses in your groups will show up here.
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-4">
              {byDay(shown).map(([day, items]) => (
                <div key={day} className="flex flex-col gap-1.5">
                  <h3 className="px-1 text-footnote font-semibold text-subtitle">{shortDate(day)}</h3>
                  <Card className="inset-rows">
                    {items.map((item) =>
                      item.kind === 'payment' ? (
                        <PaymentRow key={`payment-${item.id}`} p={item} meId={me.data.id} subtitle={item.group_name} />
                      ) : (
                        <ActivityRow key={`expense-${item.id}`} item={item} meId={me.data.id} />
                      ),
                    )}
                  </Card>
                </div>
              ))}
              {hidden > 0 && (
                <button
                  type="button"
                  data-testid="activity-toggle"
                  onClick={() => setShowAll((v) => !v)}
                  className="pressable mx-auto min-h-11 rounded-full px-4 text-callout text-brand-text hover:bg-brand-tint"
                >
                  {showAll ? 'Show less' : `Show ${hidden} more`}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
      <AddExpenseGroupSheet groups={activeGroups} open={picking} onOpenChange={setPicking} />
    </Screen>
  )
}
