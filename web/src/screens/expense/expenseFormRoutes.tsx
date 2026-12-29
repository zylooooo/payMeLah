/* oxlint-disable react/only-export-components -- the routes and the query that loads them belong together. */
import { onlineManager, queryOptions, useQuery } from '@tanstack/react-query'
import { useParams } from 'wouter'
import { LoadingView } from '../../components/LoadingView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { useBackButton } from '../../lib/telegram'

/**
 * The expense form in its own file, to keep the first load small. A query rather than React.lazy, which
 * suspends once even when preloaded and keeps a failed load for good.
 */
export const expenseFormQuery = queryOptions({
  queryKey: ['chunk', 'expenseForm'],
  queryFn: () => import('./ExpenseFormScreen'),
  // Once here it never changes, so a refresh of everything can't swap out a form in use.
  staleTime: Infinity,
  gcTime: Infinity,
  networkMode: 'always', // the browser may hold the file even when offline
  retry: false,
})

/** `parent` is where Back goes until the form takes over, the same place as the form's own Back. */
function useExpenseForm(parent: string) {
  const q = useQuery(expenseFormQuery)
  useBackButton(q.data ? null : parent)
  // A reload, not a refetch: the browser may remember a failed import, and a deploy removes the old file.
  // Not while offline, though: reloading then swaps the app for the WebView's own error page.
  const retry = () => (onlineManager.isOnline() ? window.location.reload() : void q.refetch())
  const fallback = q.isError ? (
    <QueryErrorView error={q.error} subject="the expense form" onRetry={retry} />
  ) : (
    <LoadingView />
  )
  return { form: q.data, fallback }
}

export function AddExpenseScreen() {
  const { form, fallback } = useExpenseForm(`/groups/${useParams<{ id: string }>().id}`)
  return form ? <form.AddExpenseScreen /> : fallback
}

export function EditExpenseScreen() {
  const { form, fallback } = useExpenseForm(`/expenses/${useParams<{ id: string }>().id}`)
  return form ? <form.EditExpenseScreen /> : fallback
}
