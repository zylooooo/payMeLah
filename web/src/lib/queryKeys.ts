import type { QueryClient } from '@tanstack/react-query'

/** Hierarchical keys: invalidating qk.group(id) refreshes everything under that group. */
export const qk = {
  me: ['me'] as const,
  activity: ['activity'] as const,
  groups: (archived: boolean) => ['groups', { archived }] as const,
  group: (id: number) => ['group', id] as const,
  expenses: (id: number, category?: string) => ['group', id, 'expenses', { category }] as const,
  expense: (id: number) => ['expense', id] as const,
  members: (id: number) => ['group', id, 'members'] as const,
  /** Under the group prefix so a saved expense refreshes "Recent"; no group = the create-group form. */
  currencies: (groupId?: number) =>
    groupId ? (['group', groupId, 'currencies'] as const) : (['currencies'] as const),
}

/** After any group-scoped write (spec §5.2): the group subtree, the Home group list and activity. */
export function invalidateGroup(qc: QueryClient, groupId: number): Promise<unknown> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: qk.group(groupId) }),
    qc.invalidateQueries({ queryKey: ['groups'] }),
    qc.invalidateQueries({ queryKey: qk.activity }),
  ])
}
