import { useLocation } from 'wouter'
import { Sheet, SheetTitle } from '../../components/Sheet'
import { useMainButton, useSecondaryButton } from '../../lib/telegram'
import { leaveBlockedCopy } from './memberCopy'

/** Screen 21: balances must be settled before anyone leaves (GroupService.assert_settled). */
export function LeaveBlockedSheet(props: {
  groupId: number
  groupName: string
  amount: string
  currency: string
  onClose: () => void
}) {
  const [, navigate] = useLocation()
  const copy = leaveBlockedCopy(props.amount, props.currency, props.groupName)
  useSecondaryButton({ text: 'Not now', onClick: props.onClose })
  useMainButton({
    text: copy.action,
    onClick: () => navigate(copy.owe ? `/groups/${props.groupId}/settle` : `/groups/${props.groupId}/balances`),
  })
  return (
    <Sheet
      open
      withButtons
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <div className="flex flex-col items-center gap-3 pb-2 text-center">
        <img src="/emoji/money_bag.png" alt="" width={96} height={96} className="size-24" />
        <SheetTitle className="font-display text-h1">Settle up first, can?</SheetTitle>
        <p className="text-body text-subtitle wrap-anywhere">{copy.body}</p>
        <span className={`rounded-full px-3 py-1 text-callout tabular-nums ${copy.owe ? 'bg-section text-owe dark:bg-owe/10' : 'bg-section text-owed dark:bg-owed/10'}`}>
          {copy.chip}
        </span>
      </div>
    </Sheet>
  )
}
