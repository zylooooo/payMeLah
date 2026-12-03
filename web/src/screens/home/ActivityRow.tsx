import { Link } from 'wouter'
import { Amount } from '../../components/Amount'
import { CategoryIcon } from '../../components/CategoryIcon'
import type { Schemas } from '../../lib/api'
import { firstName } from '../../lib/expenseView'

export function ActivityRow({ item, meId }: { item: Schemas['ActivityItem']; meId: number }) {
  const who = item.payer ? (item.payer.id === meId ? 'You' : firstName(item.payer)) : 'Someone'
  return (
    // Separators come from the parent Card's inset-rows; the day header carries the date.
    <Link
      href={`/expenses/${item.id}`}
      data-testid="activity-row"
      className="hover-row flex items-center gap-3 px-4 py-[11px] focus-visible:-outline-offset-2"
    >
      <CategoryIcon category={item.category} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="truncate text-body font-medium">{item.description || 'Expense'}</div>
        <div className="truncate text-footnote text-subtitle">
          {who} · {item.group_name}
        </div>
      </div>
      <Amount
        small
        amount={item.my_net}
        currency={item.currency}
        labels={{ owed: 'you lent', owe: 'you borrowed', settled: 'all even' }}
      />
    </Link>
  )
}
