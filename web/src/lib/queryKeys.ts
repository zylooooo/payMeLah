/** Hierarchical keys: invalidating qk.group(id) refreshes everything under that group. */
export const qk = {
  me: ['me'] as const,
  activity: ['activity'] as const,
  groups: (archived: boolean) => ['groups', { archived }] as const,
  group: (id: number) => ['group', id] as const,
  expenses: (id: number, category?: string) => ['group', id, 'expenses', { category }] as const,
  expense: (id: number) => ['expense', id] as const,
}
