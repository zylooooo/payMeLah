import { AltArrowDownIcon, AltArrowRightIcon, ArchiveIcon, CheckCircleIcon } from '@solar-icons/react/linear'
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
import { loadError } from '../../lib/notFound'
import { useBackButton, useMainButton, useSecondaryButton } from '../../lib/telegram'
import { byDay, shortDate } from '../../lib/time'
import { ActivityRow } from './ActivityRow'
import { GroupPickerSheet } from '../../components/GroupPickerSheet'
import { FirstRun } from './FirstRun'
import { GroupCard } from './GroupCard'
import { splitGroups } from './splitGroups'
import { useActivity, useGroups, useMe } from './queries'

/** Rows Home previews; more than this (the API returns up to 20) earns a "See all" link to /activity. */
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
 * so a two-currency user reads one amount per currency, stacked, rather than a made-up total.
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
  let stacked = false
  if (nets.length === 0) line = <>you're all square.</>
  else if (tones.size > 1) line = <>here's who owes who.</> // owed in one currency, owing in another
  else {
    const owed = tones.has('owed')
    stacked = nets.length > 1
    line = (
      <>
        {owed ? "you're owed " : 'you owe '}
        <span data-testid="standing-amount" className={`tabular-nums ${owed ? 'text-owed' : 'text-owe'}`}>
          {nets.map((n, i) => (
            <span key={n.currency} className={stacked ? 'block' : undefined}>
              {/* Spoken only: without it the stacked amounts run together. */}
              {i > 0 && <span className="sr-only"> and </span>}
              <span className="relative inline-block whitespace-nowrap">
                {formatMoney(n.net.replace('-', ''), n.currency)}
                {i === nets.length - 1 && <DoodleUnderline />}
              </span>
            </span>
          ))}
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
      <h1 className={`font-display break-words text-balance ${stacked ? 'text-h1' : 'text-amount-l'}`}>{line}</h1>
      <p data-testid="standing-sub" className="text-callout text-subtitle">{sub}</p>
    </div>
  )
}

/** Module-level so Back from a settled group lands on the list as it was left; a reload resets it. */
let settledOpen = false

function GroupsCard({ groups, archivedCount }: { groups: Schemas['GroupSummary'][]; archivedCount: number }) {
  const [open, setOpen] = useState(settledOpen)
  const { shown, folded } = splitGroups(groups)
  return (
    <Card className="inset-rows">
      {shown.map((g) => (
        <GroupCard key={g.id} group={g} flat />
      ))}
      {folded.length > 0 && (
        <button
          type="button"
          data-testid="settled-toggle"
          aria-expanded={open}
          aria-controls="settled-groups"
          onClick={() => setOpen((settledOpen = !open))}
          className="hover-row flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-text">
            <CheckCircleIcon size={20} aria-hidden />
          </span>
          <span className="min-w-0 flex-1 text-body">{folded.length} settled groups</span>
          <span className={`text-hint transition-[rotate] duration-300 ease-out-expo ${open ? 'rotate-180' : ''}`}>
            <AltArrowDownIcon size={18} aria-hidden />
          </span>
        </button>
      )}
      {folded.length > 0 && (
        // 0fr → 1fr animates to the content's own height; inert keeps folded rows out of tab order and
        // screen readers. Its hairline only shows once open, or it would double the archived row's.
        <div
          id="settled-groups"
          data-testid="settled-groups"
          inert={!open}
          data-open={open}
          className="group/fold grid grid-rows-[0fr] transition-[grid-template-rows] duration-[400ms] ease-out-expo data-[open=true]:grid-rows-[1fr] data-[open=false]:before:hidden"
        >
          <div className="inset-rows min-h-0 overflow-hidden">
            {folded.map((g, i) => (
              <div
                key={g.id}
                style={{ transitionDelay: open ? `${80 + i * 40}ms` : '0ms' }}
                className="-translate-y-1.5 opacity-0 transition-[opacity,translate] duration-300 ease-out-expo group-data-[open=true]/fold:translate-y-0 group-data-[open=true]/fold:opacity-100"
              >
                <GroupCard group={g} flat />
              </div>
            ))}
          </div>
        </div>
      )}
      {archivedCount > 0 && (
        <Link href="/archived" data-testid="archived-row" className="hover-row flex min-h-11 items-center gap-3 px-4 py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-text">
            <ArchiveIcon size={20} aria-hidden />
          </span>
          <span className="min-w-0 flex-1 text-body">Archived groups</span>
          <span className="text-body text-hint tabular-nums">{archivedCount}</span>
          <span className="text-hint">
            <AltArrowRightIcon size={18} aria-hidden />
          </span>
        </Link>
      )}
    </Card>
  )
}

export function Home() {
  useBackButton(null)
  const me = useMe()
  const groups = useGroups(false)
  const activity = useActivity()
  const failed = loadError(me, groups, activity)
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
  const more = activity.data.length > ACTIVITY_PREVIEW
  const shown = activity.data.slice(0, ACTIVITY_PREVIEW)
  return (
    <Screen>
      <div className="flex flex-col gap-7">
        <header className="flex flex-col gap-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-callout wrap-anywhere text-subtitle">Hey {me.data.first_name || me.data.display_name},</p>
            <Link href="/profile" aria-label="Your profile" className="pressable -my-1.5 grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full [&>span]:transition-shadow hover:[&>span]:ring-4 hover:[&>span]:ring-brand/35">
              <Avatar name={me.data.display_name} id={me.data.id} round />
            </Link>
          </div>
          <Standing groups={active} />
        </header>

        <section className="flex flex-col gap-2">
          <SectionHeader>Your groups</SectionHeader>
          <GroupsCard groups={active} archivedCount={archived_count} />
          {active.length === 0 && (
            <p data-testid="groups-empty" className="px-1 text-footnote text-subtitle">
              Unarchive a group or start a new one to split again.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <SectionHeader>Recent activity</SectionHeader>
            {more && (
              <Link
                href="/activity"
                data-testid="activity-see-all"
                className="pressable -my-2 flex min-h-11 items-center gap-0.5 rounded-full px-3 text-callout text-brand-text hover:bg-brand-tint"
              >
                See all
                <AltArrowRightIcon size={16} aria-hidden />
              </Link>
            )}
          </div>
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
            </div>
          )}
        </section>
      </div>
      <GroupPickerSheet
        groups={activeGroups}
        open={picking}
        onOpenChange={setPicking}
        title="Add to which group?"
        onPick={(id) => navigate(`/groups/${id}/expenses/new`)}
      />
    </Screen>
  )
}
