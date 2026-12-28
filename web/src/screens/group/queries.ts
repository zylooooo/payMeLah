import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { client, unwrap } from '../../lib/api'
import type { Category } from '../../lib/categories'
import { retryUnlessNotFound } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'

export const FEED_PAGE = 20

export function useGroup(id: number, enabled = true) {
  return useQuery({
    queryKey: qk.group(id),
    enabled,
    retry: retryUnlessNotFound,
    queryFn: () => unwrap(client.GET('/api/groups/{group_id}', { params: { path: { group_id: id } } })),
  })
}

export function useGroupExpenses(id: number, category?: Category, enabled = true) {
  return useInfiniteQuery({
    queryKey: qk.expenses(id, category),
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(
        client.GET('/api/groups/{group_id}/expenses', {
          params: { path: { group_id: id }, query: { category, limit: FEED_PAGE, offset: pageParam } },
        }),
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}

export function useGroupPayments(id: number, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: qk.payments(id),
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(
        client.GET('/api/groups/{group_id}/payments', {
          params: { path: { group_id: id }, query: { limit: FEED_PAGE, offset: pageParam } },
        }),
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}

// ponytail: "All" merges the newest 100 payments; older ones stay under the Payments chip.
export function useRecentPayments(id: number, enabled: boolean) {
  return useQuery({
    queryKey: [...qk.payments(id), 'recent'],
    enabled,
    queryFn: () =>
      unwrap(client.GET('/api/groups/{group_id}/payments', { params: { path: { group_id: id }, query: { limit: 100 } } })),
  })
}

/** GET /groups/{id}/members. Plan 3's form reads id/display_name/role; Plan 5 adds balances and actions. */
export function useMembers(groupId: number | undefined) {
  return useQuery({
    queryKey: qk.members(groupId ?? 0),
    enabled: groupId !== undefined,
    // The expense form is seeded once from this, so it must not come from an hour-old copy.
    gcTime: 5 * 60_000,
    queryFn: () => unwrap(client.GET('/api/groups/{group_id}/members', { params: { path: { group_id: groupId! } } })),
  })
}
