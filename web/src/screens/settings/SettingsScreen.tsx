import { Switch } from '@base-ui/react/switch'
import {
  AltArrowRightIcon,
  ArchiveIcon,
  CopyIcon,
  CrownIcon,
  LinkRoundIcon,
  Logout2Icon,
  ShareIcon,
  TransferHorizontalIcon,
  TrashBinMinimalisticIcon,
  UsersGroupRoundedIcon,
} from '@solar-icons/react/linear'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { ApiError, client, unwrap } from '../../lib/api'
import { isNotFound } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { confirmPopup, haptic, openLink, useBackButton } from '../../lib/telegram'
import { useGroup, useMembers } from '../group/queries'
import { LeaveBlockedSheet } from './LeaveBlockedSheet'
import { isSettled, shareUrl } from './memberCopy'

const since = (iso: string) => new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })

function Row(props: { icon: ReactNode; label: string; onClick: () => void; trailing?: ReactNode; danger?: boolean; disabled?: boolean }) {
  const tone = props.danger ? 'text-destructive' : 'text-text'
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      className="flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left disabled:opacity-50"
    >
      <span
        aria-hidden
        className={`grid size-8 shrink-0 place-items-center rounded-lg ${props.danger ? 'bg-danger-tint text-destructive' : 'bg-brand-tint text-brand-text'}`}
      >
        {props.icon}
      </span>
      <span className={`flex-1 text-body ${tone}`}>{props.label}</span>
      {props.trailing}
    </button>
  )
}

/** Screens 17 (owner), 18 / 18b (member), plus the leave flow (21, 22). */
export function SettingsScreen() {
  const id = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(id) && id > 0
  const [, navigate] = useLocation()
  const qc = useQueryClient()
  useBackButton(`/groups/${id}`)
  const path = { params: { path: { group_id: id } } }
  const group = useGroup(id, valid)
  const members = useMembers(valid ? id : undefined)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [blocked, setBlocked] = useState<{ amount: string; currency: string } | null>(null)

  const fail = (e: Error) => {
    haptic.notify('error')
    setError(e.message)
  }
  const goneHome = () => {
    qc.removeQueries({ queryKey: qk.group(id) }) // don't refetch a group we left/deleted/archived
    void invalidateGroup(qc, id)
    haptic.notify('success')
    navigate('/', { replace: true })
  }
  const refresh = () => invalidateGroup(qc, id)

  const simplify = useMutation({
    mutationFn: (value: boolean) => unwrap(client.PATCH('/api/groups/{group_id}', { ...path, body: { simplify_debts: value } })),
    onMutate: () => setError(null),
    onSuccess: refresh,
    onError: fail,
  })
  // A double tap lands before isPending re-renders, and a second confirm can open while the first is up.
  const busy = useRef(false)
  const done = () => {
    busy.current = false
  }
  const archive = useMutation({ mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/archive', path)), onSuccess: goneHome, onError: fail, onSettled: done })
  const unarchive = useMutation({ mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/unarchive', path)), onSuccess: refresh, onError: fail, onSettled: done })
  const destroy = useMutation({ mutationFn: () => unwrap(client.DELETE('/api/groups/{group_id}', path)), onSuccess: goneHome, onError: fail, onSettled: done })
  const leave = useMutation({
    mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/leave', path)),
    onSuccess: goneHome,
    onSettled: done,
    onError: (e) => {
      // The balance may have changed since this screen loaded: open the settle-first sheet from the server's answer.
      if (e instanceof ApiError && e.code === 'outstanding_balance' && e.details) {
        haptic.notify('warning')
        setBlocked({ amount: String(e.details.amount), currency: String(e.details.currency) })
      } else fail(e)
    },
  })

  const failed = group.error ?? members.error
  if (!valid || isNotFound(failed)) return <NotFoundView subject="group" />
  if (failed)
    return (
      <QueryErrorView
        error={failed}
        subject="this group’s settings"
        onRetry={() => {
          void group.refetch()
          void members.refetch()
        }}
      />
    )
  if (!group.data || !members.data) return <LoadingView />

  const g = group.data
  const m = members.data
  const me = m.members.find((x) => x.is_me)
  const role = me?.role ?? 'member'

  const pending = archive.isPending || unarchive.isPending || destroy.isPending || leave.isPending

  /** Confirm (if any), then send; busy stays set until the request settles or the confirm is declined. */
  async function run(send: () => void, ask?: Parameters<typeof confirmPopup>[0]) {
    if (busy.current) return
    busy.current = true
    setError(null)
    if (ask && !(await confirmPopup(ask))) {
      busy.current = false
      return
    }
    send()
  }

  const onArchive = () =>
    g.is_archived
      ? run(() => unarchive.mutate())
      : run(() => archive.mutate(), {
          title: `Archive ${g.name}?`,
          message: 'It moves to Archived groups. Balances stay, and you can unarchive it anytime.',
          confirm: 'Archive',
        })

  const onDelete = () =>
    run(() => destroy.mutate(), {
      title: `Delete ${g.name}?`,
      message: 'All its expenses and payments are deleted for everyone. This can’t be undone.',
      confirm: 'Delete',
      destructive: true,
    })

  function onLeave() {
    const balance = me?.balance ?? '0.00'
    if (!isSettled(balance)) {
      haptic.notify('warning')
      setBlocked({ amount: balance, currency: m.currency })
      return
    }
    return run(() => leave.mutate(), {
      title: `Leave ${g.name}?`,
      message: 'You’re all square here. You can rejoin anytime with the invite link.',
      confirm: 'Leave',
      destructive: true,
    })
  }

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(m.invite_link)
      setCopied(true)
      haptic.notify('success')
    } catch {
      setError('Couldn’t copy. Tap Share invite link instead.')
    }
  }

  const chevron = <AltArrowRightIcon aria-hidden size={18} className="text-hint" />
  return (
    <Screen>
      <Card className="flex flex-col items-center gap-1 px-5 py-4 text-center">
        <Avatar name={g.name} id={g.id} />
        <h1 className="mt-2 font-display text-h2 break-words">{g.name}</h1>
        {g.description && <p className="text-callout text-subtitle break-words">{g.description}</p>}
        <p className="text-footnote text-hint">
          {g.currency} default · {m.members.length} {m.members.length === 1 ? 'member' : 'members'} · since {since(g.created_at)}
        </p>
      </Card>

      <Card className="mt-3 space-y-3 p-4">
        <div className="flex items-center gap-2 rounded-xl bg-bg-secondary px-3 py-2">
          <LinkRoundIcon aria-hidden size={20} className="shrink-0 text-brand-text" />
          <span data-testid="invite-link" className="min-w-0 flex-1 truncate text-footnote">
            {m.invite_link.replace(/^https:\/\//, '')}
          </span>
          <button type="button" onClick={onCopy} aria-label="Copy invite link" className="grid size-8 place-items-center text-hint">
            <CopyIcon size={20} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => openLink(shareUrl(m.invite_link))}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-tint font-display text-callout text-brand-text"
        >
          <ShareIcon aria-hidden size={18} />
          Share invite link
        </button>
        <p aria-live="polite" className="sr-only">
          {copied ? 'Invite link copied' : ''}
        </p>
      </Card>

      <SectionHeader>Group</SectionHeader>
      <Card className="divide-y divide-separator">
        <Row
          icon={<UsersGroupRoundedIcon size={20} />}
          label="Members"
          onClick={() => navigate(`/groups/${id}/members`)}
          trailing={
            <>
              <span className="text-body text-hint tabular-nums">{m.members.length}</span>
              {chevron}
            </>
          }
        />
        <div className="flex min-h-13 items-center gap-3 px-4 py-3">
          <span aria-hidden className={`grid size-8 place-items-center rounded-lg bg-brand-tint text-brand-text ${role === 'member' ? 'opacity-50' : ''}`}>
            <TransferHorizontalIcon size={20} />
          </span>
          <span id="simplify-label" className={`flex-1 text-body ${role === 'member' ? 'text-hint' : ''}`}>
            Simplify debts
          </span>
          <Switch.Root
            aria-labelledby="simplify-label"
            aria-describedby={role === 'member' ? 'simplify-hint' : undefined}
            checked={g.simplify_debts}
            disabled={role === 'member' || simplify.isPending}
            onCheckedChange={(value) => simplify.mutate(value)}
            className="relative h-8 w-13 rounded-full bg-sunken transition-colors focus-visible:ring-2 ring-brand data-[checked]:bg-brand data-[disabled]:opacity-50"
          >
            <Switch.Thumb className="block size-7 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-5.5" />
          </Switch.Root>
        </div>
      </Card>
      {role === 'member' && (
        <p id="simplify-hint" className="mt-2 px-1 text-footnote text-hint">
          Only the owner or admins can change this.
        </p>
      )}

      {role === 'owner' ? (
        <>
          <SectionHeader>Owner zone</SectionHeader>
          <Card className="divide-y divide-separator">
            <Row icon={<ArchiveIcon size={20} />} label={g.is_archived ? 'Unarchive group' : 'Archive group'} onClick={onArchive} trailing={chevron} disabled={pending} />
            <Row icon={<TrashBinMinimalisticIcon size={20} />} label="Delete group" onClick={onDelete} danger disabled={pending} />
          </Card>
          <p className="mt-3 flex gap-2 rounded-2xl bg-sunken px-4 py-3 text-footnote text-subtitle">
            <CrownIcon aria-hidden size={18} className="shrink-0" />
            You’re the owner. To leave, make someone else owner first (Members → tap a person).
          </p>
        </>
      ) : (
        <Card className="mt-4">
          <Row icon={<Logout2Icon size={20} />} label="Leave group" onClick={onLeave} danger disabled={pending} />
        </Card>
      )}

      {error && (
        <p role="alert" className="mt-3 px-1 text-footnote text-destructive">
          {error}
        </p>
      )}
      {blocked && <LeaveBlockedSheet groupId={id} groupName={g.name} {...blocked} onClose={() => setBlocked(null)} />}
    </Screen>
  )
}
