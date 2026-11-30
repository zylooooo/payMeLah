import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { Amount } from '../../components/Amount'
import { Avatar } from '../../components/Avatar'
import type { Schemas } from '../../lib/api'
import { timeAgo } from '../../lib/time'

// Figma "Group card" uses an 18px radius (vs Card's 16px), so it is its own surface.
/** `meta` replaces the "· 2h ago" part; `children` (archived actions) render under the row, outside the link. */
export function GroupCard({
  group,
  meta,
  children,
  flat = false,
}: {
  group: Schemas['GroupSummary']
  meta?: string
  children?: ReactNode
  /** A row inside a shared list Card (Home) instead of its own card (Archived). */
  flat?: boolean
}) {
  return (
    <div className={flat ? '' : `overflow-hidden rounded-[18px] bg-section ${children ? '' : 'pressable'}`}>
      <Link
        href={`/groups/${group.id}`}
        data-testid="group-card"
        className="hover-row flex items-center gap-3 px-4 py-3.5 focus-visible:-outline-offset-2 active:opacity-80"
      >
        <Avatar name={group.name} id={group.id} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="truncate font-display text-h3">{group.name}</div>
          <div className="truncate text-footnote text-subtitle">
            {group.member_count} {group.member_count === 1 ? 'member' : 'members'} ·{' '}
            {meta ?? timeAgo(group.last_activity_at)}
          </div>
        </div>
        <Amount
          amount={group.my_net}
          currency={group.currency}
          labels={{ owed: "you're owed", owe: 'you owe', settled: 'all settled' }}
        />
      </Link>
      {children}
    </div>
  )
}
