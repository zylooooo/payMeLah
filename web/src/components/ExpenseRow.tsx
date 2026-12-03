import { Link } from 'wouter'
import type { Schemas } from '../lib/api'
import { ROW_LABELS, rowSubtitle } from '../lib/expenseView'
import { Amount } from './Amount'
import { CategoryIcon } from './CategoryIcon'

type Props = { item: Schemas['ExpenseListItem']; meId: number; now: Date }

/** Figma component "expense row". */
export function ExpenseRow({ item, meId, now }: Props) {
  const out = item.my_net == null
  return (
    <Link
      href={`/expenses/${item.id}`}
      data-testid="expense-row"
      className="hover-row flex items-center gap-3 px-4 py-3 active:bg-bg-secondary"
    >
      {/* Not mine: the tile fades and the title steps down to secondary text, so my own rows lead. */}
      <span className={out ? 'opacity-45 grayscale' : ''}>
        <CategoryIcon category={item.category} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-body ${out ? 'text-subtitle' : 'font-medium text-text'}`}>
          {item.description || 'Untitled expense'}
        </span>
        <span className="block truncate text-footnote text-subtitle">{rowSubtitle(item, meId, now)}</span>
      </span>
      {item.my_net == null ? (
        <span className="shrink-0 text-caption text-subtitle">not involved</span>
      ) : (
        <Amount amount={item.my_net} currency={item.currency} labels={ROW_LABELS} />
      )}
    </Link>
  )
}
