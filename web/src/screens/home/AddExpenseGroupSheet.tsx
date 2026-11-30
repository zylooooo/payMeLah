import { useLocation } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Sheet } from '../../components/Sheet'
import type { Schemas } from '../../lib/api'

type Props = { groups: Schemas['GroupSummary'][]; open: boolean; onOpenChange: (open: boolean) => void }

/** Home's "Add expense" when you're in more than one group: pick where it goes. */
export function AddExpenseGroupSheet({ groups, open, onOpenChange }: Props) {
  const [, navigate] = useLocation()
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Add to which group?">
      <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-section">
        {groups.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => navigate(`/groups/${g.id}/expenses/new`)}
              className="hover-row flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
            >
              <Avatar name={g.name} id={g.id} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body">{g.name}</span>
                <span className="block text-footnote text-hint">
                  {g.member_count} {g.member_count === 1 ? 'member' : 'members'} · {g.currency}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
