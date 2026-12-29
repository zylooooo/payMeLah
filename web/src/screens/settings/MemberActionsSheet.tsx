import { CrownIcon, TrashBinMinimalisticIcon, UserIcon, UserPlusRoundedIcon } from '@solar-icons/react/linear'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useId, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { RoleBadge } from '../../components/MemberRow'
import { Sheet, SheetClose, SheetTitle } from '../../components/Sheet'
import { client, type Schemas, unwrap } from '../../lib/api'
import { firstName } from '../../lib/expenseView'
import { invalidateGroup } from '../../lib/queryKeys'
import { haptic } from '../../lib/telegram'
import { useGuardedRun } from '../../lib/useGuardedRun'
import { isSettled, memberSubline, removeHint } from './memberCopy'

function Action(props: { icon: ReactNode; title: string; hint: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  const hintId = useId()
  return (
    <li>
      <button
        type="button"
        onClick={props.onClick}
        disabled={props.disabled}
        aria-describedby={hintId}
        className="flex w-full items-start gap-3 py-3 text-left disabled:opacity-50"
      >
        <span aria-hidden className={`mt-0.5 ${props.danger ? 'text-destructive' : 'text-brand-text'}`}>{props.icon}</span>
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className={`block text-body ${props.danger ? 'text-destructive' : ''}`}>{props.title}</span>
          <span id={hintId} className="block text-footnote text-subtitle">{props.hint}</span>
        </span>
      </button>
    </li>
  )
}

/** Screen 20 (+ the native confirm of 23). Only the actions the API allows are shown. */
export function MemberActionsSheet(props: { groupId: number; member: Schemas['MemberOut']; currency: string; onClose: () => void }) {
  const { groupId, member, currency, onClose } = props
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const guarded = useGuardedRun()
  const first = firstName(member)
  const memberPath = { params: { path: { group_id: groupId, user_id: member.id } } }
  const done = (close: boolean) => async () => {
    haptic.notify('success')
    await invalidateGroup(qc, groupId)
    if (close) onClose()
  }
  const fail = (e: Error) => {
    haptic.notify('error')
    setError(e.message)
  }

  const role = useMutation({
    mutationFn: (to: 'admin' | 'member') =>
      unwrap(client.PATCH('/api/groups/{group_id}/members/{user_id}', { ...memberPath, body: { role: to } })),
    onSuccess: done(false),
    onError: fail,
  })
  const remove = useMutation({
    mutationFn: () => unwrap(client.DELETE('/api/groups/{group_id}/members/{user_id}', memberPath)),
    onSuccess: done(true),
    onError: fail,
  })
  const transfer = useMutation({
    mutationFn: () =>
      unwrap(
        client.POST('/api/groups/{group_id}/transfer-ownership', {
          params: { path: { group_id: groupId } },
          body: { user_id: member.id },
        }),
      ),
    onSuccess: done(true),
    onError: fail,
  })
  const pending = role.isPending || remove.isPending || transfer.isPending

  const run = (send: () => Promise<unknown>, ask?: Parameters<typeof guarded>[1]) => {
    setError(null)
    return guarded(send, ask)
  }

  const onMakeOwner = () =>
    run(() => transfer.mutateAsync(), {
      title: `Make ${first} the owner?`,
      message: `${first} gets full control (archive, delete, roles). You’ll become an admin.`,
      confirm: 'Make owner',
      destructive: true,
    })

  const onRemove = () =>
    run(() => remove.mutateAsync(), {
      title: `Remove ${first}?`,
      message: 'They’ll lose access to this group. Past expenses stay as they are.',
      confirm: 'Remove',
      destructive: true,
    })

  const isAdmin = member.role === 'admin'
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <div className="flex flex-col items-center gap-1 text-center">
        <Avatar name={member.display_name} id={member.id} round size="lg" />
        <SheetTitle className="mt-2 flex max-w-full flex-wrap items-center justify-center gap-x-2 font-display text-h2 wrap-anywhere">
          {member.display_name}
          <RoleBadge role={member.role} />
        </SheetTitle>
        <p className="text-footnote text-subtitle">{memberSubline(member.username, member.balance, currency)}</p>
      </div>
      <ul className="mt-3 divide-y divide-separator">
        {member.actions.includes('role') && (
          <Action
            icon={isAdmin ? <UserIcon size={22} /> : <UserPlusRoundedIcon size={22} />}
            title={isAdmin ? 'Make regular member' : 'Make admin'}
            hint={isAdmin ? 'They can still add and edit their own expenses.' : 'They can remove members and change group settings.'}
            onClick={() => run(() => role.mutateAsync(isAdmin ? 'member' : 'admin'))}
            disabled={pending}
          />
        )}
        {member.actions.includes('owner') && (
          <Action
            icon={<CrownIcon size={22} />}
            title="Make owner"
            hint="You’ll become an admin. Only one owner per group."
            onClick={onMakeOwner}
            disabled={pending}
          />
        )}
        {member.actions.includes('remove') && (
          <Action
            icon={<TrashBinMinimalisticIcon size={22} />}
            title="Remove from group"
            hint={removeHint(member, member.balance, currency)}
            onClick={onRemove}
            disabled={pending || !isSettled(member.balance)}
            danger
          />
        )}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-footnote text-destructive">
          {error}
        </p>
      )}
      <SheetClose className="mt-3 h-11 w-full rounded-xl font-display text-button text-brand-text">Close</SheetClose>
    </Sheet>
  )
}
