import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArchiveIcon, ArchiveUpIcon } from '@solar-icons/react/linear'
import { LoadingView } from '../../components/LoadingView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { StateView } from '../../components/StateView'
import { ApiError, client, unwrap, type Schemas } from '../../lib/api'
import { loadError } from '../../lib/notFound'
import { invalidateGroup } from '../../lib/queryKeys'
import { haptic, useBackButton } from '../../lib/telegram'
import { archivedMonth } from '../../lib/time'
import { GroupCard } from '../home/GroupCard'
import { useGroups } from '../home/queries'

export function Archived() {
  useBackButton('/')
  const qc = useQueryClient()
  const list = useGroups(true)
  const restore = useMutation({
    mutationFn: (id: number) =>
      unwrap(client.POST('/api/groups/{group_id}/unarchive', { params: { path: { group_id: id } } })),
    onSuccess: (_data, id) => {
      haptic.notify('success')
      void invalidateGroup(qc, id)
    },
    onError: () => haptic.notify('error'),
  })

  const failed = loadError(list)
  if (failed) return <QueryErrorView error={failed} onRetry={() => void list.refetch()} subject="archived groups" />
  if (!list.data) return <LoadingView />
  if (list.data.groups.length === 0) {
    return <StateView image="card_file_box" title="Nothing archived" body="When an owner archives a group, it lands here. No clutter lah." />
  }

  const errorFor = (id: number) =>
    restore.isError && restore.variables === id
      ? restore.error instanceof ApiError && restore.error.code === 'forbidden'
        ? 'Only the owner can restore this.'
        : 'Couldn’t restore that. Try again?'
      : null

  return (
    <Screen>
      <h1 className="sr-only">Archived groups</h1>
      <div className="flex gap-3 rounded-2xl bg-sunken p-3.5 text-callout text-subtitle">
        <ArchiveIcon aria-hidden size={24} className="shrink-0" />
        <p>Archived groups are read-only and hidden from Home. Only the owner can restore one.</p>
      </div>
      <ul className="mt-4 space-y-3">
        {list.data.groups.map((g) => (
          <li key={g.id}>
            <ArchivedCard
              group={g}
              restoring={restore.isPending && restore.variables === g.id}
              error={errorFor(g.id)}
              onRestore={() => restore.mutate(g.id)}
            />
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-col items-center gap-2 text-center">
        <img src="/emoji/card_file_box.png" alt="" width={64} height={64} className="size-16" />
        <p className="text-footnote text-hint">Old trips live here. No clutter lah.</p>
      </div>
    </Screen>
  )
}

function ArchivedCard({ group: g, restoring, error, onRestore }: {
  group: Schemas['GroupSummary']; restoring: boolean; error: string | null; onRestore(): void
}) {
  return (
    <GroupCard group={g} meta={g.archived_at ? `archived ${archivedMonth(g.archived_at)}` : undefined}>
      <div className="mx-4 h-px bg-separator" />
      <div className="p-3">
        {g.my_role === 'owner' ? (
          <button
            type="button"
            onClick={onRestore}
            disabled={restoring}
            className="hover-fill pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-tint font-display text-callout text-brand-text disabled:opacity-60"
          >
            <ArchiveUpIcon aria-hidden size={20} />
            {restoring ? 'Restoring…' : 'Restore to Home'}
          </button>
        ) : (
          <p className="px-1 text-footnote wrap-anywhere text-hint">
            {g.owner_name ? `Only the owner (${g.owner_name}) can restore this.` : 'Only the owner can restore this.'}
          </p>
        )}
        {error && <p role="alert" className="mt-2 px-1 text-footnote text-owe">{error}</p>}
      </div>
    </GroupCard>
  )
}
