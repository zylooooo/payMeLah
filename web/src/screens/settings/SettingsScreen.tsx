import {
  AltArrowRightIcon,
  ArchiveIcon,
  CopyIcon,
  CrownIcon,
  GlobalIcon,
  LinkRoundIcon,
  PenIcon,
  Logout2Icon,
  ShareIcon,
  TransferHorizontalIcon,
  TrashBinMinimalisticIcon,
  UsersGroupRoundedIcon,
} from '@solar-icons/react/linear'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useParams } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { InlineAlert } from '../../components/InlineAlert'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet } from '../../components/Sheet'
import { IconTile, Row } from '../../components/SettingsRow'
import { Toggle } from '../../components/Toggle'
import { ApiError, client, unwrap } from '../../lib/api'
import { isNotFound, loadError } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { haptic, openLink, useBackButton } from '../../lib/telegram'
import { dayMonth, localDate } from '../../lib/time'
import { useGuardedRun } from '../../lib/useGuardedRun'
import { useGroup, useMembers } from '../group/queries'
import { useMe } from '../home/queries'
import { EditGroupSheet } from './EditGroupSheet'
import { LeaveBlockedSheet } from './LeaveBlockedSheet'
import { isSettled, shareUrl } from './memberCopy'

const since = (iso: string) => dayMonth(localDate(iso))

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
  const [editing, setEditing] = useState(false)
  const [pickingCurrency, setPickingCurrency] = useState(false)
  const profile = useMe()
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
  const rename = useMutation({
    mutationFn: (body: { name?: string; description?: string }) => unwrap(client.PATCH('/api/groups/{group_id}', { ...path, body })),
    onSuccess: () => {
      setEditing(false)
      haptic.notify('success')
      return refresh()
    },
    onError: () => haptic.notify('error'),
  })
  const currency = useMutation({
    mutationFn: (code: string) => unwrap(client.PATCH('/api/groups/{group_id}', { ...path, body: { default_currency: code } })),
    onSuccess: () => {
      haptic.notify('success')
      // Detail screens show "≈ group currency" too, and live outside the group key prefix.
      void qc.invalidateQueries({ queryKey: ['expense'] })
      void qc.invalidateQueries({ queryKey: ['payment'] })
      return refresh()
    },
    onError: fail,
  })
  const guarded = useGuardedRun()
  const archive = useMutation({ mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/archive', path)), onSuccess: goneHome, onError: fail })
  const unarchive = useMutation({ mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/unarchive', path)), onSuccess: refresh, onError: fail })
  const destroy = useMutation({ mutationFn: () => unwrap(client.DELETE('/api/groups/{group_id}', path)), onSuccess: goneHome, onError: fail })
  const leave = useMutation({
    mutationFn: () => unwrap(client.POST('/api/groups/{group_id}/leave', path)),
    onSuccess: goneHome,
    onError: (e) => {
      // The balance may have changed since this screen loaded: open the settle-first sheet from the server's answer.
      if (e instanceof ApiError && e.code === 'outstanding_balance' && e.details) {
        haptic.notify('warning')
        setBlocked({ amount: String(e.details.amount), currency: String(e.details.currency) })
      } else fail(e)
    },
  })

  const failed = loadError(group, members)
  if (!valid || isNotFound(group.error) || isNotFound(members.error)) return <NotFoundView subject="group" />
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

  const canEdit = role === 'owner' || role === 'admin'
  // Show the switch's new position while the save is in flight; a failed save reverts on its own.
  const simplifyOn = simplify.isPending ? simplify.variables : g.simplify_debts
  const myPref = profile.data?.simplify_debts ?? true
  const simplifyNote = simplifyOn
    ? 'Everyone sees the fewest payments needed to settle. Totals stay the same.'
    : `Off: each member’s own preference decides. Yours is ${myPref ? 'on' : 'off'} (change it in Profile).`

  const pending = archive.isPending || unarchive.isPending || destroy.isPending || leave.isPending || currency.isPending

  const run = (send: () => Promise<unknown>, ask?: Parameters<typeof guarded>[1]) => {
    setError(null)
    return guarded(send, ask)
  }

  const onArchive = () =>
    g.is_archived
      ? run(() => unarchive.mutateAsync())
      : run(() => archive.mutateAsync(), {
          title: `Archive ${g.name}?`,
          message: 'It moves to Archived groups. Balances stay, and you can unarchive it anytime.',
          confirm: 'Archive',
        })

  const onDelete = () =>
    run(() => destroy.mutateAsync(), {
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
    return run(() => leave.mutateAsync(), {
      title: `Leave ${g.name}?`,
      message: 'You’re all square here. You can rejoin anytime with the invite link.',
      confirm: 'Leave',
      destructive: true,
    })
  }

  function onPickCurrency(code: string) {
    setPickingCurrency(false)
    if (code === g.currency) return
    return run(() => currency.mutateAsync(code), {
      title: `Switch to ${code}?`,
      // Mirrors GroupService.update_group: settle_tolerance scales so sub-half-cent rounding leftovers count as settled.
      message:
        `All balances convert from ${g.currency} to ${code} at today’s rate. Expenses keep their original amounts.\n\n` +
        `Rounding leftovers under half a cent (0.005 ${g.currency}) are ignored and count as settled. Best done when the group is settled up.`,
      confirm: 'Switch',
    })
  }

  async function onCopy() {
    // A repeat failure must be a new alert, so it scrolls and announces again. flushSync: with no
    // clipboard (older WebViews) the catch runs in this same tick and React would batch the two away.
    flushSync(() => setError(null))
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
      <Card className="relative flex flex-col items-center gap-1 px-5 py-4 text-center">
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              rename.reset()
              setEditing(true)
            }}
            aria-label="Edit group name and description"
            className="absolute top-2 right-2 inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-callout text-link"
          >
            <PenIcon aria-hidden size={18} />
            Edit
          </button>
        )}
        <Avatar name={g.name} id={g.id} size="lg" />
        <h1 className="mt-2 max-w-full font-display text-h2 break-words">{g.name}</h1>
        {g.description && <p className="max-w-full text-callout text-subtitle break-words">{g.description}</p>}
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
          <button type="button" onClick={onCopy} aria-label="Copy invite link" className="hover-row grid size-8 place-items-center rounded-lg text-hint">
            <CopyIcon size={20} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => openLink(shareUrl(m.invite_link))}
          className="hover-fill pressable flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-tint font-display text-callout text-brand-text"
        >
          <ShareIcon aria-hidden size={18} />
          Share invite link
        </button>
        <p aria-live="polite" className="sr-only">
          {copied ? 'Invite link copied' : ''}
        </p>
      </Card>

      <SectionHeader className="mt-6 mb-2">Group</SectionHeader>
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
          <IconTile dim={role === 'member'}>
            <TransferHorizontalIcon size={20} />
          </IconTile>
          <span id="simplify-label" className={`flex-1 text-body ${role === 'member' ? 'text-hint' : ''}`}>
            Simplify debts
          </span>
          <Toggle
            aria-labelledby="simplify-label"
            aria-describedby="simplify-hint"
            checked={simplifyOn}
            disabled={role === 'member' || simplify.isPending}
            onCheckedChange={(value) => simplify.mutate(value)}
          />
        </div>
      </Card>
      <p id="simplify-hint" aria-live="polite" className="mt-2 px-4 text-footnote text-subtitle">
        {simplifyNote}
        {role === 'member' && ' Only the owner or admins can change this.'}
      </p>

      {role === 'owner' ? (
        <>
          <SectionHeader className="mt-6 mb-2">Owner zone</SectionHeader>
          <Card className="divide-y divide-separator">
            <Row
              icon={<GlobalIcon size={20} />}
              label="Default currency"
              onClick={() => setPickingCurrency(true)}
              disabled={pending}
              trailing={
                <>
                  <span className="text-body text-hint">{g.currency}</span>
                  {chevron}
                </>
              }
            />
            <Row icon={<ArchiveIcon size={20} />} label={g.is_archived ? 'Unarchive group' : 'Archive group'} onClick={onArchive} trailing={chevron} disabled={pending} />
            <Row icon={<TrashBinMinimalisticIcon size={20} />} label="Delete group" onClick={onDelete} danger disabled={pending} />
          </Card>
          <p className="mt-3 flex gap-2 rounded-2xl bg-sunken px-4 py-3 text-footnote text-subtitle">
            <CrownIcon aria-hidden size={18} className="shrink-0" />
            You’re the owner. To leave, make someone else owner first (Members → tap a person).
          </p>
        </>
      ) : (
        <Card className="mt-6">
          <Row icon={<Logout2Icon size={20} />} label="Leave group" onClick={onLeave} danger disabled={pending} />
        </Card>
      )}

      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
      {editing && (
        <EditGroupSheet
          name={g.name}
          description={g.description ?? null}
          saving={rename.isPending}
          error={rename.error?.message ?? null}
          onSave={(patch) => rename.mutate(patch)}
          onClose={() => setEditing(false)}
        />
      )}
      <Sheet open={pickingCurrency} onOpenChange={setPickingCurrency} title="Currency">
        <CurrencyPicker groupId={id} value={g.currency} onPick={onPickCurrency} />
      </Sheet>
      {blocked && <LeaveBlockedSheet groupId={id} groupName={g.name} {...blocked} onClose={() => setBlocked(null)} />}
    </Screen>
  )
}
