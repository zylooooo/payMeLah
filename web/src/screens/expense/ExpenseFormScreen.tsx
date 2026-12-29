import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Redirect, useLocation, useParams } from 'wouter'
import { LoadingView } from '../../components/LoadingView'
import { NotFoundView } from '../../components/NotFoundView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { ApiError, client, unwrap, type Schemas } from '../../lib/api'
import { OfflineError, UnconfirmedError, matchExpense, sendOnce } from '../../lib/confirmSave'
import { isNotFound, loadError } from '../../lib/notFound'
import { invalidateGroup, qk } from '../../lib/queryKeys'
import { haptic, useBackButton } from '../../lib/telegram'
import { useGuardedRun } from '../../lib/useGuardedRun'
import { useGroup, useMembers } from '../group/queries'
import { useMe } from '../home/queries'
import { ExpenseForm } from './ExpenseForm'
import { formFromExpense, newExpenseForm, saveErrorCopy } from './expenseFormState'
import { useExpense } from './queries'

/** One save at a time: the native MainButton can fire twice before React re-renders it disabled. */
function useSave(mutationFn: (body: Schemas['ExpenseIn']) => Promise<unknown>, onSaved: () => void) {
  const run = useGuardedRun()
  const m = useMutation({
    mutationFn,
    onSuccess: () => {
      haptic.notify('success')
      onSaved()
    },
    onError: () => haptic.notify('error'),
  })
  const save = (body: Schemas['ExpenseIn']) => void run(() => m.mutateAsync(body))
  return { save, saving: m.isPending, error: m.error ? saveErrorCopy(m.error) : null }
}

export function AddExpenseScreen() {
  const groupId = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(groupId) && groupId > 0
  const qc = useQueryClient()
  const [, navigate] = useLocation()
  const me = useMe()
  const group = useGroup(groupId, valid)
  const members = useMembers(valid ? groupId : undefined)
  const loaded = Boolean(me.data && group.data && members.data)
  // Once loaded, ExpenseForm owns Back (its split step overrides it); until then this wrapper does.
  useBackButton(loaded ? null : `/groups/${groupId}`)
  const { save, saving, error } = useSave(
    (body) =>
      sendOnce<{ id: number }>(
        () => unwrap(client.POST('/api/groups/{group_id}/expenses', { params: { path: { group_id: groupId } }, body })),
        async (since) => {
          const recent = await unwrap(client.GET('/api/activity', { params: { query: { group_id: groupId, limit: 20 } } }))
          return matchExpense(recent, groupId, body, since)
        },
      ).catch((e: unknown) => {
        // The message sends them to the group, which must not show a cached list without a late save.
        if (e instanceof UnconfirmedError) void invalidateGroup(qc, groupId)
        throw e
      }),
    () => {
      void invalidateGroup(qc, groupId)
      navigate(`/groups/${groupId}`, { replace: true })
    },
  )

  if (!valid || isNotFound(group.error) || isNotFound(members.error)) return <NotFoundView subject="group" />
  const failed = loadError(me, group, members)
  if (failed) {
    return (
      <QueryErrorView
        error={failed}
        subject="this group"
        onRetry={() => [me, group, members].forEach((q) => void q.refetch())}
      />
    )
  }
  if (!me.data || !group.data || !members.data) return <LoadingView />
  return (
    <ExpenseForm
      title="Add expense"
      groupId={groupId}
      groupName={group.data.name}
      basePath={`/groups/${groupId}/expenses/new`}
      parentPath={`/groups/${groupId}`}
      members={members.data.members}
      meId={me.data.id}
      initial={newExpenseForm(members.data.members.map((m) => m.id), me.data.id, group.data.currency)}
      saveLabel="Save expense"
      nudgeItems
      saving={saving}
      error={error}
      onSave={save}
    />
  )
}

export function EditExpenseScreen() {
  const expenseId = Number(useParams<{ id: string }>().id)
  const valid = Number.isSafeInteger(expenseId) && expenseId > 0
  const qc = useQueryClient()
  const [, navigate] = useLocation()
  const expense = useExpense(expenseId, valid)
  const groupId = expense.data?.group_id
  const me = useMe()
  const members = useMembers(groupId)
  const loaded = Boolean(expense.data && me.data && members.data)
  useBackButton(loaded ? null : `/expenses/${expenseId}`)
  const { save, saving, error } = useSave(
    (body) =>
      unwrap(client.PATCH('/api/expenses/{expense_id}', { params: { path: { expense_id: expenseId } }, body })).catch(
        (e: unknown) => {
          // Anything but a refusal may have committed: don't keep showing the cached old amount.
          if (!(e instanceof OfflineError || (e instanceof ApiError && e.status < 500))) {
            void invalidateGroup(qc, groupId!)
            void qc.invalidateQueries({ queryKey: qk.expense(expenseId) })
          }
          throw e
        },
      ),
    () => {
      void invalidateGroup(qc, groupId!)
      void qc.invalidateQueries({ queryKey: qk.expense(expenseId) })
      navigate(`/expenses/${expenseId}`, { replace: true })
    },
  )

  // members 404s when the group is gone, which must show even over an already loaded form.
  if (!valid || isNotFound(expense.error) || isNotFound(members.error)) return <NotFoundView subject="expense" />
  const failed = loadError(expense, me, members)
  if (failed) {
    return (
      <QueryErrorView
        error={failed}
        subject="this expense"
        onRetry={() => [expense, me, members].forEach((q) => void q.refetch())}
      />
    )
  }
  if (!expense.data || !me.data || !members.data) return <LoadingView />
  const e = expense.data
  const memberIds = members.data.members.map((m) => m.id)
  // The server sets can_edit=false when someone in the expense left the group, too.
  if (!e.can_edit) return <Redirect to={`/expenses/${expenseId}`} replace />
  return (
    <ExpenseForm
      title="Edit expense"
      groupId={e.group_id}
      groupName={e.group_name}
      basePath={`/expenses/${expenseId}/edit`}
      parentPath={`/expenses/${expenseId}`}
      members={members.data.members}
      meId={me.data.id}
      initial={formFromExpense(e, memberIds)}
      saveLabel="Save changes"
      saving={saving}
      error={error}
      onSave={save}
    />
  )
}
