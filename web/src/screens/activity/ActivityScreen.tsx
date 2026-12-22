import { AltArrowDownIcon, CloseCircleIcon } from '@solar-icons/react/linear'
import { useEffect, useRef, useState } from 'react'
import { Card } from '../../components/Card'
import { GroupPickerSheet } from '../../components/GroupPickerSheet'
import { PaymentRow } from '../../components/PaymentRow'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { loadError } from '../../lib/notFound'
import { haptic, useBackButton } from '../../lib/telegram'
import { byDay, shortDate, timeAgo } from '../../lib/time'
import { ActivityRow } from '../home/ActivityRow'
import { useActivityFeed, useGroups, useMe } from '../home/queries'

/** Every expense and payment across my groups, newest first; scrolling to the end loads older pages. */
export function ActivityScreen() {
  useBackButton('/')
  const me = useMe()
  const groups = useGroups(false)
  const [groupId, setGroupId] = useState<number>()
  const [picking, setPicking] = useState(false)
  const feed = useActivityFeed(groupId)
  const end = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = feed

  // Infinite scroll: the sentinel under the list pulls the next page as it nears the viewport.
  // A failed page stops the loop; its Try again button takes over.
  useEffect(() => {
    const el = end.current
    if (!el || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void fetchNextPage(), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  const failed = loadError(me)
  if (failed) return <QueryErrorView error={failed} subject="your activity" onRetry={() => void me.refetch()} />
  const items = feed.data?.pages.flat() ?? []
  const pick = (id?: number) => {
    haptic.selection()
    setGroupId(id)
    setPicking(false)
  }
  // Most recently active first: the group you want is usually near the top.
  const activeGroups = [...(groups.data?.groups ?? [])].sort((a, b) => Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at))
  const picked = activeGroups.find((g) => g.id === groupId)

  return (
    <Screen>
      <h1 className="px-1 font-display text-h2">Activity</h1>
      {activeGroups.length > 1 && (
        <div className="mt-3 flex">
          <div className={`flex h-9 max-w-full items-center rounded-full text-callout ${picked ? 'bg-text text-bg' : 'bg-section text-text'}`}>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`Filter by group: ${picked?.name ?? 'All groups'}`}
              className={`hover-fill pressable flex h-full min-w-0 items-center gap-1 rounded-full pl-3.5 ${picked ? 'pr-1' : 'pr-3'}`}
              onClick={() => setPicking(true)}
            >
              <span className="truncate">{picked?.name ?? 'All groups'}</span>
              {!picked && <AltArrowDownIcon size={16} aria-hidden className="shrink-0" />}
            </button>
            {picked && (
              <button type="button" aria-label="Show all groups" className="pressable flex size-9 shrink-0 items-center justify-center rounded-full" onClick={() => pick()}>
                <CloseCircleIcon size={18} aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}
      <GroupPickerSheet
        groups={activeGroups}
        open={picking}
        onOpenChange={setPicking}
        title="Filter by group"
        allLabel="All groups"
        value={groupId}
        onPick={pick}
        subtitle={(g) => `Active ${timeAgo(g.last_activity_at)}`}
      />

      {feed.isError && !feed.data ? (
        <p role="alert" className="px-4 py-10 text-center text-callout text-subtitle">
          Couldn’t load activity.{' '}
          <button type="button" className="text-link underline-offset-2 hover:underline" onClick={() => void feed.refetch()}>
            Try again
          </button>
        </p>
      ) : feed.isPending || !me.data ? (
        <div role="status" aria-busy="true" aria-label="Loading" className="mt-6 space-y-3">
          <div className="skeleton h-4 w-24 rounded bg-sunken" />
          <div className="skeleton h-44 rounded-2xl bg-section" />
        </div>
      ) : items.length === 0 ? (
        <p data-testid="activity-empty" className="px-4 py-10 text-center text-callout text-subtitle">
          {groupId ? 'Nothing in this group yet.' : 'Nothing here yet lah. New expenses in your groups will show up here.'}
        </p>
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          {byDay(items).map(([day, dayItems]) => (
            <section key={day} className="flex flex-col gap-1.5">
              <h2 className="px-1 text-footnote font-semibold text-subtitle">{shortDate(day)}</h2>
              <Card className="inset-rows">
                {dayItems.map((item) =>
                  item.kind === 'payment' ? (
                    <PaymentRow key={`payment-${item.id}`} p={item} meId={me.data.id} subtitle={item.group_name} />
                  ) : (
                    <ActivityRow key={`expense-${item.id}`} item={item} meId={me.data.id} />
                  ),
                )}
              </Card>
            </section>
          ))}
        </div>
      )}

      <div ref={end} aria-hidden />
      {isFetchingNextPage && (
        <div role="status" aria-label="Loading older activity" className="skeleton mt-4 h-16 rounded-2xl bg-section" />
      )}
      {isFetchNextPageError && (
        <p role="alert" className="mt-4 text-center text-footnote text-subtitle">
          Couldn’t load older activity.{' '}
          <button type="button" className="text-link underline-offset-2 hover:underline" onClick={() => void fetchNextPage()}>
            Try again
          </button>
        </p>
      )}
      {feed.data && !hasNextPage && items.length > 0 && (
        <p data-testid="activity-end" className="mt-6 text-center text-footnote text-hint">
          That’s everything.
        </p>
      )}
    </Screen>
  )
}
