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
    // Settle prefills from this with Record enabled: an hour-old debt could be recorded twice.
    gcTime: 5 * 60_000,
    queryFn: () =>
      unwrap(
        client.GET('/api/groups/{group_id}/balances', {
          params: { path: { group_id: groupId }, query: simplified === null ? {} : { simplified } },
        }),
      ),
  })
}

/** The bills and payments behind one pair's debt. Fetched only while its row is open. */
export function usePairBreakdown(groupId: number, userId: number, enabled: boolean) {
  return useQuery({
    queryKey: qk.pairBreakdown(groupId, userId),
    enabled,
    // Stale only once invalidated, so the row's "N bills" label doesn't drop out on a timer.
    staleTime: Infinity,
    // Never stale on a timer, so being dropped is one way it refreshes: not the app's hour.
    gcTime: 5 * 60_000,
    retry: retryUnlessNotFound,
    queryFn: () =>
      unwrap(
        client.GET('/api/groups/{group_id}/balances/with/{user_id}', {
          params: { path: { group_id: groupId, user_id: userId } },
        }),
      ),
  })
}

/** Every bill behind the category chart, in the group's currency. Fetched on the first touch of the chart. */
export function useCategoryBills(groupId: number, enabled: boolean) {
  return useQuery({
    queryKey: qk.categoryBills(groupId),
    enabled,
    staleTime: Infinity, // refreshes with the balances it explains, like a pair's breakdown
    gcTime: 5 * 60_000,
    retry: retryUnlessNotFound,
    queryFn: () =>
      unwrap(client.GET('/api/groups/{group_id}/balances/bills', { params: { path: { group_id: groupId } } })),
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
