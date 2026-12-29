import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type Schemas, client, unwrap } from '../../lib/api'
import { UnconfirmedError, matchPayment, sendOnce } from '../../lib/confirmSave'
import { isNotFound, retryUnlessNotFound } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { haptic } from '../../lib/telegram'

type PaymentIn = Schemas['PaymentIn']
type PaymentOut = Schemas['PaymentOut']

// Awaited, so callers' onSuccess sees refetched balances (Figma 14's "all square" line). Capped: a hung or
// offline refetch must not keep the screen locked. It carries on, and the screen catches up.
const refreshGroup = (qc: QueryClient, groupId: number) =>
  Promise.race([invalidateGroup(qc, groupId), new Promise((done) => setTimeout(done, 3_000))])

export function usePayment(id: number, enabled = true) {
  return useQuery({
    queryKey: qk.payment(id),
    enabled,
    retry: retryUnlessNotFound,
    queryFn: () => unwrap(client.GET('/api/payments/{payment_id}', { params: { path: { payment_id: id } } })),
  })
}

export function useRecordPayment(groupId: number) {
  const qc = useQueryClient()
  return useMutation<PaymentOut, Error, PaymentIn>({
    mutationFn: (body) =>
      sendOnce<PaymentOut>(
        () => unwrap(client.POST('/api/groups/{group_id}/payments', { params: { path: { group_id: groupId } }, body })),
        async (since) => {
          const page = await unwrap(
            client.GET('/api/groups/{group_id}/payments', { params: { path: { group_id: groupId }, query: { limit: 20 } } }),
          )
          return matchPayment(page.items, body, since)
        },
      ),
    onSuccess: async () => {
      haptic.notify('success')
      await refreshGroup(qc, groupId)
    },
    onError: (e) => {
      haptic.notify('error')
      // It may still land: don't leave a cached group that hides it.
      if (e instanceof UnconfirmedError) void invalidateGroup(qc, groupId)
    },
  })
}

export function useUndoPayment() {
  const qc = useQueryClient()
  return useMutation<void, Error, { id: number; groupId: number }>({
    mutationFn: async ({ id }) => {
      try {
        await unwrap(client.DELETE('/api/payments/{payment_id}', { params: { path: { payment_id: id } } }))
      } catch (e) {
        if (!isNotFound(e)) throw e // 404: someone already undid it; that's the goal anyway
      }
    },
    onSuccess: (_, { groupId }) => refreshGroup(qc, groupId),
    onError: () => haptic.notify('error'),
  })
}
