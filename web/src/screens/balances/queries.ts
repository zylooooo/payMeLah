import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { client, unwrap } from '../../lib/api'
import { retryUnlessNotFound } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'

/** `simplified` null = the group's default view. Toggling views keeps the old data on screen. */
export function useBalances(groupId: number, simplified: boolean | null, enabled = true) {
  return useQuery({
    queryKey: qk.balances(groupId, simplified),
    enabled,
    retry: retryUnlessNotFound,
    placeholderData: keepPreviousData,
    queryFn: () =>
      unwrap(
        client.GET('/api/groups/{group_id}/balances', {
          params: { path: { group_id: groupId }, query: simplified === null ? {} : { simplified } },
        }),
      ),
  })
}

export function useNudge(groupId: number, simplified: boolean) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: number) =>
      unwrap(
        client.POST('/api/groups/{group_id}/nudges', {
          params: { path: { group_id: groupId } },
          body: { user_id: userId, simplified },
        }),
      ),
    // Success, 429 and stale-row 422 all end in a refetch of every balances view.
    onSettled: () => qc.invalidateQueries({ queryKey: qk.balancesAll(groupId) }),
  })
}
