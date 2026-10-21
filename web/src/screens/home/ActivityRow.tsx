import { Amount } from '../../components/Amount'
import { CategoryIcon } from '../../components/CategoryIcon'
import type { Schemas } from '../../lib/api'
import { firstName } from '../../lib/expenseView'
import { timeAgo } from '../../lib/time'

export function ActivityRow({ item, meId }: { item: Schemas['ActivityItem']; meId: number }) {
  const who = item.payer ? (item.payer.id === meId ? 'You' : firstName(item.payer)) : 'Someone'
  return (
    // Separator inset past the icon (Figma: 70px), drawn above every row but the first.
    <div
      data-testid="activity-row"
      className="relative flex items-center gap-3 px-4 py-[11px] not-first:before:absolute not-first:before:top-0 not-first:before:right-0 not-first:before:left-[70px] not-first:before:h-[0.5px] not-first:before:bg-separator"
    >
      <CategoryIcon category={item.category} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="truncate text-body font-medium">{item.description || 'Expense'}</div>
        <div className="truncate text-footnote text-subtitle">
          {who} · {item.group_name} · {timeAgo(item.created_at)}
        </div>
      </div>
      <Amount
        small
        amount={item.my_net}
        currency={item.currency}
        labels={{ owed: 'you lent', owe: 'you borrowed', settled: 'all even' }}
      />
    </div>
  )
}
