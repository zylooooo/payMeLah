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
  invite: (id: number) => ['invite', id] as const, // non-member preview: not under the group prefix
  /** Prefix of every balances view of a group (for invalidation). */
  balancesAll: (id: number) => ['group', id, 'balances'] as const,
  balances: (id: number, simplified: boolean | null) => ['group', id, 'balances', { simplified }] as const, // null = server default
  /** Under balancesAll so every balances invalidation refreshes open breakdowns too. */
  pairBreakdown: (id: number, userId: number) => ['group', id, 'balances', 'with', userId] as const,
  categoryBills: (id: number) => ['group', id, 'balances', 'bills'] as const,
  payments: (id: number) => ['group', id, 'payments'] as const,
  payment: (id: number) => ['payment', id] as const,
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
