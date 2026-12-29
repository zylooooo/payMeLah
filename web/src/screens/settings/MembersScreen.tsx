import { UserPlusRoundedIcon } from '@solar-icons/react/linear'
import { useState } from 'react'
import { useParams } from 'wouter'
import { Card } from '../../components/Card'
import { LoadingView } from '../../components/LoadingView'
import { MemberRow } from '../../components/MemberRow'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { isNotFound, loadError } from '../../lib/notFound'
import { openLink, useBackButton } from '../../lib/telegram'
import { useMembers } from '../group/queries'
import { MemberActionsSheet } from './MemberActionsSheet'
import { shareUrl } from './memberCopy'

/** Screen 19. */
export function MembersScreen() {
  const id = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(id) && id > 0
  useBackButton(`/groups/${id}/settings`)
  const [selected, setSelected] = useState<number | null>(null)
  const members = useMembers(valid ? id : undefined) // invalidateGroup refreshes it after every action
  if (!valid || isNotFound(members.error)) return <NotFoundView subject="group" />
  const failed = loadError(members)
  if (failed) return <QueryErrorView error={failed} subject="the members" onRetry={() => void members.refetch()} />
  if (!members.data) return <LoadingView />

  const { currency, invite_link, members: list } = members.data
  const canManage = list.some((m) => m.actions.length > 0)
  const target = list.find((m) => m.id === selected && m.actions.length > 0) ?? null // closes itself once they're gone
  return (
    <Screen>
      <h1 className="mb-3 px-1 font-display text-h2">Members</h1>
      {canManage && (
        <p className="mb-3 px-1 text-footnote text-hint">
          Tap someone to change their role or remove them. People who still owe or are owed can’t be removed until settled.
        </p>
      )}
      <Card>
        <ul className="divide-y divide-separator">
          {list.map((m) => (
            <li key={m.id}>
              <MemberRow member={m} currency={currency} onSelect={m.actions.length ? () => setSelected(m.id) : undefined} />
            </li>
          ))}
        </ul>
      </Card>
      <button
        type="button"
        onClick={() => openLink(shareUrl(invite_link))}
        className="hover-fill pressable mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-tint font-display text-button text-brand-text"
      >
        <UserPlusRoundedIcon aria-hidden size={22} />
        Invite more people
      </button>
      {target && <MemberActionsSheet groupId={id} member={target} currency={currency} onClose={() => setSelected(null)} />}
    </Screen>
  )
}
