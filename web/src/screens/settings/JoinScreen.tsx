import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Redirect, useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { InlineAlert } from '../../components/InlineAlert'
import { LoadingView } from '../../components/LoadingView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { StateView } from '../../components/StateView'
import { ApiError, client, type Schemas, unwrap } from '../../lib/api'
import { formatMoney } from '../../lib/money'
import { isNotFound, loadError } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { haptic, useBackButton, useMainButton, useSecondaryButton } from '../../lib/telegram'

/** Screen 25 (from startapp=j<id>). */
export function JoinScreen() {
  const id = Number(useParams<{ id: string }>().id)
  useBackButton(null) // an entry point: Telegram shows Close
  const valid = Number.isSafeInteger(id) && id > 0
  const invite = useQuery({
    queryKey: qk.invite(id),
    queryFn: () => unwrap(client.GET('/api/groups/{group_id}/invite', { params: { path: { group_id: id } } })),
    retry: false,
    enabled: valid,
  })
  if (!valid || isNotFound(invite.error)) return <InviteGone />
  const failed = loadError(invite)
  if (failed) return <QueryErrorView error={failed} subject="this invite" onRetry={() => void invite.refetch()} />
  if (!invite.data) return <LoadingView />
  if (invite.data.already_member) return <Redirect to={`/groups/${id}`} replace />
  return <Invite invite={invite.data} />
}

function InviteGone() {
  const [, navigate] = useLocation()
  useMainButton({ text: 'Go home', onClick: () => navigate('/', { replace: true }) })
  return (
    <StateView
      image="see_no_evil_monkey"
      title="Can’t open this invite"
      body="You need to be in the group’s Telegram chat to join. Ask someone there to add you, then tap the link again."
    />
  )
}

function Invite({ invite }: { invite: Schemas['InvitePreviewOut'] }) {
  const [, navigate] = useLocation()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const openGroup = () => navigate(`/groups/${invite.id}`, { replace: true })
  const sent = useRef(false)
  const join = useMutation({
    mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/join', { params: { path: { group_id: invite.id } } })),
    onSuccess: async () => {
      haptic.notify('success')
      await invalidateGroup(qc, invite.id)
      qc.removeQueries({ queryKey: qk.invite(invite.id) }) // cached already_member: false is stale now
      openGroup()
    },
    onError: (e) => {
      sent.current = false
      if (e instanceof ApiError && e.code === 'conflict') {
        void invalidateGroup(qc, invite.id)
        return openGroup()
      }
      haptic.notify('error')
      setError(
        // The API answers 404 (not 403) when you're not in the chat, so ids can't be probed;
        // the preview already loaded, so here it means you left the chat since.
        e instanceof ApiError && e.code === 'not_found'
          ? 'You need to be in the group’s Telegram chat first. Ask someone there to add you.'
          : e.message,
      )
    },
  })
  useSecondaryButton({ text: 'Not now', onClick: () => navigate('/', { replace: true }) })
  useMainButton({
    text: invite.name.length <= 20 ? `Join ${invite.name}` : 'Join group',
    onClick: () => {
      if (sent.current) return // a double tap lands before isPending re-renders
      sent.current = true
      setError(null) // a repeat failure must be a new alert, so it scrolls and announces again
      join.mutate()
    },
    loading: join.isPending, // loading also disables the button: no double join
  })

  return (
    <StateView
      image="waving_hand"
      title="You’re invited!"
      body={`${invite.owner_name ?? 'Your friends'} wants to split stuff with you.`}
      footnote="Joining shows your Telegram name to the group. You can leave anytime once you’re settled."
    >
      <Card className="mt-6 flex w-full items-center gap-3 p-4 text-left">
        <Avatar name={invite.name} id={invite.id} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-h3">{invite.name}</div>
          <div className="text-footnote text-subtitle">
            {invite.member_count} {invite.member_count === 1 ? 'member' : 'members'} · {invite.currency}
          </div>
        </div>
        <div className="text-right">
          <div className="text-caption text-hint">new to you</div>
          <div className="font-display text-amount-m text-hint tabular-nums">{formatMoney('0.00', invite.currency)}</div>
        </div>
      </Card>
      <div role="group" className="mt-4 flex -space-x-1" aria-label={`Members: ${invite.members.map((m) => m.display_name).join(', ')}`}>
        {invite.members.map((m) => (
          <Avatar key={m.id} name={m.display_name} id={m.id} round size="sm" />
        ))}
      </div>
      {error && <InlineAlert className="mt-4">{error}</InlineAlert>}
    </StateView>
  )
}
