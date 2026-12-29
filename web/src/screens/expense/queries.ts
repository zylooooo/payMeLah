import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { client, unwrap } from '../../lib/api'
import { retryUnlessNotFound } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'

export function useExpense(id: number, enabled = true) {
  return useQuery({
    queryKey: qk.expense(id),
    enabled,
    retry: retryUnlessNotFound,
    // The edit form is seeded once from this, so it must not come from an hour-old copy.
    gcTime: 5 * 60_000,
    queryFn: () => unwrap(client.GET('/api/expenses/{expense_id}', { params: { path: { expense_id: id } } })),
  })
}

export function useDeleteExpense(expenseId: number, groupId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(client.DELETE('/api/expenses/{expense_id}', { params: { path: { expense_id: expenseId } } })),
    // Drop the cached detail so a later deep link can't show a deleted expense with Edit/Delete.
    onSuccess: () => qc.removeQueries({ queryKey: qk.expense(expenseId) }),
    onSettled: () => invalidateGroup(qc, groupId),
  })
}
