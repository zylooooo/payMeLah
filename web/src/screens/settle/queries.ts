import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ApiError, type Schemas, client, unwrap } from '../../lib/api'
import { isNotFound, retryUnlessNotFound } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { haptic } from '../../lib/telegram'

type PaymentIn = Schemas['PaymentIn']
type PaymentOut = Schemas['PaymentOut']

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
  return useMutation<PaymentOut, ApiError, PaymentIn>({
    mutationFn: (body) =>
      unwrap(client.POST('/api/groups/{group_id}/payments', { params: { path: { group_id: groupId } }, body })),
    // Awaited, so callers' onSuccess sees refetched balances (Figma 14's "all square" line).
    onSuccess: async () => {
      haptic.notify('success')
      await invalidateGroup(qc, groupId)
    },
    onError: () => haptic.notify('error'),
  })
}

export function useUndoPayment() {
  const qc = useQueryClient()
  return useMutation<void, ApiError, { id: number; groupId: number }>({
    mutationFn: async ({ id }) => {
      try {
        await unwrap(client.DELETE('/api/payments/{payment_id}', { params: { path: { payment_id: id } } }))
      } catch (e) {
        if (!isNotFound(e)) throw e // 404: someone already undid it; that's the goal anyway
      }
    },
    onSuccess: (_, { groupId }) => invalidateGroup(qc, groupId),
    onError: () => haptic.notify('error'),
  })
}
