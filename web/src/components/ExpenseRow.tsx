import { Link } from 'wouter'
import type { Schemas } from '../lib/api'
import { ROW_LABELS, rowSubtitle } from '../lib/expenseView'
import { Amount } from './Amount'
import { CategoryIcon } from './CategoryIcon'

type Props = { item: Schemas['ExpenseListItem']; meId: number; now: Date }

/** Figma component "expense row". */
export function ExpenseRow({ item, meId, now }: Props) {
  return (
    <Link
      href={`/expenses/${item.id}`}
      data-testid="expense-row"
      className="hover-row flex items-center gap-3 px-4 py-3 active:bg-bg-secondary"
    >
      <CategoryIcon category={item.category} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-text">{item.description || 'Untitled expense'}</span>
        <span className="block truncate text-footnote text-subtitle">{rowSubtitle(item, meId, now)}</span>
      </span>
      {item.my_net == null ? (
        <span className="shrink-0 text-right text-hint">
          <span className="block text-caption">not involved</span>
          <span className="block font-display text-amount-m">—</span>
        </span>
      ) : (
        <Amount amount={item.my_net} currency={item.currency} labels={ROW_LABELS} />
      )}
    </Link>
  )
}
