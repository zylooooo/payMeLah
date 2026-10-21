import { useQuery } from '@tanstack/react-query'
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
