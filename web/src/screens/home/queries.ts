import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { client, unwrap } from '../../lib/api'
import { qk } from '../../lib/queryKeys'

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: () => unwrap(client.GET('/api/me')) })

export const useGroups = (archived: boolean) =>
  useQuery({
    queryKey: qk.groups(archived),
    queryFn: () => unwrap(client.GET('/api/groups', { params: { query: { archived } } })),
  })

export const useActivity = () =>
  useQuery({ queryKey: qk.activity, queryFn: () => unwrap(client.GET('/api/activity')) })

export const ACTIVITY_PAGE = 20

/** The /activity feed. Under qk.activity, so every write that refreshes Home refreshes this too. */
export const useActivityFeed = (groupId?: number) =>
  useInfiniteQuery({
    queryKey: [...qk.activity, 'feed', { groupId }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        client.GET('/api/activity', {
          params: { query: { limit: ACTIVITY_PAGE, before: pageParam, group_id: groupId } },
        }),
      ),
    // A short page is the end; otherwise the oldest item's time is the next cursor.
    getNextPageParam: (last) => (last.length < ACTIVITY_PAGE ? undefined : last.at(-1)!.created_at),
  })
