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
import { useBackButton, useMainButton, useSecondaryButton } from '../../lib/telegram'
import { timeAgo, todayLabel } from '../../lib/time'
import { ActivityRow } from './ActivityRow'
import { AddExpenseGroupSheet } from './AddExpenseGroupSheet'
import { FirstRun } from './FirstRun'
import { GroupCard } from './GroupCard'
import { useActivity, useGroups, useMe } from './queries'

// Figma Doodle/underline + Doodle/star (node 15:2), stroked with the themed doodle ink.
function DoodleUnderline() {
  return (
    <svg aria-hidden viewBox="0 0 200 22" preserveAspectRatio="none" fill="none" className="absolute top-8 left-0 h-3.5 w-full text-doodle">
      <path d="M4 13C38 6 71 15 104 10C137 5 168 11 196 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path opacity="0.7" d="M14 18C52 13 96 18 132 14C154 12 172 14 188 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

function DoodleStar() {
  return (
    <svg aria-hidden viewBox="0 0 40 40" fill="none" className="absolute -top-3 left-[calc(100%-6px)] size-6 text-doodle">
      <path
        d="M20 4.5L24.2 15.3L35.5 15.9L26.8 23.2L29.6 34.4L20.2 28.1L10.3 34.6L13.4 23.4L4.6 16.2L15.9 15.1L20 4.5Z"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Home() {
  useBackButton(null)
  const me = useMe()
  const groups = useGroups(false)
  const activity = useActivity()
  const failed = me.error ?? groups.error ?? activity.error
  const [, navigate] = useLocation()
  const [picking, setPicking] = useState(false)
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
  return (
    <Screen>
      <div className="flex flex-col gap-4">
        <header className="flex items-start gap-3 pt-1">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-footnote text-subtitle">{todayLabel()}</p>
            <h1 className="font-display text-h1 break-words">
              Hey {me.data.first_name || me.data.display_name},
              <br />
              <span className="relative mb-2.5 inline-block whitespace-nowrap text-brand-text">
                who owes who?
                <DoodleUnderline />
                <DoodleStar />
              </span>
            </h1>
          </div>
          <Link href="/profile" aria-label="Your profile" className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full">
            <Avatar name={me.data.display_name} id={me.data.id} round />
          </Link>
        </header>

        <SectionHeader>Your groups</SectionHeader>
        <div className="flex flex-col gap-2.5">
          {active.length === 0 && (
            <Card>
              <p data-testid="groups-empty" className="px-4 py-6 text-center text-callout text-subtitle">
                No active groups right now.
              </p>
            </Card>
          )}
          {active.map((g) => (
            <GroupCard key={g.id} group={g} />
          ))}
        </div>
        {archived_count > 0 && (
          <Card>
            <Link href="/archived" data-testid="archived-row" className="flex min-h-11 items-center gap-3 px-4 py-[11px] active:opacity-80">
              <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-brand-tint text-brand-text">
                <ArchiveIcon size={18} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 text-body">Archived groups</span>
              <span className="text-body text-hint tabular-nums">{archived_count}</span>
              <span className="text-hint">
                <AltArrowRightIcon size={18} aria-hidden />
              </span>
            </Link>
          </Card>
        )}

        <SectionHeader>Recent activity</SectionHeader>
        <Card>
          {activity.data.length === 0 ? (
            <p data-testid="activity-empty" className="px-4 py-6 text-center text-callout text-subtitle">
              Nothing here yet lah. New expenses in your groups will show up here.
            </p>
          ) : (
            activity.data.map((item) =>
              item.kind === 'payment' ? (
                <PaymentRow
                  key={`payment-${item.id}`}
                  p={item}
                  meId={me.data.id}
                  subtitle={`${item.group_name} · ${timeAgo(item.created_at)}`}
                />
              ) : (
                <ActivityRow key={`expense-${item.id}`} item={item} meId={me.data.id} />
              ),
            )
          )}
        </Card>
      </div>
      <AddExpenseGroupSheet groups={activeGroups} open={picking} onOpenChange={setPicking} />
    </Screen>
  )
}
