import { useState } from 'react'
import { AlertDialog } from '@base-ui/react/alert-dialog'
import { useLocation } from 'wouter'
import type { Schemas } from '../../lib/api'
import { MAY_BE_SETTLED, deleteBody } from '../../lib/expenseView'
import { isNotFound } from '../../lib/notFound'
import { haptic, useBackLayer } from '../../lib/telegram'
import { useGuardedRun } from '../../lib/useGuardedRun'
import { useDeleteExpense } from './queries'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; expense: Schemas['ExpenseDetail'] }

/** Figma 10: centred alert with Cancel / Delete. */
export function DeleteExpenseDialog({ open, onOpenChange, expense }: Props) {
  const del = useDeleteExpense(expense.id, expense.group_id)
  const [, navigate] = useLocation()
  const [failed, setFailed] = useState(false)
  const run = useGuardedRun()
  // Back closes the dialog, not the screen under it; mid-delete it does nothing, like Cancel.
  useBackLayer(open, () => {
    if (!del.isPending) onOpenChange(false)
  })

  const leave = () => {
    onOpenChange(false)
    navigate(`/groups/${expense.group_id}`, { replace: true })
  }
  const confirm = () => {
    setFailed(false)
    return run(() =>
      del.mutateAsync(undefined, {
        onSuccess: () => {
          haptic.notify('success')
          leave()
        },
        onError: (err) => {
          if (isNotFound(err)) return leave() // already deleted elsewhere: same end state
          haptic.notify('error')
          setFailed(true)
        },
      }),
    )
  }

  return (
    // Can't dismiss (Cancel, Escape, backdrop) mid-delete: the result would land in a closed dialog.
    <AlertDialog.Root open={open} onOpenChange={(o) => (o || !del.isPending) && onOpenChange(o)}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-[55] bg-scrim" />
        <AlertDialog.Popup className="fixed z-[60] top-1/2 left-1/2 w-[270px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-section text-center text-text">
          <div className="px-4 pt-5 pb-4">
            <AlertDialog.Title className="font-display text-h3">Delete expense?</AlertDialog.Title>
            <AlertDialog.Description className="mt-1 text-footnote wrap-anywhere">{deleteBody(expense)}</AlertDialog.Description>
            {expense.may_be_settled && <p className="mt-2 text-footnote text-subtitle">{MAY_BE_SETTLED}</p>}
            {failed && (
              <p role="alert" className="mt-2 text-footnote text-destructive">
                Couldn’t delete that. Try again?
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 border-t border-separator">
            <AlertDialog.Close disabled={del.isPending} className="py-3 text-body text-link focus-visible:-outline-offset-2 disabled:opacity-50">
              Cancel
            </AlertDialog.Close>
            <button
              type="button"
              onClick={confirm}
              disabled={del.isPending}
              className="hover-row border-l border-separator py-3 text-body font-semibold text-destructive disabled:opacity-50"
            >
              Delete
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
